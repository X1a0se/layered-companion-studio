// Zero-latency (<5ms) local 3-way RRF flashback retriever.
// Pure TypeScript, zero Node.js dependencies, zero external API calls.

import type { EpisodeLeaf, HistoryTurn } from './types';
import { formatRelativeRealTime, parseTemporalQueryIntent } from './time-rel';

const RRF_K = 60;
const BM25_K1 = 1.5;
const BM25_B = 0.75;

const STOP_CHARS = new Set([
  '的', '了', '呀', '嘛', '呢', '哦', '啦', '吧', '啊', '嗯', '唔', '诶', '欸',
  '么', '吗', '哈', '嘻', '嘿', '呵', '哇', '哟', '噢', '唉', '喂', '哼',
  '是', '在', '有', '就', '都', '也', '还', '很', '太', '好', '那', '这',
  '我', '你', '他', '她', '它', '们',
]);

const GENERIC_ADDRESS_WORDS = new Set([
  '哥哥', '主人', '姐姐', '妹妹', '前辈', '搭档', '宝贝', '亲爱', '哈哈', '嘻嘻', '嘿嘿',
  '今天', '现在', '刚才', '时候', '什么', '怎么', '为什么', '可以', '真的', '没有', '不是',
]);

export function fnv1aHash(str: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

/**
 * Tokenizes Chinese text into CJK character bigrams and ASCII alphanumeric words,
 * filtering punctuation, particles, generic addresses, and the character's own name.
 */
export function tokenizeForRecall(text: string, charName = ''): string[] {
  if (!text) return [];
  const lowered = text.toLowerCase();
  const charLower = charName.trim().toLowerCase();
  const tokens: string[] = [];

  // 1. ASCII / alphanumeric tokens (length >= 2)
  const asciiMatches = lowered.match(/[a-z0-9_+#.-]{2,}/g);
  if (asciiMatches) {
    for (const w of asciiMatches) {
      if (charLower && w === charLower) continue;
      tokens.push(w);
    }
  }

  // 2. CJK runs -> character bigrams (filtering stop particles & generic address words)
  const cjkRuns = lowered.match(/[\u4e00-\u9fff]+/g);
  if (cjkRuns) {
    for (const run of cjkRuns) {
      // Strip occurrences of charName from the run to prevent every mention from matching
      const cleanedRun = charLower.length >= 2 ? run.split(charLower).join(' ') : run;
      for (const seg of cleanedRun.split(' ')) {
        // Filter single-char stop particles when building bigrams
        const filteredChars: string[] = [];
        for (const ch of seg) {
          if (!STOP_CHARS.has(ch)) filteredChars.push(ch);
        }
        if (filteredChars.length === 1) {
          // Only keep isolated single CJK char if not stop
          const single = filteredChars[0];
          if (!STOP_CHARS.has(single) && single !== charLower) {
            tokens.push(single);
          }
        } else {
          for (let i = 0; i < filteredChars.length - 1; i++) {
            const bg = filteredChars[i] + filteredChars[i + 1];
            if (GENERIC_ADDRESS_WORDS.has(bg)) continue;
            if (charLower && charLower.includes(bg) && bg.length <= 2) continue;
            tokens.push(bg);
          }
        }
      }
    }
  }

  return tokens;
}

export interface RecallOptions {
  charId: string;
  charName: string;
  leaves: EpisodeLeaf[];
  historyTurns: HistoryTurn[];
  activeWindowTurnIds: Set<string>;
  recentUserInputs: string[];
  nowDate?: Date;
  maxRecallItems?: number;
  maxVerbatimItems?: number;
  skipCache?: boolean;
}

export interface RecallHit {
  leaf: EpisodeLeaf;
  tier: 'verbatim' | 'summary';
  rrfScore: number;
  bm25Score: number;
  anchorScore: number;
  temporalScore: number;
  matchedTurns: HistoryTurn[];
  rendered: string;
}

export interface RecallResult {
  formatted: string;
  hits: RecallHit[];
  elapsedMs: number;
  temporalLabel: string | null;
  fromCache: boolean;
}

const recallCache = new Map<string, RecallResult>();
const MAX_RECALL_CACHE = 64;

export function clearRecallCache(): void {
  recallCache.clear();
}

function setRecallCache(key: string, val: RecallResult): void {
  if (recallCache.size >= MAX_RECALL_CACHE) {
    const firstKey = recallCache.keys().next().value;
    if (firstKey !== undefined) recallCache.delete(firstKey);
  }
  recallCache.set(key, val);
}

interface CandidateDoc {
  leaf: EpisodeLeaf;
  turns: HistoryTurn[];
  tokens: string[];
  tf: Map<string, number>;
  length: number;
}

function scoreTurnMatch(turn: HistoryTurn, queryTokenSet: Set<string>, charName: string): number {
  if (queryTokenSet.size === 0) return 0;
  const turnTokens = tokenizeForRecall(`${turn.user} ${turn.assistant}`, charName);
  if (turnTokens.length === 0) return 0;
  let hits = 0;
  const seen = new Set<string>();
  for (const tok of turnTokens) {
    if (queryTokenSet.has(tok) && !seen.has(tok)) {
      seen.add(tok);
      hits++;
    }
  }
  // Reward overlap count normalized gently by query token count
  return hits + hits / Math.max(2, queryTokenSet.size);
}

function scoreAnchorAndTopics(leaf: EpisodeLeaf, recentInputs: string[]): number {
  const combined = recentInputs.join(' ').toLowerCase();
  if (!combined.trim()) return 0;

  let score = 0;
  const phrases = [
    ...(leaf.anchors ?? []).map(a => ({ text: a.trim().toLowerCase(), weight: 3.0 })),
    ...(leaf.topics ?? []).map(t => ({ text: t.trim().toLowerCase(), weight: 2.0 })),
  ].filter(p => p.text.length >= 2 && !GENERIC_ADDRESS_WORDS.has(p.text));

  for (const { text, weight } of phrases) {
    if (combined.includes(text)) {
      score += weight;
      continue;
    }
    // 2-char bigram substring fallback for CJK phrases >= 3 chars
    if (text.length >= 3) {
      let subHits = 0;
      for (let i = 0; i < text.length - 1; i++) {
        const bg = text.slice(i, i + 2);
        if (!GENERIC_ADDRESS_WORDS.has(bg) && combined.includes(bg)) {
          subHits++;
        }
      }
      if (subHits > 0) {
        score += Math.min(weight * 0.6, subHits * 0.8);
      }
    }
  }
  return score;
}

function scoreTemporalOverlap(leaf: EpisodeLeaf, rangeStartMs: number, rangeEndMs: number): number {
  const s = Date.parse(leaf.timeStart);
  const e = Date.parse(leaf.timeEnd || leaf.timeStart);
  if (Number.isNaN(s)) return 0;
  const leafEnd = Number.isNaN(e) ? s : Math.max(s, e);

  // Direct overlap
  if (s <= rangeEndMs && leafEnd >= rangeStartMs) {
    const overlapStart = Math.max(s, rangeStartMs);
    const overlapEnd = Math.min(leafEnd, rangeEndMs);
    const overlapRatio = Math.max(0.1, (overlapEnd - overlapStart + 60_000) / Math.max(60_000, leafEnd - s + 60_000));
    return 3.0 + overlapRatio;
  }

  // Nearby within 12 hours gets a small soft proximity score
  const distMs = leafEnd < rangeStartMs ? rangeStartMs - leafEnd : s - rangeEndMs;
  if (distMs <= 12 * 3_600_000) {
    return 1.0 * (1 - distMs / (12 * 3_600_000));
  }
  return 0;
}

/**
 * Performs local multi-channel RRF recall over out-of-window EpisodeLeaves and their raw turns.
 */
export function recallMemoriesLocal(opts: RecallOptions): RecallResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const nowDate = opts.nowDate ?? new Date();
  const maxRecallItems = opts.maxRecallItems ?? 4;
  const maxVerbatimItems = opts.maxVerbatimItems ?? 2;

  const recentInputs = opts.recentUserInputs.map(s => s.trim()).filter(Boolean).slice(-2);
  const latestQuery = recentInputs[recentInputs.length - 1] ?? '';

  const latestTurnId = opts.historyTurns.length > 0 ? opts.historyTurns[opts.historyTurns.length - 1].id : 'empty';
  const cacheKey = `${opts.charId}::${latestTurnId}::${opts.leaves.length}::${fnv1aHash(recentInputs.join('\n'))}`;

  if (!opts.skipCache && recallCache.has(cacheKey)) {
    const cached = recallCache.get(cacheKey)!;
    return { ...cached, fromCache: true };
  }

  if (!latestQuery) {
    const empty: RecallResult = { formatted: '', hits: [], elapsedMs: 0, temporalLabel: null, fromCache: false };
    return empty;
  }

  // Build turn lookup (non-omit only)
  const turnById = new Map<string, HistoryTurn>();
  for (const t of opts.historyTurns) {
    if (!t.omit) turnById.set(t.id, t);
  }

  // Filter eligible out-of-window leaves
  const candidates: CandidateDoc[] = [];
  for (const leaf of opts.leaves) {
    if (leaf.seed || leaf.dirty) continue;
    if (leaf.turnIds.length === 0) continue;
    // Exclude any leaf that overlaps with the active raw window
    if (leaf.turnIds.some(tid => opts.activeWindowTurnIds.has(tid))) continue;

    const turns: HistoryTurn[] = [];
    for (const tid of leaf.turnIds) {
      const turn = turnById.get(tid);
      if (turn) turns.push(turn);
    }
    if (turns.length === 0) continue;

    const docText = `${leaf.text}\n${turns.map(t => `${t.user} ${t.assistant}`).join('\n')}`;
    const tokens = tokenizeForRecall(docText, opts.charName);
    const tf = new Map<string, number>();
    for (const tok of tokens) {
      tf.set(tok, (tf.get(tok) ?? 0) + 1);
    }
    candidates.push({ leaf, turns, tokens, tf, length: Math.max(1, tokens.length) });
  }

  if (candidates.length === 0) {
    const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    const empty: RecallResult = { formatted: '', hits: [], elapsedMs, temporalLabel: null, fromCache: false };
    if (!opts.skipCache) setRecallCache(cacheKey, empty);
    return empty;
  }

  // Channel 1: BM25 over CJK bigrams + ASCII tokens
  const queryTokens = tokenizeForRecall(recentInputs.join(' '), opts.charName);
  const queryTokenSet = new Set(queryTokens);
  const avgDocLen = candidates.reduce((acc, c) => acc + c.length, 0) / candidates.length;
  const N = candidates.length;

  const df = new Map<string, number>();
  for (const tok of queryTokenSet) {
    let count = 0;
    for (const c of candidates) {
      if (c.tf.has(tok)) count++;
    }
    df.set(tok, count);
  }

  const bm25Scores = candidates.map(c => {
    if (queryTokenSet.size === 0) return 0;
    let score = 0;
    for (const tok of queryTokenSet) {
      const freq = c.tf.get(tok) ?? 0;
      if (freq === 0) continue;
      const docFreq = df.get(tok) ?? 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const denom = freq + BM25_K1 * (1 - BM25_B + BM25_B * (c.length / Math.max(1, avgDocLen)));
      score += idf * ((freq * (BM25_K1 + 1)) / denom);
    }
    return score;
  });

  // Channel 2: Anchor & topic matching
  const anchorScores = candidates.map(c => scoreAnchorAndTopics(c.leaf, recentInputs));

  // Channel 3: Temporal query intent matching
  const temporalIntent = parseTemporalQueryIntent(latestQuery, nowDate);
  const temporalScores = candidates.map(c =>
    temporalIntent ? scoreTemporalOverlap(c.leaf, temporalIntent.startMs, temporalIntent.endMs) : 0,
  );

  // Build per-channel ranks (1-indexed, only for positive scores)
  const buildRankMap = (scores: number[]): Map<number, number> => {
    const indexed = scores
      .map((s, idx) => ({ idx, s }))
      .filter(x => x.s > 0)
      .sort((a, b) => b.s - a.s);
    const map = new Map<number, number>();
    indexed.forEach((item, rank) => map.set(item.idx, rank + 1));
    return map;
  };

  const bm25Ranks = buildRankMap(bm25Scores);
  const anchorRanks = buildRankMap(anchorScores);
  const temporalRanks = buildRankMap(temporalScores);

  interface ScoredCandidate {
    idx: number;
    rrf: number;
    bm25: number;
    anchor: number;
    temporal: number;
    channelsHit: number;
    bestTurnScore: number;
    matchedTurns: HistoryTurn[];
  }

  const scored: ScoredCandidate[] = [];
  for (let i = 0; i < candidates.length; i++) {
    let rrf = 0;
    let channelsHit = 0;
    const r1 = bm25Ranks.get(i);
    if (r1 !== undefined) {
      rrf += 1 / (RRF_K + r1);
      channelsHit++;
    }
    const r2 = anchorRanks.get(i);
    if (r2 !== undefined) {
      rrf += 1.15 / (RRF_K + r2);
      channelsHit++;
    }
    const r3 = temporalRanks.get(i);
    if (r3 !== undefined) {
      rrf += 1.1 / (RRF_K + r3);
      channelsHit++;
    }
    if (channelsHit === 0) continue;

    // Require meaningful signal: either multi-channel hit, strong anchor/temporal match, or solid BM25 score
    const bm25 = bm25Scores[i];
    const anchor = anchorScores[i];
    const temporal = temporalScores[i];
    const passesBase =
      channelsHit >= 2 ||
      anchor >= 2.0 ||
      temporal >= 2.5 ||
      bm25 >= 1.15;

    if (!passesBase) continue;

    // Rank raw turns inside this leaf for potential verbatim flashback
    const rankedTurns = candidates[i].turns
      .map((turn, tIdx) => ({
        turn,
        tIdx,
        score: scoreTurnMatch(turn, queryTokenSet, opts.charName),
      }))
      .sort((a, b) => b.score - a.score || b.tIdx - a.tIdx);

    const bestTurnScore = rankedTurns[0]?.score ?? 0;
    const matchedTurns = rankedTurns
      .filter(x => x.score > 0)
      .slice(0, 2)
      .sort((a, b) => a.tIdx - b.tIdx)
      .map(x => x.turn);

    // If temporal-only query matched strongly without keyword overlap, still allow last 1-2 turns
    const fallbackTurns = matchedTurns.length > 0
      ? matchedTurns
      : (temporal >= 2.5 ? candidates[i].turns.slice(-2) : []);

    scored.push({
      idx: i,
      rrf,
      bm25,
      anchor,
      temporal,
      channelsHit,
      bestTurnScore,
      matchedTurns: fallbackTurns,
    });
  }

  scored.sort((a, b) => b.rrf - a.rrf || (b.bm25 + b.anchor + b.temporal) - (a.bm25 + a.anchor + a.temporal));

  const top = scored.slice(0, maxRecallItems);
  const verbatimHits: RecallHit[] = [];
  const summaryHits: RecallHit[] = [];

  for (const item of top) {
    const doc = candidates[item.idx];
    const timeLabel = formatRelativeRealTime(doc.leaf.timeStart, doc.leaf.timeEnd, nowDate);
    const qualifiesVerbatim =
      verbatimHits.length < maxVerbatimItems &&
      item.matchedTurns.length > 0 &&
      (
        (item.rrf >= 0.028 && item.bestTurnScore >= 1.5) ||
        (item.bestTurnScore >= 2.4 && (item.bm25 >= 1.5 || item.anchor >= 2.5)) ||
        (item.temporal >= 3.0 && item.channelsHit >= 2)
      );

    if (qualifiesVerbatim) {
      const turnLines = item.matchedTurns
        .map(t => `  用户：「${t.user}」\n  ${opts.charName}：「${t.assistant}」`)
        .join('\n');
      const rendered = `- ${timeLabel}\n${turnLines}`;
      verbatimHits.push({
        leaf: doc.leaf,
        tier: 'verbatim',
        rrfScore: item.rrf,
        bm25Score: item.bm25,
        anchorScore: item.anchor,
        temporalScore: item.temporal,
        matchedTurns: item.matchedTurns,
        rendered,
      });
    } else {
      const rendered = `- ${timeLabel} ${doc.leaf.text}`;
      summaryHits.push({
        leaf: doc.leaf,
        tier: 'summary',
        rrfScore: item.rrf,
        bm25Score: item.bm25,
        anchorScore: item.anchor,
        temporalScore: item.temporal,
        matchedTurns: [],
        rendered,
      });
    }
  }

  const allHits = [...verbatimHits, ...summaryHits];
  const sections: string[] = [];
  if (verbatimHits.length > 0) {
    sections.push('【原话记忆闪回（曾说过的具体原话与语气）】\n' + verbatimHits.map(h => h.rendered).join('\n'));
  }
  if (summaryHits.length > 0) {
    sections.push('【相关往事片段】\n' + summaryHits.map(h => h.rendered).join('\n'));
  }

  const formatted = sections.join('\n');
  const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  const result: RecallResult = {
    formatted,
    hits: allHits,
    elapsedMs,
    temporalLabel: temporalIntent?.label ?? null,
    fromCache: false,
  };

  if (!opts.skipCache) setRecallCache(cacheKey, result);
  return result;
}
