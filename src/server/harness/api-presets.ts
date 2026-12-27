// Pure-TypeScript API presets, profile normalization, migration, and merging.
// Zero Node.js dependencies so both desktop server and mobile standalone backend share identical logic.
import type {
  ApiPreset,
  ApiProfile,
  ApiProtocol,
  GlobalHarnessConfig,
  HarnessKind,
  InteractionMode,
  OpenAiHarnessSettings,
  SanitizedApiProfile,
  SanitizedHarnessConfig,
  ThinkingMode,
} from './types';

export const API_PRESETS: ApiPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek 官方',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    needsKey: true,
    hint: '性价比高、中文角色扮演自然，可在 platform.deepseek.com 获取 API Key',
    fallbackModels: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    id: 'openai',
    label: 'OpenAI 官方',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    needsKey: true,
    hint: '支持 GPT-4o / GPT-4.1 / GPT-5 等官方模型',
    fallbackModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
  },
  {
    id: 'gemini-native',
    label: 'Google Gemini 官方（原生）',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    needsKey: true,
    hint: '原生 Gemini API，支持思考预算调节与流式输出，使用 Google AI Studio Key 直连',
    fallbackModels: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'],
  },
  {
    id: 'anthropic-native',
    label: 'Anthropic Claude 官方（原生）',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-5',
    needsKey: true,
    hint: '原生 Anthropic /v1/messages 协议，角色扮演与细腻语气表现出色',
    fallbackModels: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-1', 'claude-3-7-sonnet-latest'],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter（多模型聚合）',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
    needsKey: true,
    hint: '一个 Key 即可切换 Claude / Gemini / GPT / DeepSeek 等数百模型',
  },
  {
    id: 'siliconflow',
    label: 'SiliconFlow 硅基流动',
    protocol: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
    needsKey: true,
    hint: '国内直连稳定，支持 DeepSeek / Qwen 等开源模型',
  },
  {
    id: 'moonshot',
    label: 'Moonshot / Kimi',
    protocol: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k',
    needsKey: true,
    hint: '中文长上下文与对话表现优秀',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    protocol: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
    needsKey: true,
    hint: '国内直连稳定，GLM-4-Flash 响应快且支持免费额度',
    fallbackModels: ['glm-4-flash', 'glm-4-plus', 'glm-4-air'],
  },
  {
    id: 'dashscope',
    label: '阿里云百炼（通义千问）',
    protocol: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    needsKey: true,
    hint: '阿里云 DashScope OpenAI 兼容接口，支持 Qwen 系列模型',
    fallbackModels: ['qwen-plus', 'qwen-turbo', 'qwen-max'],
  },
  {
    id: 'ollama',
    label: 'Ollama（本地离线）',
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:7b',
    needsKey: false,
    hint: '无需 API Key，需先运行 ollama serve 并 pull 对应模型',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio（本地服务）',
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:1234/v1',
    defaultModel: 'local-model',
    needsKey: false,
    hint: '在 LM Studio 中开启 Local Server 即可连接',
  },
  {
    id: 'custom',
    label: '自定义 OpenAI 兼容接口',
    protocol: 'openai',
    baseUrl: '',
    defaultModel: '',
    needsKey: true,
    hint: '兼容任何实现 /chat/completions 协议的中转站或自建服务',
  },
  {
    id: 'custom-gemini',
    label: '自定义 Gemini 原生接口',
    protocol: 'gemini',
    baseUrl: '',
    defaultModel: 'gemini-2.5-flash',
    needsKey: true,
    hint: '适用于 Gemini 原生格式中转站或反向代理（支持 :generateContent）',
  },
  {
    id: 'custom-anthropic',
    label: '自定义 Anthropic 原生接口',
    protocol: 'anthropic',
    baseUrl: '',
    defaultModel: 'claude-sonnet-4-5',
    needsKey: true,
    hint: '适用于 Claude 原生格式中转站或反向代理（支持 /v1/messages）',
  },
];

/** Backward-compatible alias. */
export const OPENAI_PRESETS = API_PRESETS;

export const VALID_HARNESS_KINDS: HarnessKind[] = [
  'antigravity',
  'deepseek-harness',
  'claude-code',
  'codex',
  'gemini-cli',
  'openai-compatible',
  'custom-cli',
];

export const VALID_PROTOCOLS: ApiProtocol[] = ['openai', 'anthropic', 'gemini'];
export const VALID_THINKING_MODES: ThinkingMode[] = ['default', 'off', 'low', 'medium', 'high'];

export function findApiPreset(id: string): ApiPreset | undefined {
  if (id === 'gemini') return API_PRESETS.find(p => p.id === 'gemini-native');
  return API_PRESETS.find(p => p.id === id);
}

export function createDefaultApiProfile(overrides: Partial<ApiProfile> = {}): ApiProfile {
  return {
    id: overrides.id || 'default-deepseek',
    name: overrides.name || 'DeepSeek 官方',
    protocol: overrides.protocol && VALID_PROTOCOLS.includes(overrides.protocol) ? overrides.protocol : 'openai',
    preset: overrides.preset ?? 'deepseek',
    baseUrl: overrides.baseUrl ?? 'https://api.deepseek.com/v1',
    apiKey: overrides.apiKey ?? '',
    model: overrides.model ?? 'deepseek-chat',
    summaryModel: overrides.summaryModel ?? '',
    maxHistoryTurns: clampNumber(overrides.maxHistoryTurns, 2, 40, 12, true),
    temperature: clampNumber(overrides.temperature, 0, 2, 0.8, false),
    maxTokens: normalizeOptionalPositiveInt(overrides.maxTokens, 16, 128_000),
    topP: normalizeOptionalFloat(overrides.topP, 0.01, 1),
    timeoutSec: clampNumber(overrides.timeoutSec, 10, 600, 90, true),
    thinkingMode: overrides.thinkingMode && VALID_THINKING_MODES.includes(overrides.thinkingMode)
      ? overrides.thinkingMode
      : 'default',
  };
}

function clampNumber(val: unknown, min: number, max: number, fallback: number, round: boolean): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  const clamped = Math.min(max, Math.max(min, val));
  return round ? Math.round(clamped) : Math.round(clamped * 100) / 100;
}

function normalizeOptionalPositiveInt(val: unknown, min: number, max: number): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(Math.min(max, Math.max(min, num)));
}

function normalizeOptionalFloat(val: unknown, min: number, max: number): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(Math.min(max, Math.max(min, num)) * 100) / 100;
}

export function profileToLegacyOpenAi(profile: ApiProfile): OpenAiHarnessSettings {
  return {
    preset: profile.preset,
    baseUrl: profile.baseUrl,
    apiKey: profile.apiKey,
    model: profile.model,
    summaryModel: profile.summaryModel,
    maxHistoryTurns: profile.maxHistoryTurns,
  };
}

export function defaultHarnessConfig(defaultKind: HarnessKind = 'antigravity'): GlobalHarnessConfig {
  const firstProfile = createDefaultApiProfile();
  return {
    kind: defaultKind,
    interactionMode: 'companion',
    cliModel: '',
    summaryModel: '',
    openai: profileToLegacyOpenAi(firstProfile),
    activeApiProfileId: firstProfile.id,
    apiProfiles: [firstProfile],
    customCli: {
      command: '',
      useStdin: true,
      timeoutSec: 120,
    },
  };
}

export function sanitizeApiProfileId(raw: unknown, fallback: string): string {
  const s = typeof raw === 'string' ? raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) : '';
  return s || fallback;
}

function normalizeProfile(raw: Partial<ApiProfile>, fallbackIndex: number): ApiProfile {
  const id = sanitizeApiProfileId(raw.id, `profile-${fallbackIndex + 1}`);
  const presetId = typeof raw.preset === 'string' && raw.preset.trim() ? raw.preset.trim() : 'custom';
  const presetInfo = findApiPreset(presetId);
  const protocol: ApiProtocol = VALID_PROTOCOLS.includes(raw.protocol as ApiProtocol)
    ? (raw.protocol as ApiProtocol)
    : (presetInfo?.protocol ?? 'openai');
  const name = typeof raw.name === 'string' && raw.name.trim()
    ? raw.name.trim().slice(0, 60)
    : (presetInfo?.label ?? `API 配置 ${fallbackIndex + 1}`);
  return createDefaultApiProfile({
    id,
    name,
    protocol,
    preset: presetId,
    baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl.trim() : (presetInfo?.baseUrl ?? ''),
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '',
    model: typeof raw.model === 'string' ? raw.model.trim() : (presetInfo?.defaultModel ?? ''),
    summaryModel: typeof raw.summaryModel === 'string' ? raw.summaryModel.trim() : '',
    maxHistoryTurns: raw.maxHistoryTurns,
    temperature: raw.temperature,
    maxTokens: raw.maxTokens,
    topP: raw.topP,
    timeoutSec: raw.timeoutSec,
    thinkingMode: raw.thinkingMode,
  });
}

/**
 * Normalize and auto-migrate raw persisted config (including legacy single-slot `openai` configs).
 */
export function normalizeHarnessConfig(
  raw: Partial<GlobalHarnessConfig> | null | undefined,
  defaultKind: HarnessKind = 'antigravity',
): GlobalHarnessConfig {
  const def = defaultHarnessConfig(defaultKind);
  if (!raw || typeof raw !== 'object') return def;

  const kind = VALID_HARNESS_KINDS.includes(raw.kind as HarnessKind) ? (raw.kind as HarnessKind) : def.kind;
  const interactionMode: InteractionMode =
    kind === 'openai-compatible' ? 'companion' : (raw.interactionMode === 'agent' ? 'agent' : 'companion');

  let apiProfiles: ApiProfile[] = [];
  if (Array.isArray(raw.apiProfiles) && raw.apiProfiles.length > 0) {
    const seen = new Set<string>();
    for (let i = 0; i < raw.apiProfiles.length; i++) {
      const p = normalizeProfile(raw.apiProfiles[i] ?? {}, i);
      let uniqueId = p.id;
      let suffix = 2;
      while (seen.has(uniqueId)) {
        uniqueId = `${p.id}-${suffix++}`;
      }
      seen.add(uniqueId);
      apiProfiles.push({ ...p, id: uniqueId });
    }
  } else if (raw.openai && typeof raw.openai === 'object') {
    // Seamless migration from legacy single-slot `openai` config
    const legacy = raw.openai;
    const presetId = typeof legacy.preset === 'string' && legacy.preset.trim() ? legacy.preset.trim() : 'deepseek';
    const presetInfo = findApiPreset(presetId);
    const migrated = createDefaultApiProfile({
      id: `migrated-${sanitizeApiProfileId(presetId, 'default')}`,
      name: presetInfo?.label ?? '默认 API 配置',
      protocol: presetInfo?.protocol ?? 'openai',
      preset: presetId,
      baseUrl: typeof legacy.baseUrl === 'string' ? legacy.baseUrl.trim() : def.openai.baseUrl,
      apiKey: typeof legacy.apiKey === 'string' ? legacy.apiKey.trim() : '',
      model: typeof legacy.model === 'string' ? legacy.model.trim() : def.openai.model,
      summaryModel: typeof legacy.summaryModel === 'string' ? legacy.summaryModel.trim() : '',
      maxHistoryTurns: typeof legacy.maxHistoryTurns === 'number' ? legacy.maxHistoryTurns : def.openai.maxHistoryTurns,
    });
    apiProfiles = [migrated];
  } else {
    apiProfiles = def.apiProfiles;
  }

  const activeApiProfileId =
    typeof raw.activeApiProfileId === 'string' && apiProfiles.some(p => p.id === raw.activeApiProfileId)
      ? raw.activeApiProfileId
      : apiProfiles[0].id;

  const activeProfile = apiProfiles.find(p => p.id === activeApiProfileId) ?? apiProfiles[0];

  return {
    kind,
    interactionMode,
    cliModel: typeof raw.cliModel === 'string' ? raw.cliModel : def.cliModel,
    summaryModel: typeof raw.summaryModel === 'string' ? raw.summaryModel : def.summaryModel,
    openai: profileToLegacyOpenAi(activeProfile),
    activeApiProfileId: activeProfile.id,
    apiProfiles,
    customCli: {
      command: typeof raw.customCli?.command === 'string' ? raw.customCli.command : def.customCli.command,
      useStdin: typeof raw.customCli?.useStdin === 'boolean' ? raw.customCli.useStdin : def.customCli.useStdin,
      timeoutSec: typeof raw.customCli?.timeoutSec === 'number' && raw.customCli.timeoutSec >= 10
        ? Math.min(600, Math.round(raw.customCli.timeoutSec))
        : def.customCli.timeoutSec,
    },
  };
}

export function getActiveApiProfile(cfg: GlobalHarnessConfig): ApiProfile {
  const found = cfg.apiProfiles?.find(p => p.id === cfg.activeApiProfileId) ?? cfg.apiProfiles?.[0];
  if (found) return found;
  return createDefaultApiProfile({
    preset: cfg.openai?.preset,
    baseUrl: cfg.openai?.baseUrl,
    apiKey: cfg.openai?.apiKey,
    model: cfg.openai?.model,
    summaryModel: cfg.openai?.summaryModel,
    maxHistoryTurns: cfg.openai?.maxHistoryTurns,
  });
}

export interface ApiProfilePatch extends Partial<ApiProfile> {
  clearApiKey?: boolean;
}

export interface HarnessConfigPatch {
  kind?: HarnessKind;
  interactionMode?: InteractionMode;
  cliModel?: string;
  summaryModel?: string;
  openai?: Partial<OpenAiHarnessSettings> & { clearApiKey?: boolean };
  activeApiProfileId?: string;
  apiProfiles?: ApiProfilePatch[];
  customCli?: Partial<GlobalHarnessConfig['customCli']>;
}

/**
 * Pure config merge supporting both multi-profile patches and legacy `openai` patches.
 * Preserves existing stored API keys whenever a profile patch omits `apiKey` (unless `clearApiKey: true`).
 */
export function mergeHarnessConfigPure(cur: GlobalHarnessConfig, patch: HarnessConfigPatch): GlobalHarnessConfig {
  const existingById = new Map<string, ApiProfile>();
  for (const p of cur.apiProfiles) existingById.set(p.id, p);

  let nextProfiles: ApiProfile[];

  if (Array.isArray(patch.apiProfiles) && patch.apiProfiles.length > 0) {
    const seen = new Set<string>();
    nextProfiles = [];
    for (let i = 0; i < patch.apiProfiles.length; i++) {
      const item = patch.apiProfiles[i] ?? {};
      const id = sanitizeApiProfileId(item.id, `profile-${i + 1}`);
      const prev = existingById.get(id);
      const resolvedKey = item.clearApiKey
        ? ''
        : (typeof item.apiKey === 'string' && item.apiKey.trim()
            ? item.apiKey.trim()
            : (prev?.apiKey ?? ''));

      const merged = normalizeProfile({
        ...(prev ?? {}),
        ...item,
        id,
        apiKey: resolvedKey,
      }, i);

      let uniqueId = merged.id;
      let suffix = 2;
      while (seen.has(uniqueId)) {
        uniqueId = `${merged.id}-${suffix++}`;
      }
      seen.add(uniqueId);
      nextProfiles.push({ ...merged, id: uniqueId });
    }
  } else {
    nextProfiles = cur.apiProfiles.map(p => ({ ...p }));
  }

  let nextActiveId =
    typeof patch.activeApiProfileId === 'string' && nextProfiles.some(p => p.id === patch.activeApiProfileId)
      ? patch.activeApiProfileId
      : (nextProfiles.some(p => p.id === cur.activeApiProfileId) ? cur.activeApiProfileId : nextProfiles[0].id);

  // Also apply legacy `patch.openai` onto the active profile when `apiProfiles` wasn't explicitly replaced
  if (patch.openai && !Array.isArray(patch.apiProfiles)) {
    const idx = nextProfiles.findIndex(p => p.id === nextActiveId);
    if (idx >= 0) {
      const prev = nextProfiles[idx];
      const nextKey = patch.openai.clearApiKey
        ? ''
        : (patch.openai.apiKey !== undefined && patch.openai.apiKey.trim()
            ? patch.openai.apiKey.trim()
            : prev.apiKey);
      nextProfiles[idx] = createDefaultApiProfile({
        ...prev,
        preset: patch.openai.preset !== undefined ? patch.openai.preset.trim() : prev.preset,
        baseUrl: patch.openai.baseUrl !== undefined ? patch.openai.baseUrl.trim() : prev.baseUrl,
        apiKey: nextKey,
        model: patch.openai.model !== undefined ? patch.openai.model.trim() : prev.model,
        summaryModel: patch.openai.summaryModel !== undefined ? patch.openai.summaryModel.trim() : prev.summaryModel,
        maxHistoryTurns: typeof patch.openai.maxHistoryTurns === 'number' && patch.openai.maxHistoryTurns > 0
          ? patch.openai.maxHistoryTurns
          : prev.maxHistoryTurns,
      });
    }
  }

  const activeProfile = nextProfiles.find(p => p.id === nextActiveId) ?? nextProfiles[0];
  nextActiveId = activeProfile.id;

  const nextKind = patch.kind && VALID_HARNESS_KINDS.includes(patch.kind) ? patch.kind : cur.kind;
  const nextMode: InteractionMode =
    nextKind === 'openai-compatible'
      ? 'companion'
      : (patch.interactionMode === 'agent'
          ? 'agent'
          : patch.interactionMode === 'companion'
            ? 'companion'
            : cur.interactionMode);

  return {
    kind: nextKind,
    interactionMode: nextMode,
    cliModel: patch.cliModel !== undefined ? patch.cliModel.trim() : cur.cliModel,
    summaryModel: patch.summaryModel !== undefined ? patch.summaryModel.trim() : cur.summaryModel,
    openai: profileToLegacyOpenAi(activeProfile),
    activeApiProfileId: nextActiveId,
    apiProfiles: nextProfiles,
    customCli: {
      command: patch.customCli?.command !== undefined ? patch.customCli.command.trim() : cur.customCli.command,
      useStdin: typeof patch.customCli?.useStdin === 'boolean' ? patch.customCli.useStdin : cur.customCli.useStdin,
      timeoutSec: typeof patch.customCli?.timeoutSec === 'number' && patch.customCli.timeoutSec >= 10
        ? Math.min(600, Math.round(patch.customCli.timeoutSec))
        : cur.customCli.timeoutSec,
    },
  };
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

export function sanitizeApiProfile(p: ApiProfile): SanitizedApiProfile {
  const { apiKey, ...rest } = p;
  return {
    ...rest,
    hasApiKey: Boolean(apiKey.trim()),
    apiKeyMask: maskApiKey(apiKey),
  };
}

export function sanitizeHarnessConfigPure(cfg: GlobalHarnessConfig): SanitizedHarnessConfig {
  const active = getActiveApiProfile(cfg);
  return {
    kind: cfg.kind,
    interactionMode: cfg.interactionMode,
    cliModel: cfg.cliModel,
    summaryModel: cfg.summaryModel,
    openai: {
      preset: active.preset,
      baseUrl: active.baseUrl,
      model: active.model,
      summaryModel: active.summaryModel,
      maxHistoryTurns: active.maxHistoryTurns,
      hasApiKey: Boolean(active.apiKey.trim()),
      apiKeyMask: maskApiKey(active.apiKey),
    },
    activeApiProfileId: active.id,
    apiProfiles: cfg.apiProfiles.map(sanitizeApiProfile),
    customCli: { ...cfg.customCli },
  };
}
