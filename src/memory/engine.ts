// MemoryCoordinator: cross-platform orchestrator for Pure-Dialogue Long-Term Memory v2.
// Pure TypeScript, zero Node.js dependencies — works identically on Desktop Node & Android IndexedDB.

import {
  createEmptyBook,
  generateStableId,
  sanitizeHistoryTextPure,
  type CharacterMemoryBook,
  type DerivedCharacterMemory,
  type EpisodeLeaf,
  type ForestViewNode,
  type HistoryTurn,
  type ManualMemoryOp,
  type MemoryDistillRunner,
  type MemoryStateRecord,
  type MemoryStorageAdapter,
  type MemSummaryNode,
  type SharedPublicCard,
  type WorldEventEntry,
} from './types';
import {
  deriveCharacterMemory,
  formatAffinityLabel,
  pruneBrokenComps,
  reconcileBookWithHistory,
  renderMemoryMarkdownMirror,
} from './replay';
import { selectLifeDetailsForInjection, selectViewNodes } from './select';
import {
  buildEpisodeSummaryPrompt,
  buildResummaryPrompt,
  extractJsonFromModelReply,
  finalizeDelta,
} from './prompts';
import {
  buildApiMemorySystemBlock,
  buildCliIncrementalMemoryBlock,
  buildCliInitialMemoryBlock,
  type ApiInjectionResult,
  type CliIncrementalResult,
} from './inject';
import { migrateLegacyMemoryIfNeeded } from './migrate';
import { clearRecallCache } from './recall';

export interface MemorySnapshot {
  characterId: string;
  characterName: string;
  history: HistoryTurn[];
  state: MemoryStateRecord;
  book: CharacterMemoryBook;
  derived: DerivedCharacterMemory;
  forestView: ForestViewNode[];
  unconsolidatedTurns: number;
  dirtyLeaves: number;
  shared: {
    publicCard: SharedPublicCard;
    worldEvents: WorldEventEntry[];
  };
  mirrorMarkdown: string;
}

export interface ConsolidateOptions {
  mode?: 'incremental' | 'backfill_all';
  chunkSize?: number;
  summaryModel?: string;
  maxWorldEvents?: number;
  now?: Date;
}

export interface ConsolidateResult {
  updated: boolean;
  leavesCreated: number;
  dirtyReextracted: number;
  summariesCreated: number;
  worldEventsAdded: number;
  remainingUnconsolidated: number;
}

const L0_AUTO_MERGE_THRESHOLD = 5;
const L1_AUTO_MERGE_THRESHOLD = 4;

export class MemoryCoordinator {
  constructor(private readonly adapter: MemoryStorageAdapter) {}

  private async persistBookAndMirror(
    charId: string,
    charName: string,
    book: CharacterMemoryBook,
    history: HistoryTurn[],
    now = new Date(),
  ): Promise<{ derived: DerivedCharacterMemory; forestView: ForestViewNode[]; mirrorMarkdown: string }> {
    const validNonOmitIds = new Set(history.filter(t => !t.omit).map(t => t.id));
    const derived = deriveCharacterMemory(book, validNonOmitIds);
    const validLeafIds = new Set(
      book.leaves
        .filter(l => l.seed === true || l.turnIds.some(tid => validNonOmitIds.has(tid)))
        .map(l => l.id),
    );
    const forestView = selectViewNodes(book, validLeafIds, () => true);
    const mirrorMarkdown = renderMemoryMarkdownMirror(charName, derived, forestView, now);

    await this.adapter.writeBook(charId, book, charName);
    if (this.adapter.writeMarkdownMirror) {
      await this.adapter.writeMarkdownMirror(charId, mirrorMarkdown);
    }
    clearRecallCache();
    return { derived, forestView, mirrorMarkdown };
  }

  private countUnconsolidatedTurns(book: CharacterMemoryBook, history: HistoryTurn[]): HistoryTurn[] {
    const coveredTurnIds = new Set<string>();
    for (const leaf of book.leaves) {
      for (const tid of leaf.turnIds) coveredTurnIds.add(tid);
    }
    return history.filter(t => !t.omit && !coveredTurnIds.has(t.id));
  }

  async loadSnapshot(charId: string, charName: string, now = new Date()): Promise<MemorySnapshot> {
    const mig = await migrateLegacyMemoryIfNeeded(this.adapter, charId, charName, now);
    const [state, publicCard, worldEvents] = await Promise.all([
      this.adapter.readState(charId),
      this.adapter.readPublicCard(),
      this.adapter.readWorldEvents(),
    ]);

    const history = mig.history;
    const book = mig.book;
    const validNonOmitIds = new Set(history.filter(t => !t.omit).map(t => t.id));
    const derived = deriveCharacterMemory(book, validNonOmitIds);
    const validLeafIds = new Set(
      book.leaves
        .filter(l => l.seed === true || l.turnIds.some(tid => validNonOmitIds.has(tid)))
        .map(l => l.id),
    );
    const forestView = selectViewNodes(book, validLeafIds, () => true);
    const unconsolidated = this.countUnconsolidatedTurns(book, history);
    const mirrorMarkdown = renderMemoryMarkdownMirror(charName, derived, forestView, now);

    if (mig.migrated && this.adapter.writeMarkdownMirror) {
      await this.adapter.writeMarkdownMirror(charId, mirrorMarkdown);
    }

    return {
      characterId: charId,
      characterName: charName,
      history,
      state,
      book,
      derived,
      forestView,
      unconsolidatedTurns: unconsolidated.length,
      dirtyLeaves: derived.dirtyLeafCount,
      shared: { publicCard, worldEvents },
      mirrorMarkdown,
    };
  }

  async appendTurn(
    charId: string,
    charName: string,
    user: string,
    assistant: string,
    now = new Date(),
  ): Promise<{ turn: HistoryTurn; totalLines: number }> {
    await migrateLegacyMemoryIfNeeded(this.adapter, charId, charName, now);
    const turn: HistoryTurn = {
      id: generateStableId('t'),
      ts: now.toISOString(),
      user: sanitizeHistoryTextPure(user),
      assistant: sanitizeHistoryTextPure(assistant),
    };
    const totalLines = await this.adapter.appendHistory(charId, turn);
    clearRecallCache();
    return { turn, totalLines };
  }

  async toggleTurnOmit(
    charId: string,
    charName: string,
    index: number,
    omit: boolean,
  ): Promise<{ ok: boolean; snapshot?: MemorySnapshot }> {
    const snap = await this.loadSnapshot(charId, charName);
    if (!Number.isInteger(index) || index < 0 || index >= snap.history.length) {
      return { ok: false };
    }
    const nextHistory = snap.history.map((t, i) =>
      i === index ? { ...t, omit: omit ? true : undefined } : t,
    );
    await this.adapter.writeHistory(charId, nextHistory);

    const rec = reconcileBookWithHistory(snap.book, nextHistory);
    if (rec.changed) {
      await this.persistBookAndMirror(charId, charName, rec.book, nextHistory);
    } else {
      clearRecallCache();
    }

    return { ok: true, snapshot: await this.loadSnapshot(charId, charName) };
  }

  async deleteTurn(
    charId: string,
    charName: string,
    index: number,
  ): Promise<{ deleted: boolean; totalLines: number; snapshot?: MemorySnapshot }> {
    const snap = await this.loadSnapshot(charId, charName);
    if (!Number.isInteger(index) || index < 0 || index >= snap.history.length) {
      return { deleted: false, totalLines: snap.history.length };
    }
    const nextHistory = [...snap.history];
    nextHistory.splice(index, 1);
    await this.adapter.writeHistory(charId, nextHistory);

    const nextState = { ...snap.state };
    if (index < nextState.lastConsolidatedLine) {
      nextState.lastConsolidatedLine = Math.max(0, nextState.lastConsolidatedLine - 1);
      await this.adapter.writeState(charId, nextState);
    }

    const rec = reconcileBookWithHistory(snap.book, nextHistory);
    if (rec.changed) {
      await this.persistBookAndMirror(charId, charName, rec.book, nextHistory);
    } else {
      clearRecallCache();
    }

    return {
      deleted: true,
      totalLines: nextHistory.length,
      snapshot: await this.loadSnapshot(charId, charName),
    };
  }

  async clearHistory(
    charId: string,
    charName: string,
    opts: { resetBook?: boolean } = {},
  ): Promise<MemorySnapshot> {
    const snap = await this.loadSnapshot(charId, charName);
    await this.adapter.writeHistory(charId, []);
    const nextState: MemoryStateRecord = {
      ...snap.state,
      conversationId: null,
      turnsInSession: 0,
      lastConsolidatedLine: 0,
    };
    await this.adapter.writeState(charId, nextState);

    if (opts.resetBook) {
      await this.persistBookAndMirror(charId, charName, createEmptyBook(), []);
    } else {
      const rec = reconcileBookWithHistory(snap.book, []);
      if (rec.changed) {
        await this.persistBookAndMirror(charId, charName, rec.book, []);
      }
    }
    return this.loadSnapshot(charId, charName);
  }

  async applyManualOp(
    charId: string,
    charName: string,
    op: ManualMemoryOp,
  ): Promise<MemorySnapshot> {
    const snap = await this.loadSnapshot(charId, charName);
    const nextBook: CharacterMemoryBook = {
      ...snap.book,
      manualOps: [...snap.book.manualOps, op],
    };
    await this.persistBookAndMirror(charId, charName, nextBook, snap.history);

    const nextState = { ...snap.state, lastBookUpdatedAt: Date.now() };
    await this.adapter.writeState(charId, nextState);
    return this.loadSnapshot(charId, charName);
  }

  async editSummaryNode(
    charId: string,
    charName: string,
    nodeId: string,
    text: string,
  ): Promise<{ ok: boolean; snapshot?: MemorySnapshot }> {
    const cleanText = text.trim();
    if (!cleanText) return { ok: false };
    const snap = await this.loadSnapshot(charId, charName);

    let found = false;
    const nextLeaves = snap.book.leaves.map(l => {
      if (l.id === nodeId) {
        found = true;
        return { ...l, text: cleanText };
      }
      return l;
    });
    const nextSummaries = snap.book.summaries.map(s => {
      if (s.id === nodeId) {
        found = true;
        return { ...s, text: cleanText };
      }
      return s;
    });

    if (!found) return { ok: false };

    const nextBook: CharacterMemoryBook = {
      ...snap.book,
      leaves: nextLeaves,
      summaries: nextSummaries,
    };
    await this.persistBookAndMirror(charId, charName, nextBook, snap.history);
    return { ok: true, snapshot: await this.loadSnapshot(charId, charName) };
  }

  async deleteSummaryNode(
    charId: string,
    charName: string,
    nodeId: string,
  ): Promise<{ ok: boolean; snapshot?: MemorySnapshot }> {
    const snap = await this.loadSnapshot(charId, charName);
    const leafIdx = snap.book.leaves.findIndex(l => l.id === nodeId);
    const sumIdx = snap.book.summaries.findIndex(s => s.id === nodeId);
    if (leafIdx === -1 && sumIdx === -1) return { ok: false };

    let nextLeaves = [...snap.book.leaves];
    let nextSummaries = [...snap.book.summaries];

    if (leafIdx >= 0) {
      nextLeaves.splice(leafIdx, 1);
      const leafIds = new Set(nextLeaves.map(l => l.id));
      nextSummaries = pruneBrokenComps(nextSummaries, leafIds);
    } else if (sumIdx >= 0) {
      // Deleting a summary node unwraps its children cleanly
      nextSummaries.splice(sumIdx, 1);
      // Also remove references to the deleted summary from any higher-level summaries
      nextSummaries = nextSummaries.map(s => ({
        ...s,
        childIds: s.childIds.filter(cid => cid !== nodeId),
      }));
      const leafIds = new Set(nextLeaves.map(l => l.id));
      nextSummaries = pruneBrokenComps(nextSummaries, leafIds);
    }

    const nextBook: CharacterMemoryBook = {
      ...snap.book,
      leaves: nextLeaves,
      summaries: nextSummaries,
    };
    await this.persistBookAndMirror(charId, charName, nextBook, snap.history);
    return { ok: true, snapshot: await this.loadSnapshot(charId, charName) };
  }

  async manualMergeNodes(
    charId: string,
    charName: string,
    nodeIds: string[],
    runner: MemoryDistillRunner,
    summaryModel?: string,
    now = new Date(),
  ): Promise<{ ok: boolean; summaryNode?: MemSummaryNode; snapshot?: MemorySnapshot; error?: string }> {
    const uniqueIds = Array.from(new Set(nodeIds));
    if (uniqueIds.length < 2) {
      return { ok: false, error: '至少选择 2 个同级节点进行合并压缩' };
    }
    const snap = await this.loadSnapshot(charId, charName, now);
    const leafMap = new Map(snap.book.leaves.map(l => [l.id, l]));
    const sumMap = new Map(snap.book.summaries.map(s => [s.id, s]));

    const resolved: Array<{ id: string; level: number; text: string; timeStart: string; timeEnd: string }> = [];
    for (const id of uniqueIds) {
      const l = leafMap.get(id);
      if (l) {
        resolved.push({ id: l.id, level: 0, text: l.text, timeStart: l.timeStart, timeEnd: l.timeEnd });
        continue;
      }
      const s = sumMap.get(id);
      if (s) {
        resolved.push({ id: s.id, level: s.level, text: s.text, timeStart: s.timeStart, timeEnd: s.timeEnd });
      }
    }
    if (resolved.length < 2) {
      return { ok: false, error: '选中的节点不足 2 个有效节点' };
    }
    const baseLevel = resolved[0].level;
    if (!resolved.every(r => r.level === baseLevel)) {
      return { ok: false, error: '仅支持合并同一层级的摘要节点' };
    }

    resolved.sort((a, b) => Date.parse(a.timeStart || '0') - Date.parse(b.timeStart || '0'));

    const prompt = buildResummaryPrompt({
      charName,
      targetLevel: baseLevel + 1,
      children: resolved,
      now,
    });
    const raw = await runner(prompt, summaryModel);
    const parsed = extractJsonFromModelReply(raw);
    const summaryText = typeof parsed?.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim()
      : resolved.map(r => r.text).join('；').slice(0, 260);

    const summaryNode: MemSummaryNode = {
      id: generateStableId(`sum_L${baseLevel + 1}`),
      level: baseLevel + 1,
      text: summaryText,
      timeStart: resolved[0].timeStart,
      timeEnd: resolved[resolved.length - 1].timeEnd,
      childIds: resolved.map(r => r.id),
      auto: false,
      createdAt: now.getTime(),
    };

    const nextBook: CharacterMemoryBook = {
      ...snap.book,
      summaries: [...snap.book.summaries, summaryNode],
    };
    await this.persistBookAndMirror(charId, charName, nextBook, snap.history, now);
    return { ok: true, summaryNode, snapshot: await this.loadSnapshot(charId, charName, now) };
  }

  async updateShared(patch: {
    publicCard?: Partial<SharedPublicCard>;
    worldEvents?: WorldEventEntry[];
  }): Promise<{ publicCard: SharedPublicCard; worldEvents: WorldEventEntry[] }> {
    if (patch.publicCard) {
      const cur = await this.adapter.readPublicCard();
      const next: SharedPublicCard = {
        ...cur,
        ...patch.publicCard,
        updatedAt: new Date().toISOString(),
      };
      await this.adapter.writePublicCard(next);
    }
    if (Array.isArray(patch.worldEvents)) {
      await this.adapter.writeWorldEvents(patch.worldEvents);
    }
    return {
      publicCard: await this.adapter.readPublicCard(),
      worldEvents: await this.adapter.readWorldEvents(),
    };
  }

  private async runAutoCompression(
    book: CharacterMemoryBook,
    charName: string,
    runner: MemoryDistillRunner,
    summaryModel: string | undefined,
    now: Date,
  ): Promise<number> {
    let created = 0;

    const getReferencedIds = () => {
      const set = new Set<string>();
      for (const s of book.summaries) {
        for (const cid of s.childIds) set.add(cid);
      }
      return set;
    };

    // 1. L0 -> L1: every 5 contiguous un-summarized non-seed non-dirty leaves
    while (true) {
      const refIds = getReferencedIds();
      const rootLeaves = book.leaves.filter(l => !l.seed && !l.dirty && !refIds.has(l.id));
      if (rootLeaves.length < L0_AUTO_MERGE_THRESHOLD) break;
      const batch = rootLeaves.slice(0, L0_AUTO_MERGE_THRESHOLD);
      const prompt = buildResummaryPrompt({
        charName,
        targetLevel: 1,
        children: batch,
        now,
      });
      const raw = await runner(prompt, summaryModel);
      const parsed = extractJsonFromModelReply(raw);
      const text = typeof parsed?.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : batch.map(b => b.text).join('；').slice(0, 260);
      book.summaries.push({
        id: generateStableId('sum_L1'),
        level: 1,
        text,
        timeStart: batch[0].timeStart,
        timeEnd: batch[batch.length - 1].timeEnd,
        childIds: batch.map(b => b.id),
        auto: true,
        createdAt: now.getTime(),
      });
      created++;
    }

    // 2. L1 -> L2: every 4 contiguous un-summarized intact L1 summaries
    while (true) {
      const refIds = getReferencedIds();
      const leafMap = new Map(book.leaves.map(l => [l.id, l]));
      const rootL1 = book.summaries.filter(
        s =>
          s.level === 1 &&
          !refIds.has(s.id) &&
          s.childIds.length > 0 &&
          s.childIds.every(cid => {
            const l = leafMap.get(cid);
            return Boolean(l && !l.dirty);
          }),
      );
      if (rootL1.length < L1_AUTO_MERGE_THRESHOLD) break;
      const batch = rootL1.slice(0, L1_AUTO_MERGE_THRESHOLD);
      const prompt = buildResummaryPrompt({
        charName,
        targetLevel: 2,
        children: batch,
        now,
      });
      const raw = await runner(prompt, summaryModel);
      const parsed = extractJsonFromModelReply(raw);
      const text = typeof parsed?.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : batch.map(b => b.text).join('；').slice(0, 260);
      book.summaries.push({
        id: generateStableId('sum_L2'),
        level: 2,
        text,
        timeStart: batch[0].timeStart,
        timeEnd: batch[batch.length - 1].timeEnd,
        childIds: batch.map(b => b.id),
        auto: true,
        createdAt: now.getTime(),
      });
      created++;
    }

    return created;
  }

  async consolidate(
    charId: string,
    charName: string,
    runner: MemoryDistillRunner,
    opts: ConsolidateOptions = {},
  ): Promise<ConsolidateResult> {
    const now = opts.now ?? new Date();
    const nowIso = now.toISOString();
    const chunkSize = Math.max(2, opts.chunkSize ?? 6);
    const maxWorldEvents = opts.maxWorldEvents ?? 20;
    const mode = opts.mode ?? 'incremental';

    const snap = await this.loadSnapshot(charId, charName, now);
    const book: CharacterMemoryBook = {
      ...snap.book,
      leaves: [...snap.book.leaves],
      summaries: [...snap.book.summaries],
      manualOps: [...snap.book.manualOps],
    };
    const history = snap.history;
    const validNonOmitById = new Map<string, HistoryTurn>();
    for (const t of history) {
      if (!t.omit) validNonOmitById.set(t.id, t);
    }
    const validNonOmitIds = new Set(validNonOmitById.keys());

    let dirtyReextracted = 0;
    let leavesCreated = 0;
    let summariesCreated = 0;
    let worldEventsAdded = 0;

    // 1. Re-extract up to 2 dirty leaves first
    const dirtyLeaves = book.leaves.filter(l => l.dirty && !l.seed).slice(0, 2);
    for (const dirtyLeaf of dirtyLeaves) {
      const survivingTurns = dirtyLeaf.turnIds
        .map(tid => validNonOmitById.get(tid))
        .filter((t): t is HistoryTurn => Boolean(t));
      if (survivingTurns.length === 0) continue;

      const derived = deriveCharacterMemory(book, validNonOmitIds);
      const { prompt, idMaps } = buildEpisodeSummaryPrompt({
        charName,
        turns: survivingTurns,
        derived,
        now,
      });
      const raw = await runner(prompt, opts.summaryModel);
      const parsed = extractJsonFromModelReply(raw);
      if (!parsed) continue;

      const finalized = finalizeDelta(parsed, dirtyLeaf.id, idMaps, nowIso);
      const replacement: EpisodeLeaf = {
        ...dirtyLeaf,
        turnIds: survivingTurns.map(t => t.id),
        text: finalized.summary || dirtyLeaf.text,
        anchors: finalized.anchors,
        topics: finalized.topics,
        timeStart: survivingTurns[0].ts,
        timeEnd: survivingTurns[survivingTurns.length - 1].ts,
        delta: finalized.delta,
      };
      delete replacement.dirty;

      const idx = book.leaves.findIndex(l => l.id === dirtyLeaf.id);
      if (idx >= 0) {
        book.leaves[idx] = replacement;
        dirtyReextracted++;
      }
    }

    // 2. Process unconsolidated non-omit turns in chunks
    const pendingWorldEvents: string[] = [];
    let safetyLoops = 0;
    const maxLoops = mode === 'backfill_all' ? 50 : 1;

    while (safetyLoops < maxLoops) {
      const unconsolidated = this.countUnconsolidatedTurns(book, history);
      if (unconsolidated.length === 0) break;
      safetyLoops++;

      const batch =
        mode === 'backfill_all'
          ? unconsolidated.slice(0, chunkSize)
          : unconsolidated.length <= Math.ceil(chunkSize * 1.5)
            ? unconsolidated
            : unconsolidated.slice(0, chunkSize);

      const derived = deriveCharacterMemory(book, validNonOmitIds);
      const { prompt, idMaps } = buildEpisodeSummaryPrompt({
        charName,
        turns: batch,
        derived,
        now,
      });

      const raw = await runner(prompt, opts.summaryModel);
      const parsed = extractJsonFromModelReply(raw);
      if (!parsed) break;

      const leafId = generateStableId('leaf');
      const finalized = finalizeDelta(parsed, leafId, idMaps, nowIso);
      const leafText = finalized.summary || batch.map(t => `用户：${t.user}；${charName}：${t.assistant}`).join(' / ').slice(0, 180);

      const newLeaf: EpisodeLeaf = {
        id: leafId,
        turnIds: batch.map(t => t.id),
        text: leafText,
        anchors: finalized.anchors,
        topics: finalized.topics,
        timeStart: batch[0].ts,
        timeEnd: batch[batch.length - 1].ts,
        createdAt: now.getTime() + leavesCreated,
        delta: finalized.delta,
      };
      book.leaves.push(newLeaf);
      leavesCreated++;

      if (finalized.worldEvent) {
        pendingWorldEvents.push(finalized.worldEvent);
      }

      // Check L0->L1 and L1->L2 auto-compression after each new leaf
      summariesCreated += await this.runAutoCompression(book, charName, runner, opts.summaryModel, now);
    }

    const updated = dirtyReextracted > 0 || leavesCreated > 0 || summariesCreated > 0;
    if (updated) {
      await this.persistBookAndMirror(charId, charName, book, history, now);

      if (pendingWorldEvents.length > 0) {
        const curEvents = await this.adapter.readWorldEvents();
        const additions: WorldEventEntry[] = pendingWorldEvents.map(text => ({
          id: generateStableId('we'),
          ts: nowIso,
          sourceCharId: charId,
          sourceCharName: charName,
          text,
        }));
        const nextEvents = [...curEvents, ...additions].slice(-maxWorldEvents);
        await this.adapter.writeWorldEvents(nextEvents);
        worldEventsAdded = additions.length;
      }

      const latestState = await this.adapter.readState(charId);
      const remaining = this.countUnconsolidatedTurns(book, history).length;
      latestState.lastConsolidatedAt = nowIso;
      latestState.lastBookUpdatedAt = Date.now();
      if (remaining === 0) {
        latestState.lastConsolidatedLine = history.length;
      }
      await this.adapter.writeState(charId, latestState);
    }

    const remainingUnconsolidated = this.countUnconsolidatedTurns(book, history).length;
    return {
      updated,
      leavesCreated,
      dirtyReextracted,
      summariesCreated,
      worldEventsAdded,
      remainingUnconsolidated,
    };
  }

  async rebuildFromHistory(
    charId: string,
    charName: string,
    runner: MemoryDistillRunner,
    opts: Omit<ConsolidateOptions, 'mode'> = {},
  ): Promise<ConsolidateResult> {
    const snap = await this.loadSnapshot(charId, charName, opts.now);
    const resetBook: CharacterMemoryBook = {
      ...createEmptyBook(),
      manualOps: [...snap.book.manualOps],
    };
    await this.persistBookAndMirror(charId, charName, resetBook, snap.history, opts.now);
    return this.consolidate(charId, charName, runner, { ...opts, mode: 'backfill_all' });
  }

  async buildIdleChatterSnippet(charId: string, charName: string, now = new Date()): Promise<string> {
    const snap = await this.loadSnapshot(charId, charName, now);
    const lines: string[] = [];

    if (snap.derived.relationship.relation || snap.derived.relationship.affinityInner !== null) {
      lines.push(
        `- 关系：${snap.derived.relationship.relation || '熟悉'}（内心:${formatAffinityLabel(snap.derived.relationship.affinityInner)} / 外在:${formatAffinityLabel(snap.derived.relationship.affinityOuter)}）`,
      );
    }
    if (snap.derived.dialogueFocus) {
      lines.push(`- 近期氛围：${snap.derived.dialogueFocus.vibe}`);
      if (snap.derived.dialogueFocus.unresolvedTopic) {
        lines.push(`- 未完话头：${snap.derived.dialogueFocus.unresolvedTopic}`);
      }
    }
    const openPlans = snap.derived.plans.filter(p => p.status === 'open').slice(-3);
    if (openPlans.length > 0) {
      lines.push(`- 未了结约定：${openPlans.map(p => p.content).join('；')}`);
    }
    const lifePicked = selectLifeDetailsForInjection(snap.derived.lifeDetails, '', now.toISOString(), {
      maxPinned: 3,
      maxTotal: 4,
    });
    if (lifePicked.length > 0) {
      lines.push(`- 生活近况：${lifePicked.map(d => d.text).join('；')}`);
    }
    const lastNode = snap.forestView[snap.forestView.length - 1];
    if (lastNode) {
      lines.push(`- 上次记忆片段：${lastNode.text.slice(0, 140)}`);
    }

    return lines.join('\n');
  }

  async buildApiInjection(params: {
    charId: string;
    charName: string;
    maxHistoryTurns: number;
    currentUserMessage: string;
    now?: Date;
  }): Promise<{
    systemMemoryBlock: string;
    recentTurns: HistoryTurn[];
    apiResult: ApiInjectionResult;
    snapshot: MemorySnapshot;
  }> {
    const now = params.now ?? new Date();
    const snap = await this.loadSnapshot(params.charId, params.charName, now);
    const nonOmit = snap.history.filter(t => !t.omit);
    const recentTurns = nonOmit.slice(-Math.max(2, params.maxHistoryTurns));
    const activeWindowTurnIds = new Set(recentTurns.map(t => t.id));
    const prevUser = nonOmit.length > 0 ? nonOmit[nonOmit.length - 1].user : '';
    const recentUserInputs = [prevUser, params.currentUserMessage].filter(Boolean);

    const apiResult = buildApiMemorySystemBlock({
      charId: params.charId,
      charName: params.charName,
      book: snap.book,
      derived: snap.derived,
      historyTurns: nonOmit,
      activeWindowTurnIds,
      recentUserInputs,
      state: snap.state,
      publicCard: snap.shared.publicCard,
      worldEvents: snap.shared.worldEvents,
      now,
    });

    return {
      systemMemoryBlock: apiResult.block,
      recentTurns,
      apiResult,
      snapshot: snap,
    };
  }

  async buildCliInjection(params: {
    charId: string;
    charName: string;
    currentUserMessage: string;
    sessionId: string | null;
    now?: Date;
  }): Promise<{
    systemMemoryBlock: string;
    incrementalContext: string;
    incrementalResult: CliIncrementalResult | null;
    snapshot: MemorySnapshot;
  }> {
    const now = params.now ?? new Date();
    const snap = await this.loadSnapshot(params.charId, params.charName, now);
    const nonOmit = snap.history.filter(t => !t.omit);
    const prevUser = nonOmit.length > 0 ? nonOmit[nonOmit.length - 1].user : '';
    const recentUserInputs = [prevUser, params.currentUserMessage].filter(Boolean);

    const initial = buildCliInitialMemoryBlock({
      charId: params.charId,
      charName: params.charName,
      book: snap.book,
      derived: snap.derived,
      historyTurns: nonOmit,
      recentUserInputs,
      state: snap.state,
      publicCard: snap.shared.publicCard,
      worldEvents: snap.shared.worldEvents,
      now,
    });

    let incrementalContext = '';
    let incrementalResult: CliIncrementalResult | null = null;
    if (params.sessionId) {
      const latestMtime = this.adapter.getLatestMtimeMs
        ? await this.adapter.getLatestMtimeMs(params.charId)
        : (snap.state.lastBookUpdatedAt ?? 0);
      incrementalResult = buildCliIncrementalMemoryBlock({
        charId: params.charId,
        charName: params.charName,
        book: snap.book,
        derived: snap.derived,
        historyTurns: nonOmit,
        recentUserInputs,
        state: snap.state,
        worldEvents: snap.shared.worldEvents,
        latestBookMtimeMs: latestMtime,
        now,
      });
      incrementalContext = incrementalResult.incrementalContext;
    }

    return {
      systemMemoryBlock: initial.block,
      incrementalContext,
      incrementalResult,
      snapshot: snap,
    };
  }
}
