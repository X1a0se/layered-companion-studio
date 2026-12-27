import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, sep } from 'node:path';
import { unzipSync } from 'fflate';
import { packModel } from './pack-model';

export const SAMPLE_FLANDRE_RELEASE_URL =
  'https://github.com/ushifuton/layered-avatar-studio/releases/latest/download/flandre-model.zip';

export interface ImportedModelResult {
  modelId: string;
  filesWritten: number;
  partCount: number;
}

export function sanitizeModelId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'custom-model';
}

function normalizeZipPath(entryPath: string): string {
  return entryPath.replace(/\\/g, '/').replace(/^\/+/, '');
}

/**
 * Safely validates and extracts a Layered Avatar Studio model zip archive into `models/<modelId>/`.
 * Supports archives whose `spec/parts.json` is at:
 *  - `spec/parts.json`
 *  - `<name>/spec/parts.json`
 *  - `models/<name>/spec/parts.json`
 */
export function extractAndInstallModelZip(
  repoRoot: string,
  zipBytes: Uint8Array,
  preferredName?: string,
): ImportedModelResult {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zipBytes);
  } catch (err) {
    throw new Error(`无法解析 ZIP 压缩包: ${(err as Error).message}`);
  }

  const normalizedKeys = Object.keys(entries).map(k => ({ raw: k, norm: normalizeZipPath(k) }));
  const partsJsonEntry = normalizedKeys.find(e =>
    e.norm === 'spec/parts.json' || e.norm.endsWith('/spec/parts.json'),
  );
  if (!partsJsonEntry) {
    throw new Error('压缩包中未找到 spec/parts.json。请确认这是有效的 Layered Avatar Studio 模型包。');
  }

  const prefix = partsJsonEntry.norm.slice(0, partsJsonEntry.norm.length - 'spec/parts.json'.length);
  let inferredName = preferredName?.trim() || '';
  if (!inferredName && prefix) {
    const segs = prefix.replace(/\/+$/, '').split('/').filter(Boolean);
    inferredName = segs[segs.length - 1] || '';
  }
  const modelId = sanitizeModelId(inferredName);

  // Validate parts.json content
  let sourceRel = 'source/base.png';
  try {
    const parsed = JSON.parse(Buffer.from(entries[partsJsonEntry.raw]).toString('utf8')) as {
      canvas?: { source?: string };
    };
    if (typeof parsed?.canvas?.source === 'string' && parsed.canvas.source.trim()) {
      sourceRel = normalizeZipPath(parsed.canvas.source.trim());
    }
  } catch {
    throw new Error('spec/parts.json 格式无效，无法解析 JSON。');
  }

  const relevantFiles: { rel: string; data: Uint8Array }[] = [];
  let partCount = 0;
  let hasSource = false;

  for (const { raw, norm } of normalizedKeys) {
    if (!norm || norm.endsWith('/')) continue;
    if (prefix && !norm.startsWith(prefix)) continue;
    const rel = prefix ? norm.slice(prefix.length) : norm;
    if (!rel) continue;

    // Zip-Slip & unsafe path protection
    if (rel.startsWith('/') || rel.includes('..') || /^[a-zA-Z]:/.test(rel)) {
      throw new Error(`检测到不安全的压缩包路径: ${rel}`);
    }
    // Skip macOS metadata and prebuilt runtime artifacts
    if (rel.startsWith('__MACOSX/') || rel.startsWith('talk/') || rel.endsWith('.DS_Store')) continue;

    if (rel.startsWith('parts/') && rel.endsWith('.png')) partCount++;
    if (rel === sourceRel) hasSource = true;
    relevantFiles.push({ rel, data: entries[raw] });
  }

  if (partCount === 0) {
    throw new Error('模型包中未找到任何 parts/*.png 部件图片。');
  }
  if (!hasSource) {
    throw new Error(`模型包中缺少底图文件 ${sourceRel}（由 spec/parts.json 指定）。`);
  }

  const modelsDir = join(repoRoot, 'models');
  const targetDir = normalize(join(modelsDir, modelId));
  if (!targetDir.startsWith(normalize(modelsDir) + sep)) {
    throw new Error(`非法的模型目录名: ${modelId}`);
  }

  mkdirSync(targetDir, { recursive: true });
  for (const file of relevantFiles) {
    const outPath = normalize(join(targetDir, file.rel));
    if (!outPath.startsWith(targetDir + sep)) {
      throw new Error(`路径越界: ${file.rel}`);
    }
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, file.data);
  }

  // Pack PNGs into build/ immediately so the model is ready on next load
  packModel(targetDir);

  // Create default character config if none exists yet
  const charCfgPath = join(repoRoot, 'characters', `${modelId}.json`);
  if (!existsSync(charCfgPath)) {
    mkdirSync(dirname(charCfgPath), { recursive: true });
    const defaultCfg = {
      id: modelId,
      name: modelId === 'flandre' ? '芙兰朵露' : modelId,
      model: modelId,
      port: 5183,
      urlQuery: '',
      window: { width: 980, height: 860 },
      profileDir: `las-avatar-${modelId}`,
      tts: {
        voice: 'zh-CN-XiaoyiNeural',
        rate: modelId === 'flandre' ? '+6%' : '+0%',
        pitch: modelId === 'flandre' ? '+8Hz' : '+0Hz',
        scale: 1.25,
      },
      memory: {
        consolidateEveryTurns: 6,
        autoRotateTurns: 24,
        autoRotateIdleHours: 6,
        idleConsolidateMinutes: 3,
        maxWorldEvents: 20,
      },
    };
    writeFileSync(charCfgPath, JSON.stringify(defaultCfg, null, 2) + '\n', 'utf8');
  }

  return {
    modelId,
    filesWritten: relevantFiles.length,
    partCount,
  };
}

export async function downloadSampleFlandreModel(repoRoot: string): Promise<ImportedModelResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180_000);
  try {
    const res = await fetch(SAMPLE_FLANDRE_RELEASE_URL, {
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`下载示例模型失败 (HTTP ${res.status})。若网络无法直连 GitHub，可手动下载 flandre-model.zip 后拖入导入区。`);
    }
    const arrayBuf = await res.arrayBuffer();
    return extractAndInstallModelZip(repoRoot, new Uint8Array(arrayBuf), 'flandre');
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      throw new Error('下载超时（>180s），请检查网络或手动下载 flandre-model.zip 后拖入导入区。');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
