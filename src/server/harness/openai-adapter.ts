// Backward-compatible wrapper around the unified multi-protocol adapter (api-protocol.ts).
import { createDefaultApiProfile } from './api-presets';
import {
  runApiChatCompletion,
  runApiChatCompletionStream,
  type ChatMessage,
} from './api-protocol';
import type { ApiProfile, OpenAiHarnessSettings } from './types';

export type { ChatMessage };

function toApiProfile(settings: ApiProfile | OpenAiHarnessSettings): ApiProfile {
  if ('protocol' in settings && 'thinkingMode' in settings) {
    return settings;
  }
  return createDefaultApiProfile({
    preset: settings.preset,
    baseUrl: settings.baseUrl,
    apiKey: settings.apiKey,
    model: settings.model,
    summaryModel: settings.summaryModel,
    maxHistoryTurns: settings.maxHistoryTurns,
  });
}

export async function runOpenAiChatCompletion(
  settings: ApiProfile | OpenAiHarnessSettings,
  messages: ChatMessage[],
  opts: { modelOverride?: string; temperature?: number; timeoutMs?: number } = {},
): Promise<string> {
  return runApiChatCompletion(toApiProfile(settings), messages, opts);
}

export async function runOpenAiChatCompletionStream(
  settings: ApiProfile | OpenAiHarnessSettings,
  messages: ChatMessage[],
  opts: {
    modelOverride?: string;
    temperature?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
    onDelta?: (delta: string, accumulated: string) => void;
  } = {},
): Promise<string> {
  return runApiChatCompletionStream(toApiProfile(settings), messages, opts);
}
