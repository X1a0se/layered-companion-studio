import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildAutoRotateHandoffBlock,
  buildStageEventsBlock,
  createChatBridgeMiddleware,
  normalizeStageEvents,
  shouldInjectCliIncrementalHeader,
} from '../src/server/chat-bridge';
import { composeCliHarnessPrompt, writeGlobalHarnessConfig } from '../src/server/harness';
import { readHistoryRange } from '../src/server/memory-store';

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

describe('Phase 2: CLI continuity, auto-rotation handoff, and stageEvents buffer', () => {
  it('triggers incremental CLI header when idle >30min or memory mtime advances', () => {
    const now = new Date('2026-12-27T12:00:00.000Z');
    // No sessionId -> never inject incremental header (full systemPrompt is used)
    expect(
      shouldInjectCliIncrementalHeader(
        { conversationId: null, turnsInSession: 0, lastActiveAt: '2026-12-27T10:00:00.000Z', lastConsolidatedLine: 0 },
        1000,
        now,
      ),
    ).toBe(false);

    // Recent (<30min) and same mtime -> false
    expect(
      shouldInjectCliIncrementalHeader(
        {
          conversationId: 'sess-1',
          turnsInSession: 2,
          lastActiveAt: '2026-12-27T11:50:00.000Z',
          lastConsolidatedLine: 0,
          lastMemoryMtimeMs: 5000,
        },
        5000,
        now,
      ),
    ).toBe(false);

    // Gap >= 30min -> true
    expect(
      shouldInjectCliIncrementalHeader(
        {
          conversationId: 'sess-1',
          turnsInSession: 2,
          lastActiveAt: '2026-12-27T11:25:00.000Z',
          lastConsolidatedLine: 0,
          lastMemoryMtimeMs: 5000,
        },
        5000,
        now,
      ),
    ).toBe(true);

    // Memory mtime newer than lastMemoryMtimeMs -> true
    expect(
      shouldInjectCliIncrementalHeader(
        {
          conversationId: 'sess-1',
          turnsInSession: 2,
          lastActiveAt: '2026-12-27T11:58:00.000Z',
          lastConsolidatedLine: 0,
          lastMemoryMtimeMs: 5000,
        },
        6000,
        now,
      ),
    ).toBe(true);
  });

  it('composes CLI prompts with incrementalContext on resume and systemPrompt on fresh session', () => {
    const fresh = composeCliHarnessPrompt({
      sessionId: null,
      systemPrompt: 'SYS_PROMPT',
      incrementalContext: 'INC_CTX',
      userPrompt: 'USER_MSG',
    });
    expect(fresh).toBe('SYS_PROMPT\n\nUSER_MSG');

    const resumed = composeCliHarnessPrompt({
      sessionId: 'sess-42',
      systemPrompt: 'SYS_PROMPT',
      incrementalContext: 'INC_CTX',
      userPrompt: 'USER_MSG',
    });
    expect(resumed).toBe('INC_CTX\n\nUSER_MSG');
  });

  it('builds auto-rotate handoff block with at most 4 recent turns', () => {
    const block = buildAutoRotateHandoffBlock(
      [
        { ts: 't1', user: 'u1', assistant: 'a1' },
        { ts: 't2', user: 'u2', assistant: 'a2' },
        { ts: 't3', user: 'u3', assistant: 'a3' },
        { ts: 't4', user: 'u4', assistant: 'a4' },
        { ts: 't5', user: 'u5', assistant: 'a5' },
      ],
      '芙兰朵露',
    );
    expect(block).toContain('刚才的对话衔接');
    expect(block).not.toContain('u1');
    expect(block).toContain('用户: u2');
    expect(block).toContain('芙兰朵露: a5');
  });

  it('normalizes stageEvents (max 3, within 10min) and formats stage prompt block', () => {
    const nowMs = Date.parse('2026-12-27T12:00:00.000Z');
    const normalized = normalizeStageEvents(
      [
        { ts: '2026-12-27T11:40:00.000Z', kind: 'chatter', text: '过期的碎碎念' },
        { ts: '2026-12-27T11:55:00.000Z', kind: 'chatter', text: '碎碎念1' },
        { ts: '2026-12-27T11:56:00.000Z', kind: 'pomodoro', text: '番茄钟完成啦' },
        { ts: '2026-12-27T11:57:00.000Z', kind: 'headpat', text: '用户轻轻摸了摸我的头' },
        { ts: '2026-12-27T11:58:00.000Z', kind: 'chatter', text: '最新的碎碎念' },
        { ts: '2026-12-27T11:59:00.000Z', kind: 'invalid', text: '应忽略' },
      ],
      nowMs,
    );
    expect(normalized).toHaveLength(3);
    expect(normalized.map(e => e.text)).toEqual(['番茄钟完成啦', '用户轻轻摸了摸我的头', '最新的碎碎念']);

    const block = buildStageEventsBlock(normalized);
    expect(block).toContain('【你刚才主动说过/发生的舞台互动，请自然承接】');
    expect(block).toContain('- [番茄钟] 番茄钟完成啦');
    expect(block).toContain('- [摸头互动] 用户轻轻摸了摸我的头');
    expect(block).toContain('- [碎碎念] 最新的碎碎念');
  });

  it('injects stageEvents into /__chat/:model/send prompt without writing stageEvents or <las-cues> into history.jsonl', async () => {
    const root = makeTempDir('las-stage-send-');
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

    let capturedUserPrompt = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const payload = JSON.parse(String(init?.body ?? '{}')) as {
        messages?: Array<{ role: string; content: string }>;
      };
      const lastMsg = payload.messages?.[payload.messages.length - 1];
      capturedUserPrompt = typeof lastMsg?.content === 'string' ? lastMsg.content : JSON.stringify(lastMsg?.content);
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '（开心地笑）嗯嗯刚才摸头很舒服！<las-cues>[{"t":0,"expression":"smile"}]</las-cues>',
              },
            },
          ],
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
        body: JSON.stringify({
          message: '刚才开心吗？',
          stream: false,
          stageEvents: [
            { ts: new Date().toISOString(), kind: 'headpat', text: '用户轻轻摸了摸我的头' },
          ],
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(capturedUserPrompt).toContain('【你刚才主动说过/发生的舞台互动，请自然承接】');
      expect(capturedUserPrompt).toContain('用户轻轻摸了摸我的头');
      expect(capturedUserPrompt).toContain('刚才开心吗？');

      const { entries } = readHistoryRange(root, 'flandre', 0);
      expect(entries).toHaveLength(1);
      expect(entries[0].user).toBe('刚才开心吗？');
      expect(entries[0].user).not.toContain('舞台互动');
      expect(entries[0].assistant).toBe('（开心地笑）嗯嗯刚才摸头很舒服！');
      expect(entries[0].assistant).not.toContain('<las-cues>');
    } finally {
      dispose();
    }
  });
});
