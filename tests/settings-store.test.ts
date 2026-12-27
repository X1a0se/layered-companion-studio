import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readStudioSettings, writeStudioSettings } from '../src/server/settings-store';

describe('settings-store', () => {
  it('returns default zh language when no file exists and persists patches', () => {
    const root = mkdtempSync(join(tmpdir(), 'las-settings-'));
    try {
      expect(readStudioSettings(root).language).toBe('zh');
      const saved = writeStudioSettings(root, {
        language: 'ja',
        brightness: 1.15,
        physIntensity: 1.4,
        toggles: { breath: true, blink: false },
      });
      expect(saved.language).toBe('ja');
      expect(saved.brightness).toBe(1.15);

      const merged = writeStudioSettings(root, {
        toggles: { gaze: true },
      });
      expect(merged.language).toBe('ja');
      expect(merged.toggles).toEqual({ breath: true, blink: false, gaze: true });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
