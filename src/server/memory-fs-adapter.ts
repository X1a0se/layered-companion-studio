// Node.js filesystem MemoryStorageAdapter for Desktop server.
// Stores book.json, history.jsonl, state.json, shared/public-card.json, shared/world-events.json,
// maintains rolling backups (max 3 per file under memory/.backups/<charId>/),
// and writes the read-only memory.md mirror.
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import {
  createEmptyMemoryState,
  MEMORY_BOOK_VERSION,
  type CharacterMemoryBook,
  type HistoryTurn,
  type LegacyMemoryFiles,
  type MemoryStateRecord,
  type MemoryStorageAdapter,
  type SharedPublicCard,
  type WorldEventEntry,
} from '../memory';

export function memoryV2Paths(repoRoot: string, charId: string) {
  const base = join(repoRoot, 'memory');
  const shared = join(base, 'shared');
  const charDir = join(base, 'characters', charId);
  const backupDir = join(base, '.backups', charId);
  return {
    base,
    shared,
    charDir,
    backupDir,
    book: join(charDir, 'book.json'),
    history: join(charDir, 'history.jsonl'),
    state: join(charDir, 'state.json'),
    charMemoryMirror: join(charDir, 'memory.md'),
    publicCard: join(shared, 'public-card.json'),
    worldEventsJson: join(shared, 'world-events.json'),
    legacyUserProfile: join(shared, 'user-profile.md'),
    legacyWorldEvents: join(shared, 'world-events.md'),
  };
}

function getMtimeMs(filePath: string): number {
  try {
    return existsSync(filePath) ? statSync(filePath).mtimeMs : 0;
  } catch {
    return 0;
  }
}

export function createRollingBackup(
  backupDir: string,
  filePath: string,
  maxBackups = 3,
): string | null {
  if (!existsSync(filePath)) return null;
  mkdirSync(backupDir, { recursive: true });
  const filename = basename(filePath);
  let ts = Date.now();
  let backupPath = join(backupDir, `${filename}.${ts}.bak`);
  while (existsSync(backupPath)) {
    ts += 1;
    backupPath = join(backupDir, `${filename}.${ts}.bak`);
  }
  copyFileSync(filePath, backupPath);

  const prefix = `${filename}.`;
  const suffix = '.bak';
  const matching = readdirSync(backupDir)
    .filter(name => name.startsWith(prefix) && name.endsWith(suffix))
    .sort((a, b) => {
      const ta = Number(a.slice(prefix.length, -suffix.length)) || 0;
      const tb = Number(b.slice(prefix.length, -suffix.length)) || 0;
      return ta - tb || a.localeCompare(b);
    });

  if (matching.length > maxBackups) {
    for (const oldName of matching.slice(0, matching.length - maxBackups)) {
      try {
        unlinkSync(join(backupDir, oldName));
      } catch {
        // ignore cleanup error
      }
    }
  }
  return backupPath;
}

export class NodeFsMemoryAdapter implements MemoryStorageAdapter {
  constructor(private readonly repoRoot: string) {}

  readBook(charId: string): CharacterMemoryBook | null {
    const p = memoryV2Paths(this.repoRoot, charId);
    if (!existsSync(p.book)) return null;
    try {
      const parsed = JSON.parse(readFileSync(p.book, 'utf8').replace(/^\uFEFF/, '')) as Partial<CharacterMemoryBook>;
      if (parsed && parsed.version === MEMORY_BOOK_VERSION) {
        return {
          version: MEMORY_BOOK_VERSION,
          ...(typeof parsed.migratedFromLegacyAt === 'string'
            ? { migratedFromLegacyAt: parsed.migratedFromLegacyAt }
            : {}),
          leaves: Array.isArray(parsed.leaves) ? parsed.leaves : [],
          summaries: Array.isArray(parsed.summaries) ? parsed.summaries : [],
          manualOps: Array.isArray(parsed.manualOps) ? parsed.manualOps : [],
        };
      }
    } catch {
      // fall through
    }
    return null;
  }

  writeBook(charId: string, book: CharacterMemoryBook): void {
    const p = memoryV2Paths(this.repoRoot, charId);
    mkdirSync(p.charDir, { recursive: true });
    if (existsSync(p.book)) {
      createRollingBackup(p.backupDir, p.book, 3);
    }
    writeFileSync(p.book, JSON.stringify(book, null, 2) + '\n', 'utf8');
  }

  readHistory(charId: string): HistoryTurn[] {
    const p = memoryV2Paths(this.repoRoot, charId);
    if (!existsSync(p.history)) return [];
    const lines = readFileSync(p.history, 'utf8')
      .split(/\r?\n/)
      .filter(l => l.trim().length > 0);
    const out: HistoryTurn[] = [];
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line) as Partial<HistoryTurn>;
        if (typeof parsed.user === 'string' && typeof parsed.assistant === 'string') {
          out.push({
            id: typeof parsed.id === 'string' ? parsed.id : '',
            ts: typeof parsed.ts === 'string' ? parsed.ts : new Date().toISOString(),
            user: parsed.user,
            assistant: parsed.assistant,
            ...(parsed.omit === true ? { omit: true } : {}),
          });
        }
      } catch {
        // skip malformed line
      }
    }
    return out;
  }

  writeHistory(charId: string, turns: HistoryTurn[]): void {
    const p = memoryV2Paths(this.repoRoot, charId);
    mkdirSync(p.charDir, { recursive: true });
    const content = turns.length > 0 ? turns.map(t => JSON.stringify(t)).join('\n') + '\n' : '';
    writeFileSync(p.history, content, 'utf8');
  }

  appendHistory(charId: string, turn: HistoryTurn): number {
    const p = memoryV2Paths(this.repoRoot, charId);
    mkdirSync(p.charDir, { recursive: true });
    appendFileSync(p.history, JSON.stringify(turn) + '\n', 'utf8');
    const lines = readFileSync(p.history, 'utf8')
      .split(/\r?\n/)
      .filter(l => l.trim().length > 0);
    return lines.length;
  }

  readState(charId: string): MemoryStateRecord {
    const p = memoryV2Paths(this.repoRoot, charId);
    if (!existsSync(p.state)) return createEmptyMemoryState();
    try {
      const raw = JSON.parse(readFileSync(p.state, 'utf8').replace(/^\uFEFF/, '')) as Partial<MemoryStateRecord>;
      return {
        conversationId: typeof raw.conversationId === 'string' && raw.conversationId ? raw.conversationId : null,
        turnsInSession: typeof raw.turnsInSession === 'number' ? raw.turnsInSession : 0,
        lastActiveAt: typeof raw.lastActiveAt === 'string' ? raw.lastActiveAt : null,
        lastConsolidatedLine: typeof raw.lastConsolidatedLine === 'number' ? raw.lastConsolidatedLine : 0,
        ...(typeof raw.lastConsolidatedAt === 'string' ? { lastConsolidatedAt: raw.lastConsolidatedAt } : {}),
        ...(typeof raw.lastMemoryMtimeMs === 'number' && Number.isFinite(raw.lastMemoryMtimeMs)
          ? { lastMemoryMtimeMs: raw.lastMemoryMtimeMs }
          : {}),
        ...(typeof raw.lastBookUpdatedAt === 'number' && Number.isFinite(raw.lastBookUpdatedAt)
          ? { lastBookUpdatedAt: raw.lastBookUpdatedAt }
          : {}),
        ...(typeof raw.lastSeenWorldEventId === 'string' ? { lastSeenWorldEventId: raw.lastSeenWorldEventId } : {}),
      };
    } catch {
      return createEmptyMemoryState();
    }
  }

  writeState(charId: string, state: MemoryStateRecord): void {
    const p = memoryV2Paths(this.repoRoot, charId);
    mkdirSync(dirname(p.state), { recursive: true });
    writeFileSync(p.state, JSON.stringify(state, null, 2) + '\n', 'utf8');
  }

  readPublicCard(): SharedPublicCard {
    const p = memoryV2Paths(this.repoRoot, '_shared');
    if (!existsSync(p.publicCard)) return {};
    try {
      const raw = JSON.parse(readFileSync(p.publicCard, 'utf8').replace(/^\uFEFF/, '')) as SharedPublicCard;
      return raw && typeof raw === 'object' ? raw : {};
    } catch {
      return {};
    }
  }

  writePublicCard(card: SharedPublicCard): void {
    const p = memoryV2Paths(this.repoRoot, '_shared');
    mkdirSync(p.shared, { recursive: true });
    if (existsSync(p.publicCard)) {
      createRollingBackup(join(p.base, '.backups', '_shared'), p.publicCard, 3);
    }
    writeFileSync(p.publicCard, JSON.stringify(card, null, 2) + '\n', 'utf8');
  }

  readWorldEvents(): WorldEventEntry[] {
    const p = memoryV2Paths(this.repoRoot, '_shared');
    if (!existsSync(p.worldEventsJson)) return [];
    try {
      const raw = JSON.parse(readFileSync(p.worldEventsJson, 'utf8').replace(/^\uFEFF/, ''));
      return Array.isArray(raw) ? (raw as WorldEventEntry[]) : [];
    } catch {
      return [];
    }
  }

  writeWorldEvents(events: WorldEventEntry[]): void {
    const p = memoryV2Paths(this.repoRoot, '_shared');
    mkdirSync(p.shared, { recursive: true });
    if (existsSync(p.worldEventsJson)) {
      createRollingBackup(join(p.base, '.backups', '_shared'), p.worldEventsJson, 3);
    }
    writeFileSync(p.worldEventsJson, JSON.stringify(events, null, 2) + '\n', 'utf8');
  }

  readLegacyFiles(charId: string): LegacyMemoryFiles | null {
    const p = memoryV2Paths(this.repoRoot, charId);
    const hasAny =
      existsSync(p.charMemoryMirror) ||
      existsSync(p.legacyUserProfile) ||
      existsSync(p.legacyWorldEvents);
    if (!hasAny) return null;
    return {
      charMemory: existsSync(p.charMemoryMirror) ? readFileSync(p.charMemoryMirror, 'utf8') : null,
      userProfile: existsSync(p.legacyUserProfile) ? readFileSync(p.legacyUserProfile, 'utf8') : null,
      worldEvents: existsSync(p.legacyWorldEvents) ? readFileSync(p.legacyWorldEvents, 'utf8') : null,
    };
  }

  backupLegacyFiles(charId: string): void {
    const p = memoryV2Paths(this.repoRoot, charId);
    if (existsSync(p.charMemoryMirror)) createRollingBackup(p.backupDir, p.charMemoryMirror, 3);
    if (existsSync(p.legacyUserProfile)) createRollingBackup(p.backupDir, p.legacyUserProfile, 3);
    if (existsSync(p.legacyWorldEvents)) createRollingBackup(p.backupDir, p.legacyWorldEvents, 3);
  }

  writeMarkdownMirror(charId: string, markdown: string): void {
    const p = memoryV2Paths(this.repoRoot, charId);
    mkdirSync(p.charDir, { recursive: true });
    writeFileSync(p.charMemoryMirror, markdown, 'utf8');
  }

  getLatestMtimeMs(charId: string): number {
    const p = memoryV2Paths(this.repoRoot, charId);
    return Math.max(
      getMtimeMs(p.book),
      getMtimeMs(p.charMemoryMirror),
      getMtimeMs(p.publicCard),
      getMtimeMs(p.worldEventsJson),
      getMtimeMs(p.legacyUserProfile),
      getMtimeMs(p.legacyWorldEvents),
    );
  }
}
