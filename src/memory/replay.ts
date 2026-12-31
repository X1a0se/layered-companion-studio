// Deterministic event-sourced replay and history reconciliation engine.
// Pure TypeScript, zero Node.js dependencies.

import {
  createEmptyRelationship,
  isValidAffinityLevel,
  normalizeCompareText,
  type CharacterMemoryBook,
  type DerivedCharacterMemory,
  type DialogueFocus,
  type EpisodeLeaf,
  type ForestViewNode,
  type HistoryTurn,
  type ManualMemoryOp,
  type MemKnowledge,
  type MemLifeDetail,
  type MemPlan,
  type MemSummaryNode,
  type RelationshipSnapshot,
  type StoredDelta,
} from './types';
import { formatRelativeRealTime } from './time-rel';

function parseTimeMs(iso: string | undefined, fallback: number): number {
  if (!iso) return fallback;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? fallback : ms;
}

function applyDeltaToState(
  state: {
    relationship: RelationshipSnapshot;
    dialogueFocus: DialogueFocus | null;
    lifeDetails: MemLifeDetail[];
    plans: MemPlan[];
    knowledge: MemKnowledge[];
  },
  delta: StoredDelta,
  eventTs: string,
): void {
  if (!delta) return;

  // 1. Relationship
  if (delta.relationship) {
    const r = delta.relationship;
    if (typeof r.relation === 'string' && r.relation.trim()) {
      state.relationship.relation = r.relation.trim();
    }
    if (r.affinityInner === null || isValidAffinityLevel(r.affinityInner)) {
      state.relationship.affinityInner = r.affinityInner;
    }
    if (r.affinityOuter === null || isValidAffinityLevel(r.affinityOuter)) {
      state.relationship.affinityOuter = r.affinityOuter;
    }
    if (typeof r.affinityNote === 'string') {
      state.relationship.affinityNote = r.affinityNote.trim();
    }
  }

  // 2. DialogueFocus
  if (delta.dialogueFocus !== undefined) {
    if (delta.dialogueFocus === null) {
      state.dialogueFocus = null;
    } else if (delta.dialogueFocus.vibe?.trim()) {
      state.dialogueFocus = {
        vibe: delta.dialogueFocus.vibe.trim(),
        ...(delta.dialogueFocus.emotionalTone?.trim()
          ? { emotionalTone: delta.dialogueFocus.emotionalTone.trim() }
          : {}),
        ...(delta.dialogueFocus.unresolvedTopic?.trim()
          ? { unresolvedTopic: delta.dialogueFocus.unresolvedTopic.trim() }
          : {}),
        updatedAt: delta.dialogueFocus.updatedAt || eventTs,
      };
    }
  }

  // 3. Life details (order: remove -> archive -> update -> add)
  if (delta.lifeDetails) {
    const ld = delta.lifeDetails;
    if (Array.isArray(ld.remove) && ld.remove.length > 0) {
      const rmSet = new Set(ld.remove);
      state.lifeDetails = state.lifeDetails.filter(d => !rmSet.has(d.id));
    }
    if (Array.isArray(ld.archive) && ld.archive.length > 0) {
      const archSet = new Set(ld.archive);
      for (const d of state.lifeDetails) {
        if (archSet.has(d.id) && d.tier !== 'pinned') {
          d.tier = 'archive';
        }
      }
    }
    if (Array.isArray(ld.update)) {
      for (const u of ld.update) {
        const target = state.lifeDetails.find(d => d.id === u.id);
        if (!target) continue;
        if (typeof u.text === 'string' && u.text.trim()) target.text = u.text.trim();
        if (Array.isArray(u.topics)) target.topics = u.topics.filter(Boolean);
        if (Array.isArray(u.anchors)) target.anchors = u.anchors.filter(Boolean);
        if (u.tier === 'pinned' || u.tier === 'active' || u.tier === 'archive') {
          target.tier = u.tier;
        }
        if (u.until === null) delete target.until;
        else if (typeof u.until === 'string' && u.until.trim()) target.until = u.until.trim();
      }
    }
    if (Array.isArray(ld.add)) {
      for (const a of ld.add) {
        const text = a.text?.trim();
        if (!text) continue;
        const subject = a.subject === 'char' ? 'char' : 'user';
        const norm = normalizeCompareText(text);
        const dupIdx = state.lifeDetails.findIndex(
          d => d.subject === subject && normalizeCompareText(d.text) === norm,
        );
        const nextItem: MemLifeDetail = {
          id: a.id,
          subject,
          text,
          topics: Array.isArray(a.topics) ? a.topics.filter(Boolean) : [],
          anchors: Array.isArray(a.anchors) ? a.anchors.filter(Boolean) : [],
          tier: a.tier === 'pinned' || a.tier === 'archive' ? a.tier : 'active',
          ...(a.until?.trim() ? { until: a.until.trim() } : {}),
          createdAt: a.createdAt || eventTs,
        };
        if (dupIdx >= 0) {
          // Preserve pinned tier if existing entry was pinned
          const prev = state.lifeDetails[dupIdx];
          state.lifeDetails[dupIdx] = {
            ...nextItem,
            id: prev.id,
            tier: prev.tier === 'pinned' ? 'pinned' : nextItem.tier,
            createdAt: prev.createdAt,
          };
        } else {
          state.lifeDetails.push(nextItem);
        }
      }
    }
  }

  // 4. Plans (order: update -> resolve -> add)
  if (delta.plans) {
    const pl = delta.plans;
    if (Array.isArray(pl.update)) {
      for (const u of pl.update) {
        const target = state.plans.find(p => p.id === u.id);
        if (!target) continue;
        if (u.kind === 'promise' || u.kind === 'followup') target.kind = u.kind;
        if (typeof u.content === 'string' && u.content.trim()) target.content = u.content.trim();
        if (u.targetTime === null) delete target.targetTime;
        else if (typeof u.targetTime === 'string' && u.targetTime.trim()) target.targetTime = u.targetTime.trim();
      }
    }
    if (Array.isArray(pl.resolve)) {
      for (const r of pl.resolve) {
        const target = state.plans.find(p => p.id === r.id);
        if (!target) continue;
        target.status = 'resolved';
        target.outcome = r.outcome;
        target.resolvedAt = r.resolvedAt || eventTs;
        if (r.reason?.trim()) target.resolvedReason = r.reason.trim();
      }
    }
    if (Array.isArray(pl.add)) {
      for (const a of pl.add) {
        const content = a.content?.trim();
        if (!content) continue;
        const norm = normalizeCompareText(content);
        const dup = state.plans.find(p => p.status === 'open' && normalizeCompareText(p.content) === norm);
        if (dup) {
          if (a.targetTime?.trim()) dup.targetTime = a.targetTime.trim();
          continue;
        }
        state.plans.push({
          id: a.id,
          kind: a.kind === 'followup' ? 'followup' : 'promise',
          content,
          status: 'open',
          createdAt: a.createdAt || eventTs,
          ...(a.targetTime?.trim() ? { targetTime: a.targetTime.trim() } : {}),
        });
      }
    }
  }

  // 5. Knowledge (ordered ops; update moves item to end so latest correction has highest priority)
  if (Array.isArray(delta.knowledge)) {
    for (const kOp of delta.knowledge) {
      if (kOp.op === 'remove') {
        state.knowledge = state.knowledge.filter(k => k.id !== kOp.id);
      } else if (kOp.op === 'update') {
        const text = kOp.text?.trim();
        if (!text) continue;
        const idx = state.knowledge.findIndex(k => k.id === kOp.id);
        if (idx >= 0) {
          const [existing] = state.knowledge.splice(idx, 1);
          state.knowledge.push({
            ...existing,
            text,
            updatedAt: kOp.updatedAt || eventTs,
          });
        }
      } else if (kOp.op === 'add') {
        const text = kOp.text?.trim();
        if (!text) continue;
        const norm = normalizeCompareText(text);
        const dupIdx = state.knowledge.findIndex(k => normalizeCompareText(k.text) === norm);
        if (dupIdx >= 0) {
          const [existing] = state.knowledge.splice(dupIdx, 1);
          state.knowledge.push({
            ...existing,
            text,
            updatedAt: kOp.createdAt || eventTs,
          });
        } else {
          state.knowledge.push({
            id: kOp.id,
            text,
            createdAt: kOp.createdAt || eventTs,
            updatedAt: kOp.createdAt || eventTs,
          });
        }
      }
    }
  }
}

function applyManualOpToState(
  state: {
    relationship: RelationshipSnapshot;
    dialogueFocus: DialogueFocus | null;
    lifeDetails: MemLifeDetail[];
    plans: MemPlan[];
    knowledge: MemKnowledge[];
  },
  op: ManualMemoryOp,
): void {
  switch (op.op) {
    case 'relationship.patch': {
      if (typeof op.patch.relation === 'string') {
        state.relationship.relation = op.patch.relation.trim();
      }
      if (op.patch.affinityInner === null || isValidAffinityLevel(op.patch.affinityInner)) {
        state.relationship.affinityInner = op.patch.affinityInner;
      }
      if (op.patch.affinityOuter === null || isValidAffinityLevel(op.patch.affinityOuter)) {
        state.relationship.affinityOuter = op.patch.affinityOuter;
      }
      if (typeof op.patch.affinityNote === 'string') {
        state.relationship.affinityNote = op.patch.affinityNote.trim();
      }
      break;
    }
    case 'focus.set': {
      state.dialogueFocus = op.focus ? { ...op.focus } : null;
      break;
    }
    case 'life.add': {
      const text = op.detail.text?.trim();
      if (!text) break;
      const subject = op.detail.subject === 'char' ? 'char' : 'user';
      const norm = normalizeCompareText(text);
      const dupIdx = state.lifeDetails.findIndex(
        d => d.subject === subject && normalizeCompareText(d.text) === norm,
      );
      const item: MemLifeDetail = {
        ...op.detail,
        subject,
        text,
        topics: [...(op.detail.topics ?? [])],
        anchors: [...(op.detail.anchors ?? [])],
        createdAt: op.detail.createdAt || op.ts,
      };
      if (dupIdx >= 0) {
        state.lifeDetails[dupIdx] = item;
      } else {
        state.lifeDetails.push(item);
      }
      break;
    }
    case 'life.update': {
      const target = state.lifeDetails.find(d => d.id === op.targetId);
      if (!target) break;
      if (op.patch.subject === 'user' || op.patch.subject === 'char') target.subject = op.patch.subject;
      if (typeof op.patch.text === 'string' && op.patch.text.trim()) target.text = op.patch.text.trim();
      if (Array.isArray(op.patch.topics)) target.topics = op.patch.topics.filter(Boolean);
      if (Array.isArray(op.patch.anchors)) target.anchors = op.patch.anchors.filter(Boolean);
      if (op.patch.tier === 'pinned' || op.patch.tier === 'active' || op.patch.tier === 'archive') {
        target.tier = op.patch.tier;
      }
      if (op.patch.until === null) delete target.until;
      else if (typeof op.patch.until === 'string') {
        if (op.patch.until.trim()) target.until = op.patch.until.trim();
        else delete target.until;
      }
      break;
    }
    case 'life.remove': {
      state.lifeDetails = state.lifeDetails.filter(d => d.id !== op.targetId);
      break;
    }
    case 'plan.add': {
      const content = op.plan.content?.trim();
      if (!content) break;
      state.plans.push({
        ...op.plan,
        content,
        createdAt: op.plan.createdAt || op.ts,
      });
      break;
    }
    case 'plan.update': {
      const target = state.plans.find(p => p.id === op.targetId);
      if (!target) break;
      if (op.patch.kind === 'promise' || op.patch.kind === 'followup') target.kind = op.patch.kind;
      if (typeof op.patch.content === 'string' && op.patch.content.trim()) target.content = op.patch.content.trim();
      if (op.patch.targetTime === null) delete target.targetTime;
      else if (typeof op.patch.targetTime === 'string') {
        if (op.patch.targetTime.trim()) target.targetTime = op.patch.targetTime.trim();
        else delete target.targetTime;
      }
      break;
    }
    case 'plan.resolve': {
      const target = state.plans.find(p => p.id === op.targetId);
      if (!target) break;
      target.status = 'resolved';
      target.outcome = op.outcome;
      target.resolvedAt = op.resolvedAt || op.ts;
      if (op.reason?.trim()) target.resolvedReason = op.reason.trim();
      else delete target.resolvedReason;
      break;
    }
    case 'plan.reopen': {
      const target = state.plans.find(p => p.id === op.targetId);
      if (!target) break;
      target.status = 'open';
      delete target.outcome;
      delete target.resolvedAt;
      delete target.resolvedReason;
      break;
    }
    case 'plan.remove': {
      state.plans = state.plans.filter(p => p.id !== op.targetId);
      break;
    }
    case 'knowledge.add': {
      const text = op.item.text?.trim();
      if (!text) break;
      const norm = normalizeCompareText(text);
      const dupIdx = state.knowledge.findIndex(k => normalizeCompareText(k.text) === norm);
      if (dupIdx >= 0) {
        state.knowledge.splice(dupIdx, 1);
      }
      state.knowledge.push({
        ...op.item,
        text,
        createdAt: op.item.createdAt || op.ts,
        updatedAt: op.item.updatedAt || op.ts,
      });
      break;
    }
    case 'knowledge.update': {
      const text = op.text?.trim();
      if (!text) break;
      const idx = state.knowledge.findIndex(k => k.id === op.targetId);
      if (idx >= 0) {
        const [existing] = state.knowledge.splice(idx, 1);
        state.knowledge.push({
          ...existing,
          text,
          updatedAt: op.ts,
        });
      }
      break;
    }
    case 'knowledge.remove': {
      state.knowledge = state.knowledge.filter(k => k.id !== op.targetId);
      break;
    }
  }
}

/**
 * Deterministically replays all valid EpisodeLeaves interleaved with ManualMemoryOps
 * (ordered by timestamp, with stable tie-breaking: leaves before manualOps at identical ms).
 */
export function deriveCharacterMemory(
  book: CharacterMemoryBook,
  validNonOmitTurnIds: Set<string>,
): DerivedCharacterMemory {
  const validLeaves: EpisodeLeaf[] = [];
  let dirtyLeafCount = 0;

  for (const leaf of book.leaves) {
    const isActive = leaf.seed === true || leaf.turnIds.some(tid => validNonOmitTurnIds.has(tid));
    if (!isActive) continue;
    validLeaves.push(leaf);
    if (leaf.dirty) dirtyLeafCount++;
  }

  type TimelineEvent =
    | { kind: 'leaf'; sortMs: number; seq: number; leaf: EpisodeLeaf }
    | { kind: 'manual'; sortMs: number; seq: number; op: ManualMemoryOp };

  const events: TimelineEvent[] = [];
  validLeaves.forEach((leaf, idx) => {
    const ms = parseTimeMs(leaf.timeEnd || leaf.timeStart, leaf.createdAt || idx);
    events.push({ kind: 'leaf', sortMs: ms, seq: idx, leaf });
  });
  book.manualOps.forEach((op, idx) => {
    const ms = parseTimeMs(op.ts, idx);
    events.push({ kind: 'manual', sortMs: ms, seq: idx, op });
  });

  events.sort((a, b) => {
    if (a.sortMs !== b.sortMs) return a.sortMs - b.sortMs;
    // On equal timestamp: leaf first so manual op overrides it cleanly
    if (a.kind !== b.kind) return a.kind === 'leaf' ? -1 : 1;
    return a.seq - b.seq;
  });

  const state = {
    relationship: createEmptyRelationship(),
    dialogueFocus: null as DialogueFocus | null,
    lifeDetails: [] as MemLifeDetail[],
    plans: [] as MemPlan[],
    knowledge: [] as MemKnowledge[],
  };

  for (const ev of events) {
    if (ev.kind === 'leaf') {
      applyDeltaToState(state, ev.leaf.delta, ev.leaf.timeEnd || new Date(ev.leaf.createdAt).toISOString());
    } else {
      applyManualOpToState(state, ev.op);
    }
  }

  return {
    ...state,
    activeLeafCount: validLeaves.length,
    dirtyLeafCount,
  };
}

/**
 * Recursively removes orphan summary nodes that no longer have any valid children.
 */
export function pruneBrokenComps(
  summaries: MemSummaryNode[],
  existingLeafIds: Set<string>,
): MemSummaryNode[] {
  let current = summaries.map(s => ({ ...s, childIds: [...s.childIds] }));
  let changed = true;

  while (changed) {
    changed = false;
    const validIds = new Set<string>(existingLeafIds);
    for (const s of current) validIds.add(s.id);

    const next: MemSummaryNode[] = [];
    for (const s of current) {
      const hasAnyChild = s.childIds.some(cid => validIds.has(cid));
      if (!hasAnyChild) {
        changed = true;
      } else {
        next.push(s);
      }
    }
    current = next;
  }

  return current;
}

/**
 * Reconciles a CharacterMemoryBook against the current history turns (e.g. after delete, regenerate, or omit toggle).
 * - Non-seed leaves whose remaining non-omit turnIds become empty are deleted (and orphan summaries pruned).
 * - Non-seed leaves with partially surviving turnIds are marked `dirty = true` (retaining old text as fallback until re-extracted).
 * - Leaves whose turnIds are completely restored (e.g. un-omitting a turn) have `dirty` cleared if all original turnIds are valid again.
 */
export function reconcileBookWithHistory(
  book: CharacterMemoryBook,
  historyTurns: HistoryTurn[],
): { book: CharacterMemoryBook; changed: boolean; removedLeafIds: string[]; dirtyLeafIds: string[] } {
  const validNonOmitIds = new Set<string>();
  for (const t of historyTurns) {
    if (!t.omit) validNonOmitIds.add(t.id);
  }

  let changed = false;
  const removedLeafIds: string[] = [];
  const dirtyLeafIds: string[] = [];
  const nextLeaves: EpisodeLeaf[] = [];

  for (const leaf of book.leaves) {
    if (leaf.seed === true) {
      nextLeaves.push(leaf);
      continue;
    }
    const surviving = leaf.turnIds.filter(tid => validNonOmitIds.has(tid));
    if (surviving.length === 0) {
      removedLeafIds.push(leaf.id);
      changed = true;
      continue;
    }
    const isPartial = surviving.length !== leaf.turnIds.length;
    if (isPartial) {
      dirtyLeafIds.push(leaf.id);
      if (!leaf.dirty) {
        changed = true;
        nextLeaves.push({ ...leaf, dirty: true });
      } else {
        nextLeaves.push(leaf);
      }
    } else if (leaf.dirty) {
      // All original turnIds are valid again (e.g., omit toggled back off)
      changed = true;
      const clean = { ...leaf };
      delete clean.dirty;
      nextLeaves.push(clean);
    } else {
      nextLeaves.push(leaf);
    }
  }

  const existingLeafIds = new Set(nextLeaves.map(l => l.id));
  const nextSummaries = pruneBrokenComps(book.summaries, existingLeafIds);
  if (nextSummaries.length !== book.summaries.length) {
    changed = true;
  }

  if (!changed) {
    return { book, changed: false, removedLeafIds, dirtyLeafIds };
  }

  return {
    book: {
      ...book,
      leaves: nextLeaves,
      summaries: nextSummaries,
    },
    changed: true,
    removedLeafIds,
    dirtyLeafIds,
  };
}

const AFFINITY_LABELS: Record<string, string> = {
  '-2': '排斥 (-2)',
  '-1': '戒备/冷淡 (-1)',
  '0': '普通/中立 (0)',
  '1': '亲近/信任 (+1)',
  '2': '深爱/偏爱 (+2)',
};

export function formatAffinityLabel(level: number | null): string {
  if (level === null || level === undefined) return '未定';
  return AFFINITY_LABELS[String(level)] ?? String(level);
}

/**
 * Renders a human-readable read-only Markdown mirror of the v2 memory book (`memory.md`).
 */
export function renderMemoryMarkdownMirror(
  charName: string,
  derived: DerivedCharacterMemory,
  forestView: ForestViewNode[],
  now = new Date(),
): string {
  const lines: string[] = [
    `# ${charName}的长期记忆（自动生成只读镜像 · v2）`,
    '',
    '<!-- 本文件由记忆账本 book.json 自动同步生成，供查阅与兼容读取；请在应用内的「记忆账本」面板中编辑 -->',
    '',
    '## 1. 关系双轴与对话氛围',
    `- 关系定位：${derived.relationship.relation || '尚未定型'}`,
    `- 内心好感：${formatAffinityLabel(derived.relationship.affinityInner)}`,
    `- 外在态度：${formatAffinityLabel(derived.relationship.affinityOuter)}`,
    ...(derived.relationship.affinityNote ? [`- 关系备注：${derived.relationship.affinityNote}`] : []),
    ...(derived.dialogueFocus
      ? [
          `- 当前氛围：${derived.dialogueFocus.vibe}${derived.dialogueFocus.emotionalTone ? `（${derived.dialogueFocus.emotionalTone}）` : ''}`,
          ...(derived.dialogueFocus.unresolvedTopic ? [`- 未完话头：${derived.dialogueFocus.unresolvedTopic}`] : []),
        ]
      : []),
    '',
    '## 2. 生活小档案',
  ];

  if (derived.lifeDetails.length === 0) {
    lines.push('- 暂无记录');
  } else {
    for (const d of derived.lifeDetails) {
      const prefix = d.tier === 'pinned' ? '[PIN] ' : d.tier === 'archive' ? '[ARCHIVE] ' : '';
      const subj = d.subject === 'char' ? charName : '用户';
      const until = d.until ? `（截至 ${d.until.slice(0, 10)}）` : '';
      lines.push(`- ${prefix}[${subj}] ${d.text}${until}`);
    }
  }

  lines.push('', '## 3. 认知边界清单（她知道/以为的你的事）');
  if (derived.knowledge.length === 0) {
    lines.push('- 暂无记录');
  } else {
    for (const k of derived.knowledge) {
      lines.push(`- ${k.text}`);
    }
  }

  lines.push('', '## 4. 约定与挂念簿');
  const openPlans = derived.plans.filter(p => p.status === 'open');
  const resolvedPlans = derived.plans.filter(p => p.status === 'resolved').slice(-5);
  if (openPlans.length === 0 && resolvedPlans.length === 0) {
    lines.push('- 暂无约定或挂念');
  } else {
    for (const p of openPlans) {
      const tag = p.kind === 'promise' ? '约定' : '挂念';
      const when = p.targetTime ? `（${p.targetTime}）` : '';
      lines.push(`- [进行中·${tag}] ${p.content}${when}`);
    }
    for (const p of resolvedPlans) {
      const reason = p.resolvedReason ? `：${p.resolvedReason}` : '';
      lines.push(`- [已了结·${p.outcome ?? 'done'}] ${p.content}${reason}`);
    }
  }

  lines.push('', '## 5. 摘要森林概览');
  if (forestView.length === 0) {
    lines.push('- 暂无归档摘要');
  } else {
    for (const node of forestView) {
      const rel = formatRelativeRealTime(node.timeStart, node.timeEnd, now);
      const badge = node.seed ? '种子' : node.level > 0 ? `L${node.level}` : 'L0';
      lines.push(`- [${badge}] ${rel} ${node.text}`);
    }
  }

  return lines.join('\n') + '\n';
}
