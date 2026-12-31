// Multi-harness local chat bridge: connects the browser avatar stage to local CLIs
// (Antigravity / Claude Code / Codex / Gemini CLI / Custom CLI) or OpenAI-compatible HTTP APIs,
// with unified cue parsing -> voice delivery, three-tier long-term memory, and automatic session rotation.
import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createWriteStream, existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { randomInt, randomUUID } from 'node:crypto';
import { normalizeStudioPaths, type StudioPaths } from './paths';
import {
  appendHistoryTurn,
  createDesktopMemoryCoordinator,
  ensureMemoryFiles,
  getLatestMemoryMtimeMs,
  readHistoryRange,
  readMemoryFiles,
  readMemoryState,
  sanitizeHistoryText,
  writeMemoryFiles,
  writeMemoryState,
  type CharacterMemoryState,
  type HistoryEntry,
} from './memory-store';
import {
  generateStableId,
  type ManualMemoryOp,
  type SharedPublicCard,
  type WorldEventEntry,
} from '../memory';
import {
  buildCompanionStageProtocol,
  detectInstalledClis,
  getActiveApiProfile,
  invokeSayPy,
  listHarnessApiModels,
  mergeGlobalHarnessConfig,
  OPENAI_PRESETS,
  parseAvatarReply,
  readGlobalHarnessConfig,
  runApiChatCompletionStream,
  runHarnessTurn,
  sanitizeHarnessConfig,
  StreamingSentenceSplitter,
  testHarnessConnection,
  writeGlobalHarnessConfig,
  type ApiProfile,
  type ChatContentPart,
  type ChatMessage,
  type HarnessConfigPatch,
  type ParsedCue,
  type StreamedSentence,
} from './harness';
import {
  cleanupInboxBatch,
  deliverSegmentToInbox,
  synthesizeSpeechSegment,
  type SpeakToInboxOptions,
  type SynthesizedSpeechSegment,
} from './voice/say';

export interface CharacterConfig {
  id?: string;
  name?: string;
  model?: string;
  port?: number;
  urlQuery?: string;
  window?: { width?: number; height?: number };
  profileDir?: string;
  tts?: {
    voice?: string;
    rate?: string;
    pitch?: string;
    scale?: number;
  };
  antigravity?: {
    model?: string;
    skill?: string;
    initialPrompt?: string;
  };
  memory?: {
    consolidateEveryTurns?: number;
    autoRotateTurns?: number;
    autoRotateIdleHours?: number;
    idleConsolidateMinutes?: number;
    summaryModel?: string;
    maxWorldEvents?: number;
  };
}

export interface ChatAttachmentInput {
  id: string;
  name: string;
  mime: string;
  size: number;
  path?: string;
  dataUrl?: string;
}

export interface StageEventInput {
  ts: string;
  kind: 'chatter' | 'pomodoro' | 'headpat';
  text: string;
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB

interface RuntimeSession {
  busy: boolean;
  memoryUpdating: boolean;
  lastError: string | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  abortController: AbortController | null;
  activeBatchId: string | null;
}

export interface OrderedTtsPipelineOptions {
  dataRoot: string;
  batchId: string;
  characterId: string;
  model: string;
  speaker?: string;
  userText?: string;
  voice?: string;
  rate?: string;
  pitch?: string;
  scale?: number;
  signal?: AbortSignal;
  synthesizeFn?: (dataRoot: string, opts: SpeakToInboxOptions) => Promise<SynthesizedSpeechSegment>;
  deliverFn?: (segment: SynthesizedSpeechSegment, opts: { batchId: string; index: number }) => string;
}

/**
 * Synthesizes streamed sentences in parallel while delivering them to the Speech Inbox
 * strictly in sentence index order (0, 1, 2, ...). Single-sentence failures are captured
 * as warnings and never block subsequent sentences or the final `done` event.
 */
export class OrderedTtsPipeline {
  private deliveryChain: Promise<void> = Promise.resolve();
  private _enqueuedCount = 0;
  private _deliveredCount = 0;
  private readonly _warnings: string[] = [];
  private readonly synthesizeFn: (dataRoot: string, opts: SpeakToInboxOptions) => Promise<SynthesizedSpeechSegment>;
  private readonly deliverFn: (segment: SynthesizedSpeechSegment, opts: { batchId: string; index: number }) => string;

  constructor(private readonly opts: OrderedTtsPipelineOptions) {
    this.synthesizeFn = opts.synthesizeFn ?? synthesizeSpeechSegment;
    this.deliverFn = opts.deliverFn ?? deliverSegmentToInbox;
  }

  get enqueuedCount(): number {
    return this._enqueuedCount;
  }

  get deliveredCount(): number {
    return this._deliveredCount;
  }

  enqueue(sentence: StreamedSentence, fallbackCues?: ParsedCue[]): void {
    if (this.opts.signal?.aborted) return;
    const text = sentence.displayText.trim();
    if (!text) return;
    const index = sentence.index;
    this._enqueuedCount++;

    const cues = sentence.cue ? [sentence.cue] : (fallbackCues && fallbackCues.length > 0 ? fallbackCues : undefined);

    // Launch synthesis immediately in parallel
    const synthPromise: Promise<{ ok: true; segment: SynthesizedSpeechSegment } | { ok: false; error: Error }> =
      this.synthesizeFn(this.opts.dataRoot, {
        text,
        display: text,
        characterId: this.opts.characterId,
        model: this.opts.model,
        speaker: this.opts.speaker,
        userText: index === 0 ? this.opts.userText : undefined,
        cues,
        voice: this.opts.voice,
        rate: this.opts.rate,
        pitch: this.opts.pitch,
        scale: this.opts.scale,
        signal: this.opts.signal,
        batchId: this.opts.batchId,
        index,
      })
        .then(segment => ({ ok: true as const, segment }))
        .catch(err => ({ ok: false as const, error: err instanceof Error ? err : new Error(String(err)) }));

    // Serialize inbox delivery strictly in enqueue/index order
    this.deliveryChain = this.deliveryChain.then(async () => {
      const res = await synthPromise;
      if (this.opts.signal?.aborted) return;
      if (!res.ok) {
        if (res.error.name === 'AbortError') return;
        this._warnings.push(`第 ${index + 1} 句语音合成失败: ${res.error.message}`);
        console.warn(`[voice] segment #${index} failed for ${this.opts.model}:`, res.error.message);
        return;
      }
      try {
        this.deliverFn(res.segment, { batchId: this.opts.batchId, index });
        this._deliveredCount++;
      } catch (deliverErr) {
        const msg = deliverErr instanceof Error ? deliverErr.message : String(deliverErr);
        this._warnings.push(`第 ${index + 1} 句投递失败: ${msg}`);
        console.warn(`[voice] segment #${index} delivery failed for ${this.opts.model}:`, msg);
      }
    });
  }

  async waitAll(): Promise<{ enqueuedCount: number; deliveredCount: number; warnings: string[] }> {
    await this.deliveryChain;
    return {
      enqueuedCount: this._enqueuedCount,
      deliveredCount: this._deliveredCount,
      warnings: [...this._warnings],
    };
  }
}

export function sanitizeUploadFileName(rawName: string): string {
  let name = rawName.trim();
  try {
    name = decodeURIComponent(name);
  } catch {
    // keep raw if not valid URI component
  }
  // Strip any directory segments (both POSIX and Windows separators)
  name = basename(name.replace(/\\/g, '/'));
  // Remove traversal sequences & illegal filename chars
  name = name
    .replace(/\.\.+/g, '.')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^[._]+/, '')
    .replace(/[._]+$/, '');

  if (!name) return 'upload.bin';
  if (name.length > 120) {
    const ext = extname(name).slice(0, 16);
    const stem = name.slice(0, Math.max(1, 120 - ext.length));
    name = `${stem}${ext}`;
  }
  return name;
}

function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildCliAttachmentBlock(attachments: ChatAttachmentInput[]): string {
  if (attachments.length === 0) return '';
  const lines = attachments.map(att => {
    const meta = `${att.mime || 'application/octet-stream'}, ${formatByteSize(att.size)}`;
    return att.path
      ? `- ${att.name} (${meta}) -> ${att.path}`
      : `- ${att.name} (${meta})`;
  });
  return `【用户附加文件】\n${lines.join('\n')}`;
}

const TEXT_LIKE_EXTS = new Set([
  '.txt', '.md', '.markdown', '.json', '.yaml', '.yml', '.toml', '.ini', '.csv', '.tsv', '.xml',
  '.js', '.ts', '.tsx', '.jsx', '.mjs', '.cjs', '.py', '.rb', '.go', '.rs', '.java', '.kt', '.c',
  '.cpp', '.h', '.hpp', '.cs', '.css', '.scss', '.html', '.htm', '.sql', '.sh', '.ps1', '.bat', '.log',
]);

function isTextLikeAttachment(att: ChatAttachmentInput): boolean {
  if (/^text\//i.test(att.mime)) return true;
  if (/json|xml|javascript|typescript|yaml|x-sh|csv/i.test(att.mime)) return true;
  const ext = extname(att.name || '').toLowerCase();
  return TEXT_LIKE_EXTS.has(ext);
}

export function buildApiUserContent(
  textPrompt: string,
  attachments: ChatAttachmentInput[],
): string | ChatContentPart[] {
  if (attachments.length === 0) return textPrompt;

  const parts: ChatContentPart[] = [];
  if (textPrompt.trim()) {
    parts.push({ type: 'text', text: textPrompt });
  }

  for (const att of attachments) {
    const mime = (att.mime || '').toLowerCase();
    if (mime.startsWith('image/')) {
      if (typeof att.dataUrl === 'string' && att.dataUrl.trim()) {
        parts.push({ type: 'image_url', url: att.dataUrl.trim(), mimeType: att.mime });
        continue;
      }
      if (att.path && existsSync(att.path)) {
        try {
          const buf = readFileSync(att.path);
          parts.push({ type: 'image', mimeType: att.mime || 'image/png', data: buf.toString('base64') });
          continue;
        } catch {
          // fall through to text metadata note
        }
      }
    }

    if (isTextLikeAttachment(att) && att.path && existsSync(att.path)) {
      try {
        const st = statSync(att.path);
        if (st.size <= 64 * 1024) {
          const fileText = readFileSync(att.path, 'utf8');
          parts.push({
            type: 'text',
            text: `【附加文件内容：${att.name}】\n${fileText}`,
          });
          continue;
        }
      } catch {
        // fall through to metadata note
      }
    }

    parts.push({
      type: 'text',
      text: `【用户附加文件】${att.name} (${att.mime || 'application/octet-stream'}, ${formatByteSize(att.size)})`,
    });
  }

  if (parts.length === 0) return textPrompt;
  if (parts.length === 1 && parts[0].type === 'text') return parts[0].text;
  return parts;
}

function normalizeAttachments(raw: unknown): ChatAttachmentInput[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatAttachmentInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!name) continue;
    out.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : randomUUID(),
      name,
      mime: typeof obj.mime === 'string' ? obj.mime.trim() : 'application/octet-stream',
      size: typeof obj.size === 'number' && Number.isFinite(obj.size) && obj.size >= 0 ? obj.size : 0,
      ...(typeof obj.path === 'string' && obj.path.trim() ? { path: obj.path.trim() } : {}),
      ...(typeof obj.dataUrl === 'string' && obj.dataUrl.trim() ? { dataUrl: obj.dataUrl.trim() } : {}),
    });
  }
  return out;
}

const STAGE_EVENT_MAX_AGE_MS = 10 * 60_000;
const STAGE_EVENT_MAX_COUNT = 3;
const CLI_INCREMENTAL_GAP_MS = 30 * 60_000;

export function normalizeStageEvents(raw: unknown, nowMs = Date.now()): StageEventInput[] {
  if (!Array.isArray(raw)) return [];
  const out: StageEventInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const kind = obj.kind;
    if (kind !== 'chatter' && kind !== 'pomodoro' && kind !== 'headpat') continue;
    const text = typeof obj.text === 'string' ? obj.text.replace(/\r?\n/g, ' ').trim().slice(0, 200) : '';
    const ts = typeof obj.ts === 'string' ? obj.ts.trim() : '';
    if (!text || !ts) continue;
    const parsedMs = Date.parse(ts);
    if (Number.isNaN(parsedMs)) continue;
    if (nowMs - parsedMs > STAGE_EVENT_MAX_AGE_MS) continue;
    if (parsedMs > nowMs + 60_000) continue;
    out.push({ ts, kind, text });
  }
  return out.slice(-STAGE_EVENT_MAX_COUNT);
}

export function buildStageEventsBlock(events: StageEventInput[]): string {
  if (events.length === 0) return '';
  const labels: Record<StageEventInput['kind'], string> = {
    chatter: '碎碎念',
    pomodoro: '番茄钟',
    headpat: '摸头互动',
  };
  const lines = events.map(e => `- [${labels[e.kind]}] ${e.text}`);
  return `【你刚才主动说过/发生的舞台互动，请自然承接】\n${lines.join('\n')}`;
}

export function shouldInjectCliIncrementalHeader(
  state: CharacterMemoryState,
  latestMemoryMtimeMs: number,
  now = new Date(),
): boolean {
  if (!state.conversationId) return false;
  if (state.lastActiveAt) {
    const prevMs = Date.parse(state.lastActiveAt);
    if (!Number.isNaN(prevMs) && now.getTime() - prevMs >= CLI_INCREMENTAL_GAP_MS) {
      return true;
    }
  }
  if (latestMemoryMtimeMs > 0 && latestMemoryMtimeMs > (state.lastMemoryMtimeMs ?? 0)) {
    return true;
  }
  return false;
}

export function buildAutoRotateHandoffBlock(entries: HistoryEntry[], charName: string): string {
  if (entries.length === 0) return '';
  const lines = entries
    .slice(-4)
    .map(e => `用户: ${e.user}\n${charName}: ${e.assistant}`)
    .join('\n---\n');
  return `【刚才的对话衔接（会话轮换前的最近对话，请自然延续话题与语气回应上面的最新消息）】\n${lines}`;
}

function parseMultipartSingleFile(
  body: Buffer,
  boundary: string,
): { fileName: string; mime: string; content: Buffer } | null {
  const delim = Buffer.from(`--${boundary}`);
  let pos = body.indexOf(delim);
  while (pos >= 0) {
    const partStart = pos + delim.length;
    if (body[partStart] === 0x2d && body[partStart + 1] === 0x2d) break; // closing --
    const headerStart = body[partStart] === 0x0d && body[partStart + 1] === 0x0a ? partStart + 2 : partStart + 1;
    const headerEnd = body.indexOf(Buffer.from('\r\n\r\n'), headerStart);
    if (headerEnd < 0) break;
    const headerText = body.subarray(headerStart, headerEnd).toString('utf8');
    const dataStart = headerEnd + 4;
    const nextPos = body.indexOf(delim, dataStart);
    if (nextPos < 0) break;
    let dataEnd = nextPos;
    if (dataEnd >= 2 && body[dataEnd - 2] === 0x0d && body[dataEnd - 1] === 0x0a) {
      dataEnd -= 2;
    }
    const fnMatch = /filename="([^"]*)"/i.exec(headerText);
    if (fnMatch) {
      const ctMatch = /content-type:\s*([^\r\n;]+)/i.exec(headerText);
      return {
        fileName: fnMatch[1] || 'upload.bin',
        mime: ctMatch ? ctMatch[1].trim() : 'application/octet-stream',
        content: body.subarray(dataStart, dataEnd),
      };
    }
    pos = nextPos;
  }
  return null;
}

async function receiveUploadedFile(
  req: IncomingMessage,
  uploadsModelDir: string,
): Promise<{ id: string; name: string; mime: string; size: number; path: string }> {
  const urlObj = new URL(req.url ?? '/', 'http://127.0.0.1');
  const contentTypeHeader = String(req.headers['content-type'] ?? '');
  const multipartMatch = /^multipart\/form-data;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentTypeHeader);

  mkdirSync(uploadsModelDir, { recursive: true });
  const ts = Date.now();
  const id = `att-${ts}-${randomUUID().slice(0, 8)}`;

  if (multipartMatch) {
    const boundary = multipartMatch[1] || multipartMatch[2];
    const chunks: Buffer[] = [];
    let total = 0;
    // Allow small overhead for multipart headers on top of MAX_UPLOAD_BYTES
    const hardLimit = MAX_UPLOAD_BYTES + 256 * 1024;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > hardLimit) {
        throw Object.assign(new Error('文件大小超过 20MB 上限'), { statusCode: 413 });
      }
      chunks.push(buf);
    }
    const parsed = parseMultipartSingleFile(Buffer.concat(chunks), boundary);
    if (!parsed) {
      throw Object.assign(new Error('未在表单中检测到上传文件'), { statusCode: 400 });
    }
    if (parsed.content.length > MAX_UPLOAD_BYTES) {
      throw Object.assign(new Error('文件大小超过 20MB 上限'), { statusCode: 413 });
    }
    const safeName = sanitizeUploadFileName(parsed.fileName);
    const targetPath = resolve(join(uploadsModelDir, `${ts}-${safeName}`));
    writeFileSync(targetPath, parsed.content);
    return {
      id,
      name: safeName,
      mime: parsed.mime || 'application/octet-stream',
      size: parsed.content.length,
      path: targetPath,
    };
  }

  // Raw binary stream upload (streaming directly to disk without buffering whole file in memory)
  const rawName =
    urlObj.searchParams.get('name') ||
    (typeof req.headers['x-file-name'] === 'string' ? req.headers['x-file-name'] : '') ||
    'upload.bin';
  const rawMime =
    urlObj.searchParams.get('mime') ||
    (typeof req.headers['x-file-mime'] === 'string' ? req.headers['x-file-mime'] : '') ||
    contentTypeHeader.split(';')[0].trim() ||
    'application/octet-stream';

  const safeName = sanitizeUploadFileName(rawName);
  const targetPath = resolve(join(uploadsModelDir, `${ts}-${safeName}`));
  const ws = createWriteStream(targetPath);
  let size = 0;

  try {
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > MAX_UPLOAD_BYTES) {
        throw Object.assign(new Error('文件大小超过 20MB 上限'), { statusCode: 413 });
      }
      if (!ws.write(buf)) {
        await new Promise<void>((resolveDrain, rejectDrain) => {
          ws.once('drain', resolveDrain);
          ws.once('error', rejectDrain);
        });
      }
    }
    await new Promise<void>((resolveEnd, rejectEnd) => {
      ws.end(() => resolveEnd());
      ws.once('error', rejectEnd);
    });
  } catch (err) {
    ws.destroy();
    try {
      if (existsSync(targetPath)) unlinkSync(targetPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }

  if (size === 0) {
    try {
      if (existsSync(targetPath)) unlinkSync(targetPath);
    } catch {
      // ignore cleanup error
    }
    throw Object.assign(new Error('上传文件内容为空'), { statusCode: 400 });
  }

  return {
    id,
    name: safeName,
    mime: rawMime,
    size,
    path: targetPath,
  };
}

export function readCharacterConfig(repoRoot: string, model: string): CharacterConfig {
  const cfgPath = join(repoRoot, 'characters', `${model}.json`);
  if (!existsSync(cfgPath)) return {};
  try {
    return JSON.parse(readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, '')) as CharacterConfig;
  } catch {
    return {};
  }
}

export function readCharacterPersona(repoRoot: string, charId: string, charName: string): string {
  const personaPath = join(repoRoot, 'characters', `${charId}.persona.md`);
  if (existsSync(personaPath)) {
    const raw = readFileSync(personaPath, 'utf8').replace(/^\uFEFF/, '').trim();
    if (raw) return raw;
  }
  return [
    `# ${charName}`,
    '',
    `- 你正在桌面舞台上化身「${charName}」与用户自然对话。`,
    '- 回复保持简短鲜活（1～3 句口语），绝不说 AI 客服套话，不列清单。',
    '- 括号内写简短动作与神态描写，括号外写纯净口语对话。',
  ].join('\n');
}

function updateCharacterModelConfig(
  repoRoot: string,
  model: string,
  patch: { chatModel?: string; summaryModel?: string },
): CharacterConfig {
  const cfgPath = join(repoRoot, 'characters', `${model}.json`);
  const cfg = readCharacterConfig(repoRoot, model);
  if (!cfg.id) cfg.id = model;
  if (!cfg.model) cfg.model = model;
  if (patch.chatModel !== undefined) {
    cfg.antigravity = { ...(cfg.antigravity ?? {}) };
    if (patch.chatModel.trim()) cfg.antigravity.model = patch.chatModel.trim();
    else delete cfg.antigravity.model;
  }
  if (patch.summaryModel !== undefined) {
    cfg.memory = { ...(cfg.memory ?? {}) };
    if (patch.summaryModel.trim()) cfg.memory.summaryModel = patch.summaryModel.trim();
    else delete cfg.memory.summaryModel;
  }
  mkdirSync(dirname(cfgPath), { recursive: true });
  writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  return cfg;
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 200_000) throw new Error('请求内容过长');
  }
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

export function createChatBridgeMiddleware(
  rootOrPaths: string | StudioPaths,
): { middleware: (req: IncomingMessage, res: ServerResponse, next: () => void) => void; dispose: () => void } {
  const paths = normalizeStudioPaths(rootOrPaths);
  const repoRoot = paths.dataRoot;
  const modelsDir = join(repoRoot, 'models');
  const runtime = new Map<string, RuntimeSession>();
  const coordinator = createDesktopMemoryCoordinator(repoRoot);

  const dispose = () => {
    for (const rt of runtime.values()) {
      if (rt.idleTimer) {
        clearTimeout(rt.idleTimer);
        rt.idleTimer = null;
      }
      if (rt.abortController) {
        rt.abortController.abort();
        rt.abortController = null;
      }
      rt.activeBatchId = null;
    }
    runtime.clear();
  };

  const getRuntime = (model: string): RuntimeSession => {
    let rt = runtime.get(model);
    if (!rt) {
      rt = {
        busy: false,
        memoryUpdating: false,
        lastError: null,
        idleTimer: null,
        abortController: null,
        activeBatchId: null,
      };
      runtime.set(model, rt);
    }
    return rt;
  };

  const makeDistillRunner = (cfg: CharacterConfig) => {
    const globalCfg = readGlobalHarnessConfig(repoRoot);
    const activeApi = getActiveApiProfile(globalCfg);
    const summaryModel =
      (globalCfg.kind === 'openai-compatible'
        ? activeApi.summaryModel || activeApi.model
        : cfg.memory?.summaryModel || globalCfg.summaryModel || globalCfg.cliModel) || undefined;
    const runner = async (prompt: string, modelOverride?: string) => {
      const res = await runHarnessTurn({
        repoRoot,
        config: globalCfg,
        userPrompt: prompt,
        modelOverride: modelOverride || summaryModel,
        temperature: 0.2,
        timeoutMs: 90_000,
      });
      return res.text;
    };
    return { runner, summaryModel };
  };

  const triggerConsolidation = (
    model: string,
    cfg: CharacterConfig,
    rt: RuntimeSession,
    opts: { mode?: 'incremental' | 'backfill_all' } = {},
  ): Promise<boolean> => {
    if (rt.memoryUpdating) return Promise.resolve(false);
    const charId = cfg.id || model;
    const charName = cfg.name || model;
    const { runner, summaryModel } = makeDistillRunner(cfg);

    rt.memoryUpdating = true;
    return coordinator
      .consolidate(charId, charName, runner, {
        mode: opts.mode ?? 'incremental',
        chunkSize: cfg.memory?.consolidateEveryTurns ?? 6,
        summaryModel,
        maxWorldEvents: cfg.memory?.maxWorldEvents ?? 20,
      })
      .then(res => res.updated)
      .catch(err => {
        console.warn(`[memory] ${charId} consolidation skipped:`, (err as Error).message);
        return false;
      })
      .finally(() => {
        rt.memoryUpdating = false;
      });
  };

  const scheduleIdleConsolidation = (model: string, cfg: CharacterConfig, rt: RuntimeSession) => {
    if (rt.idleTimer) clearTimeout(rt.idleTimer);
    const mins = cfg.memory?.idleConsolidateMinutes ?? 3;
    if (mins <= 0) return;
    rt.idleTimer = setTimeout(() => {
      rt.idleTimer = null;
      if (!rt.busy) void triggerConsolidation(model, cfg, rt);
    }, mins * 60_000);
  };

  const shouldAutoRotate = (state: CharacterMemoryState, cfg: CharacterConfig, now: Date): boolean => {
    if (!state.conversationId) return false;
    const maxTurns = cfg.memory?.autoRotateTurns ?? 24;
    if (state.turnsInSession >= maxTurns) return true;
    const idleHours = cfg.memory?.autoRotateIdleHours ?? 6;
    if (state.lastActiveAt && idleHours > 0) {
      const prev = new Date(state.lastActiveAt);
      if (!Number.isNaN(prev.getTime()) && (now.getTime() - prev.getTime()) >= idleHours * 3_600_000) {
        return true;
      }
    }
    return false;
  };

  const middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const pathname = (req.url ?? '').split('?')[0];

        const json = (code: number, payload: unknown) => {
          res.statusCode = code;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(payload));
        };

        // Global Harness management endpoints: /__chat/harness/(status|config|test|models)
        const hm = /^\/__chat\/harness\/(status|config|test|models)$/.exec(pathname);
        if (hm) {
          const [, action] = hm;
          if (req.method === 'GET' && action === 'status') {
            const cfg = readGlobalHarnessConfig(repoRoot);
            return json(200, {
              config: sanitizeHarnessConfig(cfg),
              detectedClis: detectInstalledClis(),
              openaiPresets: OPENAI_PRESETS,
            });
          }

          if (req.method !== 'POST' || !req.headers['x-las-chat']) {
            return json(405, { error: '仅限前端页面调用' });
          }

          if (action === 'config') {
            void (async () => {
              const body = (await readJsonBody(req)) as HarnessConfigPatch;
              const updated = writeGlobalHarnessConfig(repoRoot, body);
              json(200, { ok: true, config: sanitizeHarnessConfig(updated) });
            })().catch(err => {
              if (!res.headersSent) json(400, { error: (err as Error).message });
            });
            return;
          }

          if (action === 'test') {
            void (async () => {
              const body = (await readJsonBody(req)) as HarnessConfigPatch;
              const current = readGlobalHarnessConfig(repoRoot);
              const candidate = Object.keys(body).length > 0
                ? mergeGlobalHarnessConfig(current, body)
                : current;
              const result = await testHarnessConnection(repoRoot, candidate);
              json(200, result);
            })().catch(err => {
              if (!res.headersSent) json(500, { ok: false, error: (err as Error).message });
            });
            return;
          }

          if (action === 'models') {
            void (async () => {
              const body = (await readJsonBody(req)) as Partial<ApiProfile>;
              const result = await listHarnessApiModels(repoRoot, body);
              json(200, { ok: true, ...result });
            })().catch(err => {
              if (!res.headersSent) json(400, { ok: false, error: (err as Error).message });
            });
            return;
          }
        }

        // Per-character chat endpoints: /__chat/:model/(status|send|abort|reset|consolidate|config|history|memory|upload)
        const m = /^\/__chat\/([\w-]+)\/(status|send|abort|reset|consolidate|config|history|memory|upload)(?:\/(\d+))?$/.exec(pathname);
        if (!m) return next();

        const [, model, action, subId] = m;
        if (!existsSync(join(modelsDir, model, 'spec', 'parts.json'))) {
          return json(404, { error: '模型不存在' });
        }

        const cfg = readCharacterConfig(repoRoot, model);
        const charId = cfg.id || model;
        const charName = cfg.name || model;
        ensureMemoryFiles(repoRoot, charId, charName);
        const rt = getRuntime(model);
        const memState = readMemoryState(repoRoot, charId);
        const globalCfg = readGlobalHarnessConfig(repoRoot);

        if (req.method === 'GET' && action === 'history') {
          const urlObj = new URL(req.url ?? '/', 'http://127.0.0.1');
          const limit = Math.min(500, Math.max(10, Number(urlObj.searchParams.get('limit') || 200)));
          void (async () => {
            const snap = await coordinator.loadSnapshot(charId, charName);
            const start = Math.max(0, snap.history.length - limit);
            const indexed = snap.history.slice(start).map((entry, offset) => ({ ...entry, index: start + offset }));
            json(200, {
              characterId: charId,
              characterName: charName,
              total: snap.history.length,
              entries: indexed,
              unconsolidatedTurns: snap.unconsolidatedTurns,
              dirtyLeaves: snap.dirtyLeaves,
              book: snap.book,
              derived: snap.derived,
              forestView: snap.forestView,
              shared: snap.shared,
              memory: readMemoryFiles(repoRoot, charId, charName),
            });
          })().catch(err => {
            if (!res.headersSent) json(500, { error: (err as Error).message });
          });
          return;
        }

        if ((req.method === 'PATCH' || req.method === 'POST') && action === 'history' && subId !== undefined) {
          if (!req.headers['x-las-chat']) return json(405, { error: '仅限前端页面调用' });
          const idx = Number(subId);
          void (async () => {
            const body = await readJsonBody(req);
            const omit = body.omit === true;
            const resToggle = await coordinator.toggleTurnOmit(charId, charName, idx, omit);
            if (!resToggle.ok || !resToggle.snapshot) {
              return json(404, { error: '记录不存在' });
            }
            const snap = resToggle.snapshot;
            json(200, {
              ok: true,
              index: idx,
              omit,
              unconsolidatedTurns: snap.unconsolidatedTurns,
              dirtyLeaves: snap.dirtyLeaves,
              book: snap.book,
              derived: snap.derived,
              forestView: snap.forestView,
              shared: snap.shared,
            });
          })().catch(err => {
            if (!res.headersSent) json(400, { error: (err as Error).message });
          });
          return;
        }

        if (req.method === 'DELETE' && action === 'history') {
          if (!req.headers['x-las-chat']) return json(405, { error: '仅限前端页面调用' });
          if (subId !== undefined) {
            const idx = Number(subId);
            void (async () => {
              const resDel = await coordinator.deleteTurn(charId, charName, idx);
              if (!resDel.deleted) return json(404, { error: '记录不存在' });
              json(200, {
                ok: true,
                total: resDel.totalLines,
                unconsolidatedTurns: resDel.snapshot?.unconsolidatedTurns ?? 0,
                dirtyLeaves: resDel.snapshot?.dirtyLeaves ?? 0,
                book: resDel.snapshot?.book,
                derived: resDel.snapshot?.derived,
                forestView: resDel.snapshot?.forestView,
              });
            })().catch(err => {
              if (!res.headersSent) json(500, { error: (err as Error).message });
            });
            return;
          }
          const urlObj = new URL(req.url ?? '/', 'http://127.0.0.1');
          const resetBookParam = urlObj.searchParams.get('resetBook') === '1' || urlObj.searchParams.get('resetBook') === 'true';
          void (async () => {
            const body = await readJsonBody(req).catch((): Record<string, unknown> => ({}));
            const resetBook = resetBookParam || body.resetBook === true;
            const snap = await coordinator.clearHistory(charId, charName, { resetBook });
            json(200, {
              ok: true,
              book: snap.book,
              derived: snap.derived,
              forestView: snap.forestView,
            });
          })().catch(err => {
            if (!res.headersSent) json(500, { error: (err as Error).message });
          });
          return;
        }

        if (req.method === 'GET' && action === 'memory') {
          void (async () => {
            const snap = await coordinator.loadSnapshot(charId, charName);
            json(200, {
              characterId: charId,
              characterName: charName,
              unconsolidatedTurns: snap.unconsolidatedTurns,
              dirtyLeaves: snap.dirtyLeaves,
              book: snap.book,
              derived: snap.derived,
              forestView: snap.forestView,
              shared: snap.shared,
              memory: readMemoryFiles(repoRoot, charId, charName),
            });
          })().catch(err => {
            if (!res.headersSent) json(500, { error: (err as Error).message });
          });
          return;
        }

        if (req.method === 'GET' && action === 'status') {
          const detectedClis = detectInstalledClis();
          const activeCli = detectedClis.find(c => c.kind === globalCfg.kind);
          return json(200, {
            busy: rt.busy,
            memoryUpdating: rt.memoryUpdating,
            conversationId: memState.conversationId,
            turnsInSession: memState.turnsInSession,
            lastActiveAt: memState.lastActiveAt,
            lastError: rt.lastError,
            harnessKind: globalCfg.kind,
            chatModel: cfg.antigravity?.model || globalCfg.cliModel || globalCfg.openai.model || '',
            summaryModel: cfg.memory?.summaryModel || globalCfg.summaryModel || '',
            availableModels: activeCli?.defaultModels ?? [],
            hasPersona: existsSync(join(repoRoot, 'characters', `${charId}.persona.md`)),
          });
        }

        if (req.method !== 'POST' || !req.headers['x-las-chat']) {
          return json(405, { error: '仅限前端页面调用' });
        }

        if (action === 'upload') {
          void (async () => {
            const uploadsModelDir = join(repoRoot, 'uploads', model);
            const saved = await receiveUploadedFile(req, uploadsModelDir);
            json(200, saved);
          })().catch(err => {
            const status = typeof (err as { statusCode?: number }).statusCode === 'number'
              ? (err as { statusCode: number }).statusCode
              : 400;
            if (!res.headersSent) json(status, { error: (err as Error).message || '上传失败' });
          });
          return;
        }

        if (action === 'memory') {
          void (async () => {
            const body = await readJsonBody(req);
            const memAction = typeof body.action === 'string' ? body.action : '';

            if (memAction === 'manualOp') {
              const rawOp = (body.op && typeof body.op === 'object' ? body.op : null) as Record<string, unknown> | null;
              if (!rawOp || typeof rawOp.op !== 'string') {
                return json(400, { error: 'Missing manualOp payload' });
              }
              const fullOp = {
                ...rawOp,
                id: typeof rawOp.id === 'string' && rawOp.id ? rawOp.id : generateStableId('op'),
                ts: typeof rawOp.ts === 'string' && rawOp.ts ? rawOp.ts : new Date().toISOString(),
              } as ManualMemoryOp;
              const snap = await coordinator.applyManualOp(charId, charName, fullOp);
              return json(200, {
                ok: true,
                book: snap.book,
                derived: snap.derived,
                forestView: snap.forestView,
                shared: snap.shared,
                memory: readMemoryFiles(repoRoot, charId, charName),
              });
            }

            if (memAction === 'editNode') {
              const nodeId = typeof body.nodeId === 'string' ? body.nodeId.trim() : '';
              const text = typeof body.text === 'string' ? body.text : '';
              const resEdit = await coordinator.editSummaryNode(charId, charName, nodeId, text);
              if (!resEdit.ok || !resEdit.snapshot) {
                return json(404, { error: '未找到指定摘要节点或内容为空' });
              }
              return json(200, {
                ok: true,
                book: resEdit.snapshot.book,
                derived: resEdit.snapshot.derived,
                forestView: resEdit.snapshot.forestView,
                memory: readMemoryFiles(repoRoot, charId, charName),
              });
            }

            if (memAction === 'deleteNode') {
              const nodeId = typeof body.nodeId === 'string' ? body.nodeId.trim() : '';
              const resDel = await coordinator.deleteSummaryNode(charId, charName, nodeId);
              if (!resDel.ok || !resDel.snapshot) {
                return json(404, { error: '未找到指定摘要节点' });
              }
              return json(200, {
                ok: true,
                book: resDel.snapshot.book,
                derived: resDel.snapshot.derived,
                forestView: resDel.snapshot.forestView,
                memory: readMemoryFiles(repoRoot, charId, charName),
              });
            }

            if (memAction === 'mergeNodes') {
              const nodeIds = Array.isArray(body.nodeIds)
                ? body.nodeIds.filter((x): x is string => typeof x === 'string')
                : [];
              const { runner, summaryModel } = makeDistillRunner(cfg);
              const resMerge = await coordinator.manualMergeNodes(charId, charName, nodeIds, runner, summaryModel);
              if (!resMerge.ok || !resMerge.snapshot) {
                return json(400, { error: resMerge.error || '合并节点失败' });
              }
              return json(200, {
                ok: true,
                summaryNode: resMerge.summaryNode,
                book: resMerge.snapshot.book,
                derived: resMerge.snapshot.derived,
                forestView: resMerge.snapshot.forestView,
                memory: readMemoryFiles(repoRoot, charId, charName),
              });
            }

            if (memAction === 'updateShared') {
              const shared = await coordinator.updateShared({
                ...(body.publicCard && typeof body.publicCard === 'object'
                  ? { publicCard: body.publicCard as Partial<SharedPublicCard> }
                  : {}),
                ...(Array.isArray(body.worldEvents)
                  ? { worldEvents: body.worldEvents as WorldEventEntry[] }
                  : {}),
              });
              return json(200, { ok: true, shared });
            }

            if (memAction === 'rebuild') {
              const { runner, summaryModel } = makeDistillRunner(cfg);
              const resRebuild = await coordinator.rebuildFromHistory(charId, charName, runner, {
                chunkSize: cfg.memory?.consolidateEveryTurns ?? 6,
                summaryModel,
                maxWorldEvents: cfg.memory?.maxWorldEvents ?? 20,
              });
              const snap = await coordinator.loadSnapshot(charId, charName);
              return json(200, {
                ok: true,
                result: resRebuild,
                book: snap.book,
                derived: snap.derived,
                forestView: snap.forestView,
                shared: snap.shared,
                memory: readMemoryFiles(repoRoot, charId, charName),
              });
            }

            // Legacy fallback: { charMemory, userProfile, worldEvents }
            const patch: { charMemory?: string; userProfile?: string; worldEvents?: string } = {};
            if (typeof body.charMemory === 'string') patch.charMemory = body.charMemory;
            if (typeof body.userProfile === 'string') patch.userProfile = body.userProfile;
            if (typeof body.worldEvents === 'string') patch.worldEvents = body.worldEvents;
            if (Object.keys(patch).length === 0) {
              json(400, { error: 'No memory fields provided' });
              return;
            }
            const memory = writeMemoryFiles(repoRoot, charId, charName, patch);
            json(200, { ok: true, memory });
          })().catch(err => {
            if (!res.headersSent) json(400, { error: (err as Error).message });
          });
          return;
        }

        if (action === 'config') {
          void (async () => {
            const body = await readJsonBody(req);
            const patch: { chatModel?: string; summaryModel?: string } = {};
            if (typeof body.chatModel === 'string') patch.chatModel = body.chatModel;
            if (typeof body.summaryModel === 'string') patch.summaryModel = body.summaryModel;
            const updatedCfg = updateCharacterModelConfig(repoRoot, model, patch);
            json(200, {
              ok: true,
              chatModel: updatedCfg.antigravity?.model ?? '',
              summaryModel: updatedCfg.memory?.summaryModel ?? '',
            });
          })().catch(err => {
            if (!res.headersSent) json(400, { error: (err as Error).message });
          });
          return;
        }

        if (action === 'consolidate') {
          void (async () => {
            const body = await readJsonBody(req).catch((): Record<string, unknown> => ({}));
            const mode = body.mode === 'backfill_all' ? 'backfill_all' : 'incremental';
            if (body.sync === true) {
              const ok = await triggerConsolidation(model, cfg, rt, { mode });
              const snap = await coordinator.loadSnapshot(charId, charName);
              return json(200, {
                ok,
                memoryUpdating: rt.memoryUpdating,
                unconsolidatedTurns: snap.unconsolidatedTurns,
                dirtyLeaves: snap.dirtyLeaves,
                book: snap.book,
                derived: snap.derived,
                forestView: snap.forestView,
              });
            }
            void triggerConsolidation(model, cfg, rt, { mode });
            json(200, { ok: true, mode, memoryUpdating: rt.memoryUpdating });
          })().catch(err => {
            if (!res.headersSent) json(400, { error: (err as Error).message });
          });
          return;
        }

        if (action === 'abort') {
          let aborted = false;
          if (rt.abortController) {
            rt.abortController.abort();
            aborted = true;
          }
          const cleanedFiles = rt.activeBatchId
            ? cleanupInboxBatch(repoRoot, model, rt.activeBatchId)
            : 0;
          return json(200, { ok: true, aborted, cleanedFiles });
        }

        if (action === 'reset') {
          if (rt.busy) return json(409, { error: '角色正在回应中，请稍候再重置' });
          if (rt.idleTimer) { clearTimeout(rt.idleTimer); rt.idleTimer = null; }
          void triggerConsolidation(model, cfg, rt);
          memState.conversationId = null;
          memState.turnsInSession = 0;
          writeMemoryState(repoRoot, charId, memState);
          rt.lastError = null;
          return json(200, { ok: true });
        }

        // action === 'send'
        void (async () => {
          if (rt.busy) return json(409, { error: '正在回应上一句话，请稍等片刻' });
          const body = await readJsonBody(req);
          let rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
          const attachments = normalizeAttachments(body.attachments);
          const stageEvents = normalizeStageEvents(body.stageEvents);
          const regenerate = body.regenerate === true;

          let deletedRegenerateEntry: HistoryEntry | null = null;
          if (regenerate) {
            const { entries } = readHistoryRange(repoRoot, charId, 0);
            if (entries.length === 0) {
              return json(400, { error: '没有可重新生成的历史对话' });
            }
            const lastEntry = entries[entries.length - 1];
            const delRes = await coordinator.deleteTurn(charId, charName, entries.length - 1);
            if (!delRes.deleted) {
              return json(400, { error: '删除上一条历史记录失败' });
            }
            deletedRegenerateEntry = lastEntry;
            if (!rawMessage) {
              rawMessage = lastEntry.user;
            }
          }

          if (!rawMessage && attachments.length === 0) {
            return json(400, { error: '消息不能为空' });
          }

          const message = rawMessage || '请查看我发送的附件。';
          const historyUserText = rawMessage
            ? (attachments.length > 0 ? `${rawMessage} [附件: ${attachments.map(a => a.name).join(', ')}]` : rawMessage)
            : `[附件: ${attachments.map(a => a.name).join(', ')}]`;

          const stageEventsBlock = buildStageEventsBlock(stageEvents);
          const cliAttachmentBlock = buildCliAttachmentBlock(attachments);
          const apiBasePrompt = [stageEventsBlock, message].filter(Boolean).join('\n\n');
          const apiUserContent = buildApiUserContent(apiBasePrompt, attachments);

          const batchId = `${Date.now()}-${randomInt(1000, 9999)}`;
          const turnAc = new AbortController();

          rt.busy = true;
          rt.lastError = null;
          rt.abortController = turnAc;
          rt.activeBatchId = batchId;
          if (rt.idleTimer) { clearTimeout(rt.idleTimer); rt.idleTimer = null; }

          const restoreRegenerateIfNeeded = () => {
            if (deletedRegenerateEntry) {
              appendHistoryTurn(repoRoot, charId, deletedRegenerateEntry.user, deletedRegenerateEntry.assistant);
              deletedRegenerateEntry = null;
            }
          };

          let seenWorldEventId: string | null | undefined;
          const persistTurnAndScheduleMemory = (
            current: CharacterMemoryState,
            latestMemoryMtimeMs: number,
            replyText: string,
            rawFullText: string,
            nextSessionId: string | null,
          ) => {
            const historyAssistantText = replyText.trim() || sanitizeHistoryText(rawFullText);
            const totalLines = appendHistoryTurn(repoRoot, charId, historyUserText, historyAssistantText);
            deletedRegenerateEntry = null;

            const updated = readMemoryState(repoRoot, charId);
            updated.conversationId = nextSessionId || current.conversationId;
            updated.turnsInSession = (current.conversationId ? current.turnsInSession : 0) + 1;
            updated.lastActiveAt = new Date().toISOString();
            updated.lastMemoryMtimeMs = latestMemoryMtimeMs;
            if (seenWorldEventId !== undefined) {
              updated.lastSeenWorldEventId = seenWorldEventId;
            }
            writeMemoryState(repoRoot, charId, updated);

            const every = cfg.memory?.consolidateEveryTurns ?? 6;
            if (totalLines - updated.lastConsolidatedLine >= every) {
              void triggerConsolidation(model, cfg, rt);
            } else {
              scheduleIdleConsolidation(model, cfg, rt);
            }
            return updated;
          };

          const createTurnTtsPipeline = () => new OrderedTtsPipeline({
            dataRoot: repoRoot,
            batchId,
            characterId: charId,
            model,
            speaker: charName,
            userText: historyUserText,
            voice: cfg.tts?.voice,
            rate: cfg.tts?.rate,
            pitch: cfg.tts?.pitch,
            scale: cfg.tts?.scale,
            signal: turnAc.signal,
          });

          try {
            const now = new Date();
            const current = readMemoryState(repoRoot, charId);

            let rotatedSession = false;
            if (shouldAutoRotate(current, cfg, now)) {
              rotatedSession = true;
              await triggerConsolidation(model, cfg, rt);
              current.conversationId = null;
              current.turnsInSession = 0;
              writeMemoryState(repoRoot, charId, current);
            }

            const latestMemoryMtimeMs = getLatestMemoryMtimeMs(repoRoot, charId);
            const persona = readCharacterPersona(repoRoot, charId, charName);
            const stageProtocol = buildCompanionStageProtocol(charName);

            // API profiles receive recent non-omit history turns + v2 sliding-window memory;
            // CLI harnesses reuse sessionId and inject full block on fresh/rotated or compact whisper on resume.
            let history: ChatMessage[] | undefined;
            let sessionId: string | null = current.conversationId;
            let incrementalContext: string | undefined;
            let rotateHandoffBlock = '';
            let memoryBlock = '';
            const activeApiProfile = getActiveApiProfile(globalCfg);

            if (globalCfg.kind === 'openai-compatible') {
              sessionId = null;
              const apiInj = await coordinator.buildApiInjection({
                charId,
                charName,
                maxHistoryTurns: activeApiProfile.maxHistoryTurns,
                currentUserMessage: message,
                now,
              });
              memoryBlock = apiInj.systemMemoryBlock;
              history = [];
              for (const h of apiInj.recentTurns) {
                history.push({ role: 'user', content: h.user });
                history.push({ role: 'assistant', content: h.assistant });
              }
            } else {
              const cliInj = await coordinator.buildCliInjection({
                charId,
                charName,
                currentUserMessage: message,
                sessionId,
                now,
              });
              memoryBlock = cliInj.systemMemoryBlock;
              if (sessionId && cliInj.incrementalContext) {
                incrementalContext = cliInj.incrementalContext;
              }
              if (cliInj.incrementalResult?.latestWorldEventId !== undefined) {
                seenWorldEventId = cliInj.incrementalResult.latestWorldEventId;
              }
              if (rotatedSession) {
                const recentNonOmit = cliInj.snapshot.history.filter(t => !t.omit).slice(-4);
                rotateHandoffBlock = buildAutoRotateHandoffBlock(recentNonOmit, charName);
              }
            }

            const systemPrompt = [persona, '', stageProtocol, '', memoryBlock].join('\n');

            const cliUserPrompt = [
              stageEventsBlock,
              message,
              cliAttachmentBlock,
              rotateHandoffBlock,
            ]
              .filter(Boolean)
              .join('\n\n');

            const modelOverride = globalCfg.kind === 'antigravity'
              ? (cfg.antigravity?.model || globalCfg.cliModel || undefined)
              : undefined;

            const wantsStream =
              body.stream === true || String(req.headers.accept ?? '').includes('text/event-stream');

            if (wantsStream) {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
              res.setHeader('Cache-Control', 'no-cache, no-transform');
              res.setHeader('Connection', 'keep-alive');
              res.setHeader('X-Accel-Buffering', 'no');

              const sendSse = (event: string, data: unknown) => {
                if (res.writableEnded) return;
                res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
              };

              const onResClose = () => {
                if (!res.writableEnded) {
                  turnAc.abort();
                  cleanupInboxBatch(repoRoot, model, batchId);
                }
              };
              if (typeof res.on === 'function') res.on('close', onResClose);

              try {
                sendSse('start', {
                  speaker: charName,
                });

                if (globalCfg.kind === 'openai-compatible') {
                  const messages: ChatMessage[] = [];
                  if (systemPrompt.trim()) {
                    messages.push({ role: 'system', content: systemPrompt.trim() });
                  }
                  if (history && history.length > 0) {
                    messages.push(...history);
                  }
                  messages.push({ role: 'user', content: apiUserContent });

                  const splitter = new StreamingSentenceSplitter();
                  const ttsPipeline = createTurnTtsPipeline();
                  let lastCleanPreview = '';

                  const fullText = await runApiChatCompletionStream(activeApiProfile, messages, {
                    modelOverride,
                    signal: turnAc.signal,
                    onDelta: (delta) => {
                      if (turnAc.signal.aborted) return;
                      const sentences = splitter.push(delta);
                      for (const s of sentences) {
                        ttsPipeline.enqueue(s);
                      }
                      const clean = splitter.getSafeDisplayPreview();
                      if (clean !== lastCleanPreview) {
                        lastCleanPreview = clean;
                        sendSse('delta', { speaker: charName, text: clean });
                      }
                    },
                  });

                  for (const s of splitter.flush()) {
                    ttsPipeline.enqueue(s);
                  }

                  const parsed = parseAvatarReply(fullText);
                  const finalReplyText = parsed.replyText || fullText;
                  sendSse('text_done', {
                    speaker: charName,
                    text: finalReplyText,
                    cues: parsed.cues,
                  });

                  // Fallback for non-sentence / pure JSON replies where splitter produced 0 sentences
                  if (ttsPipeline.enqueuedCount === 0 && parsed.replyText && !turnAc.signal.aborted) {
                    ttsPipeline.enqueue(
                      {
                        index: 0,
                        displayText: parsed.replyText,
                        spokenText: parsed.replyText,
                        cue: parsed.cues[0] ?? null,
                      },
                      parsed.cues,
                    );
                  }

                  const ttsResult = await ttsPipeline.waitAll();
                  if (turnAc.signal.aborted) {
                    cleanupInboxBatch(repoRoot, model, batchId);
                    restoreRegenerateIfNeeded();
                    if (!res.writableEnded) res.end();
                    return;
                  }

                  const voiceWarning = ttsResult.warnings.length > 0 ? ttsResult.warnings.join('；') : undefined;
                  const updated = persistTurnAndScheduleMemory(
                    current,
                    latestMemoryMtimeMs,
                    parsed.replyText,
                    fullText,
                    current.conversationId,
                  );

                  sendSse('done', {
                    ok: true,
                    conversationId: updated.conversationId,
                    turnsInSession: updated.turnsInSession,
                    speaker: charName,
                    response: finalReplyText,
                    cues: parsed.cues,
                    voiceWarning,
                  });
                  if (!res.writableEnded) res.end();
                } else {
                  // CLI harness SSE mode: run CLI turn, then per-sentence TTS
                  const result = await runHarnessTurn({
                    repoRoot,
                    config: globalCfg,
                    systemPrompt,
                    incrementalContext,
                    userPrompt: cliUserPrompt,
                    sessionId,
                    modelOverride,
                    signal: turnAc.signal,
                  });

                  const parsed = parseAvatarReply(result.text);
                  const finalReplyText = parsed.replyText || result.text;

                  sendSse('text_done', {
                    speaker: charName,
                    text: finalReplyText,
                    cues: parsed.cues,
                  });

                  let voiceWarning: string | undefined;
                  if (parsed.replyText && !turnAc.signal.aborted) {
                    const splitter = new StreamingSentenceSplitter();
                    const ttsPipeline = createTurnTtsPipeline();
                    const sentences = [...splitter.push(result.text), ...splitter.flush()];
                    if (sentences.length > 0) {
                      for (const s of sentences) {
                        ttsPipeline.enqueue(s, s.index === 0 ? parsed.cues : undefined);
                      }
                    } else {
                      ttsPipeline.enqueue(
                        {
                          index: 0,
                          displayText: parsed.replyText,
                          spokenText: parsed.replyText,
                          cue: parsed.cues[0] ?? null,
                        },
                        parsed.cues,
                      );
                    }
                    const ttsResult = await ttsPipeline.waitAll();
                    if (ttsResult.warnings.length > 0) {
                      voiceWarning = ttsResult.warnings.join('；');
                    }
                  }

                  if (turnAc.signal.aborted) {
                    cleanupInboxBatch(repoRoot, model, batchId);
                    restoreRegenerateIfNeeded();
                    if (!res.writableEnded) res.end();
                    return;
                  }

                  const updated = persistTurnAndScheduleMemory(
                    current,
                    latestMemoryMtimeMs,
                    parsed.replyText,
                    result.text,
                    result.sessionId,
                  );

                  sendSse('done', {
                    ok: true,
                    conversationId: updated.conversationId,
                    turnsInSession: updated.turnsInSession,
                    speaker: charName,
                    response: finalReplyText,
                    cues: parsed.cues,
                    voiceWarning,
                  });
                  if (!res.writableEnded) res.end();
                }
              } catch (streamErr) {
                const isAbort = turnAc.signal.aborted || (streamErr as Error).name === 'AbortError';
                cleanupInboxBatch(repoRoot, model, batchId);
                restoreRegenerateIfNeeded();
                if (!isAbort) {
                  const msg = (streamErr as Error).message || '流式对话失败';
                  rt.lastError = msg;
                  sendSse('error', { error: msg });
                }
                if (!res.writableEnded) res.end();
              } finally {
                if (typeof res.off === 'function') res.off('close', onResClose);
              }
              return;
            }

            const result = await runHarnessTurn({
              repoRoot,
              config: globalCfg,
              systemPrompt,
              incrementalContext,
              userPrompt: globalCfg.kind === 'openai-compatible' ? apiBasePrompt : cliUserPrompt,
              userContent: globalCfg.kind === 'openai-compatible' ? apiUserContent : undefined,
              history,
              sessionId,
              modelOverride,
              signal: turnAc.signal,
            });

            const parsed = parseAvatarReply(result.text);
            const finalReplyText = parsed.replyText || result.text;

            let voiceWarning: string | undefined;
            if (parsed.replyText && !turnAc.signal.aborted) {
              try {
                await invokeSayPy(repoRoot, {
                  text: parsed.replyText,
                  characterId: charId,
                  model,
                  speaker: charName,
                  userText: historyUserText,
                  cues: parsed.cues,
                  voice: cfg.tts?.voice,
                  rate: cfg.tts?.rate,
                  pitch: cfg.tts?.pitch,
                  scale: cfg.tts?.scale,
                  port: cfg.port ?? 5183,
                });
              } catch (voiceErr) {
                voiceWarning = (voiceErr as Error).message;
                console.warn(`[voice] say.py failed for ${model}:`, voiceWarning);
              }
            }

            if (turnAc.signal.aborted) {
              cleanupInboxBatch(repoRoot, model, batchId);
              restoreRegenerateIfNeeded();
              return json(499, { error: '已取消生成' });
            }

            const updated = persistTurnAndScheduleMemory(
              current,
              latestMemoryMtimeMs,
              parsed.replyText,
              result.text,
              result.sessionId,
            );

            json(200, {
              ok: true,
              conversationId: updated.conversationId,
              turnsInSession: updated.turnsInSession,
              speaker: charName,
              response: finalReplyText,
              cues: parsed.cues,
              voiceWarning,
            });
          } catch (err) {
            const isAbort = turnAc.signal.aborted || (err as Error).name === 'AbortError';
            cleanupInboxBatch(repoRoot, model, batchId);
            restoreRegenerateIfNeeded();
            if (isAbort) {
              if (!res.headersSent) json(499, { error: '已取消生成' });
            } else {
              const msg = (err as Error).message || '对话失败';
              rt.lastError = msg;
              if (!res.headersSent) json(500, { error: msg });
            }
          } finally {
            if (rt.abortController === turnAc) rt.abortController = null;
            if (rt.activeBatchId === batchId) rt.activeBatchId = null;
            rt.busy = false;
          }
        })().catch(err => {
          if (!res.headersSent) json(400, { error: (err as Error).message });
        });
  };

  return { middleware, dispose };
}

export function chatBridgePlugin(root: string): Plugin {
  const { middleware, dispose } = createChatBridgeMiddleware(root);
  return {
    name: 'las-chat-bridge',
    configureServer(server) {
      server.middlewares.use(middleware);
      server.httpServer?.once('close', dispose);
    },
  };
}
