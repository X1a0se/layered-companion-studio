// Persistent mobile storage (IndexedDB + localStorage) for standalone Android APK.
// Stores settings, AI harness config, TTS engine config, remote server mode,
// personas, 3-tier long-term memory, chat histories, and imported .zip models.
import type { GlobalHarnessConfig } from '../server/harness/types';
import { defaultHarnessConfig, normalizeHarnessConfig } from '../server/harness/api-presets';
import { DEFAULT_FLANDRE_CONFIG, DEFAULT_FLANDRE_PERSONA } from './default-data';

export type MobileTtsProvider = 'edge' | 'openai-tts' | 'system';

export interface MobileTtsConfig {
  provider: MobileTtsProvider;
  openaiTts: {
    baseUrl: string;
    apiKey: string;
    model: string;
    voice: string;
    speed: number;
  };
  /** Automatically fall back to Android system TTS if Edge/OpenAI TTS fails. */
  fallbackToSystemTts: boolean;
}

export interface MobileConnectionConfig {
  mode: 'local' | 'remote';
  remoteUrl: string;
}

export interface StoredHistoryEntry {
  ts: string;
  user: string;
  assistant: string;
}

export interface StoredMemoryState {
  conversationId: string | null;
  turnsInSession: number;
  lastActiveAt: string | null;
  lastConsolidatedAt: string | null;
  lastConsolidatedLine: number;
}

export interface StoredImportedModel {
  id: string;
  installedAt: string;
  files: Record<string, Blob>;
}

interface StoredImportedModelMeta {
  id: string;
  installedAt: string;
  fileCount: number;
  files?: Record<string, Blob>;
}

interface StoredImportedModelFile {
  key: string;
  modelId: string;
  relPath: string;
  blob: Blob;
}

const DB_NAME = 'las-mobile-db-v1';
const DB_VERSION = 2;
const STORE_KV = 'kv';
const STORE_MODELS = 'models';
const STORE_MODEL_FILES = 'model_files';

function modelFileKey(modelId: string, relPath: string): string {
  return `${modelId}::${relPath.replace(/^\/+/, '')}`;
}

const LS_PREFIX = 'las.mob.';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const tx = req.transaction;
      if (!db.objectStoreNames.contains(STORE_KV)) db.createObjectStore(STORE_KV);
      if (!db.objectStoreNames.contains(STORE_MODELS)) db.createObjectStore(STORE_MODELS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_MODEL_FILES)) {
        const filesStore = db.createObjectStore(STORE_MODEL_FILES, { keyPath: 'key' });
        filesStore.createIndex('by_model', 'modelId', { unique: false });
      }
      // Migrate legacy v1 records that stored all model Blobs inside one object
      if (event.oldVersion > 0 && event.oldVersion < 2 && tx) {
        const modelsStore = tx.objectStore(STORE_MODELS);
        const filesStore = tx.objectStore(STORE_MODEL_FILES);
        const cursorReq = modelsStore.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) return;
          const val = cursor.value as StoredImportedModelMeta;
          if (val && val.files && typeof val.files === 'object') {
            const entries = Object.entries(val.files);
            for (const [relPath, blob] of entries) {
              const clean = relPath.replace(/^\/+/, '');
              const rec: StoredImportedModelFile = {
                key: modelFileKey(val.id, clean),
                modelId: val.id,
                relPath: clean,
                blob,
              };
              filesStore.put(rec);
            }
            const meta: StoredImportedModelMeta = {
              id: val.id,
              installedAt: val.installedAt,
              fileCount: entries.length,
            };
            cursor.update(meta);
          }
          cursor.continue();
        };
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function kvGet<T>(key: string, fallback: T): Promise<T> {
  try {
    const db = await openDb();
    return await new Promise<T>((resolve) => {
      const tx = db.transaction(STORE_KV, 'readonly');
      const req = tx.objectStore(STORE_KV).get(key);
      req.onsuccess = () => resolve(req.result === undefined ? fallback : (req.result as T));
      req.onerror = () => resolve(fallback);
    });
  } catch {
    try {
      const raw = localStorage.getItem(LS_PREFIX + key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      tx.objectStore(STORE_KV).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try {
      localStorage.setItem(LS_PREFIX + key, JSON.stringify(value));
    } catch {
      // ignore
    }
  }
}

export function getConnectionConfigSync(): MobileConnectionConfig {
  try {
    const raw = localStorage.getItem(LS_PREFIX + 'connection');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MobileConnectionConfig>;
      return {
        mode: parsed.mode === 'remote' ? 'remote' : 'local',
        remoteUrl: typeof parsed.remoteUrl === 'string' ? parsed.remoteUrl.trim().replace(/\/+$/, '') : '',
      };
    }
  } catch { /* ignore */ }
  return { mode: 'local', remoteUrl: '' };
}

export function saveConnectionConfigSync(cfg: MobileConnectionConfig): MobileConnectionConfig {
  const clean: MobileConnectionConfig = {
    mode: cfg.mode === 'remote' ? 'remote' : 'local',
    remoteUrl: cfg.remoteUrl.trim().replace(/\/+$/, ''),
  };
  try {
    localStorage.setItem(LS_PREFIX + 'connection', JSON.stringify(clean));
  } catch { /* ignore */ }
  return clean;
}

export function defaultMobileTtsConfig(): MobileTtsConfig {
  return {
    provider: 'edge',
    openaiTts: {
      baseUrl: '',
      apiKey: '',
      model: 'tts-1',
      voice: 'alloy',
      speed: 1.0,
    },
    fallbackToSystemTts: true,
  };
}

export async function readMobileTtsConfig(): Promise<MobileTtsConfig> {
  const def = defaultMobileTtsConfig();
  const saved = await kvGet<Partial<MobileTtsConfig>>('tts-config', {});
  return {
    provider: saved.provider === 'openai-tts' || saved.provider === 'system' ? saved.provider : 'edge',
    openaiTts: {
      baseUrl: saved.openaiTts?.baseUrl ?? def.openaiTts.baseUrl,
      apiKey: saved.openaiTts?.apiKey ?? def.openaiTts.apiKey,
      model: saved.openaiTts?.model ?? def.openaiTts.model,
      voice: saved.openaiTts?.voice ?? def.openaiTts.voice,
      speed: typeof saved.openaiTts?.speed === 'number' ? saved.openaiTts.speed : 1.0,
    },
    fallbackToSystemTts: saved.fallbackToSystemTts !== false,
  };
}

export async function writeMobileTtsConfig(patch: Partial<MobileTtsConfig>): Promise<MobileTtsConfig> {
  const cur = await readMobileTtsConfig();
  const next: MobileTtsConfig = {
    provider: patch.provider ?? cur.provider,
    openaiTts: { ...cur.openaiTts, ...(patch.openaiTts ?? {}) },
    fallbackToSystemTts: patch.fallbackToSystemTts ?? cur.fallbackToSystemTts,
  };
  await kvSet('tts-config', next);
  return next;
}

export function defaultMobileHarnessConfig(): GlobalHarnessConfig {
  return defaultHarnessConfig('openai-compatible');
}

export async function readMobileHarnessConfig(): Promise<GlobalHarnessConfig> {
  const saved = await kvGet<Partial<GlobalHarnessConfig> | null>('harness-config', null);
  const normalized = normalizeHarnessConfig(saved, 'openai-compatible');
  return {
    ...normalized,
    kind: 'openai-compatible',
  };
}

export async function writeMobileHarnessConfig(cfg: GlobalHarnessConfig): Promise<GlobalHarnessConfig> {
  await kvSet('harness-config', cfg);
  return cfg;
}

export interface MobileCharacterConfig {
  id: string;
  name: string;
  model: string;
  tts?: { voice?: string; rate?: string; pitch?: string; scale?: number };
  memory?: { consolidateEveryTurns?: number; maxWorldEvents?: number };
}

export async function readMobileCharacterConfig(model: string): Promise<MobileCharacterConfig> {
  const fallback: MobileCharacterConfig = model === 'flandre'
    ? { ...DEFAULT_FLANDRE_CONFIG }
    : { id: model, name: model, model, tts: { voice: 'zh-CN-XiaoyiNeural', rate: '+0%', pitch: '+0Hz', scale: 1.25 } };
  const saved = await kvGet<Partial<MobileCharacterConfig> | null>(`char-cfg:${model}`, null);
  if (!saved) return fallback;
  return { ...fallback, ...saved, tts: { ...fallback.tts, ...(saved.tts ?? {}) } };
}

export async function writeMobileCharacterConfig(model: string, cfg: MobileCharacterConfig): Promise<void> {
  await kvSet(`char-cfg:${model}`, cfg);
}

export async function readMobilePersona(model: string, charName: string): Promise<string> {
  const saved = await kvGet<string | null>(`persona:${model}`, null);
  if (saved && saved.trim()) return saved;
  if (model === 'flandre') return DEFAULT_FLANDRE_PERSONA;
  return `# ${charName}\n\n- 你正在手机 Live2D 舞台上化身「${charName}」与用户自然对话。\n- 回复保持简短鲜活（1～3 句口语），绝不说 AI 客服套话，不列清单。\n- 括号内写简短动作与神态描写，括号外写纯净口语对话。`;
}

export async function writeMobilePersona(model: string, persona: string): Promise<void> {
  await kvSet(`persona:${model}`, persona);
}

export async function readMobileHistory(charId: string): Promise<StoredHistoryEntry[]> {
  return kvGet<StoredHistoryEntry[]>(`history:${charId}`, []);
}

export async function writeMobileHistory(charId: string, entries: StoredHistoryEntry[]): Promise<void> {
  await kvSet(`history:${charId}`, entries);
}

export async function readMobileMemoryState(charId: string): Promise<StoredMemoryState> {
  return kvGet<StoredMemoryState>(`mem-state:${charId}`, {
    conversationId: null,
    turnsInSession: 0,
    lastActiveAt: null,
    lastConsolidatedAt: null,
    lastConsolidatedLine: 0,
  });
}

export async function writeMobileMemoryState(charId: string, state: StoredMemoryState): Promise<void> {
  await kvSet(`mem-state:${charId}`, state);
}

export async function readMobileMemoryFiles(charId: string): Promise<{
  userProfile: string;
  worldEvents: string;
  charMemory: string;
}> {
  const [userProfile, worldEvents, charMemory] = await Promise.all([
    kvGet<string>('mem:user-profile', '# 用户画像\n\n（尚未记录，聊几轮后会自动总结）'),
    kvGet<string>('mem:world-events', '# 公共见闻\n\n（暂无跨角色公共见闻）'),
    kvGet<string>(`mem:char:${charId}`, `# ${charId} 的专属记忆\n\n（尚未记录）`),
  ]);
  return { userProfile, worldEvents, charMemory };
}

export async function writeMobileMemoryFiles(
  charId: string,
  patch: { userProfile?: string; worldEvents?: string; charMemory?: string },
): Promise<void> {
  const jobs: Promise<void>[] = [];
  if (typeof patch.userProfile === 'string') jobs.push(kvSet('mem:user-profile', patch.userProfile));
  if (typeof patch.worldEvents === 'string') jobs.push(kvSet('mem:world-events', patch.worldEvents));
  if (typeof patch.charMemory === 'string') jobs.push(kvSet(`mem:char:${charId}`, patch.charMemory));
  await Promise.all(jobs);
}

export async function listImportedModels(): Promise<string[]> {
  try {
    const db = await openDb();
    return await new Promise<string[]>((resolve) => {
      const tx = db.transaction(STORE_MODELS, 'readonly');
      const req = tx.objectStore(STORE_MODELS).getAllKeys();
      req.onsuccess = () => resolve((req.result as string[]).sort());
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function saveImportedModel(model: StoredImportedModel): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_MODELS, STORE_MODEL_FILES], 'readwrite');
    const modelsStore = tx.objectStore(STORE_MODELS);
    const filesStore = tx.objectStore(STORE_MODEL_FILES);
    const entries = Object.entries(model.files);

    const writeNew = () => {
      const meta: StoredImportedModelMeta = {
        id: model.id,
        installedAt: model.installedAt,
        fileCount: entries.length,
      };
      modelsStore.put(meta);

      for (const [relPath, blob] of entries) {
        const clean = relPath.replace(/^\/+/, '');
        const fileRec: StoredImportedModelFile = {
          key: modelFileKey(model.id, clean),
          modelId: model.id,
          relPath: clean,
          blob,
        };
        filesStore.put(fileRec);
      }
    };

    // Delete any stale files from a previous import of the same model before writing new ones.
    const idx = filesStore.index('by_model');
    const keysReq = idx.getAllKeys(IDBKeyRange.only(model.id));
    keysReq.onsuccess = () => {
      for (const oldKey of keysReq.result) {
        filesStore.delete(oldKey);
      }
      writeNew();
    };
    keysReq.onerror = () => {
      writeNew();
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getImportedModelFile(modelId: string, relPath: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    const clean = relPath.replace(/^\/+/, '');
    const fileRec = await new Promise<StoredImportedModelFile | undefined>((resolve) => {
      const tx = db.transaction(STORE_MODEL_FILES, 'readonly');
      const req = tx.objectStore(STORE_MODEL_FILES).get(modelFileKey(modelId, clean));
      req.onsuccess = () => resolve(req.result as StoredImportedModelFile | undefined);
      req.onerror = () => resolve(undefined);
    });
    if (fileRec?.blob) return fileRec.blob;

    // Legacy fallback if a v1 record still embeds files directly
    const legacy = await new Promise<StoredImportedModelMeta | undefined>((resolve) => {
      const tx = db.transaction(STORE_MODELS, 'readonly');
      const req = tx.objectStore(STORE_MODELS).get(modelId);
      req.onsuccess = () => resolve(req.result as StoredImportedModelMeta | undefined);
      req.onerror = () => resolve(undefined);
    });
    return legacy?.files?.[clean] ?? null;
  } catch {
    return null;
  }
}

export async function getAllImportedModelFiles(modelId: string): Promise<Record<string, Blob>> {
  try {
    const db = await openDb();
    const records = await new Promise<StoredImportedModelFile[]>((resolve) => {
      const tx = db.transaction(STORE_MODEL_FILES, 'readonly');
      const idx = tx.objectStore(STORE_MODEL_FILES).index('by_model');
      const req = idx.getAll(IDBKeyRange.only(modelId));
      req.onsuccess = () => resolve((req.result as StoredImportedModelFile[]) ?? []);
      req.onerror = () => resolve([]);
    });
    if (records.length > 0) {
      const out: Record<string, Blob> = {};
      for (const rec of records) {
        if (rec?.relPath && rec?.blob) out[rec.relPath] = rec.blob;
      }
      return out;
    }

    // Legacy fallback if a v1 record still embeds files directly
    const legacy = await new Promise<StoredImportedModelMeta | undefined>((resolve) => {
      const tx = db.transaction(STORE_MODELS, 'readonly');
      const req = tx.objectStore(STORE_MODELS).get(modelId);
      req.onsuccess = () => resolve(req.result as StoredImportedModelMeta | undefined);
      req.onerror = () => resolve(undefined);
    });
    return legacy?.files ? { ...legacy.files } : {};
  } catch {
    return {};
  }
}

export async function deleteImportedModel(modelId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_MODELS, STORE_MODEL_FILES], 'readwrite');
      const modelsStore = tx.objectStore(STORE_MODELS);
      const filesStore = tx.objectStore(STORE_MODEL_FILES);
      modelsStore.delete(modelId);
      const idx = filesStore.index('by_model');
      const keysReq = idx.getAllKeys(IDBKeyRange.only(modelId));
      keysReq.onsuccess = () => {
        for (const oldKey of keysReq.result) {
          filesStore.delete(oldKey);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}
