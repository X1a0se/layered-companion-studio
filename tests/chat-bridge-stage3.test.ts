import { existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChatBridgeMiddleware, OrderedTtsPipeline } from '../src/server/chat-bridge';
import {
  buildCliArgs,
  CLI_CATALOG,
  runSpawn,
  writeGlobalHarnessConfig,
} from '../src/server/harness';
import { appendHistoryTurn, readHistoryRange } from '../src/server/memory-store';
import {
  cleanupInboxBatch,
  deliverSegmentToInbox,
  encodePcm16Wav,
  type SynthesizedSpeechSegment,
} from '../src/server/voice/say';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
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

function makeFakeSegment(inboxDir: string, text: string): SynthesizedSpeechSegment {
  const wav = encodePcm16Wav(new Float32Array(240), 24000);
  return {
    model: 'flandre',
    inboxDir,
    wav,
    vowels: { version: 1, rate: 100, vowels: 'aiueo', w: [[1, 0, 0, 0, 0]], vol: [0.5], close: [0] },
    metaPayload: { text, speaker: '芙兰朵露' },
    duration: 0.01,
    spokenText: text,
    displayText: text,
  };
}

describe('Phase 3: Ordered parallel TTS pipeline & inbox batch cleanup', () => {
  it('synthesizes sentences in parallel but delivers strictly in index order (0 -> 1 -> 2)', async () => {
    const root = makeTempDir('las-tts-order-');
    const inboxDir = join(root, 'models', 'flandre', 'talk', 'inbox');
    const batchId = '1700000000000-1234';

    const synthOrder: number[] = [];
    const deliverOrder: number[] = [];
    // Deliberately make sentence 0 slowest and sentence 2 fastest
    const delays = [70, 25, 5];

    const pipeline = new OrderedTtsPipeline({
      dataRoot: root,
      batchId,
      characterId: 'flandre',
      model: 'flandre',
      speaker: '芙兰朵露',
      synthesizeFn: async (_dataRoot, opts) => {
        const idx = opts.index ?? 0;
        synthOrder.push(idx);
        await new Promise(r => setTimeout(r, delays[idx] ?? 5));
        return makeFakeSegment(inboxDir, opts.text);
      },
      deliverFn: (seg, opts) => {
        deliverOrder.push(opts.index);
        return deliverSegmentToInbox(seg, opts);
      },
    });

    pipeline.enqueue({ index: 0, displayText: '第一句。', spokenText: '第一句。', cue: { t: 0, expression: 'shy' } });
    pipeline.enqueue({ index: 1, displayText: '第二句！', spokenText: '第二句！', cue: { t: 0, expression: 'smile' } });
    pipeline.enqueue({ index: 2, displayText: '第三句？', spokenText: '第三句？', cue: null });

    const res = await pipeline.waitAll();
    expect(res.enqueuedCount).toBe(3);
    expect(res.deliveredCount).toBe(3);
    expect(res.warnings).toEqual([]);
    expect(synthOrder).toEqual([0, 1, 2]);
    expect(deliverOrder).toEqual([0, 1, 2]);

    const wavFiles = readdirSync(inboxDir).filter(f => f.endsWith('.wav')).sort();
    expect(wavFiles).toEqual([
      `say-${batchId}-0000.wav`,
      `say-${batchId}-0001.wav`,
      `say-${batchId}-0002.wav`,
    ]);
    // Check companion .vowels.json and .json exist for every delivered segment
    for (const i of ['0000', '0001', '0002']) {
      expect(existsSync(join(inboxDir, `say-${batchId}-${i}.vowels.json`))).toBe(true);
      expect(existsSync(join(inboxDir, `say-${batchId}-${i}.json`))).toBe(true);
    }

    // Cleanup removes only this batch's files
    writeFileSync(join(inboxDir, 'say-other-batch-0000.wav'), Buffer.from('keep'));
    const removed = cleanupInboxBatch(root, 'flandre', batchId);
    expect(removed).toBe(9);
    expect(readdirSync(inboxDir)).toEqual(['say-other-batch-0000.wav']);
  });

  it('isolates single-sentence TTS failure without blocking subsequent sentences', async () => {
    const root = makeTempDir('las-tts-fail-');
    const inboxDir = join(root, 'models', 'flandre', 'talk', 'inbox');
    const deliverOrder: number[] = [];

    const pipeline = new OrderedTtsPipeline({
      dataRoot: root,
      batchId: '1700000000001-5678',
      characterId: 'flandre',
      model: 'flandre',
      synthesizeFn: async (_dataRoot, opts) => {
        if (opts.index === 1) throw new Error('network blip');
        return makeFakeSegment(inboxDir, opts.text);
      },
      deliverFn: (seg, opts) => {
        deliverOrder.push(opts.index);
        return deliverSegmentToInbox(seg, opts);
      },
    });

    pipeline.enqueue({ index: 0, displayText: '第一句。', spokenText: '第一句。', cue: null });
    pipeline.enqueue({ index: 1, displayText: '第二句。', spokenText: '第二句。', cue: null });
    pipeline.enqueue({ index: 2, displayText: '第三句。', spokenText: '第三句。', cue: null });

    const res = await pipeline.waitAll();
    expect(res.deliveredCount).toBe(2);
    expect(deliverOrder).toEqual([0, 2]);
    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0]).toContain('network blip');
  });
});

describe('Phase 3: CLI catalog, companion-safe CLI args, and abortable runSpawn', () => {
  it('exposes CLI catalog on /__chat/harness/status without agent capabilities', async () => {
    for (const cli of CLI_CATALOG) {
      expect(typeof cli.supportsResume).toBe('boolean');
    }

    const root = makeTempDir('las-harness-caps-');
    const { middleware, dispose } = createChatBridgeMiddleware(root);
    try {
      const res = await invokeMiddleware(middleware, {
        method: 'GET',
        url: '/__chat/harness/status',
      });
      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body) as { detectedClis: Array<{ kind: string; supportsResume: boolean }> };
      const codex = data.detectedClis.find(c => c.kind === 'codex');
      const claude = data.detectedClis.find(c => c.kind === 'claude-code');
      const agy = data.detectedClis.find(c => c.kind === 'antigravity');
      expect(codex?.supportsResume).toBe(false);
      expect(claude?.supportsResume).toBe(true);
      expect(agy?.supportsResume).toBe(true);
    } finally {
      dispose();
    }
  });

  it('builds safe companion-mode CLI arguments for codex, claude-code, antigravity, gemini-cli, and deepseek-harness', () => {
    const codexArgs = buildCliArgs('codex', { prompt: 'hi' });
    expect(codexArgs).toContain('--sandbox');
    expect(codexArgs).toContain('read-only');
    expect(codexArgs).not.toContain('--full-auto');

    const claudeArgs = buildCliArgs('claude-code', { prompt: 'hi', sessionId: 'sess-1' });
    expect(claudeArgs).toContain('--tools');
    expect(claudeArgs).toContain('');
    expect(claudeArgs).toContain('--resume');
    expect(claudeArgs).not.toContain('bypassPermissions');

    const agyArgs = buildCliArgs('antigravity', { prompt: 'hi', sessionId: 'conv-1' });
    expect(agyArgs).toContain('-r');
    expect(agyArgs).not.toContain('--dangerously-skip-permissions');

    const geminiArgs = buildCliArgs('gemini-cli', { prompt: 'hi' });
    expect(geminiArgs).not.toContain('--yolo');

    const dshArgs = buildCliArgs('deepseek-harness', { prompt: 'hi' });
    expect(dshArgs).toContain('--approval-policy');
    expect(dshArgs).toContain('never');
    expect(dshArgs).not.toContain('workspace-write');
  });

  it('streams stdout lines via onStdoutLine and kills child process on AbortSignal', async () => {
    const lines: string[] = [];
    const okRes = await runSpawn(process.execPath, ['-e', 'console.log("line1"); console.log("line2");'], {
      cwd: process.cwd(),
      onStdoutLine: l => lines.push(l),
    });
    expect(okRes.code).toBe(0);
    expect(lines).toEqual(['line1', 'line2']);

    const ac = new AbortController();
    const start = Date.now();
    const p = runSpawn(process.execPath, ['-e', 'setTimeout(() => console.log("never"), 30000);'], {
      cwd: process.cwd(),
      signal: ac.signal,
    });
    setTimeout(() => ac.abort(), 80);
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(Date.now() - start).toBeLessThan(3000);
  });
});

describe('Phase 3: /__chat/:model/abort and regenerate: true', () => {
  it('regenerates the last turn without duplicating history.jsonl entries', async () => {
    const root = makeTempDir('las-regen-');
    mkdirSync(join(root, 'models', 'flandre', 'spec'), { recursive: true });
    writeFileSync(join(root, 'models', 'flandre', 'spec', 'parts.json'), '{}', 'utf8');
    writeGlobalHarnessConfig(root, {
      kind: 'openai-compatible',
      openai: {
        baseUrl: 'https://mock.local/v1',
        apiKey: 'test-key',
        model: 'mock-model',
      },
    });

    appendHistoryTurn(root, 'flandre', '第一轮问题', '第一轮回答');
    appendHistoryTurn(root, 'flandre', '第二轮问题', '旧的第二轮回答');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '[expr:smile,motion:nod] （点点头）全新的第二轮回答！' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const { middleware, dispose } = createChatBridgeMiddleware(root);
    try {
      const res = await invokeMiddleware(middleware, {
        method: 'POST',
        url: '/__chat/flandre/send',
        headers: { 'x-las-chat': '1', 'content-type': 'application/json' },
        body: JSON.stringify({ regenerate: true, stream: false }),
      });
      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body) as { response: string };
      expect(data.response).toBe('（点点头）全新的第二轮回答！');

      const { entries } = readHistoryRange(root, 'flandre', 0);
      expect(entries).toHaveLength(2);
      expect(entries[0].user).toBe('第一轮问题');
      expect(entries[1].user).toBe('第二轮问题');
      expect(entries[1].assistant).toBe('（点点头）全新的第二轮回答！');
    } finally {
      dispose();
    }
  });

  it('aborts an active SSE turn via POST /__chat/:model/abort', async () => {
    const root = makeTempDir('las-abort-');
    mkdirSync(join(root, 'models', 'flandre', 'spec'), { recursive: true });
    writeFileSync(join(root, 'models', 'flandre', 'spec', 'parts.json'), '{}', 'utf8');
    writeGlobalHarnessConfig(root, {
      kind: 'openai-compatible',
      openai: {
        baseUrl: 'https://mock.local/v1',
        apiKey: 'test-key',
        model: 'mock-model',
      },
    });

    let capturedSignal: AbortSignal | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        capturedSignal?.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    const { middleware, dispose } = createChatBridgeMiddleware(root);
    try {
      const sendPromise = invokeMiddleware(middleware, {
        method: 'POST',
        url: '/__chat/flandre/send',
        headers: { 'x-las-chat': '1', 'content-type': 'application/json', accept: 'text/event-stream' },
        body: JSON.stringify({ message: '说个很长的故事', stream: true }),
      });

      // Wait briefly until fetch is in-flight
      await new Promise(r => setTimeout(r, 40));

      const abortRes = await invokeMiddleware(middleware, {
        method: 'POST',
        url: '/__chat/flandre/abort',
        headers: { 'x-las-chat': '1', 'content-type': 'application/json' },
        body: '{}',
      });
      expect(abortRes.statusCode).toBe(200);
      const abortPayload = JSON.parse(abortRes.body) as { ok: boolean; aborted: boolean };
      expect(abortPayload.ok).toBe(true);
      expect(abortPayload.aborted).toBe(true);
      expect(capturedSignal?.aborted).toBe(true);

      const sendRes = await sendPromise;
      expect(sendRes.statusCode).toBe(200);
      expect(sendRes.body).toContain('event: start');
      expect(sendRes.body).not.toContain('event: done');
    } finally {
      dispose();
    }
  });
});
