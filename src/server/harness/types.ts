export type HarnessKind =
  | 'antigravity'
  | 'deepseek-harness'
  | 'claude-code'
  | 'codex'
  | 'gemini-cli'
  | 'openai-compatible'
  | 'custom-cli';

export type InteractionMode = 'companion' | 'agent';

export type ApiProtocol = 'openai' | 'anthropic' | 'gemini';

export type ThinkingMode = 'default' | 'off' | 'low' | 'medium' | 'high';

export interface ApiProfile {
  id: string;
  name: string;
  protocol: ApiProtocol;
  preset: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  summaryModel: string;
  maxHistoryTurns: number;
  temperature: number;
  maxTokens: number | null;
  topP: number | null;
  timeoutSec: number;
  thinkingMode: ThinkingMode;
}

export type SanitizedApiProfile = Omit<ApiProfile, 'apiKey'> & {
  hasApiKey: boolean;
  apiKeyMask: string;
};

/** Legacy single-slot OpenAI settings (kept synchronized with the active ApiProfile for backward compatibility). */
export interface OpenAiHarnessSettings {
  preset: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  summaryModel: string;
  maxHistoryTurns: number;
}

export interface CustomCliSettings {
  command: string;
  useStdin: boolean;
  timeoutSec: number;
}

export interface GlobalHarnessConfig {
  kind: HarnessKind;
  interactionMode: InteractionMode;
  cliModel: string;
  summaryModel: string;
  /** Synchronized view of the active API profile (backward-compatible). */
  openai: OpenAiHarnessSettings;
  activeApiProfileId: string;
  apiProfiles: ApiProfile[];
  customCli: CustomCliSettings;
}

export interface SanitizedHarnessConfig {
  kind: HarnessKind;
  interactionMode: InteractionMode;
  cliModel: string;
  summaryModel: string;
  openai: Omit<OpenAiHarnessSettings, 'apiKey'> & {
    hasApiKey: boolean;
    apiKeyMask: string;
  };
  activeApiProfileId: string;
  apiProfiles: SanitizedApiProfile[];
  customCli: CustomCliSettings;
}

export interface DetectedCliInfo {
  kind: Exclude<HarnessKind, 'openai-compatible' | 'custom-cli'>;
  label: string;
  command: string;
  detected: boolean;
  resolvedPath: string | null;
  installHint: string;
  supportsAgentMode: boolean;
  supportsResume: boolean;
  defaultModels: string[];
}

export interface ApiPreset {
  id: string;
  label: string;
  protocol: ApiProtocol;
  baseUrl: string;
  defaultModel: string;
  needsKey: boolean;
  hint: string;
  fallbackModels?: string[];
}

/** Backward-compatible alias for ApiPreset. */
export type OpenAiPreset = ApiPreset;

export interface ApiModelOption {
  id: string;
  label?: string;
}

export interface ParsedCue {
  t: number;
  expression?: string;
  motion?: string;
  sweat?: 'big' | 'small' | 'both' | 'off';
}

export interface HarnessTurnResult {
  text: string;
  sessionId: string | null;
}
