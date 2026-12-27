import { fetchApiModels, runApiChatCompletion, type ChatContentPart, type ChatMessage } from './api-protocol';
import { runCliHarnessTurn } from './cli-adapters';
import { getActiveApiProfile, readGlobalHarnessConfig } from './config-store';
import type {
  ApiModelOption,
  ApiProfile,
  GlobalHarnessConfig,
  HarnessTurnResult,
} from './types';

export * from './types';
export * from './api-presets';
export * from './api-protocol';
export * from './config-store';
export * from './cli-adapters';
export * from './openai-adapter';
export * from './cue-parser';

export function composeCliHarnessPrompt(opts: {
  sessionId?: string | null;
  systemPrompt?: string;
  incrementalContext?: string;
  userPrompt: string;
}): string {
  return opts.sessionId
    ? [opts.incrementalContext?.trim(), opts.userPrompt].filter(Boolean).join('\n\n')
    : [opts.systemPrompt?.trim(), opts.userPrompt].filter(Boolean).join('\n\n');
}

/**
 * Unified one-shot or session-aware completion across all supported harnesses.
 * Used by chat-bridge, memory consolidation, and Persona Studio AI generator.
 */
export async function runHarnessTurn(opts: {
  repoRoot: string;
  config?: GlobalHarnessConfig;
  systemPrompt?: string;
  incrementalContext?: string;
  userPrompt: string;
  userContent?: string | ChatContentPart[];
  history?: ChatMessage[];
  sessionId?: string | null;
  modelOverride?: string;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<HarnessTurnResult> {
  const config = opts.config ?? readGlobalHarnessConfig(opts.repoRoot);

  if (config.kind === 'openai-compatible') {
    const activeProfile = getActiveApiProfile(config);
    const messages: ChatMessage[] = [];
    if (opts.systemPrompt?.trim()) {
      messages.push({ role: 'system', content: opts.systemPrompt.trim() });
    }
    if (opts.history && opts.history.length > 0) {
      messages.push(...opts.history);
    }
    messages.push({ role: 'user', content: opts.userContent ?? opts.userPrompt });

    const text = await runApiChatCompletion(activeProfile, messages, {
      modelOverride: opts.modelOverride,
      temperature: opts.temperature,
      timeoutMs: opts.timeoutMs,
      signal: opts.signal,
    });
    return { text, sessionId: null };
  }

  // CLI harnesses (antigravity / claude-code / codex / gemini-cli / custom-cli)
  const fullPrompt = composeCliHarnessPrompt({
    sessionId: opts.sessionId,
    systemPrompt: opts.systemPrompt,
    incrementalContext: opts.incrementalContext,
    userPrompt: opts.userPrompt,
  });

  return runCliHarnessTurn({
    repoRoot: opts.repoRoot,
    config,
    prompt: fullPrompt,
    sessionId: opts.sessionId ?? null,
    modelOverride: opts.modelOverride,
    timeoutMs: opts.timeoutMs,
    signal: opts.signal,
  });
}

export async function testHarnessConnection(repoRoot: string, config?: GlobalHarnessConfig): Promise<{ ok: boolean; reply: string; latencyMs: number }> {
  const cfg = config ?? readGlobalHarnessConfig(repoRoot);
  const start = Date.now();
  const res = await runHarnessTurn({
    repoRoot,
    config: cfg,
    systemPrompt: '你是一个连接测试助手。请只回复简短的两个字：连接成功。不要调用任何工具。',
    userPrompt: '请回复：连接成功',
    temperature: 0.1,
    timeoutMs: 45_000,
  });
  return {
    ok: true,
    reply: res.text.slice(0, 120),
    latencyMs: Date.now() - start,
  };
}

export async function listHarnessApiModels(
  repoRoot: string,
  profileOverride?: Partial<ApiProfile>,
): Promise<{ models: ApiModelOption[]; warning?: string }> {
  const cfg = readGlobalHarnessConfig(repoRoot);
  const base = getActiveApiProfile(cfg);
  const resolved: ApiProfile = {
    ...base,
    ...(profileOverride ?? {}),
    apiKey: profileOverride?.apiKey && profileOverride.apiKey.trim()
      ? profileOverride.apiKey.trim()
      : (profileOverride?.id
          ? (cfg.apiProfiles.find(p => p.id === profileOverride.id)?.apiKey ?? base.apiKey)
          : base.apiKey),
  };
  return fetchApiModels(resolved);
}
