import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  appendHistoryTurn,
  buildIncrementalContextHeader,
  consolidateMemory,
  memoryPaths,
  readHistoryRange,
  readMemoryFiles,
  readMemoryState,
  writeMemoryFiles,
  writeMemoryState,
} from '../src/server/memory-store';

describe('memory-store readMemoryFiles / writeMemoryFiles', () => {
  it('initializes default memory files and persists partial or full edits', () => {
    const root = mkdtempSync(join(tmpdir(), 'las-mem-'));
    try {
      const initial = readMemoryFiles(root, 'flandre', 'Flandre');
      expect(initial.charMemory).toContain('Flandre');
      expect(initial.userProfile.length).toBeGreaterThan(0);
      expect(initial.worldEvents.length).toBeGreaterThan(0);

      const updated = writeMemoryFiles(root, 'flandre', 'Flandre', {
        charMemory: '# Custom Memory\n- Loves pudding',
        userProfile: '# User\n- Name: Alice',
      });
      expect(updated.charMemory).toBe('# Custom Memory\n- Loves pudding\n');
      expect(updated.userProfile).toBe('# User\n- Name: Alice\n');
      expect(updated.worldEvents).toBe(initial.worldEvents);

      const updated2 = writeMemoryFiles(root, 'flandre', 'Flandre', {
        worldEvents: '# Events\n- [12-27] Tea party',
      });
      expect(updated2.worldEvents).toBe('# Events\n- [12-27] Tea party\n');
      expect(updated2.charMemory).toBe('# Custom Memory\n- Loves pudding\n');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('Phase 2: incremental consolidateMemory, [PIN], mtime guard, backups, and sanitization', () => {
  it('applies incremental ops while protecting [PIN] lines and appends timestamped worldEvent', async () => {
    const root = mkdtempSync(join(tmpdir(), 'las-mem-inc-'));
    try {
      writeMemoryFiles(root, 'flandre', '芙兰朵露', {
        userProfile: [
          '# 用户基础画像',
          '- [PIN] 称呼偏好：必须叫哥哥',
          '- 兴趣：看动画',
          '- 临时状态：有点困',
        ].join('\n'),
        charMemory: [
          '# 芙兰朵露的专属私密记忆',
          '- [PIN] 约定：永远不会离开红魔馆',
          '- 情绪状态：有点害羞',
          '- 上次对话摘要：暂无记录',
        ].join('\n'),
      });
      appendHistoryTurn(root, 'flandre', '今天写了一整天 TypeScript，准备去喝奶茶', '哥哥辛苦啦，喝完奶茶陪我玩！');

      const ok = await consolidateMemory(root, 'flandre', '芙兰朵露', async () =>
        JSON.stringify({
          profileOps: {
            add: ['最近在写 TypeScript 项目'],
            update: [
              { match: '称呼偏好', text: '称呼偏好：改叫老板' },
              { match: '兴趣：看动画', text: '兴趣：看动画和写代码' },
            ],
            remove: ['称呼偏好', '临时状态：有点困'],
          },
          charOps: {
            add: ['和哥哥约定喝完奶茶一起玩'],
            update: [
              { match: '永远不会离开红魔馆', text: '约定：已作废' },
              { match: '情绪状态：有点害羞', text: '情绪状态：很粘人开心' },
            ],
            remove: ['永远不会离开红魔馆'],
            lastSummary: '哥哥写完代码准备喝奶茶，芙兰撒娇要一起玩',
          },
          worldEvent: '用户写完代码准备去喝奶茶',
        }),
      );

      expect(ok).toBe(true);
      const after = readMemoryFiles(root, 'flandre', '芙兰朵露');
      // [PIN] lines must remain untouched
      expect(after.userProfile).toContain('- [PIN] 称呼偏好：必须叫哥哥');
      expect(after.userProfile).not.toContain('改叫老板');
      // Non-pinned update/remove/add must apply
      expect(after.userProfile).toContain('- 兴趣：看动画和写代码');
      expect(after.userProfile).not.toContain('临时状态：有点困');
      expect(after.userProfile).toContain('- 最近在写 TypeScript 项目');

      expect(after.charMemory).toContain('- [PIN] 约定：永远不会离开红魔馆');
      expect(after.charMemory).not.toContain('已作废');
      expect(after.charMemory).toContain('- 情绪状态：很粘人开心');
      expect(after.charMemory).toContain('- 和哥哥约定喝完奶茶一起玩');
      expect(after.charMemory).toContain('- 上次对话摘要：哥哥写完代码准备喝奶茶，芙兰撒娇要一起玩');

      expect(after.worldEvents).toMatch(/-\s*\[\d{2}-\d{2}\s+\d{2}:\d{2}\]\s*\[芙兰朵露\]\s*用户写完代码准备去喝奶茶/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('supports legacy full-text fallback while still preserving [PIN] lines', async () => {
    const root = mkdtempSync(join(tmpdir(), 'las-mem-legacy-'));
    try {
      writeMemoryFiles(root, 'flandre', '芙兰朵露', {
        userProfile: '# 用户画像\n- [PIN] 生日：10月24日\n- 旧记录\n',
        charMemory: '# 私密记忆\n- [PIN] 秘密暗号：红茶\n',
      });
      appendHistoryTurn(root, 'flandre', '你好', '你好呀');

      const ok = await consolidateMemory(root, 'flandre', '芙兰朵露', async () =>
        JSON.stringify({
          userProfile: '# 用户画像\n- 新记录：喜欢布丁',
          characterMemory: '# 私密记忆\n- 聊得很开心',
          worldEvent: null,
        }),
      );

      expect(ok).toBe(true);
      const after = readMemoryFiles(root, 'flandre', '芙兰朵露');
      expect(after.userProfile).toContain('- [PIN] 生日：10月24日');
      expect(after.userProfile).toContain('- 新记录：喜欢布丁');
      expect(after.charMemory).toContain('- [PIN] 秘密暗号：红茶');
      expect(after.charMemory).toContain('- 聊得很开心');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('skips overwriting when file mtimeMs changes during consolidation (manual edit guard)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'las-mem-mtime-'));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      readMemoryFiles(root, 'flandre', '芙兰朵露');
      appendHistoryTurn(root, 'flandre', '聊聊音乐', '好呀！');
      const p = memoryPaths(root, 'flandre');

      const ok = await consolidateMemory(root, 'flandre', '芙兰朵露', async () => {
        // Simulate user manually editing memory.md in ChatHistoryModal while LLM is running
        writeFileSync(p.charMemory, '# 手动编辑后的记忆\n- 用户刚刚手动写下的内容\n', 'utf8');
        const future = new Date(Date.now() + 5000);
        utimesSync(p.charMemory, future, future);
        return JSON.stringify({
          charOps: { add: ['后台尝试覆写的内容'] },
          worldEvent: null,
        });
      });

      expect(ok).toBe(false);
      const after = readFileSync(p.charMemory, 'utf8');
      expect(after).toContain('用户刚刚手动写下的内容');
      expect(after).not.toContain('后台尝试覆写的内容');
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('creates rolling backups under memory/.backups/<charId>/ and keeps only latest 3 per file', async () => {
    const root = mkdtempSync(join(tmpdir(), 'las-mem-bak-'));
    try {
      readMemoryFiles(root, 'flandre', '芙兰朵露');
      const p = memoryPaths(root, 'flandre');

      for (let i = 1; i <= 5; i++) {
        appendHistoryTurn(root, 'flandre', `第 ${i} 轮`, `回复 ${i}`);
        await consolidateMemory(root, 'flandre', '芙兰朵露', async () =>
          JSON.stringify({
            charOps: { add: [`新增记忆第 ${i} 条`], lastSummary: `摘要 ${i}` },
            worldEvent: null,
          }),
        );
      }

      expect(existsSync(p.backupDir)).toBe(true);
      const memBackups = readdirSync(p.backupDir).filter(f => f.startsWith('memory.md.') && f.endsWith('.bak'));
      expect(memBackups.length).toBe(3);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('sanitizes <las-detail>, <las-cues>, and attachment path blocks in appendHistoryTurn and persists lastMemoryMtimeMs', () => {
    const root = mkdtempSync(join(tmpdir(), 'las-mem-hist-'));
    try {
      readMemoryFiles(root, 'flandre', '芙兰朵露');
      appendHistoryTurn(
        root,
        'flandre',
        '帮我看一下代码\n\n【用户附加文件】\n- app.ts (text/plain, 1 KB) -> D:\\secret\\path\\app.ts',
        '（微笑）没问题，我看完了！<las-detail>\n```ts\nconsole.log(123)\n```\n</las-detail>\n<las-cues>[{"t":0,"expression":"smile"}]</las-cues>',
      );

      const { entries } = readHistoryRange(root, 'flandre', 0);
      expect(entries.length).toBe(1);
      expect(entries[0].user).toBe('帮我看一下代码');
      expect(entries[0].user).not.toContain('D:\\secret\\path');
      expect(entries[0].assistant).toBe('（微笑）没问题，我看完了！');
      expect(entries[0].assistant).not.toContain('<las-detail>');
      expect(entries[0].assistant).not.toContain('<las-cues>');

      writeMemoryState(root, 'flandre', {
        conversationId: 'conv-123',
        turnsInSession: 3,
        lastActiveAt: '2026-12-27T10:00:00.000Z',
        lastConsolidatedLine: 1,
        lastMemoryMtimeMs: 1700000000000,
      });
      const st = readMemoryState(root, 'flandre');
      expect(st.lastMemoryMtimeMs).toBe(1700000000000);

      const header = buildIncrementalContextHeader(root, 'flandre', '芙兰朵露', st, new Date('2026-12-27T11:00:00.000Z'));
      expect(header).toContain('当前本地时间');
      expect(header).toContain('距离上次对话');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
