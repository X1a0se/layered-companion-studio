// Standalone production Node HTTP server for Layered Avatar Studio.
// Mounts the 5 studio middlewares and serves built frontend assets from `dist/`,
// binding strictly to 127.0.0.1 with automatic ephemeral port fallback.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { createModelsMiddleware, type ConnectMiddleware } from './models';
import { createTalkMiddleware } from './talk-inbox';
import { createChatBridgeMiddleware } from './chat-bridge';
import { createPersonaMiddleware } from './persona-store';
import { createStudioSettingsMiddleware } from './settings-store';
import { ensurePortableDataLayout, normalizeStudioPaths, type StudioPaths } from './paths';

const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

export interface StudioServerOptions {
  paths: string | StudioPaths;
  host?: string;
  preferredPort?: number;
  log?: { info: (msg: string) => void; error: (msg: string) => void };
  onRequestShutdown?: () => void;
}

export interface StudioServerHandle {
  server: Server;
  host: string;
  port: number;
  url: string;
  paths: StudioPaths;
  close: () => Promise<void>;
}

function serveDistFile(distDir: string, req: IncomingMessage, res: ServerResponse): void {
  const method = req.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    res.statusCode = 405;
    res.end('Method Not Allowed');
    return;
  }

  let pathname = '/';
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
  } catch {
    res.statusCode = 400;
    res.end('Bad Request');
    return;
  }

  const root = normalize(distDir);
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let target = normalize(join(root, rel));
  if (!target.startsWith(root + sep) && target !== root) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  if (!existsSync(target) || !statSync(target).isFile()) {
    // SPA fallback for routes without a file extension
    if (!extname(rel)) {
      const indexFile = join(root, 'index.html');
      if (existsSync(indexFile) && statSync(indexFile).isFile()) {
        target = indexFile;
      } else {
        res.statusCode = 404;
        res.end('index.html not found');
        return;
      }
    } else {
      res.statusCode = 404;
      res.end('Not Found');
      return;
    }
  }

  const ext = extname(target).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', STATIC_MIME[ext] ?? 'application/octet-stream');
  res.setHeader('Cache-Control', ext === '.html' ? 'no-cache' : 'public, max-age=3600');
  if (method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(target).on('error', err => res.destroy(err)).pipe(res);
}

function listenOnce(server: Server, host: string, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      const addr = server.address();
      if (addr && typeof addr === 'object') resolve(addr.port);
      else reject(new Error('Failed to resolve bound port'));
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

export async function startStudioServer(opts: StudioServerOptions): Promise<StudioServerHandle> {
  const paths = normalizeStudioPaths(opts.paths);
  ensurePortableDataLayout(paths);

  const host = opts.host ?? '127.0.0.1';
  const preferredPort = opts.preferredPort ?? 5183;
  const log = opts.log ?? { info: () => {}, error: (m: string) => console.error(m) };
  const distDir = join(paths.appRoot, 'dist');

  let closeHandle: (() => Promise<void>) | null = null;
  const chatBridge = createChatBridgeMiddleware(paths);
  const middlewares: ConnectMiddleware[] = [
    createModelsMiddleware(paths, log),
    createTalkMiddleware(paths),
    chatBridge.middleware,
    createPersonaMiddleware(paths),
    createStudioSettingsMiddleware(paths, () => {
      if (opts.onRequestShutdown) opts.onRequestShutdown();
      else if (closeHandle) void closeHandle().finally(() => process.exit(0));
    }),
  ];

  const server = createServer((req, res) => {
    let idx = 0;
    const next = () => {
      const mw = middlewares[idx++];
      if (mw) {
        try {
          mw(req, res, next);
        } catch (err) {
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: (err as Error).message }));
          }
        }
      } else {
        serveDistFile(distDir, req, res);
      }
    };
    next();
  });

  let boundPort: number;
  try {
    boundPort = await listenOnce(server, host, preferredPort);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE' && preferredPort !== 0) {
      log.info(`[server] port ${preferredPort} busy, falling back to an available local port`);
      boundPort = await listenOnce(server, host, 0);
    } else {
      chatBridge.dispose();
      throw err;
    }
  }

  let closed = false;
  closeHandle = async () => {
    if (closed) return;
    closed = true;
    chatBridge.dispose();
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    await new Promise<void>(resolve => server.close(() => resolve()));
  };

  return {
    server,
    host,
    port: boundPort,
    url: `http://${host}:${boundPort}`,
    paths,
    close: closeHandle,
  };
}
