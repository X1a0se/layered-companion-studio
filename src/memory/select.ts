// Summary forest intactness minimal-splitting selector & 3-tier life details gate.
// Pure TypeScript, zero Node.js dependencies.

import type {
  CharacterMemoryBook,
  EpisodeLeaf,
  ForestViewNode,
  MemLifeDetail,
  MemSummaryNode,
} from './types';

/**
 * Selects the highest-level intact summary forest nodes whose descendant leaves all satisfy `leafEligible`.
 * - A summary node is intact iff all its `childIds` exist, are non-dirty, and are recursively intact (cycle-safe).
 * - If a summary node is intact AND all its descendant leaves satisfy `leafEligible`, it is selected as a single block.
 * - Otherwise it splits minimally into its children so intact sibling branches remain compressed while only dirty/ineligible branches expand.
 * - Returned nodes are sorted ascending by earliest descendant leaf order/time.
 */
export function selectViewNodes(
  book: CharacterMemoryBook,
  validLeafIds: Set<string>,
  leafEligible: (leaf: EpisodeLeaf) => boolean,
): ForestViewNode[] {
  const leafById = new Map<string, EpisodeLeaf>();
  const leafOrder = new Map<string, number>();
  book.leaves.forEach((leaf, idx) => {
    if (validLeafIds.has(leaf.id) && !leaf.dirty) {
      leafById.set(leaf.id, leaf);
      leafOrder.set(leaf.id, idx);
    }
  });

  const summaryById = new Map<string, MemSummaryNode>();
  for (const s of book.summaries) {
    summaryById.set(s.id, s);
  }

  const referencedIds = new Set<string>();
  for (const s of book.summaries) {
    for (const cid of s.childIds) referencedIds.add(cid);
  }

  const intactMemo = new Map<string, boolean>();
  const visitingIntact = new Set<string>();

  const isIntact = (nodeId: string): boolean => {
    if (intactMemo.has(nodeId)) return intactMemo.get(nodeId)!;
    if (visitingIntact.has(nodeId)) return false; // cycle guard
    if (leafById.has(nodeId)) {
      intactMemo.set(nodeId, true);
      return true;
    }
    const summary = summaryById.get(nodeId);
    if (!summary || summary.childIds.length === 0) {
      intactMemo.set(nodeId, false);
      return false;
    }
    visitingIntact.add(nodeId);
    let ok = true;
    for (const cid of summary.childIds) {
      if (!isIntact(cid)) {
        ok = false;
        break;
      }
    }
    visitingIntact.delete(nodeId);
    intactMemo.set(nodeId, ok);
    return ok;
  };

  const descLeavesMemo = new Map<string, EpisodeLeaf[]>();
  const visitingDesc = new Set<string>();

  const getDescendantLeaves = (nodeId: string): EpisodeLeaf[] => {
    if (descLeavesMemo.has(nodeId)) return descLeavesMemo.get(nodeId)!;
    if (visitingDesc.has(nodeId)) return [];
    const leaf = leafById.get(nodeId);
    if (leaf) {
      const arr = [leaf];
      descLeavesMemo.set(nodeId, arr);
      return arr;
    }
    const summary = summaryById.get(nodeId);
    if (!summary) return [];
    visitingDesc.add(nodeId);
    const out: EpisodeLeaf[] = [];
    const seen = new Set<string>();
    for (const cid of summary.childIds) {
      for (const l of getDescendantLeaves(cid)) {
        if (!seen.has(l.id)) {
          seen.add(l.id);
          out.push(l);
        }
      }
    }
    visitingDesc.delete(nodeId);
    descLeavesMemo.set(nodeId, out);
    return out;
  };

  const selected: ForestViewNode[] = [];
  const emittedNodeIds = new Set<string>();
  const emittedLeafIds = new Set<string>();

  const visit = (nodeId: string, stack: Set<string>): void => {
    if (stack.has(nodeId) || emittedNodeIds.has(nodeId)) return;

    const leaf = leafById.get(nodeId);
    if (leaf) {
      if (!emittedLeafIds.has(leaf.id) && leafEligible(leaf)) {
        emittedNodeIds.add(leaf.id);
        emittedLeafIds.add(leaf.id);
        selected.push({
          kind: 'leaf',
          id: leaf.id,
          level: 0,
          text: leaf.text,
          timeStart: leaf.timeStart,
          timeEnd: leaf.timeEnd,
          leafIds: [leaf.id],
          turnIds: [...leaf.turnIds],
          ...(leaf.seed ? { seed: true } : {}),
        });
      }
      return;
    }

    const summary = summaryById.get(nodeId);
    if (!summary) return;

    const descLeaves = getDescendantLeaves(summary.id);
    if (descLeaves.length === 0) return;

    if (
      isIntact(summary.id) &&
      descLeaves.every(l => !emittedLeafIds.has(l.id) && leafEligible(l))
    ) {
      emittedNodeIds.add(summary.id);
      const turnIds: string[] = [];
      for (const l of descLeaves) {
        emittedLeafIds.add(l.id);
        turnIds.push(...l.turnIds);
      }
      selected.push({
        kind: 'summary',
        id: summary.id,
        level: summary.level,
        text: summary.text,
        timeStart: summary.timeStart,
        timeEnd: summary.timeEnd,
        childIds: [...summary.childIds],
        leafIds: descLeaves.map(l => l.id),
        turnIds,
        auto: summary.auto,
      });
      return;
    }

    // Minimal split: recurse into children
    stack.add(nodeId);
    for (const cid of summary.childIds) {
      visit(cid, stack);
    }
    stack.delete(nodeId);
  };

  // Root nodes = summaries & valid non-dirty leaves not referenced by any summary's childIds
  const rootSummaryIds = book.summaries
    .filter(s => !referencedIds.has(s.id))
    .map(s => s.id);
  const rootLeafIds = book.leaves
    .filter(l => leafById.has(l.id) && !referencedIds.has(l.id))
    .map(l => l.id);

  for (const sid of rootSummaryIds) {
    visit(sid, new Set());
  }
  for (const lid of rootLeafIds) {
    visit(lid, new Set());
  }

  // Fallback: any valid eligible leaf still not emitted (e.g. trapped in a cyclic summary)
  for (const leaf of book.leaves) {
    if (leafById.has(leaf.id) && !emittedLeafIds.has(leaf.id) && leafEligible(leaf)) {
      emittedLeafIds.add(leaf.id);
      selected.push({
        kind: 'leaf',
        id: leaf.id,
        level: 0,
        text: leaf.text,
        timeStart: leaf.timeStart,
        timeEnd: leaf.timeEnd,
        leafIds: [leaf.id],
        turnIds: [...leaf.turnIds],
        ...(leaf.seed ? { seed: true } : {}),
      });
    }
  }

  const earliestOrder = (node: ForestViewNode): number => {
    let min = Number.POSITIVE_INFINITY;
    for (const lid of node.leafIds) {
      const ord = leafOrder.get(lid);
      if (ord !== undefined && ord < min) min = ord;
    }
    return min;
  };

  selected.sort((a, b) => {
    const oa = earliestOrder(a);
    const ob = earliestOrder(b);
    if (oa !== ob) return oa - ob;
    return Date.parse(a.timeStart || '0') - Date.parse(b.timeStart || '0');
  });

  return selected;
}

function matchesContextKeywords(detail: MemLifeDetail, contextLower: string): boolean {
  if (!contextLower) return false;
  const keywords = [...(detail.anchors ?? []), ...(detail.topics ?? [])]
    .map(k => k.trim().toLowerCase())
    .filter(k => k.length >= 2);
  if (keywords.length === 0) return false;
  return keywords.some(kw => contextLower.includes(kw));
}

function isExpiredUntil(untilIso: string | undefined, nowIso: string): boolean {
  if (!untilIso || !untilIso.trim()) return false;
  const trimmed = untilIso.trim();
  // Support YYYY-MM-DD (expires after end of that local/UTC day) or full ISO timestamp
  const targetMs = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? Date.parse(`${trimmed}T23:59:59.999Z`)
    : Date.parse(trimmed);
  const nowMs = Date.parse(nowIso);
  if (Number.isNaN(targetMs) || Number.isNaN(nowMs)) return false;
  return nowMs > targetMs;
}

/**
 * Three-tier injection gate for lifeDetails ("Remembering ≠ mentioning every turn"):
 * - `pinned`: always injected, capped at 5.
 * - `active`: skipped if `until` has passed; otherwise included if anchors/topics match `recentContextText` OR if it has no keywords; combined cap with pinned = 7.
 * - `archive`: ONLY surfaced when anchors/topics are non-empty and explicitly match `recentContextText`; still respects total cap 7.
 */
export function selectLifeDetailsForInjection(
  details: MemLifeDetail[],
  recentContextText: string,
  nowIso = new Date().toISOString(),
  opts: { maxPinned?: number; maxTotal?: number } = {},
): MemLifeDetail[] {
  const maxPinned = opts.maxPinned ?? 5;
  const maxTotal = opts.maxTotal ?? 7;
  const contextLower = recentContextText.toLowerCase();

  const selected: MemLifeDetail[] = [];
  const selectedIds = new Set<string>();

  // 1. Pinned tier (max 5)
  const pinned = details.filter(d => d.tier === 'pinned').slice(0, maxPinned);
  for (const d of pinned) {
    selected.push(d);
    selectedIds.add(d.id);
  }
  if (selected.length >= maxTotal) return selected.slice(0, maxTotal);

  // 2. Active tier: matched-by-keyword first, then keyword-less general active items
  const activeValid = details.filter(
    d => d.tier === 'active' && !selectedIds.has(d.id) && !isExpiredUntil(d.until, nowIso),
  );
  const activeMatched: MemLifeDetail[] = [];
  const activeUnanchored: MemLifeDetail[] = [];

  for (const d of activeValid) {
    const hasKeywords = [...(d.anchors ?? []), ...(d.topics ?? [])].some(k => k.trim().length >= 2);
    if (hasKeywords) {
      if (matchesContextKeywords(d, contextLower)) activeMatched.push(d);
    } else {
      activeUnanchored.push(d);
    }
  }

  // 3. Archive tier: ONLY when anchors/topics are non-empty and explicitly hit recentContextText
  const archiveMatched = details.filter(
    d =>
      d.tier === 'archive' &&
      !selectedIds.has(d.id) &&
      matchesContextKeywords(d, contextLower),
  );

  // Priority: keyword-matched active -> keyword-matched archive -> unanchored active
  for (const pool of [activeMatched, archiveMatched, activeUnanchored]) {
    for (const d of pool) {
      if (selected.length >= maxTotal) break;
      if (selectedIds.has(d.id)) continue;
      selected.push(d);
      selectedIds.add(d.id);
    }
    if (selected.length >= maxTotal) break;
  }

  return selected;
}
