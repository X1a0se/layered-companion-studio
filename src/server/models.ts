// Dev-server plugin: serves models/<name>/ read-only to the studio, keeps packed parts (build/)
// fresh, and provides model import endpoints (zip upload, one-click sample download, and guide).
import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';
import { packModel } from './pack-model';
import { downloadSampleFlandreModel, extractAndInstallModelZip, SAMPLE_FLANDRE_RELEASE_URL } from './model-importer';
import { normalizeStudioPaths, type StudioPaths } from './paths';

const TYPES: Record<string, string> = { '.png': 'image/png', '.json': 'application/json', '.md': 'text/markdown; charset=utf-8' };
const ALLOWED = [/^build\//, /^spec\/parts\.json$/, /^source\/base(-\d+)?\.png$/, /^rig\.layered\.json$/];
export const isServed = (rel: string): boolean => ALLOWED.some(r => r.test(rel));

const MAX_ZIP_BYTES = 200 * 1024 * 1024; // 200 MB

/** Folders of `modelsDir` with a parts list, its base picture and at least one part image (a public clone has specs without images). */
export function listModels(modelsDir: string): string[] {
  if (!existsSync(modelsDir)) return [];
  return readdirSync(modelsDir).filter(name => {
    const dir = join(modelsDir, name);
    if (!/^[\w-]+$/.test(name) || !existsSync(join(dir, 'spec/parts.json')) || !existsSync(join(dir, 'parts'))) return false;
    try {
      const source = (JSON.parse(readFileSync(join(dir, 'spec/parts.json'), 'utf8')) as { canvas: { source: string } }).canvas.source;
      return existsSync(join(dir, source)) && readdirSync(join(dir, 'parts')).some(f => f.endsWith('.png'));
    } catch { return false; }
  }).sort();
}

async function readBinaryBody(req: IncomingMessage, maxBytes: number): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) throw new Error('上传文件超过 200MB 限制');
    chunks.push(buf);
  }
  return new Uint8Array(Buffer.concat(chunks, total));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 50_000) throw new Error('请求内容过长');
  }
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

export type ConnectMiddleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;

export function createModelsMiddleware(
  rootOrPaths: string | StudioPaths,
  log: { info: (msg: string) => void; error: (msg: string) => void } = console,
): ConnectMiddleware {
  const paths = normalizeStudioPaths(rootOrPaths);
  const modelsDir = join(paths.dataRoot, 'models');
  for (const name of existsSync(modelsDir) ? readdirSync(modelsDir) : []) {
    const dir = join(modelsDir, name);
    if (existsSync(join(dir, 'spec/parts.json'))) {
      try { packModel(dir, m => log.info(`[models] ${name}: ${m}`)); }
      catch (e) { log.error(`[models] ${name}: ${(e as Error).message}`); }
    }
  }
  return (req, res, next) => {
    const urlObj = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = urlObj.pathname;

    const json = (code: number, payload: unknown) => {
      res.statusCode = code;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'GET' && pathname === '/models/index.json') {
      return json(200, listModels(modelsDir));
    }

    if (req.method === 'GET' && pathname === '/__models/guide') {
      const guidePath = join(paths.resourcesRoot, 'docs', 'NanoBanana3-立绘拆分指南与提示词.md');
      const licenseCandidates = [
        join(modelsDir, 'flandre', 'MODEL_LICENSE.md'),
        join(paths.resourcesRoot, 'docs', 'MODEL_LICENSE.md'),
        join(paths.dataRoot, 'MODEL_LICENSE.md'),
      ];
      const licensePath = licenseCandidates.find(p => existsSync(p));
      return json(200, {
        guideMarkdown: existsSync(guidePath) ? readFileSync(guidePath, 'utf8') : '',
        sampleLicenseMarkdown: licensePath ? readFileSync(licensePath, 'utf8') : '',
        sampleReleaseUrl: SAMPLE_FLANDRE_RELEASE_URL,
        installedModels: listModels(modelsDir),
      });
    }

    if (req.method === 'POST' && pathname === '/__models/import-zip') {
      if (!req.headers['x-las-chat']) return json(405, { error: '仅限前端页面调用' });
      void (async () => {
        const preferredName = urlObj.searchParams.get('name') ?? undefined;
        const bytes = await readBinaryBody(req, MAX_ZIP_BYTES);
        if (bytes.length === 0) return json(400, { error: '未接收到 ZIP 文件内容' });
        const result = extractAndInstallModelZip(paths.dataRoot, bytes, preferredName);
        json(200, { ok: true, ...result, models: listModels(modelsDir) });
      })().catch(err => {
        if (!res.headersSent) json(400, { error: (err as Error).message });
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/__models/download-sample') {
      if (!req.headers['x-las-chat']) return json(405, { error: '仅限前端页面调用' });
      void (async () => {
        const body = await readJsonBody(req);
        if (body.acceptedLicense !== true) {
          return json(400, { error: '请先阅读并勾选同意 MODEL_LICENSE.md 使用条款' });
        }
        const result = await downloadSampleFlandreModel(paths.dataRoot);
        json(200, { ok: true, ...result, models: listModels(modelsDir) });
      })().catch(err => {
        if (!res.headersSent) json(500, { error: (err as Error).message });
      });
      return;
    }

    const m = /^\/models\/([\w-]+)\/(.+)$/.exec(pathname);
    if (!m || req.method !== 'GET') return next();
    const [, name, rel] = m;
    if (!isServed(rel)) { res.statusCode = 404; return res.end(); }
    const dir = join(modelsDir, name);
    const file = normalize(join(dir, rel));
    if (!file.startsWith(dir + sep)) { res.statusCode = 403; return res.end(); }
    if (rel === 'build/manifest.json') {
      try { packModel(dir, msg => log.info(`[models] ${name}: ${msg}`)); }
      catch (e) { res.statusCode = 500; return res.end((e as Error).message); }
    }
    if (!existsSync(file) || !statSync(file).isFile()) { res.statusCode = 404; return res.end(); }
    const ext = file.slice(file.lastIndexOf('.'));
    res.setHeader('Content-Type', TYPES[ext] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    createReadStream(file).pipe(res);
  };
}

export function modelsPlugin(root: string): Plugin {
  return {
    name: 'las-models',
    configureServer(server) {
      server.middlewares.use(createModelsMiddleware(root, server.config.logger));
    },
  };
}
