import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  API_PRESETS,
  OPENAI_PRESETS,
  defaultHarnessConfig,
  getActiveApiProfile,
  maskApiKey,
  mergeHarnessConfigPure,
  normalizeHarnessConfig,
  sanitizeHarnessConfigPure,
  type HarnessConfigPatch,
} from './api-presets';
import type { GlobalHarnessConfig, SanitizedHarnessConfig } from './types';

export { API_PRESETS, OPENAI_PRESETS, defaultHarnessConfig, getActiveApiProfile, maskApiKey };
export type { HarnessConfigPatch };

export function harnessConfigPath(repoRoot: string): string {
  return join(repoRoot, 'config', 'harness.local.json');
}

export function readGlobalHarnessConfig(repoRoot: string): GlobalHarnessConfig {
  const path = harnessConfigPath(repoRoot);
  if (!existsSync(path)) return defaultHarnessConfig('antigravity');
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) as Partial<GlobalHarnessConfig>;
    return normalizeHarnessConfig(raw, 'antigravity');
  } catch {
    return defaultHarnessConfig('antigravity');
  }
}

export function mergeGlobalHarnessConfig(cur: GlobalHarnessConfig, patch: HarnessConfigPatch): GlobalHarnessConfig {
  return mergeHarnessConfigPure(cur, patch);
}

export function writeGlobalHarnessConfig(repoRoot: string, patch: HarnessConfigPatch): GlobalHarnessConfig {
  const cur = readGlobalHarnessConfig(repoRoot);
  const next = mergeGlobalHarnessConfig(cur, patch);

  const path = harnessConfigPath(repoRoot);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return next;
}

export function sanitizeHarnessConfig(cfg: GlobalHarnessConfig): SanitizedHarnessConfig {
  return sanitizeHarnessConfigPure(cfg);
}
