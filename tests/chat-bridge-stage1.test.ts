import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildCliAttachmentBlock,
  createChatBridgeMiddleware,
  sanitizeUploadFileName,
} from '../src/server/chat-bridge';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

function invokeMiddleware(
  middleware: (req: IncomingMessage, res: ServerResponse, next: () => void) => void,
  opts: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: Buffer | string;
  },
): Promise<{ statusCode: number; body: string; headers: Record<string, string> }> {
  return new Promise((resolveRes, rejectRes) => {
    const stream = Readable.from(opts.body !== undefined ? [Buffer.isBuffer(opts.body) ? opts.body : Buffer.from(opts.body)] : []);
    const req = Object.assign(stream, {
      method: opts.method,
      url: opts.url,
      headers: Object.fromEntries(
        Object.entries(opts.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
      ),
    }) as unknown as IncomingMessage;

    const resHeaders: Record<string, string> = {};
    const chunks: Buffer[] = [];
    const mockRes = {
      statusCode: 200,
      headersSent: false,
      writableEnded: false,
      setHeader(k: string, v: string) {
        resHeaders[k.toLowerCase()] = String(v);
      },
      write(chunk: Buffer | string) {
        mockRes.headersSent = true;
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        return true;
      },
      end(chunk?: Buffer | string) {
        mockRes.headersSent = true;
        mockRes.writableEnded = true;
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        resolveRes({
          statusCode: mockRes.statusCode,
          body: Buffer.concat(chunks).toString('utf8'),
          headers: resHeaders,
        });
      },
    };
    const res = mockRes as unknown as ServerResponse;

    try {
      middleware(req, res, () => {
        resolveRes({ statusCode: 404, body: 'NOT_HANDLED', headers: resHeaders });
      });
    } catch (err) {
      rejectRes(err);
    }
  });
}

describe('Phase 1: Upload and CLI attachment metadata block', () => {
  it('sanitizes unsafe and traversal filenames', () => {
    expect(sanitizeUploadFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeUploadFileName('C:\\Users\\test\\my<bad>pic?.png')).toBe('my_bad_pic_.png');
    expect(sanitizeUploadFileName('   ')).toBe('upload.bin');
  });

  it('streams >200KB upload to <dataRoot>/uploads/<model>/<ts>-<safeName> bypassing readJsonBody limit', async () => {
    const root = makeTempDir('las-upload-');
    mkdirSync(join(root, 'models', 'flandre', 'spec'), { recursive: true });
    writeFileSync(join(root, 'models', 'flandre', 'spec', 'parts.json'), '{}', 'utf8');

    const { middleware, dispose } = createChatBridgeMiddleware(root);
    try {
      const payload = Buffer.alloc(320 * 1024, 0x61); // 320KB > 200KB readJsonBody limit
      const res = await invokeMiddleware(middleware, {
        method: 'POST',
        url: '/__chat/flandre/upload?name=..%2F..%2Fbig%20shot.png&mime=image%2Fpng',
        headers: { 'x-las-chat': '1', 'content-type': 'image/png' },
        body: payload,
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body) as { id: string; name: string; mime: string; size: number; path: string };
      expect(data.id).toBeTruthy();
      expect(data.name).toBe('big_shot.png');
      expect(data.mime).toBe('image/png');
      expect(data.size).toBe(payload.length);
      expect(data.path).toContain(join('uploads', 'flandre'));
      expect(readFileSync(data.path).length).toBe(payload.length);
    } finally {
      dispose();
    }
  });

  it('builds CLI attachment metadata block without base64', () => {
    const attBlock = buildCliAttachmentBlock([
      {
        id: 'att-1',
        name: 'screenshot.png',
        mime: 'image/png',
        size: 2048,
        path: 'D:\\uploads\\screenshot.png',
        dataUrl: 'data:image/png;base64,SUPER_SECRET_BASE64_SHOULD_NOT_APPEAR',
      },
    ]);
    expect(attBlock).toContain('【用户附加文件】');
    expect(attBlock).toContain('screenshot.png');
    expect(attBlock).toContain('D:\\uploads\\screenshot.png');
    expect(attBlock).not.toContain('SUPER_SECRET_BASE64');
  });
});
