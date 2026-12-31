// IndexedDB-backed MemoryStorageAdapter for Android standalone mobile backend.
// Shares the exact same MemoryCoordinator & src/memory/* kernel as desktop.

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
import {
  kvGet,
  kvSet,
  readMobileHistory,
  readMobileMemoryFiles,
  readMobileMemoryState,
  writeMobileHistory,
  writeMobileMemoryFiles,
  writeMobileMemoryState,
  type StoredHistoryEntry,
} from './storage';

export class IndexedDbMemoryAdapter implements MemoryStorageAdapter {
  async readBook(charId: string): Promise<CharacterMemoryBook | null> {
    const raw = await kvGet<Partial<CharacterMemoryBook> | null>(`mem-book:${charId}`, null);
    if (raw && raw.version === MEMORY_BOOK_VERSION) {
      return {
        version: MEMORY_BOOK_VERSION,
        ...(typeof raw.migratedFromLegacyAt === 'string'
          ? { migratedFromLegacyAt: raw.migratedFromLegacyAt }
          : {}),
        leaves: Array.isArray(raw.leaves) ? raw.leaves : [],
        summaries: Array.isArray(raw.summaries) ? raw.summaries : [],
        manualOps: Array.isArray(raw.manualOps) ? raw.manualOps : [],
      };
    }
    return null;
  }

  async writeBook(charId: string, book: CharacterMemoryBook): Promise<void> {
    await kvSet(`mem-book:${charId}`, book);
  }

  async readHistory(charId: string): Promise<HistoryTurn[]> {
    const entries = await readMobileHistory(charId);
    return entries.map(e => {
      const ext = e as StoredHistoryEntry & { id?: string; omit?: boolean };
      return {
        id: typeof ext.id === 'string' ? ext.id : '',
        ts: ext.ts,
        user: ext.user,
        assistant: ext.assistant,
        ...(ext.omit === true ? { omit: true } : {}),
      };
    });
  }

  async writeHistory(charId: string, turns: HistoryTurn[]): Promise<void> {
    await writeMobileHistory(charId, turns as unknown as StoredHistoryEntry[]);
  }

  async appendHistory(charId: string, turn: HistoryTurn): Promise<number> {
    const cur = await this.readHistory(charId);
    const next = [...cur, turn].slice(-600);
    await this.writeHistory(charId, next);
    return next.length;
  }

  async readState(charId: string): Promise<MemoryStateRecord> {
    const st = await readMobileMemoryState(charId);
    return {
      ...createEmptyMemoryState(),
      conversationId: st.conversationId ?? null,
      turnsInSession: st.turnsInSession ?? 0,
      lastActiveAt: st.lastActiveAt ?? null,
      lastConsolidatedLine: st.lastConsolidatedLine ?? 0,
      lastConsolidatedAt: st.lastConsolidatedAt ?? null,
    };
  }

  async writeState(charId: string, state: MemoryStateRecord): Promise<void> {
    await writeMobileMemoryState(charId, {
      conversationId: state.conversationId,
      turnsInSession: state.turnsInSession,
      lastActiveAt: state.lastActiveAt,
      lastConsolidatedAt: state.lastConsolidatedAt ?? null,
      lastConsolidatedLine: state.lastConsolidatedLine,
    });
  }

  async readPublicCard(): Promise<SharedPublicCard> {
    return kvGet<SharedPublicCard>('mem-shared:public-card', {});
  }

  async writePublicCard(card: SharedPublicCard): Promise<void> {
    await kvSet('mem-shared:public-card', card);
  }

  async readWorldEvents(): Promise<WorldEventEntry[]> {
    const raw = await kvGet<WorldEventEntry[]>('mem-shared:world-events', []);
    return Array.isArray(raw) ? raw : [];
  }

  async writeWorldEvents(events: WorldEventEntry[]): Promise<void> {
    await kvSet('mem-shared:world-events', events);
  }

  async readLegacyFiles(charId: string): Promise<LegacyMemoryFiles | null> {
    const files = await readMobileMemoryFiles(charId);
    if (!files.charMemory && !files.userProfile && !files.worldEvents) return null;
    return {
      charMemory: files.charMemory,
      userProfile: files.userProfile,
      worldEvents: files.worldEvents,
    };
  }

  async writeMarkdownMirror(charId: string, markdown: string): Promise<void> {
    await writeMobileMemoryFiles(charId, { charMemory: markdown });
  }
}
