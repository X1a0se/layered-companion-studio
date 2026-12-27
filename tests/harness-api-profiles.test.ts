import { describe, expect, it } from 'vitest';
import {
  createDefaultApiProfile,
  getActiveApiProfile,
  mergeHarnessConfigPure,
  normalizeHarnessConfig,
  sanitizeHarnessConfigPure,
} from '../src/server/harness/api-presets';
import {
  diagnoseApiError,
  fetchApiModels,
  resolveApiEndpoints,
  runApiChatCompletion,
  stripStreamingThinking,
  stripThinkingContent,
  type HttpTransport,
} from '../src/server/harness/api-protocol';

describe('Multi-profile API config migration & merging', () => {
  it('migrates legacy single-slot openai config without losing apiKey or model', () => {
    const legacy = {
      kind: 'openai-compatible' as const,
      interactionMode: 'companion' as const,
      openai: {
        preset: 'openrouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        apiKey: 'sk-or-1234567890abcdef',
        model: 'anthropic/claude-3.7-sonnet',
        summaryModel: 'google/gemini-2.5-flash',
        maxHistoryTurns: 18,
      },
    };
    const normalized = normalizeHarnessConfig(legacy);
    expect(normalized.apiProfiles).toHaveLength(1);
    const active = getActiveApiProfile(normalized);
    expect(active.preset).toBe('openrouter');
    expect(active.apiKey).toBe('sk-or-1234567890abcdef');
    expect(active.model).toBe('anthropic/claude-3.7-sonnet');
    expect(active.summaryModel).toBe('google/gemini-2.5-flash');
    expect(active.maxHistoryTurns).toBe(18);
    expect(normalized.openai.apiKey).toBe('sk-or-1234567890abcdef');
  });

  it('preserves stored API keys across profile edits and masks keys in sanitized output', () => {
    const base = normalizeHarnessConfig(null, 'openai-compatible');
    const saved = mergeHarnessConfigPure(base, {
      activeApiProfileId: 'p-gemini',
      apiProfiles: [
        {
          id: 'p-deepseek',
          name: 'DeepSeek',
          protocol: 'openai',
          preset: 'deepseek',
          baseUrl: 'https://api.deepseek.com/v1',
          apiKey: 'sk-deepseek-secret-9999',
          model: 'deepseek-chat',
        },
        {
          id: 'p-gemini',
          name: 'Gemini Native',
          protocol: 'gemini',
          preset: 'gemini-native',
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
          apiKey: 'AIzaSyTestKey1234567890',
          model: 'gemini-2.5-flash',
          thinkingMode: 'off',
        },
      ],
    });

    // Update model on p-gemini without re-sending apiKey; both keys must survive
    const updated = mergeHarnessConfigPure(saved, {
      activeApiProfileId: 'p-gemini',
      apiProfiles: [
        { id: 'p-deepseek', name: 'DeepSeek', protocol: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: '' },
        { id: 'p-gemini', name: 'Gemini Native', protocol: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-pro', apiKey: '' },
      ],
    });
    expect(updated.apiProfiles[0].apiKey).toBe('sk-deepseek-secret-9999');
    expect(updated.apiProfiles[1].apiKey).toBe('AIzaSyTestKey1234567890');
    expect(updated.openai.model).toBe('gemini-2.5-pro');

    const sanitized = sanitizeHarnessConfigPure(updated);
    expect(sanitized.apiProfiles[0].hasApiKey).toBe(true);
    expect(sanitized.apiProfiles[0].apiKeyMask).toBe('sk-d...9999');
    expect('apiKey' in sanitized.apiProfiles[0]).toBe(false);

    // Clear key on p-gemini explicitly
    const cleared = mergeHarnessConfigPure(updated, {
      activeApiProfileId: 'p-gemini',
      apiProfiles: [
        { id: 'p-deepseek', name: 'DeepSeek', protocol: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
        { id: 'p-gemini', name: 'Gemini Native', protocol: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-pro', clearApiKey: true },
      ],
    });
    expect(cleared.apiProfiles[0].apiKey).toBe('sk-deepseek-secret-9999');
    expect(cleared.apiProfiles[1].apiKey).toBe('');
  });
});

describe('Smart Base URL normalization & thinking stripping', () => {
  it('auto-completes /v1 or /v1beta and respects # verbatim suffix', () => {
    expect(resolveApiEndpoints('openai', 'https://api.deepseek.com', 'deepseek-chat')).toEqual({
      chatUrl: 'https://api.deepseek.com/v1/chat/completions',
      streamUrl: 'https://api.deepseek.com/v1/chat/completions',
      modelsUrl: 'https://api.deepseek.com/v1/models',
      verbatim: false,
    });

    expect(resolveApiEndpoints('openai', 'https://open.bigmodel.cn/api/paas/v4', 'glm-4-flash').chatUrl)
      .toBe('https://open.bigmodel.cn/api/paas/v4/chat/completions');

    expect(resolveApiEndpoints('anthropic', 'https://api.anthropic.com', 'claude-sonnet-4-5').chatUrl)
      .toBe('https://api.anthropic.com/v1/messages');

    expect(resolveApiEndpoints('gemini', 'https://generativelanguage.googleapis.com', 'gemini-2.5-flash')).toEqual({
      chatUrl: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      streamUrl: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse',
      modelsUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
      verbatim: false,
    });

    const verbatim = resolveApiEndpoints('openai', 'https://proxy.example.com/custom-chat#', 'm1');
    expect(verbatim.chatUrl).toBe('https://proxy.example.com/custom-chat');
    expect(verbatim.verbatim).toBe(true);
  });

  it('strips <think> blocks cleanly in both final and streaming text', () => {
    expect(stripThinkingContent('<think>internal reasoning</think>哥哥好呀！')).toBe('哥哥好呀！');
    expect(stripStreamingThinking('<think>still thinking...')).toBe('');
    expect(stripStreamingThinking('<think>done</think>（眨眼）你好呀')).toBe('（眨眼）你好呀');
  });

  it('produces actionable diagnostics for common HTTP errors', () => {
    expect(diagnoseApiError(401, 'invalid api key', 'openai', 'https://api.openai.com/v1', 'gpt-4o-mini')).toContain('401');
    expect(diagnoseApiError(404, 'not found', 'gemini', 'https://generativelanguage.googleapis.com', 'bad-model')).toContain('v1beta');
    expect(diagnoseApiError(429, 'rate limit', 'anthropic', 'https://api.anthropic.com/v1', 'claude-sonnet-4-5')).toContain('429');
  });
});

describe('Multi-protocol chat & /models fetching', () => {
  it('calls Anthropic /v1/messages and ignores thinking content blocks', async () => {
    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: Record<string, unknown> = {};

    const transport: HttpTransport = async (req) => {
      capturedUrl = req.url;
      capturedHeaders = req.headers;
      capturedBody = JSON.parse(req.body ?? '{}') as Record<string, unknown>;
      return {
        status: 200,
        text: JSON.stringify({
          content: [
            { type: 'thinking', thinking: 'secret thought' },
            { type: 'text', text: '（笑着挥手）连接成功！' },
          ],
        }),
      };
    };

    const profile = createDefaultApiProfile({
      protocol: 'anthropic',
      preset: 'anthropic-native',
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'sk-ant-test',
      model: 'claude-sonnet-4-5',
      thinkingMode: 'off',
    });

    const reply = await runApiChatCompletion(
      profile,
      [
        { role: 'system', content: '你是芙兰' },
        { role: 'user', content: '你好' },
      ],
      { transport },
    );

    expect(capturedUrl).toBe('https://api.anthropic.com/v1/messages');
    expect(capturedHeaders['x-api-key']).toBe('sk-ant-test');
    expect(capturedBody.system).toBe('你是芙兰');
    expect(reply).toBe('（笑着挥手）连接成功！');
  });

  it('calls Gemini native generateContent and falls back cleanly if thinkingConfig is rejected (400)', async () => {
    let calls = 0;
    const transport: HttpTransport = async (req) => {
      calls++;
      const body = JSON.parse(req.body ?? '{}') as { generationConfig?: { thinkingConfig?: unknown } };
      if (calls === 1 && body.generationConfig?.thinkingConfig) {
        return {
          status: 400,
          text: JSON.stringify({ error: { message: 'Unknown field: thinkingConfig' } }),
        };
      }
      return {
        status: 200,
        text: JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: 'internal', thought: true },
                  { text: '哥哥晚上好！' },
                ],
              },
            },
          ],
        }),
      };
    };

    const profile = createDefaultApiProfile({
      protocol: 'gemini',
      preset: 'gemini-native',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiKey: 'AIza-test',
      model: 'gemini-2.5-flash',
      thinkingMode: 'off',
    });

    const reply = await runApiChatCompletion(profile, [{ role: 'user', content: 'hi' }], { transport });
    expect(calls).toBe(2);
    expect(reply).toBe('哥哥晚上好！');
  });

  it('fetches and parses /models for OpenAI and Gemini, and falls back for Anthropic 404', async () => {
    const openaiTransport: HttpTransport = async () => ({
      status: 200,
      text: JSON.stringify({ data: [{ id: 'gpt-4o-mini' }, { id: 'deepseek-chat' }] }),
    });
    const r1 = await fetchApiModels(createDefaultApiProfile({ protocol: 'openai', baseUrl: 'https://api.openai.com' }), {
      transport: openaiTransport,
    });
    expect(r1.models.map(m => m.id)).toEqual(['deepseek-chat', 'gpt-4o-mini']);

    const geminiTransport: HttpTransport = async () => ({
      status: 200,
      text: JSON.stringify({
        models: [
          { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
        ],
      }),
    });
    const r2 = await fetchApiModels(createDefaultApiProfile({ protocol: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com' }), {
      transport: geminiTransport,
    });
    expect(r2.models.map(m => m.id)).toEqual(['gemini-2.5-flash']);

    const anthropic404Transport: HttpTransport = async () => ({ status: 404, text: 'Not found' });
    const r3 = await fetchApiModels(
      createDefaultApiProfile({ protocol: 'anthropic', preset: 'anthropic-native', baseUrl: 'https://relay.example.com' }),
      { transport: anthropic404Transport },
    );
    expect(r3.models.length).toBeGreaterThan(0);
    expect(r3.warning).toBeTruthy();
  });
});
