// Pure-dialogue specialized prompts, <thinking> stripper, JSON extractor, and delta finalizer.
// Pure TypeScript, zero Node.js dependencies.

import {
  isValidAffinityLevel,
  type DerivedCharacterMemory,
  type HistoryTurn,
  type LifeDetailTier,
  type PlanKind,
  type PlanOutcome,
  type StoredDelta,
  type StoredKnowledgeOp,
  type StoredLifeDetailAdd,
  type StoredLifeDetailUpdate,
  type StoredPlanAdd,
  type StoredPlanResolve,
  type StoredPlanUpdate,
} from './types';
import { formatAffinityLabel } from './replay';
import { formatLocalTime, formatRelativeRealTime } from './time-rel';

export const PRIVATE_BRIEFING_OPEN =
  '〔记忆系统私密简报｜仅你可见，请自然化入语气与回应，严禁提及“记忆系统/档案/简报”，未自然聊到的背景细节切勿每轮生硬复述〕';
export const PRIVATE_BRIEFING_CLOSE = '〔记忆系统私密简报结束〕';

/**
 * Strips `<thinking>...</thinking>` / `<think>...</think>` blocks and markdown code fences,
 * then parses the outermost JSON object.
 */
export function extractJsonFromModelReply(raw: string): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'string') return null;
  const stripped = raw
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();

  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(stripped);
  const candidate = fenced ? fenced[1].trim() : stripped;

  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;

  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export interface ShortIdMaps {
  detailShortToReal: Map<string, string>;
  planShortToReal: Map<string, string>;
  knowShortToReal: Map<string, string>;
}

export interface EpisodeSummaryPromptResult {
  prompt: string;
  idMaps: ShortIdMaps;
}

export function buildEpisodeSummaryPrompt(params: {
  charName: string;
  turns: HistoryTurn[];
  derived: DerivedCharacterMemory;
  now?: Date;
}): EpisodeSummaryPromptResult {
  const { charName, turns, derived } = params;
  const now = params.now ?? new Date();

  const detailShortToReal = new Map<string, string>();
  const planShortToReal = new Map<string, string>();
  const knowShortToReal = new Map<string, string>();

  const detailLines = derived.lifeDetails.map((d, idx) => {
    const sid = `d${idx + 1}`;
    detailShortToReal.set(sid, d.id);
    const subj = d.subject === 'char' ? charName : '用户';
    const until = d.until ? ` | 截至:${d.until}` : '';
    return `- [${sid}] (${d.tier}/${subj}) ${d.text}${until}`;
  });

  const openPlans = derived.plans.filter(p => p.status === 'open');
  const planLines = openPlans.map((p, idx) => {
    const sid = `p${idx + 1}`;
    planShortToReal.set(sid, p.id);
    const kind = p.kind === 'promise' ? '双向约定' : '待跟进话题';
    const when = p.targetTime ? ` | 时机:${p.targetTime}` : '';
    return `- [${sid}] (${kind}) ${p.content}${when}`;
  });

  const knowLines = derived.knowledge.map((k, idx) => {
    const sid = `k${idx + 1}`;
    knowShortToReal.set(sid, k.id);
    return `- [${sid}] ${k.text}`;
  });

  const transcript = turns
    .map((t, idx) => {
      const timeTag = formatRelativeRealTime(t.ts, t.ts, now);
      return `第${idx + 1}轮 ${timeTag}\n用户: ${t.user}\n${charName}: ${t.assistant}`;
    })
    .join('\n\n');

  const prompt = [
    `你是「${charName}」的静默纯对话记忆整理器。当前现实时间：${formatLocalTime(now)}。`,
    '请先在 `<thinking>...</thinking>` 内逐项核查以下 5 项，再输出一个严格合法的 JSON 对象（不要输出任何其他解释或 RPG 设定）：',
    '',
    '### 核心核查协议（必须逐项遵守）',
    '1. **微片段摘要 (`summary`, 80~180字)**：',
    '   - 严禁写成“两人聊得很开心/度过了愉快时光”等空洞套话！',
    '   - 必须保留具体互动细节、称呼/语气变化、直球调戏或嘴硬反差原话梗、具体约定与情绪转折。',
    '   - 同时提取 2~6 个检索锚点词 `anchors`（具体人名/食物/项目/梗/地点）和 1~3 个话题词 `topics`。',
    '2. **生活小档案 (`lifeDetails`)**：',
    '   - 只记录用户或角色**亲口明确说出或多次印证**的偏好、作息习惯、近期持续状态。',
    '   - 单次熬夜/单次喝奶茶只写进 `summary`，不要升格为长期习惯。',
    '   - 短期持续状态（如“这周赶项目”“最近感冒”）必须结合当前日期给出 `until`（YYYY-MM-DD 格式），并设 `tier: "active"`；长期稳定事实可用 `tier: "active"` 或 `archive`（不要擅自设 `pinned`，除非用户明确强调“记住/别忘了”）。',
    '   - 修改/归档/删除已有条目时，必须使用下方短序号（如 `d1`）。',
    '3. **约定与挂念簿 (`plans`)**：',
    '   - 必须同时通过【跨会话存活测试】和【意图真实性测试】：当轮已经兑现的小互动、或者随口客套（“下次一定”“有空再说”）绝不入账！',
    '   - 先核对现有未了结列表（`p1, p2...`）：如果本段对话里已兑现、被取消或没达成，务必放入 `resolve` 并写明 `outcome` (`done`|`cancelled`|`failed`) 与简短 `reason`。',
    '4. **双轴关系与对话氛围 (`relationship` / `dialogueFocus`)**：',
    '   - `affinityInner`（内心好感）与 `affinityOuter`（外在态度）为独立五档：`-2`(排斥) / `-1`(戒备冷淡) / `0`(普通) / `1`(亲近信任) / `2`(深爱偏爱)。允许口是心非/傲娇/小恶魔反差（如内+1外-1）。',
    '   - **默认保持不变**：没有明确跨档依据时直接省略 `relationship` 字段，严禁每轮微调字眼！',
    '   - `dialogueFocus` 记录这段对话结束时的氛围、情绪基调与未完话头（若有）。',
    '5. **认知边界清单 (`knowledge`) & 公共传闻 (`worldEvent`)**：',
    '   - `knowledge` 只记用户亲口向角色透露的私事，或角色主观误以为的事（用于防全知）；纠偏已有条目用短序号 `k1, k2...`。',
    '   - `worldEvent`：仅当出现适合被其他角色“路过听说”的日常事件时，写 1 句 ≤50 字第三人称客观传闻；纯私密耳语或普通寒暄填 `null`。',
    '',
    '### 当前角色状态快照',
    `- 关系定位：${derived.relationship.relation || '尚未定型'}`,
    `- 内心好感：${formatAffinityLabel(derived.relationship.affinityInner)} | 外在态度：${formatAffinityLabel(derived.relationship.affinityOuter)}`,
    derived.relationship.affinityNote ? `- 关系备注：${derived.relationship.affinityNote}` : '',
    '',
    '### 已有生活小档案（引用请用短序号 d1/d2...）',
    detailLines.length > 0 ? detailLines.join('\n') : '（暂无）',
    '',
    '### 现有未了结约定与挂念（引用请用短序号 p1/p2...）',
    planLines.length > 0 ? planLines.join('\n') : '（暂无）',
    '',
    '### 已有认知边界清单（引用请用短序号 k1/k2...）',
    knowLines.length > 0 ? knowLines.join('\n') : '（暂无）',
    '',
    `### 本次待整理对话（共 ${turns.length} 轮）`,
    transcript,
    '',
    '### 输出格式（先 `<thinking>...</thinking>`，再输出纯 JSON）',
    '```json',
    '{',
    '  "summary": "具体鲜活的微片段叙事摘要",',
    '  "anchors": ["锚点词1", "锚点词2"],',
    '  "topics": ["话题1"],',
    '  "dialogueFocus": { "vibe": "当前氛围", "emotionalTone": "情绪基调", "unresolvedTopic": "未完话头(可空)" },',
    '  "relationship": null,',
    '  "lifeDetails": { "add": [], "update": [], "archive": [], "remove": [] },',
    '  "plans": { "add": [], "update": [], "resolve": [] },',
    '  "knowledge": [],',
    '  "worldEvent": null',
    '}',
    '```',
  ]
    .filter(line => line !== '')
    .join('\n');

  return {
    prompt,
    idMaps: { detailShortToReal, planShortToReal, knowShortToReal },
  };
}

function cleanStringArray(val: unknown, max = 8): string[] {
  if (!Array.isArray(val)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of val) {
    if (typeof item !== 'string') continue;
    const s = item.trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

export interface FinalizedEpisodeOutput {
  summary: string;
  anchors: string[];
  topics: string[];
  delta: StoredDelta;
  worldEvent: string | null;
}

/**
 * Translates model short IDs (`d1`, `p1`, `k1`) to stable IDs and mints deterministic IDs
 * (`detail:${leafId}#${i}`, `plan:${leafId}#${i}`, `know:${leafId}#${i}`) for new entries.
 */
export function finalizeDelta(
  raw: Record<string, unknown>,
  leafId: string,
  idMaps: ShortIdMaps,
  nowIso: string,
): FinalizedEpisodeOutput {
  const summary = typeof raw.summary === 'string' ? raw.summary.trim() : '';
  const anchors = cleanStringArray(raw.anchors, 8);
  const topics = cleanStringArray(raw.topics, 5);
  const delta: StoredDelta = {};

  // 1. Relationship
  if (raw.relationship && typeof raw.relationship === 'object' && !Array.isArray(raw.relationship)) {
    const r = raw.relationship as Record<string, unknown>;
    const relPatch: StoredDelta['relationship'] = {};
    if (typeof r.relation === 'string' && r.relation.trim()) relPatch.relation = r.relation.trim();
    if (r.affinityInner === null || isValidAffinityLevel(r.affinityInner)) relPatch.affinityInner = r.affinityInner;
    if (r.affinityOuter === null || isValidAffinityLevel(r.affinityOuter)) relPatch.affinityOuter = r.affinityOuter;
    if (typeof r.affinityNote === 'string' && r.affinityNote.trim()) relPatch.affinityNote = r.affinityNote.trim();
    if (Object.keys(relPatch).length > 0) delta.relationship = relPatch;
  }

  // 2. DialogueFocus
  if (raw.dialogueFocus === null) {
    delta.dialogueFocus = null;
  } else if (raw.dialogueFocus && typeof raw.dialogueFocus === 'object' && !Array.isArray(raw.dialogueFocus)) {
    const df = raw.dialogueFocus as Record<string, unknown>;
    if (typeof df.vibe === 'string' && df.vibe.trim()) {
      delta.dialogueFocus = {
        vibe: df.vibe.trim(),
        ...(typeof df.emotionalTone === 'string' && df.emotionalTone.trim()
          ? { emotionalTone: df.emotionalTone.trim() }
          : {}),
        ...(typeof df.unresolvedTopic === 'string' && df.unresolvedTopic.trim()
          ? { unresolvedTopic: df.unresolvedTopic.trim() }
          : {}),
        updatedAt: nowIso,
      };
    }
  }

  // 3. LifeDetails
  if (raw.lifeDetails && typeof raw.lifeDetails === 'object' && !Array.isArray(raw.lifeDetails)) {
    const ld = raw.lifeDetails as Record<string, unknown>;
    const add: StoredLifeDetailAdd[] = [];
    const update: StoredLifeDetailUpdate[] = [];
    const archive: string[] = [];
    const remove: string[] = [];

    if (Array.isArray(ld.add)) {
      let idx = 0;
      for (const item of ld.add) {
        if (!item || typeof item !== 'object') continue;
        const o = item as Record<string, unknown>;
        const text = typeof o.text === 'string' ? o.text.trim() : '';
        if (!text) continue;
        const tier: LifeDetailTier =
          o.tier === 'pinned' || o.tier === 'archive' ? o.tier : 'active';
        add.push({
          id: `detail:${leafId}#${idx++}`,
          subject: o.subject === 'char' ? 'char' : 'user',
          text,
          topics: cleanStringArray(o.topics, 4),
          anchors: cleanStringArray(o.anchors, 6),
          tier,
          ...(typeof o.until === 'string' && o.until.trim() ? { until: o.until.trim() } : {}),
          createdAt: nowIso,
        });
      }
    }

    if (Array.isArray(ld.update)) {
      for (const item of ld.update) {
        if (!item || typeof item !== 'object') continue;
        const o = item as Record<string, unknown>;
        const rawId = typeof o.id === 'string' ? o.id.trim() : '';
        const realId = idMaps.detailShortToReal.get(rawId) ?? rawId;
        if (!realId) continue;
        const upd: StoredLifeDetailUpdate = { id: realId };
        if (typeof o.text === 'string' && o.text.trim()) upd.text = o.text.trim();
        if (Array.isArray(o.topics)) upd.topics = cleanStringArray(o.topics, 4);
        if (Array.isArray(o.anchors)) upd.anchors = cleanStringArray(o.anchors, 6);
        if (o.tier === 'pinned' || o.tier === 'active' || o.tier === 'archive') upd.tier = o.tier;
        if (o.until === null) upd.until = null;
        else if (typeof o.until === 'string' && o.until.trim()) upd.until = o.until.trim();
        update.push(upd);
      }
    }

    if (Array.isArray(ld.archive)) {
      for (const rawId of ld.archive) {
        if (typeof rawId !== 'string') continue;
        const realId = idMaps.detailShortToReal.get(rawId.trim()) ?? rawId.trim();
        if (realId) archive.push(realId);
      }
    }

    if (Array.isArray(ld.remove)) {
      for (const rawId of ld.remove) {
        if (typeof rawId !== 'string') continue;
        const realId = idMaps.detailShortToReal.get(rawId.trim()) ?? rawId.trim();
        if (realId) remove.push(realId);
      }
    }

    if (add.length || update.length || archive.length || remove.length) {
      delta.lifeDetails = {
        ...(add.length ? { add } : {}),
        ...(update.length ? { update } : {}),
        ...(archive.length ? { archive } : {}),
        ...(remove.length ? { remove } : {}),
      };
    }
  }

  // 4. Plans
  if (raw.plans && typeof raw.plans === 'object' && !Array.isArray(raw.plans)) {
    const pl = raw.plans as Record<string, unknown>;
    const add: StoredPlanAdd[] = [];
    const update: StoredPlanUpdate[] = [];
    const resolve: StoredPlanResolve[] = [];

    if (Array.isArray(pl.add)) {
      let idx = 0;
      for (const item of pl.add) {
        if (!item || typeof item !== 'object') continue;
        const o = item as Record<string, unknown>;
        const content = typeof o.content === 'string' ? o.content.trim() : '';
        if (!content) continue;
        const kind: PlanKind = o.kind === 'followup' ? 'followup' : 'promise';
        add.push({
          id: `plan:${leafId}#${idx++}`,
          kind,
          content,
          ...(typeof o.targetTime === 'string' && o.targetTime.trim() ? { targetTime: o.targetTime.trim() } : {}),
          createdAt: nowIso,
        });
      }
    }

    if (Array.isArray(pl.update)) {
      for (const item of pl.update) {
        if (!item || typeof item !== 'object') continue;
        const o = item as Record<string, unknown>;
        const rawId = typeof o.id === 'string' ? o.id.trim() : '';
        const realId = idMaps.planShortToReal.get(rawId) ?? rawId;
        if (!realId) continue;
        const upd: StoredPlanUpdate = { id: realId };
        if (o.kind === 'promise' || o.kind === 'followup') upd.kind = o.kind;
        if (typeof o.content === 'string' && o.content.trim()) upd.content = o.content.trim();
        if (o.targetTime === null) upd.targetTime = null;
        else if (typeof o.targetTime === 'string' && o.targetTime.trim()) upd.targetTime = o.targetTime.trim();
        update.push(upd);
      }
    }

    if (Array.isArray(pl.resolve)) {
      for (const item of pl.resolve) {
        if (!item || typeof item !== 'object') continue;
        const o = item as Record<string, unknown>;
        const rawId = typeof o.id === 'string' ? o.id.trim() : '';
        const realId = idMaps.planShortToReal.get(rawId) ?? rawId;
        if (!realId) continue;
        const outcome: PlanOutcome =
          o.outcome === 'cancelled' || o.outcome === 'failed' ? o.outcome : 'done';
        resolve.push({
          id: realId,
          outcome,
          ...(typeof o.reason === 'string' && o.reason.trim() ? { reason: o.reason.trim() } : {}),
          resolvedAt: nowIso,
        });
      }
    }

    if (add.length || update.length || resolve.length) {
      delta.plans = {
        ...(add.length ? { add } : {}),
        ...(update.length ? { update } : {}),
        ...(resolve.length ? { resolve } : {}),
      };
    }
  }

  // 5. Knowledge
  if (Array.isArray(raw.knowledge)) {
    const kOps: StoredKnowledgeOp[] = [];
    let addIdx = 0;
    for (const item of raw.knowledge) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      if (o.op === 'add') {
        const text = typeof o.text === 'string' ? o.text.trim() : '';
        if (text) {
          kOps.push({ op: 'add', id: `know:${leafId}#${addIdx++}`, text, createdAt: nowIso });
        }
      } else if (o.op === 'update') {
        const rawId = typeof o.id === 'string' ? o.id.trim() : '';
        const realId = idMaps.knowShortToReal.get(rawId) ?? rawId;
        const text = typeof o.text === 'string' ? o.text.trim() : '';
        if (realId && text) {
          kOps.push({ op: 'update', id: realId, text, updatedAt: nowIso });
        }
      } else if (o.op === 'remove') {
        const rawId = typeof o.id === 'string' ? o.id.trim() : '';
        const realId = idMaps.knowShortToReal.get(rawId) ?? rawId;
        if (realId) {
          kOps.push({ op: 'remove', id: realId });
        }
      }
    }
    if (kOps.length > 0) delta.knowledge = kOps;
  }

  const worldEvent =
    typeof raw.worldEvent === 'string' && raw.worldEvent.trim()
      ? raw.worldEvent.replace(/\r?\n/g, ' ').trim().slice(0, 60)
      : null;

  return {
    summary,
    anchors,
    topics,
    delta,
    worldEvent,
  };
}

/**
 * Builds the resummary prompt for compressing child summary/leaf nodes into a higher-level node (L0->L1, L1->L2).
 */
export function buildResummaryPrompt(params: {
  charName: string;
  targetLevel: number;
  children: Array<{ timeStart: string; timeEnd: string; text: string }>;
  now?: Date;
}): string {
  const { charName, targetLevel, children } = params;
  const now = params.now ?? new Date();
  const body = children
    .map((c, idx) => `${idx + 1}. ${formatRelativeRealTime(c.timeStart, c.timeEnd, now)} ${c.text}`)
    .join('\n');

  return [
    `你是「${charName}」的长期记忆多级压缩器。当前现实时间：${formatLocalTime(now)}。`,
    `任务：将以下 ${children.length} 段下层对话记忆融合成 1 段 L${targetLevel} 自然叙述摘要（约 120~240 字）。`,
    '',
    '压缩铁律：',
    '1. 先交代这段时期的关系演进脉络与结果，再保留关键转折点与代表性亲密拌嘴/嘴硬反差细节；',
    '2. 设立与已了结的事项对称消解（例如前面约定、后面已兑现，合并成“兑现了某约定”即可，不要重复罗列）；',
    '3. 严禁虚构不存在的事件，严禁写成空洞套话。',
    '',
    '待融合片段：',
    body,
    '',
    '只输出严格合法的 JSON：{"summary":"..."}',
  ].join('\n');
}
