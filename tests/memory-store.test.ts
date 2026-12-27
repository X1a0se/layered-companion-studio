import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readMemoryFiles, writeMemoryFiles } from '../src/server/memory-store';

describe('memory-store readMemoryFiles / writeMemoryFiles', () => {
  it('initializes default memory files and persists partial or full edits', () => {
    const root = mkdtempSync(join(tmpdir(), 'las-mem-'));
    try {
      const initial = readMemoryFiles(root, 'flandre', 'Flandre');
      expect(initial.charMemory).toContain('Flandre');
      expect(initial.userProfile.length).toBeGreaterThan(0);
      expect(initial.worldEvents.length).toBeGreaterThan(0);

      const updated = writeMemoryFiles(root, 'flandre', 'Flandre', {
        charMemory: '# Custom Memory\n- Loves pudding',
        userProfile: '# User\n- Name: Alice',
      });
      expect(updated.charMemory).toBe('# Custom Memory\n- Loves pudding\n');
      expect(updated.userProfile).toBe('# User\n- Name: Alice\n');
      expect(updated.worldEvents).toBe(initial.worldEvents);

      const updated2 = writeMemoryFiles(root, 'flandre', 'Flandre', {
        worldEvents: '# Events\n- [12-27] Tea party',
      });
      expect(updated2.worldEvents).toBe('# Events\n- [12-27] Tea party\n');
      expect(updated2.charMemory).toBe('# Custom Memory\n- Loves pudding\n');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
