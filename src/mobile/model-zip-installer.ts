// Pure-browser .zip model importer for Android APK using fflate.
// Supports both pre-packed model zips (containing valid build/manifest.json + build/parts/*.png)
// and raw model zips (containing spec/parts.json + parts/*.png, packed on-device via Canvas
// with opaque bounding-box cropping and alpha profiles matching src/server/pack-model.ts).
import { unzip, type Unzipped } from 'fflate';
import type { PackedManifest, PackedPart } from '../server/pack-model';
import {
  deleteImportedModel,
  getAllImportedModelFiles,
  getImportedModelFile,
  saveImportedModel,
} from './storage';

export const MOBILE_PROFILE_COLUMNS = 24;
const CROP_PAD = 2;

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

/** Reads PNG width and height directly from the IHDR chunk without decoding pixels. */
export function readPngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.byteLength < 24) return null;
  // PNG signature + IHDR chunk type at bytes 12..15
  if (
    bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47 ||
    bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (width === 0 || height === 0) return null;
  return { width, height };
}

/**
 * Computes the padded opaque bounding box (`rect: [x, y, w, h]`) and coarse per-column
 * alpha profile (`profile: { x, top, bottom }`) for a full-canvas RGBA image, matching
 * `src/server/pack-model.ts` so `autorig.ts` and `autorig-swap.ts` produce identical rigs.
 */
export function computePartCropAndProfile(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): Pick<PackedPart, 'rect' | 'profile'> {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;

  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (rgba[row + x * 4 + 3] > 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }

  if (x1 < 0) {
    x0 = 0;
    y0 = 0;
    x1 = 0;
    y1 = 0;
  }
  x0 = Math.max(0, x0 - CROP_PAD);
  y0 = Math.max(0, y0 - CROP_PAD);
  x1 = Math.min(width - 1, x1 + CROP_PAD);
  y1 = Math.min(height - 1, y1 + CROP_PAD);
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;

  const xs: number[] = [];
  const top: (number | null)[] = [];
  const bottom: (number | null)[] = [];
  const band = Math.max(1, Math.floor(w / MOBILE_PROFILE_COLUMNS / 2));

  for (let i = 0; i < MOBILE_PROFILE_COLUMNS; i++) {
    const cx = Math.round(x0 + (w - 1) * (i / (MOBILE_PROFILE_COLUMNS - 1)));
    let t: number | null = null;
    let b: number | null = null;
    const bx0 = Math.max(x0, cx - band);
    const bx1 = Math.min(x1, cx + band);
    for (let y = y0; y <= y1; y++) {
      const row = y * width * 4;
      for (let x = bx0; x <= bx1; x++) {
        if (rgba[row + x * 4 + 3] > 127) {
          if (t === null) t = y;
          b = y;
          break;
        }
      }
    }
    xs.push(cx);
    top.push(t);
    bottom.push(b);
  }

  return {
    rect: [x0, y0, w, h],
    profile: { x: xs, top, bottom },
  };
}

/** Validates that a pre-packed `build/manifest.json` has the fields required by the engine. */
export function isValidPackedManifest(raw: unknown): raw is PackedManifest {
  if (!raw || typeof raw !== 'object') return false;
  const m = raw as Record<string, unknown>;
  const c = m.canvas as Record<string, unknown> | undefined;
  if (
    !c ||
    typeof c.width !== 'number' || !Number.isFinite(c.width) || c.width <= 0 ||
    typeof c.height !== 'number' || !Number.isFinite(c.height) || c.height <= 0
  ) {
    return false;
  }
  if (!m.parts || typeof m.parts !== 'object') return false;
  const entries = Object.values(m.parts as Record<string, unknown>);
  if (entries.length === 0) return false;
  for (const part of entries) {
    if (!part || typeof part !== 'object') return false;
    const p = part as Record<string, unknown>;
    if (typeof p.file !== 'string' || !p.file) return false;
    if (
      !Array.isArray(p.rect) ||
      p.rect.length !== 4 ||
      !p.rect.every((v): v is number => typeof v === 'number' && Number.isFinite(v))
    ) {
      return false;
    }
  }
  return true;
}

interface CanvasPair {
  scratch: HTMLCanvasElement;
  scratchCtx: CanvasRenderingContext2D;
  crop: HTMLCanvasElement;
  cropCtx: CanvasRenderingContext2D;
}

function createCanvasPair(): CanvasPair {
  const scratch = document.createElement('canvas');
  const scratchCtx = scratch.getContext('2d', { willReadFrequently: true });
  const crop = document.createElement('canvas');
  const cropCtx = crop.getContext('2d');
  if (!scratchCtx || !cropCtx) {
    throw new Error('当前环境无法创建 2D Canvas 用于模型图片打包');
  }
  return { scratch, scratchCtx, crop, cropCtx };
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('Canvas 导出 PNG 失败'));
    }, 'image/png');
  });
}

async function decodeImageBitmap(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { colorSpaceConversion: 'none' });
  } catch {
    return await createImageBitmap(blob);
  }
}

async function cropPartOnCanvas(
  blob: Blob,
  canvases: CanvasPair,
): Promise<{
  croppedBlob: Blob;
  rect: [number, number, number, number];
  profile: { x: number[]; top: (number | null)[]; bottom: (number | null)[] };
  width: number;
  height: number;
}> {
  const bmp = await decodeImageBitmap(blob);
  const width = bmp.width;
  const height = bmp.height;

  if (canvases.scratch.width !== width || canvases.scratch.height !== height) {
    canvases.scratch.width = width;
    canvases.scratch.height = height;
  }
  canvases.scratchCtx.clearRect(0, 0, width, height);
  canvases.scratchCtx.drawImage(bmp, 0, 0);
  bmp.close();

  const imgData = canvases.scratchCtx.getImageData(0, 0, width, height);
  const { rect, profile } = computePartCropAndProfile(imgData.data, width, height);
  const [x0, y0, w, h] = rect;

  // If the opaque area covers the entire canvas, reuse the original PNG blob directly.
  let croppedBlob: Blob;
  if (x0 === 0 && y0 === 0 && w === width && h === height) {
    croppedBlob = blob;
  } else {
    canvases.crop.width = w;
    canvases.crop.height = h;
    canvases.cropCtx.clearRect(0, 0, w, h);
    canvases.cropCtx.drawImage(canvases.scratch, x0, y0, w, h, 0, 0, w, h);
    croppedBlob = await canvasToPngBlob(canvases.crop);
  }

  return { croppedBlob, rect, profile, width, height };
}

interface RawPartsSpec {
  canvas?: {
    width?: number;
    height?: number;
    recommended?: [number, number];
    source?: string;
  };
  parts?: Array<{
    id: string;
    file?: string;
    zIndex?: number | null;
  }>;
}

export function resolveCanvasDimensions(
  specCanvas: RawPartsSpec['canvas'],
  baseBytes?: Uint8Array,
  fallbackPartDims?: { width: number; height: number } | null,
): { width: number; height: number } {
  const fromBase = baseBytes ? readPngDimensions(baseBytes) : null;
  if (fromBase) return fromBase;
  if (
    typeof specCanvas?.width === 'number' && Number.isFinite(specCanvas.width) && specCanvas.width > 0 &&
    typeof specCanvas?.height === 'number' && Number.isFinite(specCanvas.height) && specCanvas.height > 0
  ) {
    return { width: specCanvas.width, height: specCanvas.height };
  }
  if (
    Array.isArray(specCanvas?.recommended) &&
    specCanvas.recommended.length === 2 &&
    typeof specCanvas.recommended[0] === 'number' && specCanvas.recommended[0] > 0 &&
    typeof specCanvas.recommended[1] === 'number' && specCanvas.recommended[1] > 0
  ) {
    return { width: specCanvas.recommended[0], height: specCanvas.recommended[1] };
  }
  if (fallbackPartDims) return fallbackPartDims;
  throw new Error('无法确定模型画布尺寸，请检查 spec/parts.json 与底图 PNG');
}

async function packModelFilesOnCanvas(
  modelId: string,
  spec: RawPartsSpec,
  files: Record<string, Blob>,
  rawBaseBytes?: Uint8Array,
): Promise<{ manifest: PackedManifest; partCount: number }> {
  const now = Date.now();
  const manifestParts: Record<string, PackedPart> = {};
  const missing: string[] = [];
  const canvases = createCanvasPair();

  let packedPartCount = 0;
  let firstPartDims: { width: number; height: number } | null = null;
  try {
    for (const part of spec.parts ?? []) {
      // Groups and reference layers have zIndex === null and are not drawn
      if (part.zIndex === null) continue;
      const partRel = part.file || `parts/${part.id}.png`;
      // Support both raw `parts/<id>.png` and legacy v1.1.0 duplicate `build/<id>.png`
      const blob = files[partRel] ?? files[`build/${part.id}.png`];
      if (!blob) {
        missing.push(part.id);
        continue;
      }
      const cropped = await cropPartOnCanvas(blob, canvases);
      if (!firstPartDims) firstPartDims = { width: cropped.width, height: cropped.height };

      const buildRel = `build/parts/${part.id}.png`;
      files[buildRel] = cropped.croppedBlob;
      manifestParts[part.id] = {
        file: buildRel,
        rect: cropped.rect,
        profile: cropped.profile,
        mtime: now,
      };
      packedPartCount++;

      // Remove uncropped full-canvas source part and legacy v1.1.0 build/<id>.png duplicates
      if (partRel.startsWith('parts/')) {
        delete files[partRel];
      }
      if (files[`build/${part.id}.png`]) {
        delete files[`build/${part.id}.png`];
      }
    }
  } finally {
    // Release canvas backing buffers promptly on mobile
    canvases.scratch.width = 0;
    canvases.scratch.height = 0;
    canvases.crop.width = 0;
    canvases.crop.height = 0;
  }

  if (packedPartCount === 0) {
    throw new Error('模型包中未找到任何可绘制的 parts/*.png 部件图片');
  }

  const baseFile = spec.canvas?.source && files[spec.canvas.source] ? spec.canvas.source : '';
  let baseBytes = rawBaseBytes;
  if (!baseBytes && baseFile && files[baseFile]) {
    baseBytes = new Uint8Array(await files[baseFile].arrayBuffer());
  }
  const canvasDims = resolveCanvasDimensions(spec.canvas, baseBytes, firstPartDims);

  const manifest: PackedManifest = {
    model: modelId,
    canvas: canvasDims,
    parts: manifestParts,
    missing,
    base: baseFile,
  };
  files['build/manifest.json'] = new Blob([JSON.stringify(manifest)], { type: 'application/json' });
  return { manifest, partCount: packedPartCount };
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
    if (rel.startsWith('__MACOSX/') || rel.startsWith('talk/') || rel.endsWith('.DS_Store')) continue;
    const data = entries[fullPath];
    rawByRel.set(rel, data);
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    files[rel] = new Blob([copy.buffer], { type: mimeOf(rel) });
  }

  const specText = new TextDecoder('utf-8').decode(rawByRel.get('spec/parts.json')!);
  const spec = JSON.parse(specText.replace(/^\uFEFF/, '')) as RawPartsSpec;

  // Check if the zip already includes a valid pre-packed build/manifest.json whose part files exist.
  let hasValidPrepackedManifest = false;
  const existingManifestRaw = rawByRel.get('build/manifest.json');
  if (existingManifestRaw) {
    try {
      const parsed = JSON.parse(new TextDecoder('utf-8').decode(existingManifestRaw).replace(/^\uFEFF/, ''));
      if (isValidPackedManifest(parsed)) {
        const allPartsExist = Object.values(parsed.parts).every(p => Boolean(files[p.file]));
        if (allPartsExist) hasValidPrepackedManifest = true;
      }
    } catch {
      hasValidPrepackedManifest = false;
    }
  }

  let packedPartCount = 0;

  if (!hasValidPrepackedManifest) {
    const baseFile = spec.canvas?.source && files[spec.canvas.source] ? spec.canvas.source : '';
    const packed = await packModelFilesOnCanvas(
      modelId,
      spec,
      files,
      baseFile ? rawByRel.get(baseFile) : undefined,
    );
    packedPartCount = packed.partCount;
  } else {
    packedPartCount = (spec.parts ?? []).filter(p => p.zIndex !== null).length;
  }

  await saveImportedModel({
    id: modelId,
    installedAt: new Date().toISOString(),
    files,
  });

  return { modelId, partCount: packedPartCount };
}

const repairInFlight = new Map<string, Promise<'valid' | 'repaired' | 'corrupted'>>();

/**
 * Validates a model stored in IndexedDB and automatically re-packs legacy v1.1.0 models
 * (whose `build/manifest.json` used `box`/`size` instead of `rect`/`profile` or had an empty `canvas`).
 * If the stored model cannot be repaired, removes the corrupted entry so the user can re-import cleanly.
 */
export function repairStoredModelIfNeeded(modelId: string): Promise<'valid' | 'repaired' | 'corrupted'> {
  const existing = repairInFlight.get(modelId);
  if (existing) return existing;

  const job = (async (): Promise<'valid' | 'repaired' | 'corrupted'> => {
    const manifestBlob = await getImportedModelFile(modelId, 'build/manifest.json');
    if (manifestBlob) {
      try {
        const parsed = JSON.parse((await manifestBlob.text()).replace(/^\uFEFF/, ''));
        if (isValidPackedManifest(parsed)) {
          return 'valid';
        }
      } catch {
        // fall through to repair
      }
    }

    const files = await getAllImportedModelFiles(modelId);
    const specBlob = files['spec/parts.json'];
    if (!specBlob) {
      await deleteImportedModel(modelId);
      return 'corrupted';
    }

    try {
      const spec = JSON.parse((await specBlob.text()).replace(/^\uFEFF/, '')) as RawPartsSpec;
      await packModelFilesOnCanvas(modelId, spec, files);
      await saveImportedModel({
        id: modelId,
        installedAt: new Date().toISOString(),
        files,
      });
      return 'repaired';
    } catch {
      await deleteImportedModel(modelId);
      return 'corrupted';
    }
  })().finally(() => {
    repairInFlight.delete(modelId);
  });

  repairInFlight.set(modelId, job);
  return job;
}
