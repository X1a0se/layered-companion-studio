// Pure-browser .zip model importer for Android APK using fflate.
// Supports both pre-packed model zips (containing build/manifest.json + build/*.png)
// and raw model zips (containing spec/parts.json + parts/*.png, packed on-device via Canvas).
import { unzip, type Unzipped } from 'fflate';
import { saveImportedModel } from './storage';

function unzipAsync(zipBytes: Uint8Array): Promise<Unzipped> {
  return new Promise((resolve, reject) => {
    unzip(zipBytes, (err, data) => {
      if (err) reject(err);
      else resolve(data);
    });
  });
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.md': 'text/markdown; charset=utf-8',
};

function mimeOf(path: string): string {
  const dot = path.lastIndexOf('.');
  return dot >= 0 ? (MIME_BY_EXT[path.slice(dot).toLowerCase()] ?? 'application/octet-stream') : 'application/octet-stream';
}

function sanitizeModelId(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || `model-${Date.now().toString(36)}`;
}

async function getPngDimensions(blob: Blob): Promise<{ w: number; h: number }> {
  const bmp = await createImageBitmap(blob);
  const dims = { w: bmp.width, h: bmp.height };
  bmp.close();
  return dims;
}

export async function installModelZipOnMobile(
  zipBytes: Uint8Array,
  preferredName?: string,
): Promise<{ modelId: string; partCount: number }> {
  const entries = await unzipAsync(zipBytes);
  const paths = Object.keys(entries).map(p => p.replace(/\\/g, '/').replace(/^\/+/, ''));

  // Locate spec/parts.json (may be at root or inside a single top-level folder)
  const specEntry = paths.find(p => p === 'spec/parts.json' || p.endsWith('/spec/parts.json'));
  if (!specEntry) {
    throw new Error('ZIP 中未找到 spec/parts.json，请确认是否为有效的 Layered Avatar 模型包');
  }
  const prefix = specEntry.slice(0, specEntry.length - 'spec/parts.json'.length);
  const inferredName = prefix ? prefix.replace(/\/+$/, '').split('/').pop() ?? '' : '';
  const modelId = sanitizeModelId(preferredName || inferredName || 'custom');

  const files: Record<string, Blob> = {};
  const rawByRel = new Map<string, Uint8Array>();

  for (const fullPath of Object.keys(entries)) {
    const norm = fullPath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!norm.startsWith(prefix) || norm.endsWith('/')) continue;
    const rel = norm.slice(prefix.length);
    if (!rel || rel.includes('..')) continue;
    const data = entries[fullPath];
    rawByRel.set(rel, data);
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    files[rel] = new Blob([copy.buffer], { type: mimeOf(rel) });
  }

  const specText = new TextDecoder('utf-8').decode(rawByRel.get('spec/parts.json')!);
  const spec = JSON.parse(specText.replace(/^\uFEFF/, '')) as {
    canvas: { width: number; height: number; source?: string };
    parts: Array<{ id: string; file?: string; z?: number }>;
  };

  // If the zip doesn't already include build/manifest.json, build a lightweight runtime manifest
  // pointing directly to the unpacked part PNGs so the model loads immediately without a Node server!
  if (!rawByRel.has('build/manifest.json')) {
    const now = Date.now();
    const manifestParts: Record<string, {
      file: string;
      box: [number, number, number, number];
      size: [number, number];
      mtime: number;
    }> = {};

    for (const part of spec.parts ?? []) {
      const partRel = part.file || `parts/${part.id}.png`;
      const blob = files[partRel];
      if (!blob) continue;
      const buildRel = `build/${part.id}.png`;
      files[buildRel] = blob;
      const { w, h } = await getPngDimensions(blob);
      manifestParts[part.id] = {
        file: buildRel,
        box: [0, 0, w, h],
        size: [w, h],
        mtime: now,
      };
    }

    const baseFile = spec.canvas.source && files[spec.canvas.source] ? spec.canvas.source : '';
    const manifest = {
      version: 1,
      canvas: { width: spec.canvas.width, height: spec.canvas.height },
      base: baseFile,
      parts: manifestParts,
    };
    files['build/manifest.json'] = new Blob([JSON.stringify(manifest)], { type: 'application/json' });
  }

  await saveImportedModel({
    id: modelId,
    installedAt: new Date().toISOString(),
    files,
  });

  return { modelId, partCount: spec.parts?.length ?? 0 };
}
