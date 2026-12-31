// Full in-process mobile backend for Layered Avatar Studio Android APK.
// Implements the exact HTTP API surface of src/server/* using IndexedDB storage,
// native CORS-free HTTP (LasNative.httpRequest), native Edge-TTS / OpenAI TTS / System TTS,
// pure-TS LPC vowel analysis, and optional transparent proxying to a LAN PC desktop server.
import type { ApiProfile, GlobalHarnessConfig, SanitizedHarnessConfig } from '../server/harness/types';
import {
  getActiveApiProfile,
  mergeHarnessConfigPure,
  sanitizeHarnessConfigPure,
  type HarnessConfigPatch,
} from '../server/harness/api-presets';
import {
  fetchApiModels,
  runApiChatCompletion,
  type ChatContentPart,
  type ChatMessage,
  type HttpTransport,
} from '../server/harness/api-protocol';
import {
  buildCompanionStageProtocol,
  MOBILE_OPENAI_PRESETS,
  MOBILE_PERSONA_TEMPLATES,
  MOBILE_VOICE_CATALOG,
  parseAvatarReply,
} from './default-data';
import { base64ToUint8Array, speakOnMobile } from './edge-tts-client';
import { installModelZipOnMobile, repairStoredModelIfNeeded } from './model-zip-installer';
import { isNativeAndroid, LasNative } from './native-plugin';
import {
  getConnectionConfigSync,
  getImportedModelFile,
  kvGet,
  kvSet,
  listImportedModels,
  readMobileCharacterConfig,
  readMobileHarnessConfig,
  readMobileHistory,
  readMobileMemoryFiles,
  readMobileMemoryState,
  readMobilePersona,
  readMobileTtsConfig,
  saveConnectionConfigSync,
  writeMobileCharacterConfig,
  writeMobileHarnessConfig,
  writeMobileHistory,
  writeMobileMemoryFiles,
  writeMobileMemoryState,
  writeMobilePersona,
  writeMobileTtsConfig,
  type MobileConnectionConfig,
  type MobileTtsConfig,
} from './storage';
import { handleMobileTalkRequest } from './talk-memory-queue';
import {
  buildGenerateChatterBankPrompt,
  buildLiveIdleChatterPrompt,
  normalizeChatterBank,
  normalizeChatterLine,
} from '../editor/companion-chatter';
import {
  generateStableId,
  MemoryCoordinator,
  type ManualMemoryOp,
  type SharedPublicCard,
  type WorldEventEntry,
} from '../memory';
import { IndexedDbMemoryAdapter } from './memory-idb-adapter';

const mobileCoordinator = new MemoryCoordinator(new IndexedDbMemoryAdapter());

type RawFetch = typeof window.fetch;

const busyByModel = new Map<string, boolean>();
const memoryUpdatingByModel = new Map<string, boolean>();
const abortByModel = new Map<string, AbortController>();

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function sanitizeHarness(cfg: GlobalHarnessConfig): SanitizedHarnessConfig {
  return sanitizeHarnessConfigPure(cfg);
}

function createMobileTransport(rawFetch: RawFetch): HttpTransport {
  return async ({ url, method, headers, body, timeoutMs, signal }) => {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (isNativeAndroid()) {
      const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const onAbort = () => {
        void LasNative.cancelHttpRequest({ requestId }).catch(() => {});
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        const res = await LasNative.httpRequest({
          url,
          method,
          headers,
          body,
          responseType: 'text',
          timeoutMs,
          requestId,
        });
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        return { status: res.status, text: res.body };
      } catch (err) {
        if (signal?.aborted || /abort/i.test((err as Error)?.message || '')) {
          throw new DOMException('Aborted', 'AbortError');
        }
        throw err;
      } finally {
        signal?.removeEventListener('abort', onAbort);
      }
    }
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await rawFetch(url, {
        method,
        headers,
        body,
        signal: ac.signal,
      });
      return { status: res.status, text: await res.text(), contentType: res.headers.get('content-type') || '' };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  };
}

async function callMobileApiChat(
  rawFetch: RawFetch,
  profile: ApiProfile,
  messages: ChatMessage[],
  opts: { modelOverride?: string; temperature?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<string> {
  return runApiChatCompletion(profile, messages, {
    ...opts,
    transport: createMobileTransport(rawFetch),
  });
}

export function appendMobileWorldEvent(
  existing: string,
  charName: string,
  eventText: string,
  maxItems = 20,
  now = new Date(),
): string | null {
  const cleanEvent = eventText.replace(/\r?\n/g, ' ').trim();
  if (!cleanEvent) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const lines = (existing || '').split(/\r?\n/);
  const bullets = lines.filter(l => l.trim().startsWith('- '));
  const newLine = `- [${stamp}] [${charName}] ${cleanEvent}`;
  const nextBullets = [...bullets, newLine].slice(-maxItems);

  return [
    '# 跨角色公共见闻（互相记忆）',
    '',
    '<!-- 其他角色会以“听别人提起/刚好听说”的自然方式了解这里的近况 -->',
    ...nextBullets,
    '',
  ].join('\n');
}

async function consolidateMemoryOnMobile(
  rawFetch: RawFetch,
  model: string,
  charId: string,
  charName: string,
  mode: 'incremental' | 'backfill_all' = 'incremental',
): Promise<boolean> {
  if (memoryUpdatingByModel.get(model)) return false;
  const harness = await readMobileHarnessConfig();
  const activeProfile = getActiveApiProfile(harness);
  if (!activeProfile.baseUrl.trim() || !activeProfile.model.trim()) return false;

  memoryUpdatingByModel.set(model, true);
  try {
    const res = await mobileCoordinator.consolidate(
      charId,
      charName,
      async (prompt, modelOverride) =>
        callMobileApiChat(rawFetch, activeProfile, [{ role: 'user', content: prompt }], {
          modelOverride: modelOverride || activeProfile.summaryModel || activeProfile.model,
          temperature: 0.2,
          timeoutMs: 60_000,
        }),
      {
        mode,
        chunkSize: 6,
        summaryModel: activeProfile.summaryModel || activeProfile.model,
        maxWorldEvents: 20,
      },
    );
    return res.updated;
  } catch {
    return false;
  } finally {
    memoryUpdatingByModel.set(model, false);
  }
}

async function readRequestJson(init?: RequestInit): Promise<Record<string, unknown>> {
  if (!init?.body) return {};
  if (typeof init.body === 'string') {
    return init.body ? (JSON.parse(init.body) as Record<string, unknown>) : {};
  }
  if (init.body instanceof Blob) {
    const txt = await init.body.text();
    return txt ? (JSON.parse(txt) as Record<string, unknown>) : {};
  }
  return {};
}

async function readRequestBytes(init?: RequestInit): Promise<Uint8Array> {
  if (!init?.body) return new Uint8Array(0);
  if (init.body instanceof Uint8Array) return init.body;
  if (init.body instanceof ArrayBuffer) return new Uint8Array(init.body);
  if (init.body instanceof Blob) return new Uint8Array(await init.body.arrayBuffer());
  if (typeof init.body === 'string') return new TextEncoder().encode(init.body);
  return new Uint8Array(0);
}

/** Proxy a request to a LAN PC Layered Avatar Studio server when Remote Mode is active. */
async function proxyToRemoteServer(
  rawFetch: RawFetch,
  remoteUrl: string,
  pathnameWithSearch: string,
  init?: RequestInit,
): Promise<Response> {
  const targetUrl = `${remoteUrl}${pathnameWithSearch}`;
  const method = (init?.method ?? 'GET').toUpperCase() as 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'HEAD';
  const headers: Record<string, string> = {};
  if (init?.headers) {
    const h = new Headers(init.headers);
    h.forEach((v, k) => { headers[k] = v; });
  }
  const isBinary =
    pathnameWithSearch.includes('/file/') && pathnameWithSearch.endsWith('/wav') ||
    /\.(png|jpg|jpeg|webp|wav|mp3)(\?|$)/i.test(pathnameWithSearch);

  if (isNativeAndroid()) {
    let bodyStr: string | undefined;
    let bodyIsBase64 = false;
    if (typeof init?.body === 'string') {
      bodyStr = init.body;
    } else if (init?.body instanceof Blob || init?.body instanceof ArrayBuffer || init?.body instanceof Uint8Array) {
      const bytes = await readRequestBytes(init);
      let bin = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      bodyStr = btoa(bin);
      bodyIsBase64 = true;
    }
    const res = await LasNative.httpRequest({
      url: targetUrl,
      method,
      headers,
      body: bodyStr,
      bodyIsBase64,
      responseType: isBinary ? 'base64' : 'text',
      timeoutMs: 90_000,
    });
    const outHeaders = new Headers();
    for (const [k, v] of Object.entries(res.headers ?? {})) {
      if (k.toLowerCase() !== 'content-length') outHeaders.set(k, v);
    }
    if (res.isBase64) {
      const bytes = base64ToUint8Array(res.body);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return new Response(copy.buffer, { status: res.status, headers: outHeaders });
    }
    return new Response(res.body, { status: res.status, headers: outHeaders });
  }
  return rawFetch(targetUrl, init);
}

const SAMPLE_FLANDRE_RELEASE_URL =
  'https://github.com/ushifuton/layered-avatar-studio/releases/latest/download/flandre-model.zip';

let cachedBundledModels: string[] | null = null;

async function listBundledModels(rawFetch: RawFetch): Promise<string[]> {
  if (cachedBundledModels) return cachedBundledModels;
  try {
    const res = await rawFetch('/models/index.json');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        cachedBundledModels = data.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
        return cachedBundledModels;
      }
    }
  } catch {
    // ignore
  }
  cachedBundledModels = [];
  return cachedBundledModels;
}

async function listAllAvailableModels(rawFetch: RawFetch): Promise<string[]> {
  const [bundled, imported] = await Promise.all([
    listBundledModels(rawFetch),
    listImportedModels(),
  ]);
  return Array.from(new Set([...bundled, ...imported]));
}

async function downloadBinaryUrl(rawFetch: RawFetch, url: string, timeoutMs = 180_000): Promise<{ status: number; bytes: Uint8Array }> {
  if (isNativeAndroid()) {
    const res = await LasNative.httpRequest({
      url,
      method: 'GET',
      headers: {
        'User-Agent': 'LayeredAvatarStudio-Android',
        Accept: 'application/octet-stream, application/zip, */*',
      },
      responseType: 'base64',
      timeoutMs,
    });
    const bytes = res.status >= 200 && res.status < 300 && res.body
      ? base64ToUint8Array(res.body)
      : new Uint8Array(0);
    return { status: res.status, bytes };
  }

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await rawFetch(url, { redirect: 'follow', signal: ac.signal });
    const bytes = res.ok ? new Uint8Array(await res.arrayBuffer()) : new Uint8Array(0);
    return { status: res.status, bytes };
  } finally {
    clearTimeout(timer);
  }
}

export async function handleMobileBackendFetch(
  rawFetch: RawFetch,
  urlObj: URL,
  init?: RequestInit,
): Promise<Response | null> {
  const pathname = urlObj.pathname;
  const method = (init?.method ?? 'GET').toUpperCase();

  // ── Mobile-specific settings endpoints (always handled locally!) ──
  if (pathname === '/__mobile/config') {
    if (method === 'GET') {
      const [tts, conn] = await Promise.all([readMobileTtsConfig(), Promise.resolve(getConnectionConfigSync())]);
      return jsonResponse({ tts, connection: conn });
    }
    if (method === 'POST') {
      const body = await readRequestJson(init);
      let tts: MobileTtsConfig | undefined;
      let connection: MobileConnectionConfig | undefined;
      if (body.tts && typeof body.tts === 'object') {
        tts = await writeMobileTtsConfig(body.tts as Partial<MobileTtsConfig>);
      }
      if (body.connection && typeof body.connection === 'object') {
        const c = body.connection as Partial<MobileConnectionConfig>;
        connection = saveConnectionConfigSync({
          mode: c.mode === 'remote' ? 'remote' : 'local',
          remoteUrl: typeof c.remoteUrl === 'string' ? c.remoteUrl : '',
        });
      }
      return jsonResponse({
        ok: true,
        tts: tts ?? await readMobileTtsConfig(),
        connection: connection ?? getConnectionConfigSync(),
      });
    }
  }

  // Check if Remote PC Server mode is enabled (for studio APIs + models)
  const conn = getConnectionConfigSync();
  const isStudioRoute =
    pathname.startsWith('/__chat/') ||
    pathname.startsWith('/__talk/') ||
    pathname.startsWith('/__persona') ||
    pathname === '/__settings' ||
    pathname.startsWith('/__models/') ||
    pathname.startsWith('/models/');

  if (conn.mode === 'remote' && conn.remoteUrl && isStudioRoute) {
    try {
      return await proxyToRemoteServer(rawFetch, conn.remoteUrl, `${pathname}${urlObj.search}`, init);
    } catch (err) {
      return jsonResponse({ error: `连接远程电脑服务失败 (${conn.remoteUrl}): ${(err as Error).message}` }, 502);
    }
  }

  // ── 1. /models/* and /__models/* ──
  if (method === 'GET' && pathname === '/models/index.json') {
    const all = await listAllAvailableModels(rawFetch);
    return jsonResponse(all);
  }

  const modelFileMatch = /^\/models\/([\w-]+)\/(.+)$/.exec(pathname);
  if (method === 'GET' && modelFileMatch) {
    const [, modelId, relPath] = modelFileMatch;
    if (relPath === 'build/manifest.json') {
      const existing = await getImportedModelFile(modelId, relPath);
      if (existing) {
        const status = await repairStoredModelIfNeeded(modelId);
        if (status === 'corrupted') {
          return jsonResponse({ error: `模型 ${modelId} 数据损坏，请重新导入模型包` }, 404);
        }
        const validBlob = status === 'repaired'
          ? await getImportedModelFile(modelId, relPath)
          : existing;
        if (validBlob) {
          return new Response(validBlob, {
            status: 200,
            headers: { 'Content-Type': validBlob.type || 'application/json' },
          });
        }
      }
      // Fall through to bundled static assets in APK (if any)
      return null;
    }

    const blob = await getImportedModelFile(modelId, relPath);
    if (blob) {
      return new Response(blob, {
        status: 200,
        headers: { 'Content-Type': blob.type || 'application/octet-stream' },
      });
    }
    // Fall through to bundled static assets in APK (e.g. /models/flandre/...)
    return null;
  }

  if (method === 'GET' && pathname === '/__models/guide') {
    const all = await listAllAvailableModels(rawFetch);
    return jsonResponse({
      guideMarkdown: '# 手机端导入模型\n\n可将电脑版打包好的 `.zip` 模型包（包含 `spec/parts.json` 与 `parts/*.png` 或 `build/manifest.json`）直接选入导入，导入后保存在手机本地随时切换。',
      sampleLicenseMarkdown: [
        '# MODEL_LICENSE — フランドール・スカーレット モデル利用条件',
        '',
        '本 APK 未内置芙兰朵露模型图片，以下条款摘自上游原项目（https://github.com/ushifuton/layered-avatar-studio）：',
        '- 原作：東方Project（上海アリス幻樂団） / 模型制作：Tenshi Hinanawi',
        '- 仅限个人非商业使用、本地体验与个人非商用直播/视频',
        '- 禁止商用、禁止二次分发（含修改版）、禁止用于 AI / 机器学习训练',
        '- 官方 Release 下载页：https://github.com/ushifuton/layered-avatar-studio/releases/latest',
      ].join('\n'),
      sampleReleaseUrl: SAMPLE_FLANDRE_RELEASE_URL,
      installedModels: all,
    });
  }

  if (method === 'POST' && pathname === '/__models/import-zip') {
    try {
      const preferredName = urlObj.searchParams.get('name') ?? undefined;
      const bytes = await readRequestBytes(init);
      if (bytes.length === 0) return jsonResponse({ error: '未接收到 ZIP 文件内容' }, 400);
      const res = await installModelZipOnMobile(bytes, preferredName);
      const all = await listAllAvailableModels(rawFetch);
      return jsonResponse({
        ok: true,
        ...res,
        models: all,
      });
    } catch (err) {
      return jsonResponse({ error: (err as Error).message || '模型 ZIP 导入失败' }, 400);
    }
  }

  if (method === 'POST' && pathname === '/__models/download-sample') {
    try {
      const body = await readRequestJson(init);
      if (body.acceptedLicense !== true) {
        return jsonResponse({ error: '请先阅读并勾选同意 MODEL_LICENSE.md 使用条款' }, 400);
      }
      const { status, bytes } = await downloadBinaryUrl(rawFetch, SAMPLE_FLANDRE_RELEASE_URL, 180_000);
      if (status < 200 || status >= 300) {
        return jsonResponse({
          error: `下载示例模型失败 (HTTP ${status})。请确认网络可访问 GitHub，或手动下载 flandre-model.zip 后切换到「导入模型包 (.zip)」导入。`,
        }, 502);
      }
      if (bytes.byteLength < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
        return jsonResponse({
          error: '下载到的文件不是有效的 ZIP 模型包（可能被网络代理拦截）。请手动下载 flandre-model.zip 后拖入导入。',
        }, 502);
      }
      const installed = await installModelZipOnMobile(bytes, 'flandre');
      const all = await listAllAvailableModels(rawFetch);
      return jsonResponse({
        ok: true,
        ...installed,
        models: all,
      });
    } catch (err) {
      const msg = (err as Error).message || String(err);
      const hint = /failed to fetch|cors|network|timeout|abort|resolve|connect|ssl/i.test(msg)
        ? `无法直连 GitHub 下载示例模型（${msg}）。请检查网络/代理，或手动下载 flandre-model.zip 后切换到「导入模型包 (.zip)」导入。`
        : `下载示例模型失败：${msg}`;
      return jsonResponse({ error: hint }, 502);
    }
  }

  // ── 2. /__settings ──
  if (pathname === '/__settings') {
    if (method === 'GET') {
      const settings = await kvGet<Record<string, unknown>>('studio-settings', { language: 'zh' });
      return jsonResponse({ settings });
    }
    if (method === 'POST') {
      const patch = await readRequestJson(init);
      const cur = await kvGet<Record<string, unknown>>('studio-settings', { language: 'zh' });
      const next = { ...cur, ...patch };
      await kvSet('studio-settings', next);
      return jsonResponse({ ok: true, settings: next });
    }
    if (method === 'DELETE') {
      const reset = { language: 'zh' };
      await kvSet('studio-settings', reset);
      return jsonResponse({ ok: true, settings: reset });
    }
  }

  // ── 3. /__talk/<model>/* ──
  const talkMatch = /^\/__talk\/([\w-]+)\/(.+)$/.exec(pathname);
  if (talkMatch) {
    const [, model, actionPath] = talkMatch;
    const body = method === 'POST' ? await readRequestJson(init) : undefined;
    return handleMobileTalkRequest(model, actionPath, method, body);
  }

  // ── 4. /__persona/* ──
  if (method === 'GET' && pathname === '/__persona/templates') {
    return jsonResponse({ templates: MOBILE_PERSONA_TEMPLATES, voices: MOBILE_VOICE_CATALOG });
  }

  const personaMatch = /^\/__persona\/([\w-]+)(?:\/(generate|recommend-voice|preview-voice|chatter-bank|generate-chatter|idle-chatter))?$/.exec(pathname);
  if (personaMatch) {
    const [, model, action] = personaMatch;
    const cfg = await readMobileCharacterConfig(model);
    const charName = cfg.name || model;

    if (!action && method === 'GET') {
      const persona = await readMobilePersona(model, charName);
      return jsonResponse({
        model,
        name: charName,
        tts: cfg.tts,
        config: cfg,
        persona,
        voices: MOBILE_VOICE_CATALOG,
      });
    }

    if (!action && method === 'POST') {
      const body = await readRequestJson(init);
      const nextCfg = {
        ...cfg,
        name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : cfg.name,
        tts: body.tts && typeof body.tts === 'object' ? { ...cfg.tts, ...(body.tts as Record<string, unknown>) } : cfg.tts,
      };
      await writeMobileCharacterConfig(model, nextCfg);
      const nextPersona = typeof body.persona === 'string' && body.persona.trim()
        ? body.persona.trim()
        : await readMobilePersona(model, nextCfg.name);
      await writeMobilePersona(model, nextPersona);
      return jsonResponse({ ok: true, config: nextCfg, persona: nextPersona });
    }

    if (action === 'preview-voice' && method === 'POST') {
      const body = await readRequestJson(init);
      const text = typeof body.text === 'string' && body.text.trim()
        ? body.text.trim()
        : '（轻轻眨了眨眼，笑着凑近）你好呀，这是当前的语音试听效果！';
      const expr = typeof body.expression === 'string' && body.expression.trim() ? body.expression.trim() : 'smile';
      const motion = typeof body.motion === 'string' && body.motion.trim() ? body.motion.trim() : 'flutter';
      const cues = Array.isArray(body.cues) && body.cues.length > 0
        ? (body.cues as import('../server/harness/types').ParsedCue[])
        : [{ t: 0, expression: expr, motion }];
      try {
        const res = await speakOnMobile({
          model,
          text,
          speaker: typeof body.speaker === 'string' ? body.speaker : charName,
          cues,
          voice: typeof body.voice === 'string' ? body.voice : cfg.tts?.voice,
          rate: typeof body.rate === 'string' ? body.rate : cfg.tts?.rate,
          pitch: typeof body.pitch === 'string' ? body.pitch : cfg.tts?.pitch,
          scale: cfg.tts?.scale,
        });
        return jsonResponse({ ok: true, warning: res.fallbackUsed });
      } catch (err) {
        return jsonResponse({ error: (err as Error).message }, 500);
      }
    }

    if (action === 'generate' && method === 'POST') {
      const body = await readRequestJson(init);
      const idea = typeof body.idea === 'string' ? body.idea.trim() : '';
      if (!idea) return jsonResponse({ error: '请输入一句人设灵感' }, 400);
      try {
        const harness = await readMobileHarnessConfig();
        const prompt = [
          `请根据用户灵感创作一份完整的桌宠角色人设，并严格返回 JSON：`,
          `{"name":"角色名","voice":"zh-CN-XiaoyiNeural","rate":"+4%","pitch":"+4Hz","sample":"（动作描写）一句试听台词","persona":"# 角色名\\n..."}`,
          `可用声线 ID：${MOBILE_VOICE_CATALOG.map(v => `${v.id}(${v.label})`).join('、')}`,
          `用户灵感：${idea}`,
        ].join('\n');
        const raw = await callMobileApiChat(rawFetch, getActiveApiProfile(harness), [{ role: 'user', content: prompt }], { temperature: 0.85 });
        const m = /\{[\s\S]*\}/.exec(raw);
        if (!m) throw new Error('AI 未返回有效 JSON');
        const parsed = JSON.parse(m[0]) as Record<string, unknown>;
        return jsonResponse({
          ok: true,
          name: parsed.name || charName,
          voice: parsed.voice || 'zh-CN-XiaoyiNeural',
          rate: parsed.rate || '+4%',
          pitch: parsed.pitch || '+4Hz',
          sample: parsed.sample || '（微微歪头笑了起来）你好呀！',
          persona: parsed.persona || raw,
        });
      } catch (err) {
        return jsonResponse({ error: (err as Error).message }, 500);
      }
    }

    if (action === 'recommend-voice' && method === 'POST') {
      return jsonResponse({
        ok: true,
        voice: cfg.tts?.voice || 'zh-CN-XiaoyiNeural',
        rate: cfg.tts?.rate || '+6%',
        pitch: cfg.tts?.pitch || '+8Hz',
        reason: '根据角色设定推荐甜美少女声线',
      });
    }

    if (action === 'chatter-bank') {
      const key = `chatter-bank:${model}`;
      if (method === 'GET') {
        const stored = await kvGet<{ lines?: unknown; updatedAt?: string } | null>(key, null);
        const lines = normalizeChatterBank(stored?.lines);
        return jsonResponse({ custom: lines.length > 0, lines, updatedAt: stored?.updatedAt ?? null });
      }
      if (method === 'DELETE') {
        await kvSet(key, null);
        return jsonResponse({ ok: true, custom: false, lines: [] });
      }
      if (method === 'POST') {
        const body = await readRequestJson(init);
        const lines = normalizeChatterBank(body.lines);
        if (lines.length === 0) return jsonResponse({ error: '台词列表不能为空' }, 400);
        const updatedAt = new Date().toISOString();
        await kvSet(key, { updatedAt, lines });
        return jsonResponse({ ok: true, custom: true, lines, updatedAt });
      }
    }

    if (action === 'generate-chatter' && method === 'POST') {
      const body = await readRequestJson(init);
      try {
        const harness = await readMobileHarnessConfig();
        const persona = typeof body.persona === 'string' && body.persona.trim()
          ? body.persona.trim()
          : await readMobilePersona(model, charName);
        const prompt = buildGenerateChatterBankPrompt(charName, persona);
        const raw = await callMobileApiChat(rawFetch, getActiveApiProfile(harness), [{ role: 'user', content: prompt }], {
          temperature: 0.88,
          timeoutMs: 90_000,
        });
        const m = /\{[\s\S]*\}/.exec(raw);
        const parsed = m ? (JSON.parse(m[0]) as Record<string, unknown>) : null;
        const lines = normalizeChatterBank(parsed?.lines);
        if (lines.length === 0) throw new Error('AI 未返回有效的碎碎念台词列表');
        const updatedAt = new Date().toISOString();
        await kvSet(`chatter-bank:${model}`, { updatedAt, lines });
        return jsonResponse({ ok: true, custom: true, lines, updatedAt });
      } catch (err) {
        return jsonResponse({ error: (err as Error).message }, 500);
      }
    }

    if (action === 'idle-chatter' && method === 'POST') {
      const body = await readRequestJson(init);
      try {
        const harness = await readMobileHarnessConfig();
        const persona = await readMobilePersona(model, charName);
        const recentLines = Array.isArray(body.recentLines)
          ? body.recentLines.filter((x): x is string => typeof x === 'string').slice(-4)
          : [];
        const memorySnippet = await mobileCoordinator.buildIdleChatterSnippet(model, charName);
        const prompt = buildLiveIdleChatterPrompt(charName, persona, { memorySnippet, recentLines });
        const raw = await callMobileApiChat(rawFetch, getActiveApiProfile(harness), [{ role: 'user', content: prompt }], {
          temperature: 0.9,
          timeoutMs: 45_000,
        });
        const m = /\{[\s\S]*\}/.exec(raw);
        const parsed = m ? (JSON.parse(m[0]) as Record<string, unknown>) : null;
        const line = normalizeChatterLine(parsed) ?? (raw.trim()
          ? { text: raw.trim().slice(0, 140), expression: 'smile', motion: 'tilt' }
          : null);
        if (!line) throw new Error('AI 未返回有效的碎碎念内容');
        return jsonResponse({ ok: true, line });
      } catch (err) {
        return jsonResponse({ error: (err as Error).message }, 500);
      }
    }
  }

  // ── 5. /__chat/* ──
  if (pathname === '/__chat/harness/status' && method === 'GET') {
    const cfg = await readMobileHarnessConfig();
    return jsonResponse({
      config: sanitizeHarness(cfg),
      detectedClis: [],
      openaiPresets: MOBILE_OPENAI_PRESETS,
      mobileStandalone: true,
    });
  }

  if (pathname === '/__chat/harness/config' && method === 'POST') {
    const body = (await readRequestJson(init)) as HarnessConfigPatch;
    const cur = await readMobileHarnessConfig();
    const merged = mergeHarnessConfigPure(cur, {
      ...body,
      kind: 'openai-compatible',
    });
    await writeMobileHarnessConfig(merged);
    return jsonResponse({ ok: true, config: sanitizeHarness(merged) });
  }

  if (pathname === '/__chat/harness/test' && method === 'POST') {
    try {
      const body = (await readRequestJson(init)) as HarnessConfigPatch;
      const cur = await readMobileHarnessConfig();
      const candidate = Object.keys(body).length > 0
        ? mergeHarnessConfigPure(cur, { ...body, kind: 'openai-compatible' })
        : cur;
      const profile = getActiveApiProfile(candidate);
      const t0 = Date.now();
      const reply = await callMobileApiChat(
        rawFetch,
        profile,
        [{ role: 'user', content: '请只回复两个字：正常' }],
        { timeoutMs: 25_000, temperature: 0.1 },
      );
      const latencyMs = Date.now() - t0;
      return jsonResponse({
        ok: true,
        latencyMs,
        reply,
        message: `连接成功 (${latencyMs}ms)：${reply.slice(0, 40)}`,
      });
    } catch (err) {
      return jsonResponse({ ok: false, error: (err as Error).message }, 200);
    }
  }

  if (pathname === '/__chat/harness/models' && method === 'POST') {
    try {
      const body = (await readRequestJson(init)) as Partial<ApiProfile>;
      const cur = await readMobileHarnessConfig();
      const base = getActiveApiProfile(cur);
      const resolved: ApiProfile = {
        ...base,
        ...body,
        apiKey: body.apiKey && body.apiKey.trim()
          ? body.apiKey.trim()
          : (body.id ? (cur.apiProfiles.find(p => p.id === body.id)?.apiKey ?? base.apiKey) : base.apiKey),
      };
      const result = await fetchApiModels(resolved, { transport: createMobileTransport(rawFetch) });
      return jsonResponse({ ok: true, ...result });
    } catch (err) {
      return jsonResponse({ ok: false, error: (err as Error).message }, 400);
    }
  }

  const chatMatch = /^\/__chat\/([\w-]+)\/(status|config|send|abort|reset|consolidate|memory|history|upload)(?:\/(\d+))?$/.exec(pathname);
  if (chatMatch) {
    const [, model, action, idxStr] = chatMatch;
    const cfg = await readMobileCharacterConfig(model);
    const charId = cfg.id || model;
    const charName = cfg.name || model;
    const harness = await readMobileHarnessConfig();

    if (action === 'status' && method === 'GET') {
      const memState = await readMobileMemoryState(charId);
      return jsonResponse({
        model,
        charId,
        charName,
        busy: Boolean(busyByModel.get(model)),
        memoryUpdating: Boolean(memoryUpdatingByModel.get(model)),
        turnsInSession: memState.turnsInSession,
        lastActiveAt: memState.lastActiveAt,
        lastConsolidatedAt: memState.lastConsolidatedAt,
        harnessKind: harness.kind,
        chatModel: harness.openai.model,
        summaryModel: harness.openai.summaryModel,
        hasApiKey: Boolean(harness.openai.apiKey.trim()),
      });
    }

    if (action === 'config' && method === 'POST') {
      const body = await readRequestJson(init);
      if (typeof body.chatModel === 'string' && body.chatModel.trim()) {
        harness.openai.model = body.chatModel.trim();
        await writeMobileHarnessConfig(harness);
      }
      return jsonResponse({ ok: true });
    }

    if (action === 'history') {
      if (method === 'GET') {
        const limit = Math.min(500, Math.max(1, Number(urlObj.searchParams.get('limit') || 300)));
        const snap = await mobileCoordinator.loadSnapshot(charId, charName);
        const start = Math.max(0, snap.history.length - limit);
        const sliced = snap.history.slice(start).map((e, i) => ({
          ...e,
          index: start + i,
        }));
        const files = await readMobileMemoryFiles(charId);
        return jsonResponse({
          model,
          charId,
          charName,
          characterId: charId,
          characterName: charName,
          total: snap.history.length,
          entries: sliced,
          unconsolidatedTurns: snap.unconsolidatedTurns,
          dirtyLeaves: snap.dirtyLeaves,
          book: snap.book,
          derived: snap.derived,
          forestView: snap.forestView,
          shared: snap.shared,
          memory: {
            charMemory: files.charMemory,
            userProfile: files.userProfile,
            worldEvents: files.worldEvents,
          },
        });
      }
      if ((method === 'PATCH' || method === 'POST') && idxStr !== undefined) {
        const idx = Number(idxStr);
        const body = await readRequestJson(init);
        const resToggle = await mobileCoordinator.toggleTurnOmit(charId, charName, idx, body.omit === true);
        if (!resToggle.ok || !resToggle.snapshot) return jsonResponse({ error: '记录不存在' }, 404);
        return jsonResponse({
          ok: true,
          index: idx,
          omit: body.omit === true,
          unconsolidatedTurns: resToggle.snapshot.unconsolidatedTurns,
          dirtyLeaves: resToggle.snapshot.dirtyLeaves,
          book: resToggle.snapshot.book,
          derived: resToggle.snapshot.derived,
          forestView: resToggle.snapshot.forestView,
          shared: resToggle.snapshot.shared,
        });
      }
      if (method === 'DELETE' && idxStr !== undefined) {
        const idx = Number(idxStr);
        const resDel = await mobileCoordinator.deleteTurn(charId, charName, idx);
        return jsonResponse({
          ok: resDel.deleted,
          total: resDel.totalLines,
          unconsolidatedTurns: resDel.snapshot?.unconsolidatedTurns ?? 0,
          dirtyLeaves: resDel.snapshot?.dirtyLeaves ?? 0,
          book: resDel.snapshot?.book,
          derived: resDel.snapshot?.derived,
          forestView: resDel.snapshot?.forestView,
        });
      }
      if (method === 'DELETE') {
        const resetBook = urlObj.searchParams.get('resetBook') === '1' || urlObj.searchParams.get('resetBook') === 'true';
        const snap = await mobileCoordinator.clearHistory(charId, charName, { resetBook });
        return jsonResponse({ ok: true, book: snap.book, derived: snap.derived, forestView: snap.forestView });
      }
    }

    if (action === 'memory') {
      if (method === 'GET') {
        const snap = await mobileCoordinator.loadSnapshot(charId, charName);
        const files = await readMobileMemoryFiles(charId);
        return jsonResponse({
          model,
          charId,
          charName,
          unconsolidatedTurns: snap.unconsolidatedTurns,
          dirtyLeaves: snap.dirtyLeaves,
          book: snap.book,
          derived: snap.derived,
          forestView: snap.forestView,
          shared: snap.shared,
          ...files,
          state: snap.state,
        });
      }
      if (method === 'POST') {
        const body = await readRequestJson(init);
        const memAction = typeof body.action === 'string' ? body.action : '';

        if (memAction === 'manualOp') {
          const rawOp = (body.op && typeof body.op === 'object' ? body.op : null) as Record<string, unknown> | null;
          if (!rawOp || typeof rawOp.op !== 'string') return jsonResponse({ error: 'Missing manualOp payload' }, 400);
          const fullOp = {
            ...rawOp,
            id: typeof rawOp.id === 'string' && rawOp.id ? rawOp.id : generateStableId('op'),
            ts: typeof rawOp.ts === 'string' && rawOp.ts ? rawOp.ts : new Date().toISOString(),
          } as ManualMemoryOp;
          const snap = await mobileCoordinator.applyManualOp(charId, charName, fullOp);
          return jsonResponse({ ok: true, book: snap.book, derived: snap.derived, forestView: snap.forestView, shared: snap.shared });
        }

        if (memAction === 'editNode') {
          const resEdit = await mobileCoordinator.editSummaryNode(
            charId,
            charName,
            typeof body.nodeId === 'string' ? body.nodeId : '',
            typeof body.text === 'string' ? body.text : '',
          );
          if (!resEdit.ok || !resEdit.snapshot) return jsonResponse({ error: '未找到指定摘要节点' }, 404);
          return jsonResponse({ ok: true, book: resEdit.snapshot.book, derived: resEdit.snapshot.derived, forestView: resEdit.snapshot.forestView });
        }

        if (memAction === 'deleteNode') {
          const resDel = await mobileCoordinator.deleteSummaryNode(
            charId,
            charName,
            typeof body.nodeId === 'string' ? body.nodeId : '',
          );
          if (!resDel.ok || !resDel.snapshot) return jsonResponse({ error: '未找到指定摘要节点' }, 404);
          return jsonResponse({ ok: true, book: resDel.snapshot.book, derived: resDel.snapshot.derived, forestView: resDel.snapshot.forestView });
        }

        if (memAction === 'mergeNodes') {
          const activeProfile = getActiveApiProfile(harness);
          const nodeIds = Array.isArray(body.nodeIds)
            ? body.nodeIds.filter((x): x is string => typeof x === 'string')
            : [];
          const resMerge = await mobileCoordinator.manualMergeNodes(
            charId,
            charName,
            nodeIds,
            async (prompt, modelOverride) =>
              callMobileApiChat(rawFetch, activeProfile, [{ role: 'user', content: prompt }], {
                modelOverride: modelOverride || activeProfile.summaryModel || activeProfile.model,
                temperature: 0.2,
                timeoutMs: 60_000,
              }),
            activeProfile.summaryModel || activeProfile.model,
          );
          if (!resMerge.ok || !resMerge.snapshot) return jsonResponse({ error: resMerge.error || '合并失败' }, 400);
          return jsonResponse({ ok: true, summaryNode: resMerge.summaryNode, book: resMerge.snapshot.book, derived: resMerge.snapshot.derived, forestView: resMerge.snapshot.forestView });
        }

        if (memAction === 'updateShared') {
          const shared = await mobileCoordinator.updateShared({
            ...(body.publicCard && typeof body.publicCard === 'object'
              ? { publicCard: body.publicCard as Partial<SharedPublicCard> }
              : {}),
            ...(Array.isArray(body.worldEvents) ? { worldEvents: body.worldEvents as WorldEventEntry[] } : {}),
          });
          return jsonResponse({ ok: true, shared });
        }

        if (memAction === 'rebuild') {
          const activeProfile = getActiveApiProfile(harness);
          const resRebuild = await mobileCoordinator.rebuildFromHistory(
            charId,
            charName,
            async (prompt, modelOverride) =>
              callMobileApiChat(rawFetch, activeProfile, [{ role: 'user', content: prompt }], {
                modelOverride: modelOverride || activeProfile.summaryModel || activeProfile.model,
                temperature: 0.2,
                timeoutMs: 60_000,
              }),
            { chunkSize: 6, summaryModel: activeProfile.summaryModel || activeProfile.model, maxWorldEvents: 20 },
          );
          const snap = await mobileCoordinator.loadSnapshot(charId, charName);
          return jsonResponse({ ok: true, result: resRebuild, book: snap.book, derived: snap.derived, forestView: snap.forestView, shared: snap.shared });
        }

        await writeMobileMemoryFiles(charId, {
          userProfile: typeof body.userProfile === 'string' ? body.userProfile : undefined,
          worldEvents: typeof body.worldEvents === 'string' ? body.worldEvents : undefined,
          charMemory: typeof body.charMemory === 'string' ? body.charMemory : undefined,
        });
        const saved = await readMobileMemoryFiles(charId);
        return jsonResponse({
          ok: true,
          memory: {
            charMemory: saved.charMemory,
            userProfile: saved.userProfile,
            worldEvents: saved.worldEvents,
          },
        });
      }
    }

    if (action === 'consolidate' && method === 'POST') {
      const body = await readRequestJson(init).catch((): Record<string, unknown> => ({}));
      const mode = body.mode === 'backfill_all' ? 'backfill_all' : 'incremental';
      const ok = await consolidateMemoryOnMobile(rawFetch, model, charId, charName, mode);
      return jsonResponse({ ok, mode });
    }

    if (action === 'abort' && method === 'POST') {
      const ac = abortByModel.get(model);
      if (ac) {
        ac.abort();
        abortByModel.delete(model);
      }
      return jsonResponse({ ok: true, aborted: Boolean(ac), cleanedFiles: 0 });
    }

    if (action === 'reset' && method === 'POST') {
      const state = await readMobileMemoryState(charId);
      state.conversationId = null;
      state.turnsInSession = 0;
      await writeMobileMemoryState(charId, state);
      void consolidateMemoryOnMobile(rawFetch, model, charId, charName);
      return jsonResponse({ ok: true });
    }

    if (action === 'upload' && method === 'POST') {
      const bytes = await readRequestBytes(init);
      if (bytes.length === 0) return jsonResponse({ error: '上传文件内容为空' }, 400);
      if (bytes.length > 20 * 1024 * 1024) return jsonResponse({ error: '文件大小超过 20MB 上限' }, 413);
      const name = urlObj.searchParams.get('name') || 'upload.bin';
      const mime = urlObj.searchParams.get('mime') || new Headers(init?.headers).get('content-type') || 'application/octet-stream';
      let bin = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      const dataUrl = `data:${mime};base64,${btoa(bin)}`;
      return jsonResponse({
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name,
        mime,
        size: bytes.length,
        dataUrl,
      });
    }

    if (action === 'send' && method === 'POST') {
      if (busyByModel.get(model)) {
        return jsonResponse({ error: '正在回应上一句话，请稍等片刻' }, 409);
      }
      const body = await readRequestJson(init);
      let rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
      const rawAttachments = Array.isArray(body.attachments)
        ? (body.attachments as Array<{ id?: string; name?: string; mime?: string; size?: number; dataUrl?: string }>)
        : [];
      const regenerate = body.regenerate === true;

      let deletedRegenerateEntry: { ts: string; user: string; assistant: string } | null = null;
      if (regenerate) {
        const existingHistory = await readMobileHistory(charId);
        if (existingHistory.length === 0) {
          return jsonResponse({ error: '没有可重新生成的历史对话' }, 400);
        }
        deletedRegenerateEntry = existingHistory.pop() ?? null;
        await writeMobileHistory(charId, existingHistory);
        if (!rawMessage && deletedRegenerateEntry) {
          rawMessage = deletedRegenerateEntry.user;
        }
      }

      if (!rawMessage && rawAttachments.length === 0) {
        if (deletedRegenerateEntry) {
          const restored = await readMobileHistory(charId);
          restored.push(deletedRegenerateEntry);
          await writeMobileHistory(charId, restored);
        }
        return jsonResponse({ error: '消息不能为空' }, 400);
      }
      const message = rawMessage || '请查看我发送的附件。';
      const historyUserText = rawMessage
        ? (rawAttachments.length > 0 ? `${rawMessage} [附件: ${rawAttachments.map(a => a.name || 'file').join(', ')}]` : rawMessage)
        : `[附件: ${rawAttachments.map(a => a.name || 'file').join(', ')}]`;
      const nowMs = Date.now();
      const stageEventLines: string[] = [];
      if (Array.isArray(body.stageEvents)) {
        const labels: Record<string, string> = { chatter: '碎碎念', pomodoro: '番茄钟', headpat: '摸头互动' };
        for (const item of body.stageEvents.slice(-3)) {
          if (!item || typeof item !== 'object') continue;
          const obj = item as Record<string, unknown>;
          const kind = typeof obj.kind === 'string' && obj.kind in labels ? obj.kind : null;
          const text = typeof obj.text === 'string' ? obj.text.replace(/\r?\n/g, ' ').trim().slice(0, 200) : '';
          const tsMs = typeof obj.ts === 'string' ? Date.parse(obj.ts) : NaN;
          if (!kind || !text || Number.isNaN(tsMs) || nowMs - tsMs > 10 * 60_000) continue;
          stageEventLines.push(`- [${labels[kind]}] ${text}`);
        }
      }
      const promptMessage = stageEventLines.length > 0
        ? `【你刚才主动说过/发生的舞台互动，请自然承接】\n${stageEventLines.join('\n')}\n\n${message}`
        : message;

      const turnAc = new AbortController();
      const onExternalAbort = () => turnAc.abort();
      if (init?.signal?.aborted) turnAc.abort();
      init?.signal?.addEventListener('abort', onExternalAbort, { once: true });
      abortByModel.set(model, turnAc);

      const restoreRegenerateIfNeeded = async () => {
        if (deletedRegenerateEntry) {
          const curHist = await readMobileHistory(charId);
          curHist.push(deletedRegenerateEntry);
          await writeMobileHistory(charId, curHist.slice(-400));
          deletedRegenerateEntry = null;
        }
      };

      busyByModel.set(model, true);
      try {
        const activeProfile = getActiveApiProfile(harness);
        const maxTurns = Math.max(2, activeProfile.maxHistoryTurns || 12);
        const [persona, apiInj, memState] = await Promise.all([
          readMobilePersona(model, charName),
          mobileCoordinator.buildApiInjection({
            charId,
            charName,
            maxHistoryTurns: maxTurns,
            currentUserMessage: message,
          }),
          readMobileMemoryState(charId),
        ]);

        const stageProtocol = buildCompanionStageProtocol(charName);
        const systemPrompt = [persona, '', stageProtocol, '', apiInj.systemMemoryBlock].join('\n');

        const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt }];
        for (const h of apiInj.recentTurns) {
          messages.push({ role: 'user', content: h.user });
          messages.push({ role: 'assistant', content: h.assistant });
        }

        if (rawAttachments.length > 0) {
          const parts: ChatContentPart[] = [{ type: 'text', text: promptMessage }];
          for (const att of rawAttachments) {
            const mime = (att.mime || '').toLowerCase();
            if (mime.startsWith('image/') && typeof att.dataUrl === 'string' && att.dataUrl.trim()) {
              parts.push({ type: 'image_url', url: att.dataUrl.trim(), mimeType: att.mime });
            } else if (att.name) {
              parts.push({ type: 'text', text: `【用户附加文件】${att.name} (${att.mime || 'application/octet-stream'})` });
            }
          }
          messages.push({ role: 'user', content: parts });
        } else {
          messages.push({ role: 'user', content: promptMessage });
        }

        const rawReply = await callMobileApiChat(rawFetch, activeProfile, messages, { signal: turnAc.signal });
        if (turnAc.signal.aborted) {
          await restoreRegenerateIfNeeded();
          return jsonResponse({ error: '已取消' }, 499);
        }
        const parsed = parseAvatarReply(rawReply);
        const finalReplyText = parsed.replyText || (parsed.detailMarkdown ? '' : rawReply);

        let voiceWarning: string | undefined;
        if (parsed.replyText && !turnAc.signal.aborted) {
          try {
            const ttsRes = await speakOnMobile({
              model,
              text: parsed.replyText,
              speaker: charName,
              userText: historyUserText,
              cues: parsed.cues,
              voice: cfg.tts?.voice,
              rate: cfg.tts?.rate,
              pitch: cfg.tts?.pitch,
              scale: cfg.tts?.scale,
            });
            if (ttsRes.fallbackUsed) voiceWarning = ttsRes.fallbackUsed;
          } catch (voiceErr) {
            voiceWarning = (voiceErr as Error).message;
          }
        }

        if (turnAc.signal.aborted) {
          await restoreRegenerateIfNeeded();
          return jsonResponse({ error: '已取消' }, 499);
        }

        const { totalLines } = await mobileCoordinator.appendTurn(
          charId,
          charName,
          historyUserText,
          finalReplyText || rawReply,
        );
        deletedRegenerateEntry = null;

        memState.turnsInSession = (memState.turnsInSession || 0) + 1;
        memState.lastActiveAt = new Date().toISOString();
        await writeMobileMemoryState(charId, memState);

        const every = cfg.memory?.consolidateEveryTurns ?? 6;
        if (totalLines - memState.lastConsolidatedLine >= every) {
          void consolidateMemoryOnMobile(rawFetch, model, charId, charName);
        }

        return jsonResponse({
          ok: true,
          turnsInSession: memState.turnsInSession,
          speaker: charName,
          response: finalReplyText,
          detailMarkdown: parsed.detailMarkdown,
          cues: parsed.cues,
          voiceWarning,
        });
      } catch (err) {
        await restoreRegenerateIfNeeded();
        if ((err as Error)?.name === 'AbortError' || turnAc.signal.aborted) {
          return jsonResponse({ error: '已取消' }, 499);
        }
        return jsonResponse({ error: (err as Error).message || '发送失败' }, 500);
      } finally {
        init?.signal?.removeEventListener('abort', onExternalAbort);
        if (abortByModel.get(model) === turnAc) abortByModel.delete(model);
        busyByModel.set(model, false);
      }
    }
  }

  return null;
}
