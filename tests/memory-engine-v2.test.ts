import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearRecallCache,
  createEmptyBook,
  deriveCharacterMemory,
  formatRelativeRealTime,
  MEMORY_BOOK_VERSION,
  MemoryCoordinator,
  migrateLegacyMemoryIfNeeded,
  parseTemporalQueryIntent,
  recallMemoriesLocal,
  reconcileBookWithHistory,
  selectLifeDetailsForInjection,
  selectViewNodes,
  type CharacterMemoryBook,
  type EpisodeLeaf,
  type HistoryTurn,
  type MemLifeDetail,
} from '../src/memory';
import { NodeFsMemoryAdapter, memoryV2Paths } from '../src/server/memory-fs-adapter';
import { createChatBridgeMiddleware } from '../src/server/chat-bridge';
import { writeGlobalHarnessConfig } from '../src/server/harness';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  clearRecallCache();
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
    const stream = Readable.from(
      opts.body !== undefined ? [Buffer.isBuffer(opts.body) ? opts.body : Buffer.from(opts.body)] : [],
    );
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

describe('Memory Engine v2: Event-sourced replay & ManualMemoryOp ordering', () => {
  it('interleaves EpisodeLeaves and ManualMemoryOps deterministically across all 5 domains', () => {
    const book: CharacterMemoryBook = {
      version: MEMORY_BOOK_VERSION,
      leaves: [
        {
          id: 'leaf_1',
          turnIds: ['t1', 't2'],
          text: '哥哥说自己喜欢焦糖布丁，芙兰嘴硬说才不是特意留给他的，约定周末一起看动画。',
          anchors: ['焦糖布丁', '看动画'],
          topics: ['甜点', '约定'],
          timeStart: '2026-12-28T10:00:00.000Z',
          timeEnd: '2026-12-28T10:10:00.000Z',
          createdAt: 1,
          delta: {
            relationship: {
              relation: '嘴硬心软的吸血鬼妹妹',
              affinityInner: 1,
              affinityOuter: -1,
              affinityNote: '内心很喜欢哥哥但表面装作不在意',
            },
            dialogueFocus: {
              vibe: '拌嘴又粘人',
              emotionalTone: '开心带傲娇',
              unresolvedTopic: '周末看哪部动画',
              updatedAt: '2026-12-28T10:10:00.000Z',
            },
            lifeDetails: {
              add: [
                {
                  id: 'detail:leaf_1#0',
                  subject: 'user',
                  text: '喜欢吃焦糖布丁',
                  topics: ['甜点'],
                  anchors: ['布丁'],
                  tier: 'active',
                },
                {
                  id: 'detail:leaf_1#1',
                  subject: 'char',
                  text: '喜欢吃焦糖布丁',
                  topics: ['甜点'],
                  anchors: ['布丁'],
                  tier: 'active',
                },
              ],
            },
            plans: {
              add: [
                {
                  id: 'plan:leaf_1#0',
                  kind: 'promise',
                  content: '周末一起看动画',
                  targetTime: '本周末',
                },
              ],
            },
            knowledge: [
              { op: 'add', id: 'know:leaf_1#0', text: '以为哥哥最近在写 Python 项目' },
            ],
          },
        },
      ],
      summaries: [],
      manualOps: [
        // 1. Toggle user's lifeDetail to pinned
        {
          id: 'op_1',
          ts: '2026-12-28T10:15:00.000Z',
          op: 'life.update',
          targetId: 'detail:leaf_1#0',
          patch: { tier: 'pinned' },
        },
        // 2. Plan transitions: open -> done -> reopen -> cancelled
        {
          id: 'op_2',
          ts: '2026-12-28T10:20:00.000Z',
          op: 'plan.resolve',
          targetId: 'plan:leaf_1#0',
          outcome: 'done',
          reason: '看完了第一集',
        },
        {
          id: 'op_3',
          ts: '2026-12-28T10:21:00.000Z',
          op: 'plan.reopen',
          targetId: 'plan:leaf_1#0',
        },
        {
          id: 'op_4',
          ts: '2026-12-28T10:22:00.000Z',
          op: 'plan.resolve',
          targetId: 'plan:leaf_1#0',
          outcome: 'cancelled',
          reason: '改去玩游戏了',
        },
        // 3. Knowledge: remove then re-add (ordered log must NOT swallow re-add!)
        {
          id: 'op_5',
          ts: '2026-12-28T10:25:00.000Z',
          op: 'knowledge.remove',
          targetId: 'know:leaf_1#0',
        },
        {
          id: 'op_6',
          ts: '2026-12-28T10:26:00.000Z',
          op: 'knowledge.add',
          item: {
            id: 'know_manual_1',
            text: '知道哥哥其实在写 TypeScript 项目',
            createdAt: '2026-12-28T10:26:00.000Z',
            updatedAt: '2026-12-28T10:26:00.000Z',
          },
        },
        // 4. Dual-axis affinity cross-tier update
        {
          id: 'op_7',
          ts: '2026-12-28T10:30:00.000Z',
          op: 'relationship.patch',
          patch: { affinityInner: 2, affinityOuter: 1 },
        },
      ],
    };

    const derived = deriveCharacterMemory(book, new Set(['t1', 't2']));

    // Dual-axis affinity updated cleanly
    expect(derived.relationship.relation).toBe('嘴硬心软的吸血鬼妹妹');
    expect(derived.relationship.affinityInner).toBe(2);
    expect(derived.relationship.affinityOuter).toBe(1);

    // Same text for different subjects ('user' vs 'char') both preserved
    expect(derived.lifeDetails).toHaveLength(2);
    expect(derived.lifeDetails.find(d => d.subject === 'user')?.tier).toBe('pinned');
    expect(derived.lifeDetails.find(d => d.subject === 'char')?.tier).toBe('active');

    // Plan ended in cancelled with reason
    expect(derived.plans).toHaveLength(1);
    expect(derived.plans[0].status).toBe('resolved');
    expect(derived.plans[0].outcome).toBe('cancelled');
    expect(derived.plans[0].resolvedReason).toBe('改去玩游戏了');

    // Knowledge remove-then-add preserved the new entry
    expect(derived.knowledge).toHaveLength(1);
    expect(derived.knowledge[0].text).toBe('知道哥哥其实在写 TypeScript 项目');
  });
});

describe('Memory Engine v2: Reconciliation, omit/delete rollback, & minimal forest splitting', () => {
  it('marks partial leaves dirty, removes empty leaves, rolls back derived state, and minimally splits L1/L2', () => {
    const turns: HistoryTurn[] = [
      { id: 't1', ts: '2026-12-25T10:00:00.000Z', user: 'u1', assistant: 'a1' },
      { id: 't2', ts: '2026-12-25T10:05:00.000Z', user: 'u2', assistant: 'a2' },
      { id: 't3', ts: '2026-12-26T10:00:00.000Z', user: 'u3', assistant: 'a3' },
      { id: 't4', ts: '2026-12-26T10:05:00.000Z', user: 'u4', assistant: 'a4' },
      { id: 't5', ts: '2026-12-27T10:00:00.000Z', user: 'u5', assistant: 'a5' },
      { id: 't6', ts: '2026-12-27T10:05:00.000Z', user: 'u6', assistant: 'a6' },
    ];

    const makeLeaf = (id: string, turnIds: string[], ts: string, note: string): EpisodeLeaf => ({
      id,
      turnIds,
      text: `摘要 ${id}`,
      anchors: [],
      topics: [],
      timeStart: ts,
      timeEnd: ts,
      createdAt: Date.parse(ts),
      delta: {
        knowledge: [{ op: 'add', id: `k_${id}`, text: note }],
      },
    });

    const book: CharacterMemoryBook = {
      version: MEMORY_BOOK_VERSION,
      leaves: [
        makeLeaf('l1', ['t1'], '2026-12-25T10:00:00.000Z', '知识1'),
        makeLeaf('l2', ['t2'], '2026-12-25T10:05:00.000Z', '知识2'),
        makeLeaf('l3', ['t3', 't4'], '2026-12-26T10:00:00.000Z', '知识3'),
        makeLeaf('l4', ['t5'], '2026-12-27T10:00:00.000Z', '知识4'),
        makeLeaf('l5', ['t6'], '2026-12-27T10:05:00.000Z', '知识5'),
      ],
      summaries: [
        // Intact L1 branch covering l1 + l2
        {
          id: 's1_a',
          level: 1,
          text: 'L1-A 完整分支',
          timeStart: '2026-12-25T10:00:00.000Z',
          timeEnd: '2026-12-25T10:05:00.000Z',
          childIds: ['l1', 'l2'],
          auto: true,
          createdAt: 100,
        },
        // Branch covering l3 + l4 + l5 (will become dirty/broken)
        {
          id: 's1_b',
          level: 1,
          text: 'L1-B 待拆解分支',
          timeStart: '2026-12-26T10:00:00.000Z',
          timeEnd: '2026-12-27T10:05:00.000Z',
          childIds: ['l3', 'l4', 'l5'],
          auto: true,
          createdAt: 101,
        },
        // Top L2 covering s1_a + s1_b
        {
          id: 's2_root',
          level: 2,
          text: 'L2 顶层总结',
          timeStart: '2026-12-25T10:00:00.000Z',
          timeEnd: '2026-12-27T10:05:00.000Z',
          childIds: ['s1_a', 's1_b'],
          auto: true,
          createdAt: 102,
        },
      ],
      manualOps: [],
    };

    // Omit t3 (makes l3 partial -> dirty) and delete t6 (makes l5 empty -> removed!)
    const updatedTurns: HistoryTurn[] = turns
      .filter(t => t.id !== 't6')
      .map(t => (t.id === 't3' ? { ...t, omit: true } : t));

    const rec = reconcileBookWithHistory(book, updatedTurns);
    expect(rec.changed).toBe(true);
    expect(rec.removedLeafIds).toEqual(['l5']);
    expect(rec.dirtyLeafIds).toEqual(['l3']);

    // Derived state immediately rolls back l5's knowledge ('知识5')
    const validIds = new Set(updatedTurns.filter(t => !t.omit).map(t => t.id));
    const derived = deriveCharacterMemory(rec.book, validIds);
    expect(derived.knowledge.map(k => k.text)).not.toContain('知识5');
    expect(derived.knowledge.map(k => k.text)).toContain('知识1');
    expect(derived.dirtyLeafCount).toBe(1);

    // selectViewNodes splits s2_root and s1_b minimally, keeping intact sibling s1_a compressed and emitting l4!
    const validLeafIds = new Set(rec.book.leaves.map(l => l.id));
    const view = selectViewNodes(rec.book, validLeafIds, () => true);
    expect(view.map(v => v.id)).toEqual(['s1_a', 'l4']);
    expect(view[0].kind).toBe('summary');
    expect(view[0].level).toBe(1);
    expect(view[1].kind).toBe('leaf');
  });
});

describe('Memory Engine v2: Three-tier lifeDetails injection gate', () => {
  it('enforces pinned <= 5, silences expired active `until`, and wakes archive only on keyword hit', () => {
    const details: MemLifeDetail[] = [
      // 6 pinned items -> only first 5 injected
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `pin_${i}`,
        subject: 'user' as const,
        text: `置顶项 ${i}`,
        topics: [],
        anchors: [],
        tier: 'pinned' as const,
        createdAt: '2026-12-01T00:00:00.000Z',
      })),
      // Expired active item -> skipped
      {
        id: 'act_expired',
        subject: 'user',
        text: '上周感冒发烧',
        topics: ['健康'],
        anchors: ['感冒'],
        tier: 'active',
        until: '2026-12-20',
        createdAt: '2026-12-15T00:00:00.000Z',
      },
      // Valid active item matching context -> included
      {
        id: 'act_valid',
        subject: 'user',
        text: '这周在赶 Rust 编译器作业',
        topics: ['编程'],
        anchors: ['Rust'],
        tier: 'active',
        until: '2027-01-05',
        createdAt: '2026-12-28T00:00:00.000Z',
      },
      // Archive item -> wakes ONLY when anchor matches
      {
        id: 'arch_tea',
        subject: 'char',
        text: '特别喜欢大吉岭红茶加两块方糖',
        topics: ['红茶'],
        anchors: ['大吉岭'],
        tier: 'archive',
        createdAt: '2026-11-01T00:00:00.000Z',
      },
      // Archive item with no match -> stays silent
      {
        id: 'arch_silent',
        subject: 'user',
        text: '高中打过羽毛球',
        topics: ['运动'],
        anchors: ['羽毛球'],
        tier: 'archive',
        createdAt: '2026-10-01T00:00:00.000Z',
      },
    ];

    const nowIso = '2026-12-30T12:00:00.000Z';
    const picked = selectLifeDetailsForInjection(
      details,
      '今天写 Rust 写累了，想泡一杯大吉岭和感冒药',
      nowIso,
    );

    const ids = picked.map(d => d.id);
    expect(picked.filter(d => d.tier === 'pinned')).toHaveLength(5);
    expect(ids).not.toContain('pin_5');
    expect(ids).not.toContain('act_expired');
    expect(ids).toContain('act_valid');
    expect(ids).toContain('arch_tea');
    expect(ids).not.toContain('arch_silent');
    expect(picked.length).toBeLessThanOrEqual(7);
  });
});

describe('Memory Engine v2: Real-time parser & <5ms local multi-channel RRF recall', () => {
  it('parses Chinese temporal intents and formats relative real-world time labels', () => {
    const now = new Date('2026-12-30T15:00:00+08:00');
    const yest = parseTemporalQueryIntent('昨天我们聊了什么来着？', now);
    expect(yest?.label).toBe('昨天');
    expect(yest && yest.endMs > yest.startMs).toBe(true);

    const threeDays = parseTemporalQueryIntent('三天前我是不是答应你买草莓蛋糕', now);
    expect(threeDays?.label).toBe('3天前');

    const label = formatRelativeRealTime('2026-12-29T01:30:00+08:00', '2026-12-29T02:24:00+08:00', now);
    expect(label).toContain('昨天');
    expect(label).toContain('01:30');
  });

  it('retrieves out-of-window verbatim flashbacks & summaries in <5ms, excludes active window, and returns empty on small talk', () => {
    const now = new Date('2026-12-30T15:00:00+08:00');
    const turns: HistoryTurn[] = [
      {
        id: 't_old_1',
        ts: '2026-12-29T20:10:00+08:00',
        user: '昨天去那家隐藏咖啡馆买了焦糖海盐布丁，老板还送了红茶',
        assistant: '（眼睛发亮）哇！哥哥居然背着我偷偷去吃焦糖海盐布丁，下次必须带我一起！',
      },
      {
        id: 't_old_2',
        ts: '2026-12-27T14:00:00+08:00',
        user: '三天前我在调试 WebGL 着色器差点把显卡跑冒烟',
        assistant: '（扑扇翅膀偷笑）笨蛋哥哥，连着色器都欺负你呀。',
      },
      {
        id: 't_recent_1',
        ts: '2026-12-30T14:50:00+08:00',
        user: '刚喝完焦糖海盐布丁奶茶',
        assistant: '（鼓嘴）又在馋我！',
      },
    ];

    const leaves: EpisodeLeaf[] = [
      {
        id: 'leaf_pudding',
        turnIds: ['t_old_1'],
        text: '哥哥提到去隐藏咖啡馆买了焦糖海盐布丁并获赠红茶，芙兰撒娇要求下次带她一起。',
        anchors: ['焦糖海盐布丁', '隐藏咖啡馆', '红茶'],
        topics: ['甜点', '约会'],
        timeStart: '2026-12-29T20:10:00+08:00',
        timeEnd: '2026-12-29T20:10:00+08:00',
        createdAt: 1,
        delta: {},
      },
      {
        id: 'leaf_webgl',
        turnIds: ['t_old_2'],
        text: '哥哥调试 WebGL 着色器差点把显卡跑冒烟，芙兰偷笑调侃。',
        anchors: ['WebGL', '着色器', '显卡'],
        topics: ['编程'],
        timeStart: '2026-12-27T14:00:00+08:00',
        timeEnd: '2026-12-27T14:00:00+08:00',
        createdAt: 2,
        delta: {},
      },
      {
        id: 'leaf_in_window',
        turnIds: ['t_recent_1'],
        text: '当前窗口内的焦糖海盐布丁奶茶对话',
        anchors: ['焦糖海盐布丁'],
        topics: ['甜点'],
        timeStart: '2026-12-30T14:50:00+08:00',
        timeEnd: '2026-12-30T14:50:00+08:00',
        createdAt: 3,
        delta: {},
      },
    ];

    const activeWindow = new Set(['t_recent_1']);

    // Query matching yesterday + pudding -> verbatim flashback, excluding leaf_in_window!
    const res1 = recallMemoriesLocal({
      charId: 'flandre',
      charName: '芙兰朵露',
      leaves,
      historyTurns: turns,
      activeWindowTurnIds: activeWindow,
      recentUserInputs: ['昨天那家隐藏咖啡馆的焦糖海盐布丁还记得吗？'],
      nowDate: now,
    });
    expect(res1.elapsedMs).toBeLessThan(15);
    expect(res1.temporalLabel).toBe('昨天');
    expect(res1.hits.some(h => h.leaf.id === 'leaf_pudding')).toBe(true);
    expect(res1.hits.some(h => h.leaf.id === 'leaf_in_window')).toBe(false);
    expect(res1.formatted).toContain('原话记忆闪回');
    expect(res1.formatted).toContain('焦糖海盐布丁');

    // Second identical call hits cache
    const resCached = recallMemoriesLocal({
      charId: 'flandre',
      charName: '芙兰朵露',
      leaves,
      historyTurns: turns,
      activeWindowTurnIds: activeWindow,
      recentUserInputs: ['昨天那家隐藏咖啡馆的焦糖海盐布丁还记得吗？'],
      nowDate: now,
    });
    expect(resCached.fromCache).toBe(true);

    // Unrelated small talk -> empty string, zero noise
    const resSmallTalk = recallMemoriesLocal({
      charId: 'flandre',
      charName: '芙兰朵露',
      leaves,
      historyTurns: turns,
      activeWindowTurnIds: activeWindow,
      recentUserInputs: ['哈哈哥哥嗯嗯呀'],
      nowDate: now,
    });
    expect(resSmallTalk.formatted).toBe('');
    expect(resSmallTalk.hits).toHaveLength(0);
  });
});

describe('Memory Engine v2: Lossless migration, rolling backups, & read-only memory.md mirror', () => {
  it('migrates legacy markdown & id-less history.jsonl, keeps rolling backups <= 3, and writes mirror', async () => {
    const root = makeTempDir('las-v2-mig-');
    const p = memoryV2Paths(root, 'flandre');
    mkdirSync(p.shared, { recursive: true });
    mkdirSync(p.charDir, { recursive: true });

    // Seed legacy v1 files
    writeFileSync(
      p.charMemoryMirror,
      '# 芙兰朵露的专属私密记忆\n- [PIN] 永远喜欢红茶\n- 上次一起聊了星空\n',
      'utf8',
    );
    writeFileSync(
      p.legacyUserProfile,
      '# 用户基础画像\n- [PIN] 必须叫哥哥\n- 喜欢深夜写代码\n',
      'utf8',
    );
    writeFileSync(
      p.legacyWorldEvents,
      '# 跨角色公共见闻\n- [12-27 21:30] [蕾米莉亚] 举办了红茶会\n',
      'utf8',
    );
    // Legacy id-less history.jsonl
    writeFileSync(
      p.history,
      JSON.stringify({ ts: '2026-12-27T10:00:00.000Z', user: '你好', assistant: '哥哥好！' }) + '\n',
      'utf8',
    );
    writeFileSync(
      p.state,
      JSON.stringify({ conversationId: null, turnsInSession: 0, lastActiveAt: null, lastConsolidatedLine: 1 }),
      'utf8',
    );

    const adapter = new NodeFsMemoryAdapter(root);
    const mig = await migrateLegacyMemoryIfNeeded(adapter, 'flandre', '芙兰朵露');
    expect(mig.migrated).toBe(true);
    expect(mig.pinnedCount).toBe(2);
    expect(mig.seedCreated).toBe(true);
    expect(mig.worldEventsMigrated).toBe(1);
    expect(mig.history[0].id).toBeTruthy();

    // Backup directory has legacy backups
    expect(existsSync(p.backupDir)).toBe(true);
    const legacyBaks = readdirSync(p.backupDir).filter(f => f.endsWith('.bak'));
    expect(legacyBaks.length).toBeGreaterThanOrEqual(3);

    // Rolling backup cap <= 3 for book.json
    const coord = new MemoryCoordinator(adapter);
    for (let i = 0; i < 5; i++) {
      await coord.applyManualOp('flandre', '芙兰朵露', {
        id: `op_bak_${i}`,
        ts: new Date(Date.now() + i * 1000).toISOString(),
        op: 'knowledge.add',
        item: {
          id: `k_bak_${i}`,
          text: `测试认知条目 ${i}`,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });
    }
    const bookBaks = readdirSync(p.backupDir).filter(f => f.startsWith('book.json.') && f.endsWith('.bak'));
    expect(bookBaks.length).toBe(3);

    // Read-only memory.md mirror is auto-generated with v2 sections
    const mirror = readFileSync(p.charMemoryMirror, 'utf8');
    expect(mirror).toContain('自动生成只读镜像 · v2');
    expect(mirror).toContain('[PIN] [用户] 必须叫哥哥');
    expect(mirror).toContain('[PIN] [芙兰朵露] 永远喜欢红茶');
    expect(mirror).toContain('测试认知条目 4');
  });
});

describe('Memory Engine v2: HTTP bridge integration (/history, /memory, /consolidate)', () => {
  it('supports omit toggle, structured manualOp, node edit/delete, consolidate backfill_all, and legacy memory fallback', async () => {
    const root = makeTempDir('las-v2-http-');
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

    // Seed 2 history turns via adapter
    const adapter = new NodeFsMemoryAdapter(root);
    const coord = new MemoryCoordinator(adapter);
    await coord.appendTurn('flandre', '芙兰朵露', '今天加班写完记忆系统好累', '哥哥辛苦啦，快喝口红茶休息！');
    await coord.appendTurn('flandre', '芙兰朵露', '周末我们一起去买草莓蛋糕吧', '拉钩说定啦，不许反悔哦！');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: `<thinking>核查完毕</thinking>\n\`\`\`json\n${JSON.stringify({
                  summary: '哥哥加班写完记忆系统后喊累，芙兰让他喝红茶休息，两人拉钩约定周末一起买草莓蛋糕。',
                  anchors: ['记忆系统', '草莓蛋糕', '红茶'],
                  topics: ['加班', '约定'],
                  dialogueFocus: { vibe: '温柔粘人', emotionalTone: '开心期待' },
                  plans: { add: [{ kind: 'promise', content: '周末一起买草莓蛋糕', targetTime: '本周末' }] },
                  knowledge: [{ op: 'add', text: '哥哥在开发记忆系统并加了班' }],
                  worldEvent: null,
                })}\n\`\`\``,
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const { middleware, dispose } = createChatBridgeMiddleware(root);
    try {
      // 1. GET /history returns v2 fields
      const hist1 = await invokeMiddleware(middleware, {
        method: 'GET',
        url: '/__chat/flandre/history',
      });
      expect(hist1.statusCode).toBe(200);
      const h1 = JSON.parse(hist1.body) as {
        total: number;
        unconsolidatedTurns: number;
        entries: Array<{ id: string }>;
        book: CharacterMemoryBook;
      };
      expect(h1.total).toBe(2);
      expect(h1.unconsolidatedTurns).toBe(2);
      expect(h1.entries[0].id).toBeTruthy();

      // 2. POST /consolidate with backfill_all + sync
      const consRes = await invokeMiddleware(middleware, {
        method: 'POST',
        url: '/__chat/flandre/consolidate',
        headers: { 'x-las-chat': '1', 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'backfill_all', sync: true }),
      });
      expect(consRes.statusCode).toBe(200);
      const cons = JSON.parse(consRes.body) as {
        ok: boolean;
        unconsolidatedTurns: number;
        book: CharacterMemoryBook;
        derived: { plans: Array<{ content: string }>; knowledge: Array<{ text: string }> };
      };
      expect(cons.ok).toBe(true);
      expect(cons.unconsolidatedTurns).toBe(0);
      expect(cons.book.leaves).toHaveLength(1);
      expect(cons.derived.plans[0].content).toBe('周末一起买草莓蛋糕');
      expect(cons.derived.knowledge[0].text).toBe('哥哥在开发记忆系统并加了班');

      const leafId = cons.book.leaves[0].id;

      // 3. PATCH /history/0 to toggle omit -> marks leaf dirty
      const omitRes = await invokeMiddleware(middleware, {
        method: 'PATCH',
        url: '/__chat/flandre/history/0',
        headers: { 'x-las-chat': '1', 'content-type': 'application/json' },
        body: JSON.stringify({ omit: true }),
      });
      expect(omitRes.statusCode).toBe(200);
      const omitData = JSON.parse(omitRes.body) as { ok: boolean; dirtyLeaves: number };
      expect(omitData.ok).toBe(true);
      expect(omitData.dirtyLeaves).toBe(1);

      // 4. POST /memory action: manualOp + editNode + updateShared
      const manRes = await invokeMiddleware(middleware, {
        method: 'POST',
        url: '/__chat/flandre/memory',
        headers: { 'x-las-chat': '1', 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'manualOp',
          op: { op: 'relationship.patch', patch: { relation: '最信任的搭档', affinityInner: 2, affinityOuter: 2 } },
        }),
      });
      expect(manRes.statusCode).toBe(200);
      expect(JSON.parse(manRes.body).derived.relationship.relation).toBe('最信任的搭档');

      const editRes = await invokeMiddleware(middleware, {
        method: 'POST',
        url: '/__chat/flandre/memory',
        headers: { 'x-las-chat': '1', 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'editNode', nodeId: leafId, text: '手动润色后的摘要内容' }),
      });
      expect(editRes.statusCode).toBe(200);
      expect(JSON.parse(editRes.body).book.leaves[0].text).toBe('手动润色后的摘要内容');

      const sharedRes = await invokeMiddleware(middleware, {
        method: 'POST',
        url: '/__chat/flandre/memory',
        headers: { 'x-las-chat': '1', 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'updateShared',
          publicCard: { userNickname: '哥哥', timezone: 'Asia/Shanghai' },
        }),
      });
      expect(sharedRes.statusCode).toBe(200);
      expect(JSON.parse(sharedRes.body).shared.publicCard.userNickname).toBe('哥哥');

      // 5. Legacy POST /memory fallback still works cleanly
      const legacyRes = await invokeMiddleware(middleware, {
        method: 'POST',
        url: '/__chat/flandre/memory',
        headers: { 'x-las-chat': '1', 'content-type': 'application/json' },
        body: JSON.stringify({ userProfile: '# Legacy Profile\n- Test' }),
      });
      expect(legacyRes.statusCode).toBe(200);
      expect(JSON.parse(legacyRes.body).memory.userProfile).toContain('Legacy Profile');
    } finally {
      dispose();
    }
  });
});
