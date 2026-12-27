// Pure-TypeScript multi-protocol LLM API adapter (OpenAI / Anthropic / Gemini).
// Supports smart Base URL normalization, streaming & non-streaming chat, thinking-mode control
// & <think> stripping, /models fetching, and actionable error diagnostics.
// Zero Node.js dependencies so both desktop server and mobile standalone backend share it.
import { findApiPreset } from './api-presets';
import type { ApiModelOption, ApiProfile, ApiProtocol, ThinkingMode } from './types';

export type ChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; mimeType: string; data: string }
  | { type: 'image_url'; url: string; mimeType?: string };

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ChatContentPart[];
}

export function parseDataUrl(url: string): { mimeType: string; data: string } | null {
  const m = /^data:([^;]+);base64,([\s\S]+)$/i.exec(url.trim());
  if (!m) return null;
  return { mimeType: m[1].trim(), data: m[2].replace(/\s+/g, '') };
}

export interface ApiEndpoints {
  chatUrl: string;
  streamUrl: string;
  modelsUrl: string;
  verbatim: boolean;
}

export interface SimpleHttpResponse {
  status: number;
  text: string;
  contentType?: string;
}

export type HttpTransport = (req: {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
  signal?: AbortSignal;
}) => Promise<SimpleHttpResponse>;

const ANTHROPIC_VERSION = '2023-06-01';

/**
 * Smart Base URL normalization with `#` suffix override (verbatim mode).
 * Returns concrete previewable endpoints for chat, streaming, and /models.
 */
export function resolveApiEndpoints(
  protocol: ApiProtocol,
  rawBaseUrl: string,
  rawModel = '',
): ApiEndpoints {
  const trimmed = rawBaseUrl.trim();
  const cleanModel = rawModel.trim().replace(/^models\//, '') || '{model}';
  if (!trimmed) {
    return { chatUrl: '', streamUrl: '', modelsUrl: '', verbatim: false };
  }

  // Trailing '#' forces verbatim URL without automatic path completion
  if (trimmed.endsWith('#')) {
    const exact = trimmed.slice(0, -1).trim();
    return {
      chatUrl: exact,
      streamUrl: protocol === 'gemini' && !exact.includes('alt=sse')
        ? `${exact}${exact.includes('?') ? '&' : '?'}alt=sse`
        : exact,
      modelsUrl: deriveModelsUrlFromExact(protocol, exact),
      verbatim: true,
    };
  }

  const noSlash = trimmed.replace(/\/+$/, '');
  const hasPathSegment = hasNonRootPath(noSlash);

  if (protocol === 'openai') {
    if (/\/chat\/completions$/i.test(noSlash)) {
      return {
        chatUrl: noSlash,
        streamUrl: noSlash,
        modelsUrl: noSlash.replace(/\/chat\/completions$/i, '/models'),
        verbatim: false,
      };
    }
    const base = hasPathSegment ? noSlash : `${noSlash}/v1`;
    return {
      chatUrl: `${base}/chat/completions`,
      streamUrl: `${base}/chat/completions`,
      modelsUrl: `${base}/models`,
      verbatim: false,
    };
  }

  if (protocol === 'anthropic') {
    if (/\/messages$/i.test(noSlash)) {
      return {
        chatUrl: noSlash,
        streamUrl: noSlash,
        modelsUrl: noSlash.replace(/\/messages$/i, '/models'),
        verbatim: false,
      };
    }
    const base = hasPathSegment ? noSlash : `${noSlash}/v1`;
    return {
      chatUrl: `${base}/messages`,
      streamUrl: `${base}/messages`,
      modelsUrl: `${base}/models`,
      verbatim: false,
    };
  }

  // Gemini native protocol
  if (/:(?:streamGenerateContent|generateContent)(\?.*)?$/i.test(noSlash)) {
    const chatUrl = noSlash.replace(/:streamGenerateContent/i, ':generateContent').replace(/[?&]alt=sse/i, '');
    const streamBase = noSlash.replace(/:generateContent/i, ':streamGenerateContent');
    const streamUrl = streamBase.includes('alt=sse')
      ? streamBase
      : `${streamBase}${streamBase.includes('?') ? '&' : '?'}alt=sse`;
    const modelsUrl = noSlash.replace(/\/models\/[^/?]+:(?:streamGenerateContent|generateContent).*$/i, '/models');
    return { chatUrl, streamUrl, modelsUrl, verbatim: false };
  }

  const base = hasPathSegment ? noSlash : `${noSlash}/v1beta`;
  const encodedModel = cleanModel === '{model}' ? '{model}' : encodeURIComponent(cleanModel);
  const modelsBase = /\/models$/i.test(base) ? base : `${base}/models`;
  return {
    chatUrl: `${modelsBase}/${encodedModel}:generateContent`,
    streamUrl: `${modelsBase}/${encodedModel}:streamGenerateContent?alt=sse`,
    modelsUrl: modelsBase,
    verbatim: false,
  };
}

function hasNonRootPath(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return parsed.pathname.replace(/\/+$/, '').length > 0;
  } catch {
    // Fallback for partial/relative URLs while typing
    const withoutProto = urlStr.replace(/^https?:\/\//i, '');
    const slashIdx = withoutProto.indexOf('/');
    return slashIdx >= 0 && slashIdx < withoutProto.length - 1;
  }
}

function deriveModelsUrlFromExact(protocol: ApiProtocol, exact: string): string {
  if (protocol === 'openai') {
    return exact.replace(/\/chat\/completions(\?.*)?$/i, '/models');
  }
  if (protocol === 'anthropic') {
    return exact.replace(/\/messages(\?.*)?$/i, '/models');
  }
  return exact.replace(/\/models\/[^/?]+:(?:streamGenerateContent|generateContent).*$/i, '/models');
}

/**
 * Strip completed `<think>...</think>`, `<thinking>...</thinking>`, and `<thought>...</thought>` blocks.
 */
export function stripThinkingContent(text: string): string {
  if (!text) return '';
  return text
    .replace(/<(think|thinking|thought)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/(think|thinking|thought)>/gi, '')
    .trim();
}

/**
 * Streaming-safe thinking stripper: also hides an unclosed trailing `<think>...` block until closed.
 */
export function stripStreamingThinking(text: string): string {
  if (!text) return '';
  let out = text.replace(/<(think|thinking|thought)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const unclosed = out.search(/<(think|thinking|thought)\b[^>]*>/i);
  if (unclosed >= 0) {
    out = out.slice(0, unclosed);
  }
  return out.replace(/<\/(think|thinking|thought)>/gi, '').trimStart();
}

/**
 * Translate raw HTTP status / network errors into actionable diagnostic messages.
 */
export function diagnoseApiError(
  status: number | null,
  rawMsg: string,
  protocol: ApiProtocol,
  baseUrl: string,
  model: string,
): string {
  const detail = rawMsg.trim().slice(0, 260);
  if (status === 401) {
    return `鉴权失败 (401)：API Key 无效、已过期或格式错误。请检查当前档案的 API Key。${detail ? `\n原始信息：${detail}` : ''}`;
  }
  if (status === 403) {
    return `无访问权限 (403)：当前 Key 无权调用模型「${model || '未填写'}」，或所在地区/网络受限。${detail ? `\n原始信息：${detail}` : ''}`;
  }
  if (status === 404) {
    const hint = protocol === 'gemini'
      ? '请检查 Base URL（通常为 .../v1beta）与模型名（如 gemini-2.5-flash），或确认中转站支持 Gemini 原生协议。'
      : protocol === 'anthropic'
        ? '请检查 Base URL（通常为 .../v1）与模型名，或确认中转站支持 Anthropic /v1/messages 协议。'
        : '请检查 Base URL 是否缺少 /v1，或模型名是否拼写正确（可点击「拉取模型」核对）。';
    return `接口或模型不存在 (404)：${hint}${detail ? `\n原始信息：${detail}` : ''}`;
  }
  if (status === 429) {
    return `请求受限或额度不足 (429)：触发速率限制或账户余额不足，请稍后重试或检查控制台配额。${detail ? `\n原始信息：${detail}` : ''}`;
  }
  if (status === 400) {
    return `请求参数错误 (400)：模型名或高级参数（如思考模式/Top-P）可能不被该接口支持，可尝试将思考模式设为「默认」。${detail ? `\n原始信息：${detail}` : ''}`;
  }
  if (status !== null && status >= 500) {
    return `上游服务异常 (${status})：API 服务端暂时不可用或网关超时，请稍后重试。${detail ? `\n原始信息：${detail}` : ''}`;
  }
  if (/timeout|aborted|超时/i.test(detail)) {
    return `请求超时：连接 ${baseUrl || 'API 地址'} 超过设定时长，请检查网络、代理或适当调大超时时间。`;
  }
  if (/failed to fetch|network|enotfound|econnrefused|fetch failed/i.test(detail)) {
    return `无法连接到服务器：请检查 Base URL（${baseUrl || '未填写'}）是否拼写正确、本地服务是否已启动，或网络/代理是否畅通。${detail ? `\n原始信息：${detail}` : ''}`;
  }
  return status !== null
    ? `API 请求失败 (${status})：${detail || '未知错误'}`
    : (detail || 'API 请求失败');
}

function extractErrorMessage(rawText: string, status: number): string {
  try {
    const data = JSON.parse(rawText) as Record<string, unknown>;
    const errObj = data?.error as Record<string, unknown> | undefined;
    if (typeof errObj?.message === 'string' && errObj.message.trim()) return errObj.message.trim();
    if (typeof data?.message === 'string' && data.message.trim()) return data.message.trim();
    if (typeof data?.detail === 'string' && data.detail.trim()) return data.detail.trim();
  } catch {
    // non-json error body
  }
  return rawText.trim().slice(0, 240) || `HTTP ${status}`;
}

async function defaultFetchTransport(req: {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<SimpleHttpResponse> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, req.timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (req.signal) {
    if (req.signal.aborted) controller.abort();
    else req.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body,
      signal: controller.signal,
    });
    const text = await res.text();
    return {
      status: res.status,
      text,
      contentType: res.headers.get('content-type') || '',
    };
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      if (timedOut) throw new Error('API 请求超时');
      throw new Error('已取消本次对话请求');
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (req.signal) req.signal.removeEventListener('abort', onExternalAbort);
  }
}

interface PreparedRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  usedThinkingParam: boolean;
}

function extractTextOnly(content: string | ChatContentPart[]): string {
  if (typeof content === 'string') return content;
  return content
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
    .map(p => p.text)
    .join('\n');
}

function hasMessageContent(content: string | ChatContentPart[]): boolean {
  if (typeof content === 'string') return content.trim().length > 0;
  return content.some(p => (p.type === 'text' ? p.text.trim().length > 0 : true));
}

function mergeMessageContent(
  a: string | ChatContentPart[],
  b: string | ChatContentPart[],
): string | ChatContentPart[] {
  if (typeof a === 'string' && typeof b === 'string') {
    return `${a}\n\n${b}`;
  }
  const partsA: ChatContentPart[] = typeof a === 'string' ? [{ type: 'text', text: a }] : a;
  const partsB: ChatContentPart[] = typeof b === 'string' ? [{ type: 'text', text: b }] : b;
  return [...partsA, ...partsB];
}

function formatOpenAiContent(content: string | ChatContentPart[]): string | Array<Record<string, unknown>> {
  if (typeof content === 'string') return content;
  return content.map(part => {
    if (part.type === 'text') return { type: 'text', text: part.text };
    if (part.type === 'image') {
      return {
        type: 'image_url',
        image_url: { url: `data:${part.mimeType};base64,${part.data}` },
      };
    }
    return { type: 'image_url', image_url: { url: part.url } };
  });
}

function formatAnthropicContent(content: string | ChatContentPart[]): string | Array<Record<string, unknown>> {
  if (typeof content === 'string') return content;
  const blocks: Array<Record<string, unknown>> = [];
  for (const part of content) {
    if (part.type === 'text') {
      if (part.text) blocks.push({ type: 'text', text: part.text });
    } else if (part.type === 'image') {
      blocks.push({
        type: 'image',
        source: { type: 'base64', media_type: part.mimeType, data: part.data },
      });
    } else {
      const parsed = parseDataUrl(part.url);
      if (parsed) {
        blocks.push({
          type: 'image',
          source: { type: 'base64', media_type: parsed.mimeType, data: parsed.data },
        });
      } else {
        blocks.push({
          type: 'image',
          source: { type: 'url', url: part.url },
        });
      }
    }
  }
  return blocks.length > 0 ? blocks : '';
}

function formatGeminiParts(content: string | ChatContentPart[]): Array<Record<string, unknown>> {
  if (typeof content === 'string') return [{ text: content }];
  const parts: Array<Record<string, unknown>> = [];
  for (const part of content) {
    if (part.type === 'text') {
      if (part.text) parts.push({ text: part.text });
    } else if (part.type === 'image') {
      parts.push({ inlineData: { mimeType: part.mimeType, data: part.data } });
    } else {
      const parsed = parseDataUrl(part.url);
      if (parsed) {
        parts.push({ inlineData: { mimeType: parsed.mimeType, data: parsed.data } });
      } else {
        parts.push({ text: `[Image: ${part.url}]` });
      }
    }
  }
  return parts.length > 0 ? parts : [{ text: '' }];
}

function splitSystemAndTurns(messages: ChatMessage[]): {
  systemText: string;
  turns: Array<{ role: 'user' | 'assistant'; content: string | ChatContentPart[] }>;
} {
  const systemParts: string[] = [];
  const turns: Array<{ role: 'user' | 'assistant'; content: string | ChatContentPart[] }> = [];

  for (const msg of messages) {
    const content = msg.content ?? '';
    if (!hasMessageContent(content)) continue;
    if (msg.role === 'system') {
      const text = extractTextOnly(content).trim();
      if (text) systemParts.push(text);
      continue;
    }
    const role = msg.role === 'assistant' ? 'assistant' : 'user';
    const prev = turns[turns.length - 1];
    if (prev && prev.role === role) {
      prev.content = mergeMessageContent(prev.content, content);
    } else {
      turns.push({ role, content });
    }
  }

  if (turns.length === 0) {
    turns.push({ role: 'user', content: '你好' });
  }
  return { systemText: systemParts.join('\n\n'), turns };
}

function buildProtocolRequest(
  profile: ApiProfile,
  messages: ChatMessage[],
  opts: {
    modelOverride?: string;
    temperature?: number;
    stream: boolean;
    omitThinkingParam?: boolean;
  },
): PreparedRequest {
  const model = (opts.modelOverride || profile.model).trim();
  const baseUrl = profile.baseUrl.trim();
  if (!baseUrl) throw new Error('请先在「AI 引擎设置」中填写 API 的 Base URL');
  if (!model) throw new Error('请先在「AI 引擎设置」中填写模型名称（或点击「拉取模型」选择）');

  const endpoints = resolveApiEndpoints(profile.protocol, baseUrl, model);
  const url = opts.stream ? endpoints.streamUrl : endpoints.chatUrl;
  const temperature = opts.temperature ?? profile.temperature ?? 0.8;
  const thinkingMode: ThinkingMode = opts.omitThinkingParam ? 'default' : (profile.thinkingMode || 'default');
  const apiKey = profile.apiKey.trim();

  if (profile.protocol === 'openai') {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(opts.stream ? { Accept: 'text/event-stream, application/json' } : {}),
    };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const body: Record<string, unknown> = {
      model,
      messages: messages.map(m => ({
        role: m.role,
        content: m.role === 'system' ? extractTextOnly(m.content) : formatOpenAiContent(m.content),
      })),
      temperature,
      stream: opts.stream,
    };
    if (profile.maxTokens && profile.maxTokens > 0) body.max_tokens = profile.maxTokens;
    if (profile.topP && profile.topP > 0) body.top_p = profile.topP;

    let usedThinkingParam = false;
    if (thinkingMode === 'low' || thinkingMode === 'medium' || thinkingMode === 'high') {
      body.reasoning_effort = thinkingMode;
      usedThinkingParam = true;
    }

    return { url, headers, body, usedThinkingParam };
  }

  if (profile.protocol === 'anthropic') {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'anthropic-version': ANTHROPIC_VERSION,
      ...(opts.stream ? { Accept: 'text/event-stream, application/json' } : {}),
    };
    if (apiKey) headers['x-api-key'] = apiKey;

    const { systemText, turns } = splitSystemAndTurns(messages);
    // Anthropic requires the first turn to be from 'user'
    const normalizedTurns = turns[0]?.role === 'assistant'
      ? [{ role: 'user' as const, content: '（继续对话）' }, ...turns]
      : turns;

    const thinkingBudgets: Record<'low' | 'medium' | 'high', number> = {
      low: 1024,
      medium: 4096,
      high: 10240,
    };
    const isThinkingEnabled = thinkingMode === 'low' || thinkingMode === 'medium' || thinkingMode === 'high';
    const budget = isThinkingEnabled ? thinkingBudgets[thinkingMode] : 0;
    const minMaxTokens = isThinkingEnabled ? budget + 1024 : 2048;
    const maxTokens = Math.max(profile.maxTokens ?? 2048, minMaxTokens);

    const body: Record<string, unknown> = {
      model,
      max_tokens: maxTokens,
      messages: normalizedTurns.map(t => ({ role: t.role, content: formatAnthropicContent(t.content) })),
      stream: opts.stream,
    };
    if (systemText) body.system = systemText;

    let usedThinkingParam = false;
    if (isThinkingEnabled) {
      // Anthropic extended thinking forbids custom temperature/top_p != 1
      body.thinking = { type: 'enabled', budget_tokens: budget };
      usedThinkingParam = true;
    } else {
      body.temperature = Math.min(1, Math.max(0, temperature));
      if (profile.topP && profile.topP > 0) body.top_p = profile.topP;
      if (thinkingMode === 'off') {
        body.thinking = { type: 'disabled' };
        usedThinkingParam = true;
      }
    }

    return { url, headers, body, usedThinkingParam };
  }

  // Gemini native protocol
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.stream ? { Accept: 'text/event-stream, application/json' } : {}),
  };
  if (apiKey) headers['x-goog-api-key'] = apiKey;

  const { systemText, turns } = splitSystemAndTurns(messages);
  const generationConfig: Record<string, unknown> = {
    temperature,
  };
  if (profile.maxTokens && profile.maxTokens > 0) generationConfig.maxOutputTokens = profile.maxTokens;
  if (profile.topP && profile.topP > 0) generationConfig.topP = profile.topP;

  let usedThinkingParam = false;
  if (thinkingMode !== 'default') {
    const budgets: Record<Exclude<ThinkingMode, 'default'>, number> = {
      off: 0,
      low: 1024,
      medium: 4096,
      high: 12288,
    };
    generationConfig.thinkingConfig = { thinkingBudget: budgets[thinkingMode] };
    usedThinkingParam = true;
  }

  const body: Record<string, unknown> = {
    contents: turns.map(t => ({
      role: t.role === 'assistant' ? 'model' : 'user',
      parts: formatGeminiParts(t.content),
    })),
    generationConfig,
  };
  if (systemText) {
    body.systemInstruction = { parts: [{ text: systemText }] };
  }

  return { url, headers, body, usedThinkingParam };
}

function parseNonStreamResponse(protocol: ApiProtocol, rawText: string): string {
  let data: Record<string, unknown> | null = null;
  try {
    data = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error('API 返回了非 JSON 内容，请检查 Base URL 是否指向了网页而非接口地址');
  }

  if (protocol === 'openai') {
    const choices = Array.isArray(data?.choices) ? data.choices : [];
    const first = choices[0] as { message?: { content?: string | Array<{ type?: string; text?: string }> } } | undefined;
    const rawContent = first?.message?.content;
    let text = '';
    if (typeof rawContent === 'string') {
      text = rawContent;
    } else if (Array.isArray(rawContent)) {
      text = rawContent.map(p => (typeof p?.text === 'string' ? p.text : '')).join('');
    }
    const cleaned = stripThinkingContent(text);
    if (!cleaned) throw new Error('API 返回内容为空，请检查模型名与接口兼容性');
    return cleaned;
  }

  if (protocol === 'anthropic') {
    const content = Array.isArray(data?.content) ? data.content : [];
    const text = content
      .filter((b): b is { type?: string; text?: string } => Boolean(b && typeof b === 'object' && (b as { type?: string }).type === 'text'))
      .map(b => b.text ?? '')
      .join('');
    const cleaned = stripThinkingContent(text);
    if (!cleaned) throw new Error('Anthropic API 返回正文为空，请检查模型名与接口兼容性');
    return cleaned;
  }

  // Gemini native
  const candidates = Array.isArray(data?.candidates) ? data.candidates : [];
  const first = candidates[0] as { content?: { parts?: Array<{ text?: string; thought?: boolean }> } } | undefined;
  const parts = Array.isArray(first?.content?.parts) ? first.content.parts : [];
  const text = parts
    .filter(p => !p.thought && typeof p.text === 'string')
    .map(p => p.text ?? '')
    .join('');
  const cleaned = stripThinkingContent(text);
  if (!cleaned) throw new Error('Gemini API 返回内容为空（可能被安全过滤或模型名错误）');
  return cleaned;
}

function extractStreamDelta(protocol: ApiProtocol, payload: string): string {
  try {
    const parsed = JSON.parse(payload) as Record<string, unknown>;
    if (protocol === 'openai') {
      const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
      const first = choices[0] as { delta?: { content?: string }; message?: { content?: string } } | undefined;
      const delta = first?.delta?.content ?? first?.message?.content ?? '';
      return typeof delta === 'string' ? delta : '';
    }
    if (protocol === 'anthropic') {
      if (parsed.type === 'content_block_delta') {
        const delta = parsed.delta as { type?: string; text?: string } | undefined;
        if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
          return delta.text;
        }
      }
      return '';
    }
    // Gemini native SSE
    const candidates = Array.isArray(parsed.candidates) ? parsed.candidates : [];
    const first = candidates[0] as { content?: { parts?: Array<{ text?: string; thought?: boolean }> } } | undefined;
    const parts = Array.isArray(first?.content?.parts) ? first.content.parts : [];
    return parts
      .filter(p => !p.thought && typeof p.text === 'string')
      .map(p => p.text ?? '')
      .join('');
  } catch {
    return '';
  }
}

function shouldRetryWithoutThinking(status: number, rawError: string, usedThinkingParam: boolean): boolean {
  if (!usedThinkingParam || status !== 400) return false;
  return /thinking|reasoning_effort|unknown field|unsupported|invalid.*param|extra_forbidden/i.test(rawError);
}

/**
 * Unified non-streaming chat completion across OpenAI / Anthropic / Gemini.
 */
export async function runApiChatCompletion(
  profile: ApiProfile,
  messages: ChatMessage[],
  opts: {
    modelOverride?: string;
    temperature?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
    transport?: HttpTransport;
  } = {},
): Promise<string> {
  const transport = opts.transport ?? defaultFetchTransport;
  const timeoutMs = opts.timeoutMs ?? Math.max(10_000, (profile.timeoutSec || 90) * 1000);
  const model = (opts.modelOverride || profile.model).trim();

  const attempt = async (omitThinkingParam: boolean): Promise<string> => {
    const prepared = buildProtocolRequest(profile, messages, {
      modelOverride: opts.modelOverride,
      temperature: opts.temperature,
      stream: false,
      omitThinkingParam,
    });
    let res: SimpleHttpResponse;
    try {
      res = await transport({
        url: prepared.url,
        method: 'POST',
        headers: prepared.headers,
        body: JSON.stringify(prepared.body),
        timeoutMs,
        signal: opts.signal,
      });
    } catch (err) {
      if (opts.signal?.aborted) throw new Error('已取消本次对话请求');
      throw new Error(diagnoseApiError(null, (err as Error).message || String(err), profile.protocol, profile.baseUrl, model));
    }

    if (res.status < 200 || res.status >= 300) {
      const rawErr = extractErrorMessage(res.text, res.status);
      if (!omitThinkingParam && shouldRetryWithoutThinking(res.status, rawErr, prepared.usedThinkingParam)) {
        return attempt(true);
      }
      throw new Error(diagnoseApiError(res.status, rawErr, profile.protocol, profile.baseUrl, model));
    }
    return parseNonStreamResponse(profile.protocol, res.text);
  };

  return attempt(false);
}

/**
 * Unified streaming chat completion (SSE) across OpenAI / Anthropic / Gemini.
 * Falls back gracefully when upstream ignores stream:true and returns plain JSON.
 */
export async function runApiChatCompletionStream(
  profile: ApiProfile,
  messages: ChatMessage[],
  opts: {
    modelOverride?: string;
    temperature?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
    onDelta?: (delta: string, accumulated: string) => void;
  } = {},
): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? Math.max(10_000, (profile.timeoutSec || 90) * 1000);
  const model = (opts.modelOverride || profile.model).trim();

  const attempt = async (omitThinkingParam: boolean): Promise<string> => {
    const prepared = buildProtocolRequest(profile, messages, {
      modelOverride: opts.modelOverride,
      temperature: opts.temperature,
      stream: true,
      omitThinkingParam,
    });

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const onExternalAbort = () => controller.abort();
    if (opts.signal) {
      if (opts.signal.aborted) controller.abort();
      else opts.signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const res = await fetch(prepared.url, {
        method: 'POST',
        headers: prepared.headers,
        signal: controller.signal,
        body: JSON.stringify(prepared.body),
      });

      if (!res.ok) {
        const rawText = await res.text();
        const rawErr = extractErrorMessage(rawText, res.status);
        if (!omitThinkingParam && shouldRetryWithoutThinking(res.status, rawErr, prepared.usedThinkingParam)) {
          clearTimeout(timer);
          if (opts.signal) opts.signal.removeEventListener('abort', onExternalAbort);
          return attempt(true);
        }
        throw new Error(diagnoseApiError(res.status, rawErr, profile.protocol, profile.baseUrl, model));
      }

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('text/event-stream') || !res.body) {
        const rawText = await res.text();
        const text = parseNonStreamResponse(profile.protocol, rawText);
        opts.onDelta?.(text, text);
        return text;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let rawAccumulated = '';
      let lastClean = '';

      const processLine = (line: string) => {
        const trimmedLine = line.trim();
        if (!trimmedLine || trimmedLine.startsWith(':')) return;
        if (!trimmedLine.startsWith('data:')) return;
        const payload = trimmedLine.slice(5).trim();
        if (!payload || payload === '[DONE]') return;
        const delta = extractStreamDelta(profile.protocol, payload);
        if (delta.length > 0) {
          rawAccumulated += delta;
          const clean = stripStreamingThinking(rawAccumulated);
          if (clean !== lastClean) {
            const cleanDelta = clean.startsWith(lastClean) ? clean.slice(lastClean.length) : delta;
            lastClean = clean;
            opts.onDelta?.(cleanDelta, clean);
          }
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        for (const line of lines) processLine(line);
      }
      if (buffer.trim()) processLine(buffer);

      const finalClean = stripThinkingContent(rawAccumulated);
      if (!finalClean) {
        throw new Error('API 流式返回内容为空，请检查模型名与接口兼容性');
      }
      return finalClean;
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        if (timedOut) {
          throw new Error(diagnoseApiError(null, 'API 请求超时', profile.protocol, profile.baseUrl, model));
        }
        throw new Error('已取消本次对话请求');
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (opts.signal) opts.signal.removeEventListener('abort', onExternalAbort);
    }
  };

  return attempt(false);
}

/**
 * Fetch available model IDs from the provider's /models endpoint.
 */
export async function fetchApiModels(
  profile: ApiProfile,
  opts: { timeoutMs?: number; transport?: HttpTransport } = {},
): Promise<{ models: ApiModelOption[]; warning?: string }> {
  const baseUrl = profile.baseUrl.trim();
  if (!baseUrl) throw new Error('请先填写 Base URL 再拉取模型列表');

  const endpoints = resolveApiEndpoints(profile.protocol, baseUrl, profile.model);
  const transport = opts.transport ?? defaultFetchTransport;
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const apiKey = profile.apiKey.trim();

  const headers: Record<string, string> = { Accept: 'application/json' };
  let url = endpoints.modelsUrl;

  if (profile.protocol === 'openai') {
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  } else if (profile.protocol === 'anthropic') {
    headers['anthropic-version'] = ANTHROPIC_VERSION;
    if (apiKey) headers['x-api-key'] = apiKey;
  } else if (profile.protocol === 'gemini') {
    if (apiKey) headers['x-goog-api-key'] = apiKey;
    // Append pageSize=100 for fuller list
    url = `${url}${url.includes('?') ? '&' : '?'}pageSize=100`;
  }

  let res: SimpleHttpResponse;
  try {
    res = await transport({ url, method: 'GET', headers, timeoutMs });
  } catch (err) {
    throw new Error(diagnoseApiError(null, (err as Error).message || String(err), profile.protocol, baseUrl, profile.model));
  }

  if (res.status < 200 || res.status >= 300) {
    // Some Anthropic/third-party relays don't implement /models; return preset fallback models with warning
    const presetFallback = findApiPreset(profile.preset)?.fallbackModels;
    if ((res.status === 404 || res.status === 405) && presetFallback && presetFallback.length > 0) {
      return {
        models: presetFallback.map(id => ({ id })),
        warning: `该接口未开放 /models 列表 (${res.status})，已提供常用推荐模型，也可直接手填任意模型名`,
      };
    }
    const rawErr = extractErrorMessage(res.text, res.status);
    throw new Error(diagnoseApiError(res.status, rawErr, profile.protocol, baseUrl, profile.model));
  }

  let data: Record<string, unknown> | null = null;
  try {
    data = JSON.parse(res.text) as Record<string, unknown>;
  } catch {
    throw new Error('模型列表接口返回了非 JSON 数据，请检查 Base URL');
  }

  const seen = new Set<string>();
  const models: ApiModelOption[] = [];

  if (profile.protocol === 'gemini') {
    const rawList = Array.isArray(data?.models) ? data.models : (Array.isArray(data?.data) ? data.data : []);
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as { name?: string; id?: string; displayName?: string; supportedGenerationMethods?: string[] };
      if (Array.isArray(obj.supportedGenerationMethods) && !obj.supportedGenerationMethods.includes('generateContent')) {
        continue;
      }
      const rawId = typeof obj.name === 'string' ? obj.name.replace(/^models\//, '') : (typeof obj.id === 'string' ? obj.id : '');
      if (!rawId || seen.has(rawId)) continue;
      seen.add(rawId);
      models.push({ id: rawId, label: obj.displayName && obj.displayName !== rawId ? `${rawId} (${obj.displayName})` : undefined });
    }
  } else {
    const rawList = Array.isArray(data?.data) ? data.data : (Array.isArray(data?.models) ? data.models : []);
    for (const item of rawList) {
      if (typeof item === 'string') {
        if (!seen.has(item)) {
          seen.add(item);
          models.push({ id: item });
        }
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const obj = item as { id?: string; name?: string; display_name?: string };
      const id = typeof obj.id === 'string' ? obj.id : (typeof obj.name === 'string' ? obj.name : '');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      models.push({ id, label: obj.display_name && obj.display_name !== id ? `${id} (${obj.display_name})` : undefined });
    }
  }

  models.sort((a, b) => a.id.localeCompare(b.id));
  return { models };
}
