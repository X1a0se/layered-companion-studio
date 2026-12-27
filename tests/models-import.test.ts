import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { PNG } from 'pngjs';
import { extractAndInstallModelZip, sanitizeModelId } from '../src/server/model-importer';

function makeTinyPng(): Uint8Array {
  const png = new PNG({ width: 4, height: 4 });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = 255;
    png.data[i + 1] = 100;
    png.data[i + 2] = 120;
    png.data[i + 3] = 255;
  }
  return new Uint8Array(PNG.sync.write(png));
}

describe('model-importer', () => {
  it('sanitizes model IDs safely', () => {
    expect(sanitizeModelId('My Character!!')).toBe('my-character');
    expect(sanitizeModelId('../evil')).toBe('evil');
    expect(sanitizeModelId('   ')).toBe('custom-model');
  });

  it('rejects zip-slip traversal entries', () => {
    const root = mkdtempSync(join(tmpdir(), 'las-import-evil-'));
    try {
      const tiny = makeTinyPng();
      const partsJson = JSON.stringify({
        canvas: { width: 4, height: 4, source: 'source/base.png' },
        parts: [{ id: 'body', file: 'parts/body.png', zIndex: 1 }],
      });
      const zip = zipSync({
        'spec/parts.json': strToU8(partsJson),
        'source/base.png': tiny,
        'parts/body.png': tiny,
        '../escape.txt': strToU8('nope'),
      });
      expect(() => extractAndInstallModelZip(root, zip, 'test')).toThrow(/不安全/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('extracts nested model zip, packs parts, and creates character config', () => {
    const root = mkdtempSync(join(tmpdir(), 'las-import-ok-'));
    try {
      const tiny = makeTinyPng();
      const partsJson = JSON.stringify({
        canvas: { width: 4, height: 4, source: 'source/base.png' },
        parts: [{ id: 'body', file: 'parts/body.png', zIndex: 1 }],
      });
      const zip = zipSync({
        'my-oc/spec/parts.json': strToU8(partsJson),
        'my-oc/source/base.png': tiny,
        'my-oc/parts/body.png': tiny,
      });
      const res = extractAndInstallModelZip(root, zip);
      expect(res.modelId).toBe('my-oc');
      expect(res.partCount).toBe(1);
      expect(existsSync(join(root, 'models', 'my-oc', 'build', 'manifest.json'))).toBe(true);
      expect(existsSync(join(root, 'characters', 'my-oc.json'))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
