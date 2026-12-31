// One-time lossless migration from legacy v1 Markdown memory files & id-less history.jsonl.
// Pure TypeScript, zero Node.js dependencies.

import {
  createEmptyBook,
  generateStableId,
  MEMORY_BOOK_VERSION,
  type CharacterMemoryBook,
  type EpisodeLeaf,
  type HistoryTurn,
  type ManualMemoryOp,
  type MemoryStorageAdapter,
  type WorldEventEntry,
} from './types';

const DEFAULT_TEMPLATE_PHRASES = [
  '尚未记录',
  '暂无记录',
  '暂无跨角色公共见闻',
  '刚熟悉起来，充满好奇与依赖',
  '聊几轮后会自动总结',
];

function isDefaultTemplateLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('#') || trimmed.startsWith('<!--')) return true;
  return DEFAULT_TEMPLATE_PHRASES.some(p => trimmed.includes(p));
}

function extractBulletsFromMarkdown(md: string | null | undefined): { pinned: string[]; regular: string[] } {
  if (!md || !md.trim()) return { pinned: [], regular: [] };
  const pinned: string[] = [];
  const regular: string[] = [];
  for (const rawLine of md.replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('<!--')) continue;
    if (isDefaultTemplateLine(trimmed)) continue;
    const cleaned = trimmed.replace(/^[-*]\s+/, '').trim();
    if (!cleaned) continue;
    if (/\[PIN\]/i.test(cleaned)) {
      const text = cleaned.replace(/\[PIN\]\s*/gi, '').trim();
      if (text) pinned.push(text);
    } else {
      regular.push(cleaned);
    }
  }
  return { pinned, regular };
}

/**
 * Parses legacy `world-events.md` lines of format `- [MM-DD HH:mm] [角色名] 内容` into structured entries.
 */
export function parseLegacyWorldEventsMarkdown(md: string | null | undefined, now = new Date()): WorldEventEntry[] {
  if (!md || !md.trim()) return [];
  const out: WorldEventEntry[] = [];
  const year = now.getFullYear();

  for (const rawLine of md.replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed.startsWith('- ')) continue;
    const body = trimmed.slice(2).trim();
    const m = /^\[(\d{2}-\d{2}(?:\s+\d{2}:\d{2})?)\]\s*(?:\[([^\]]+)\])?\s*(.+)$/.exec(body);
    if (m) {
      const [, stamp, charName, text] = m;
      const isoGuess = /^\d{2}-\d{2}\s+\d{2}:\d{2}$/.test(stamp)
        ? `${year}-${stamp.replace(' ', 'T')}:00`
        : `${year}-${stamp}T12:00:00`;
      const parsedDate = new Date(isoGuess);
      const ts = Number.isNaN(parsedDate.getTime()) ? now.toISOString() : parsedDate.toISOString();
      out.push({
        id: generateStableId('we'),
        ts,
        sourceCharId: (charName || 'legacy').trim().toLowerCase(),
        sourceCharName: (charName || '未知角色').trim(),
        text: text.trim(),
      });
    } else if (!isDefaultTemplateLine(trimmed)) {
      out.push({
        id: generateStableId('we'),
        ts: now.toISOString(),
        sourceCharId: 'legacy',
        sourceCharName: '往日见闻',
        text: body,
      });
    }
  }
  return out;
}

export interface MigrationResult {
  migrated: boolean;
  book: CharacterMemoryBook;
  history: HistoryTurn[];
  pinnedCount: number;
  seedCreated: boolean;
  worldEventsMigrated: number;
}

/**
 * Ensures history turns all have stable IDs and performs one-time lossless migration
 * from legacy v1 Markdown files when `book` does not yet exist.
 */
export async function migrateLegacyMemoryIfNeeded(
  adapter: MemoryStorageAdapter,
  charId: string,
  charName: string,
  now = new Date(),
): Promise<MigrationResult> {
  // 1. Ensure all history turns have stable IDs (backfill if missing)
  const rawHistory = await adapter.readHistory(charId);
  let historyNeedsWrite = false;
  const history: HistoryTurn[] = rawHistory.map((turn, idx) => {
    if (turn.id && typeof turn.id === 'string') return turn;
    historyNeedsWrite = true;
    return {
      ...turn,
      id: `t_mig_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    };
  });
  if (historyNeedsWrite) {
    await adapter.writeHistory(charId, history);
  }

  // 2. If v2 book already exists, no migration needed
  const existingBook = await adapter.readBook(charId);
  if (existingBook && existingBook.version === MEMORY_BOOK_VERSION) {
    return {
      migrated: false,
      book: existingBook,
      history,
      pinnedCount: 0,
      seedCreated: false,
      worldEventsMigrated: 0,
    };
  }

  // 3. Check for legacy files
  const legacy = adapter.readLegacyFiles ? await adapter.readLegacyFiles(charId) : null;
  const state = await adapter.readState(charId);
  const nowIso = now.toISOString();

  const charBullets = extractBulletsFromMarkdown(legacy?.charMemory);
  const userBullets = extractBulletsFromMarkdown(legacy?.userProfile);

  const hasLegacyContent =
    charBullets.pinned.length > 0 ||
    charBullets.regular.length > 0 ||
    userBullets.pinned.length > 0 ||
    userBullets.regular.length > 0 ||
    Boolean(legacy?.worldEvents && parseLegacyWorldEventsMarkdown(legacy.worldEvents, now).length > 0);

  if (hasLegacyContent && adapter.backupLegacyFiles) {
    await adapter.backupLegacyFiles(charId);
  }

  const book = createEmptyBook();
  if (hasLegacyContent) {
    book.migratedFromLegacyAt = nowIso;
  }

  const manualOps: ManualMemoryOp[] = [];
  let pinnedCount = 0;

  // Convert [PIN] lines from charMemory and userProfile into pinned lifeDetails in initial manualOps
  for (const text of userBullets.pinned) {
    pinnedCount++;
    manualOps.push({
      id: generateStableId('op'),
      ts: nowIso,
      op: 'life.add',
      detail: {
        id: generateStableId('detail_pin'),
        subject: 'user',
        text,
        topics: [],
        anchors: [],
        tier: 'pinned',
        createdAt: nowIso,
      },
    });
  }
  for (const text of charBullets.pinned) {
    pinnedCount++;
    manualOps.push({
      id: generateStableId('op'),
      ts: nowIso,
      op: 'life.add',
      detail: {
        id: generateStableId('detail_pin'),
        subject: 'char',
        text,
        topics: [],
        anchors: [],
        tier: 'pinned',
        createdAt: nowIso,
      },
    });
  }

  book.manualOps = manualOps;

  // Create a seed EpisodeLeaf covering legacy non-template regular records
  const seedLines = [
    ...charBullets.regular.map(s => `${charName}记忆：${s}`),
    ...userBullets.regular.map(s => `用户记录：${s}`),
  ];

  let seedCreated = false;
  if (seedLines.length > 0) {
    const consolidatedCount = Math.min(history.length, Math.max(0, state.lastConsolidatedLine || 0));
    const coveredTurns = history.slice(0, consolidatedCount).filter(t => !t.omit);
    const seedLeaf: EpisodeLeaf = {
      id: generateStableId('leaf_seed'),
      turnIds: coveredTurns.map(t => t.id),
      text: seedLines.join('；'),
      anchors: [],
      topics: ['旧版记忆迁移'],
      timeStart: coveredTurns[0]?.ts || nowIso,
      timeEnd: coveredTurns[coveredTurns.length - 1]?.ts || nowIso,
      createdAt: now.getTime(),
      delta: {},
      seed: true,
    };
    book.leaves.push(seedLeaf);
    seedCreated = true;
  }

  // Migrate legacy world-events.md if structured world events are currently empty
  let worldEventsMigrated = 0;
  if (legacy?.worldEvents) {
    const existingEvents = await adapter.readWorldEvents();
    if (existingEvents.length === 0) {
      const parsedEvents = parseLegacyWorldEventsMarkdown(legacy.worldEvents, now);
      if (parsedEvents.length > 0) {
        await adapter.writeWorldEvents(parsedEvents);
        worldEventsMigrated = parsedEvents.length;
      }
    }
  }

  await adapter.writeBook(charId, book, charName);

  return {
    migrated: hasLegacyContent || historyNeedsWrite,
    book,
    history,
    pinnedCount,
    seedCreated,
    worldEventsMigrated,
  };
}
