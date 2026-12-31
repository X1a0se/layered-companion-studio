// Dual-mode adaptive memory prompt injection assembler (Stateless API/Mobile vs Stateful CLI).
// Pure TypeScript, zero Node.js dependencies.

import type {
  CharacterMemoryBook,
  DerivedCharacterMemory,
  HistoryTurn,
  MemoryStateRecord,
  SharedPublicCard,
  WorldEventEntry,
} from './types';
import { formatAffinityLabel } from './replay';
import { selectLifeDetailsForInjection, selectViewNodes } from './select';
import { recallMemoriesLocal, type RecallResult } from './recall';
import { formatLocalTime, formatRelativeRealTime, formatTimeGap } from './time-rel';
import { PRIVATE_BRIEFING_CLOSE, PRIVATE_BRIEFING_OPEN } from './prompts';

function formatPublicCardSection(card: SharedPublicCard): string {
  const parts: string[] = [];
  if (card.userNickname?.trim()) parts.push(`- 公开称呼：${card.userNickname.trim()}`);
  if (card.timezone?.trim()) parts.push(`- 时区：${card.timezone.trim()}`);
  if (card.publicNotes?.trim()) parts.push(`- 公开备注：${card.publicNotes.trim()}`);
  if (parts.length === 0) return '';
  return `### 公开名片\n${parts.join('\n')}`;
}

function formatWorldEventsSection(
  worldEvents: WorldEventEntry[],
  selfCharId: string,
  now: Date,
  limit = 6,
): string {
  const others = worldEvents
    .filter(e => e.sourceCharId !== selfCharId && e.text.trim())
    .slice(-limit);
  if (others.length === 0) return '';
  const lines = others.map(e => {
    const rel = formatRelativeRealTime(e.ts, e.ts, now);
    return `- ${rel} [听闻关于${e.sourceCharName}] ${e.text}`;
  });
  return [
    '### 跨角色公共传闻（你只是路过听说/听别人提起，引用时请保持“听说/好像”的自然口吻）',
    ...lines,
  ].join('\n');
}

function formatRelationshipAndFocusSection(
  derived: DerivedCharacterMemory,
  charName: string,
): string {
  const r = derived.relationship;
  const lines: string[] = [];
  if (r.relation) lines.push(`- 关系定位：${r.relation}`);
  if (r.affinityInner !== null || r.affinityOuter !== null) {
    lines.push(
      `- 双轴情感：内心好感=${formatAffinityLabel(r.affinityInner)} ｜ 外在态度=${formatAffinityLabel(r.affinityOuter)}`,
    );
  }
  if (r.affinityNote) lines.push(`- 情感备注：${r.affinityNote}`);
  if (derived.dialogueFocus) {
    const df = derived.dialogueFocus;
    lines.push(`- 当前氛围：${df.vibe}${df.emotionalTone ? `（${df.emotionalTone}）` : ''}`);
    if (df.unresolvedTopic) lines.push(`- 未完话头：${df.unresolvedTopic}`);
  }
  if (lines.length === 0) return '';
  return `### 你（${charName}）与用户的关系与当前氛围\n${lines.join('\n')}`;
}

function formatLifeDetailsSection(
  derived: DerivedCharacterMemory,
  charName: string,
  recentContextText: string,
  nowIso: string,
): { text: string; selectedIds: string[] } {
  const picked = selectLifeDetailsForInjection(derived.lifeDetails, recentContextText, nowIso);
  if (picked.length === 0) return { text: '', selectedIds: [] };
  const lines = picked.map(d => {
    const who = d.subject === 'char' ? charName : '用户';
    const tag = d.tier === 'pinned' ? '置顶' : d.tier === 'archive' ? '唤起' : '近况';
    return `- [${tag}·${who}] ${d.text}`;
  });
  return {
    text: `### 生活小档案（仅作自然背景，未聊到时勿强行提起）\n${lines.join('\n')}`,
    selectedIds: picked.map(d => d.id),
  };
}

function formatKnowledgeSection(derived: DerivedCharacterMemory): string {
  const header =
    '### 你的认知边界（仅下列条目为你已知或以为的用户私事；未在此列且当前对话未交代的用户私事，默认你尚不知情，切勿装作全知）';
  if (derived.knowledge.length === 0) {
    return `${header}\n- （目前仅了解你们在当前对话中聊到的内容）`;
  }
  const recent = derived.knowledge.slice(-15);
  return `${header}\n${recent.map(k => `- ${k.text}`).join('\n')}`;
}

function formatPlansSection(derived: DerivedCharacterMemory): string {
  const open = derived.plans.filter(p => p.status === 'open');
  const resolved = derived.plans.filter(p => p.status === 'resolved').slice(-3);
  if (open.length === 0 && resolved.length === 0) return '';
  const lines: string[] = [];
  for (const p of open) {
    const kind = p.kind === 'promise' ? '双向约定' : '待跟进';
    const when = p.targetTime ? `（时机：${p.targetTime}）` : '';
    lines.push(`- [未了结·${kind}] ${p.content}${when}`);
  }
  for (const p of resolved) {
    const outcomeMap: Record<string, string> = { done: '已兑现', cancelled: '已取消', failed: '未达成' };
    const reason = p.resolvedReason ? `（${p.resolvedReason}）` : '';
    lines.push(`- [${outcomeMap[p.outcome ?? 'done'] ?? '已了结'}·勿复读] ${p.content}${reason}`);
  }
  return `### 约定与挂念簿\n${lines.join('\n')}`;
}

export interface ApiInjectionParams {
  charId: string;
  charName: string;
  book: CharacterMemoryBook;
  derived: DerivedCharacterMemory;
  historyTurns: HistoryTurn[];
  activeWindowTurnIds: Set<string>;
  recentUserInputs: string[];
  state: MemoryStateRecord;
  publicCard: SharedPublicCard;
  worldEvents: WorldEventEntry[];
  now?: Date;
}

export interface ApiInjectionResult {
  block: string;
  recall: RecallResult;
  selectedLifeDetailIds: string[];
}

/**
 * Mode 1: Stateless HTTP API / Android Mobile sliding-window injection.
 * Forest excludes any leaf overlapping with `activeWindowTurnIds` so raw turns and summaries never duplicate.
 */
export function buildApiMemorySystemBlock(params: ApiInjectionParams): ApiInjectionResult {
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();

  const nonOmitTurns = params.historyTurns.filter(t => !t.omit);
  const validTurnIds = new Set(nonOmitTurns.map(t => t.id));
  const validLeafIds = new Set(
    params.book.leaves
      .filter(l => l.seed === true || l.turnIds.some(tid => validTurnIds.has(tid)))
      .map(l => l.id),
  );

  // Leaf is eligible for forest injection ONLY if all its valid turns are outside activeWindowTurnIds
  const forestNodes = selectViewNodes(params.book, validLeafIds, leaf => {
    if (leaf.seed) return true;
    const validIds = leaf.turnIds.filter(tid => validTurnIds.has(tid));
    return validIds.length > 0 && validIds.every(tid => !params.activeWindowTurnIds.has(tid));
  });

  // Local <5ms RRF flashback retrieval
  const recall = recallMemoriesLocal({
    charId: params.charId,
    charName: params.charName,
    leaves: params.book.leaves,
    historyTurns: nonOmitTurns,
    activeWindowTurnIds: params.activeWindowTurnIds,
    recentUserInputs: params.recentUserInputs,
    nowDate: now,
  });

  // Recent 6 turns + current user input for lifeDetails keyword gate
  const recentContextText = [
    ...nonOmitTurns.slice(-6).map(t => `${t.user} ${t.assistant}`),
    ...params.recentUserInputs,
  ].join('\n');

  const sections: string[] = [
    PRIVATE_BRIEFING_OPEN,
    `- 当前现实时间：${formatLocalTime(now)}`,
    `- 距离上次对话：${formatTimeGap(params.state.lastActiveAt, now)}`,
  ];

  const pubCard = formatPublicCardSection(params.publicCard);
  if (pubCard) sections.push('', pubCard);

  const worldSec = formatWorldEventsSection(params.worldEvents, params.charId, now);
  if (worldSec) sections.push('', worldSec);

  if (forestNodes.length > 0) {
    const forestLines = forestNodes.slice(-10).map(n => {
      const rel = formatRelativeRealTime(n.timeStart, n.timeEnd, now);
      return `- ${rel} ${n.text}`;
    });
    sections.push('', `### 往日对话脉络\n${forestLines.join('\n')}`);
  }

  if (recall.formatted) {
    sections.push('', recall.formatted);
  }

  const relSec = formatRelationshipAndFocusSection(params.derived, params.charName);
  if (relSec) sections.push('', relSec);

  const lifeRes = formatLifeDetailsSection(params.derived, params.charName, recentContextText, nowIso);
  if (lifeRes.text) sections.push('', lifeRes.text);

  sections.push('', formatKnowledgeSection(params.derived));

  const plansSec = formatPlansSection(params.derived);
  if (plansSec) sections.push('', plansSec);

  sections.push(PRIVATE_BRIEFING_CLOSE);

  return {
    block: sections.join('\n'),
    recall,
    selectedLifeDetailIds: lifeRes.selectedIds,
  };
}

/**
 * Mode 2A: CLI fresh session or rotated session (covers ALL historical leaves).
 */
export function buildCliInitialMemoryBlock(params: Omit<ApiInjectionParams, 'activeWindowTurnIds'>): ApiInjectionResult {
  return buildApiMemorySystemBlock({
    ...params,
    activeWindowTurnIds: new Set<string>(),
  });
}

export interface CliIncrementalParams {
  charId: string;
  charName: string;
  book: CharacterMemoryBook;
  derived: DerivedCharacterMemory;
  historyTurns: HistoryTurn[];
  recentUserInputs: string[];
  state: MemoryStateRecord;
  worldEvents: WorldEventEntry[];
  latestBookMtimeMs: number;
  now?: Date;
}

export interface CliIncrementalResult {
  incrementalContext: string;
  triggeredReasons: string[];
  recall: RecallResult;
  latestWorldEventId: string | null;
}

const CLI_GAP_TRIGGER_MS = 30 * 60_000;

/**
 * Mode 2B: CLI resumed session (`sessionId` exists).
 * Emits a compact whisper block ONLY if at least one of the 5 trigger conditions fires:
 *   1) Local RRF recall hit a pre-session episode/verbatim flashback;
 *   2) User input hit an `active` or `archive` lifeDetail anchor;
 *   3) Another character produced a new `worldEvent`;
 *   4) Gap since lastActiveAt >= 30 minutes;
 *   5) Memory book was updated in background or via UI panel.
 * Otherwise returns empty string `""` for zero token overhead.
 */
export function buildCliIncrementalMemoryBlock(params: CliIncrementalParams): CliIncrementalResult {
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const nonOmitTurns = params.historyTurns.filter(t => !t.omit);

  // Exclude turns from the current CLI session from RRF flashback
  const inSessionCount = Math.max(0, params.state.turnsInSession || 0);
  const activeWindowTurnIds = new Set(
    inSessionCount > 0 ? nonOmitTurns.slice(-inSessionCount).map(t => t.id) : [],
  );

  const recall = recallMemoriesLocal({
    charId: params.charId,
    charName: params.charName,
    leaves: params.book.leaves,
    historyTurns: nonOmitTurns,
    activeWindowTurnIds,
    recentUserInputs: params.recentUserInputs,
    nowDate: now,
  });

  const latestUserText = params.recentUserInputs[params.recentUserInputs.length - 1] ?? '';
  const latestUserLower = latestUserText.toLowerCase();

  // Trigger 2: active/archive lifeDetail explicitly matched by latest user input
  const triggeredDetails = params.derived.lifeDetails.filter(d => {
    if (d.tier === 'pinned') return false;
    const kws = [...(d.anchors ?? []), ...(d.topics ?? [])]
      .map(k => k.trim().toLowerCase())
      .filter(k => k.length >= 2);
    if (kws.length === 0) return false;
    if (d.tier === 'active' && d.until) {
      const targetMs = /^\d{4}-\d{2}-\d{2}$/.test(d.until)
        ? Date.parse(`${d.until}T23:59:59.999Z`)
        : Date.parse(d.until);
      if (!Number.isNaN(targetMs) && now.getTime() > targetMs) return false;
    }
    return kws.some(kw => latestUserLower.includes(kw));
  });

  // Trigger 3: new world events from other characters
  const otherWorldEvents = params.worldEvents.filter(e => e.sourceCharId !== params.charId);
  const latestOtherWorld = otherWorldEvents[otherWorldEvents.length - 1] ?? null;
  const newWorldEvents = (() => {
    if (!latestOtherWorld) return [];
    if (!params.state.lastSeenWorldEventId) return otherWorldEvents.slice(-3);
    const seenIdx = otherWorldEvents.findIndex(e => e.id === params.state.lastSeenWorldEventId);
    if (seenIdx === -1) return otherWorldEvents.slice(-3);
    return otherWorldEvents.slice(seenIdx + 1);
  })();

  // Trigger 4: time gap >= 30min
  let longGap = false;
  if (params.state.lastActiveAt) {
    const prevMs = Date.parse(params.state.lastActiveAt);
    if (!Number.isNaN(prevMs) && now.getTime() - prevMs >= CLI_GAP_TRIGGER_MS) {
      longGap = true;
    }
  }

  // Trigger 5: book updated externally or in background
  const bookUpdated =
    params.latestBookMtimeMs > 0 &&
    params.latestBookMtimeMs > (params.state.lastMemoryMtimeMs ?? 0);

  const triggeredReasons: string[] = [];
  if (recall.formatted) triggeredReasons.push('recall');
  if (triggeredDetails.length > 0) triggeredReasons.push('lifeDetail');
  if (newWorldEvents.length > 0) triggeredReasons.push('worldEvent');
  if (longGap) triggeredReasons.push('timeGap');
  if (bookUpdated) triggeredReasons.push('bookUpdated');

  if (triggeredReasons.length === 0) {
    return {
      incrementalContext: '',
      triggeredReasons,
      recall,
      latestWorldEventId: latestOtherWorld?.id ?? params.state.lastSeenWorldEventId ?? null,
    };
  }

  const lines: string[] = [
    PRIVATE_BRIEFING_OPEN,
    `- 当前现实时间：${formatLocalTime(now)}（距上次对话：${formatTimeGap(params.state.lastActiveAt, now)}）`,
  ];

  if (recall.formatted) {
    lines.push('', recall.formatted);
  }

  if (triggeredDetails.length > 0) {
    const detailText = triggeredDetails
      .slice(0, 4)
      .map(d => `- [${d.subject === 'char' ? params.charName : '用户'}] ${d.text}`)
      .join('\n');
    lines.push('', `### 唤起的相关小档案\n${detailText}`);
  }

  if (newWorldEvents.length > 0) {
    const worldLines = newWorldEvents
      .slice(-3)
      .map(e => `- ${formatRelativeRealTime(e.ts, e.ts, now)} [听闻关于${e.sourceCharName}] ${e.text}`)
      .join('\n');
    lines.push('', `### 新听说的跨角色近况\n${worldLines}`);
  }

  if (bookUpdated) {
    const relSec = formatRelationshipAndFocusSection(params.derived, params.charName);
    if (relSec) lines.push('', relSec);
    const plansSec = formatPlansSection(params.derived);
    if (plansSec) lines.push('', plansSec);
    const lifeRes = formatLifeDetailsSection(params.derived, params.charName, latestUserText, nowIso);
    if (lifeRes.text && triggeredDetails.length === 0) lines.push('', lifeRes.text);
  }

  lines.push(PRIVATE_BRIEFING_CLOSE);

  return {
    incrementalContext: lines.join('\n'),
    triggeredReasons,
    recall,
    latestWorldEventId: latestOtherWorld?.id ?? params.state.lastSeenWorldEventId ?? null,
  };
}
