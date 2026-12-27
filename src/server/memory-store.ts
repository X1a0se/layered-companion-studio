// Three-tier local file memory for multi-character long-term & cross-character shared memory:
//   memory/shared/user-profile.md          — stable user facts known by all characters
//   memory/shared/world-events.md          — recent cross-character public events ("mutual memory")
//   memory/characters/<id>/memory.md       — private long-term memory for one character
//   memory/characters/<id>/history.jsonl   — append-only raw dialogue archive
//   memory/characters/<id>/state.json      — session tracking (conversationId, turns, timestamps)
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface CharacterMemoryState {
  conversationId: string | null;
  turnsInSession: number;
  lastActiveAt: string | null;
  /** Number of lines in history.jsonl already consolidated into memory files. */
  lastConsolidatedLine: number;
}

export interface HistoryEntry {
  ts: string;
  user: string;
  assistant: string;
}

export interface MemoryOptions {
  summaryModel?: string;
  maxWorldEvents?: number;
}

export type MemoryDistillRunner = (prompt: string, summaryModel?: string) => Promise<string>;

const DEFAULT_USER_PROFILE = `# 用户基础画像（所有角色共享）

- 称呼偏好：尚未记录（由各角色按自身设定称呼）
- 作息与日常：暂无记录
- 兴趣与在做的事：暂无记录
- 近期重要事项：暂无记录
`;

const DEFAULT_WORLD_EVENTS = `# 跨角色公共见闻（互相记忆）

<!-- 其他角色会以“听别人提起/刚好听说”的自然方式了解这里的近况 -->
`;

const defaultCharMemory = (charName: string) => `# ${charName}的专属私密记忆

- 与用户的关系与亲密度：刚熟悉起来，充满好奇与依赖
- 专属约定与共同回忆：暂无记录
- 上次对话摘要：暂无记录
`;

export function memoryPaths(repoRoot: string, charId: string) {
  const base = join(repoRoot, 'memory');
  const shared = join(base, 'shared');
  const charDir = join(base, 'characters', charId);
  return {
    base,
    shared,
    charDir,
    userProfile: join(shared, 'user-profile.md'),
    worldEvents: join(shared, 'world-events.md'),
    charMemory: join(charDir, 'memory.md'),
    history: join(charDir, 'history.jsonl'),
    state: join(charDir, 'state.json'),
  };
}

export function ensureMemoryFiles(repoRoot: string, charId: string, charName: string): void {
  const p = memoryPaths(repoRoot, charId);
  mkdirSync(p.shared, { recursive: true });
  mkdirSync(p.charDir, { recursive: true });
  if (!existsSync(p.userProfile)) writeFileSync(p.userProfile, DEFAULT_USER_PROFILE, 'utf8');
  if (!existsSync(p.worldEvents)) writeFileSync(p.worldEvents, DEFAULT_WORLD_EVENTS, 'utf8');
  if (!existsSync(p.charMemory)) writeFileSync(p.charMemory, defaultCharMemory(charName), 'utf8');
}

export interface MemoryFilesSnapshot {
  charMemory: string;
  userProfile: string;
  worldEvents: string;
}

export function readMemoryFiles(repoRoot: string, charId: string, charName: string): MemoryFilesSnapshot {
  ensureMemoryFiles(repoRoot, charId, charName);
  const p = memoryPaths(repoRoot, charId);
  return {
    userProfile: existsSync(p.userProfile) ? readFileSync(p.userProfile, 'utf8') : '',
    worldEvents: existsSync(p.worldEvents) ? readFileSync(p.worldEvents, 'utf8') : '',
    charMemory: existsSync(p.charMemory) ? readFileSync(p.charMemory, 'utf8') : '',
  };
}

export function writeMemoryFiles(
  repoRoot: string,
  charId: string,
  charName: string,
  patch: Partial<MemoryFilesSnapshot>,
): MemoryFilesSnapshot {
  ensureMemoryFiles(repoRoot, charId, charName);
  const p = memoryPaths(repoRoot, charId);
  const normalize = (s: string) => (s.length > 0 && !s.endsWith('\n') ? `${s}\n` : s);
  if (typeof patch.userProfile === 'string') {
    writeFileSync(p.userProfile, normalize(patch.userProfile), 'utf8');
  }
  if (typeof patch.worldEvents === 'string') {
    writeFileSync(p.worldEvents, normalize(patch.worldEvents), 'utf8');
  }
  if (typeof patch.charMemory === 'string') {
    writeFileSync(p.charMemory, normalize(patch.charMemory), 'utf8');
  }
  return readMemoryFiles(repoRoot, charId, charName);
}

export function readMemoryState(repoRoot: string, charId: string): CharacterMemoryState {
  const p = memoryPaths(repoRoot, charId);
  if (!existsSync(p.state)) {
    return { conversationId: null, turnsInSession: 0, lastActiveAt: null, lastConsolidatedLine: 0 };
  }
  try {
    const raw = JSON.parse(readFileSync(p.state, 'utf8').replace(/^\uFEFF/, '')) as Partial<CharacterMemoryState>;
    return {
      conversationId: typeof raw.conversationId === 'string' && raw.conversationId ? raw.conversationId : null,
      turnsInSession: typeof raw.turnsInSession === 'number' ? raw.turnsInSession : 0,
      lastActiveAt: typeof raw.lastActiveAt === 'string' ? raw.lastActiveAt : null,
      lastConsolidatedLine: typeof raw.lastConsolidatedLine === 'number' ? raw.lastConsolidatedLine : 0,
    };
  } catch {
    return { conversationId: null, turnsInSession: 0, lastActiveAt: null, lastConsolidatedLine: 0 };
  }
}

export function writeMemoryState(repoRoot: string, charId: string, state: CharacterMemoryState): void {
  const p = memoryPaths(repoRoot, charId);
  mkdirSync(dirname(p.state), { recursive: true });
  writeFileSync(p.state, JSON.stringify(state, null, 2), 'utf8');
}

export function appendHistoryTurn(repoRoot: string, charId: string, user: string, assistant: string): number {
  const p = memoryPaths(repoRoot, charId);
  mkdirSync(p.charDir, { recursive: true });
  const entry: HistoryEntry = { ts: new Date().toISOString(), user, assistant };
  appendFileSync(p.history, JSON.stringify(entry) + '\n', 'utf8');
  return countHistoryLines(p.history);
}

export function countHistoryLines(historyPath: string): number {
  if (!existsSync(historyPath)) return 0;
  const raw = readFileSync(historyPath, 'utf8');
  return raw.split(/\r?\n/).filter(line => line.trim().length > 0).length;
}

export function readHistoryRange(repoRoot: string, charId: string, fromLine: number): { entries: HistoryEntry[]; totalLines: number } {
  const p = memoryPaths(repoRoot, charId);
  if (!existsSync(p.history)) return { entries: [], totalLines: 0 };
  const lines = readFileSync(p.history, 'utf8').split(/\r?\n/).filter(line => line.trim().length > 0);
  const entries: HistoryEntry[] = [];
  for (let i = Math.max(0, fromLine); i < lines.length; i++) {
    try {
      entries.push(JSON.parse(lines[i]) as HistoryEntry);
    } catch {
      // skip malformed line
    }
  }
  return { entries, totalLines: lines.length };
}

export function deleteHistoryEntry(repoRoot: string, charId: string, index: number): { deleted: boolean; totalLines: number } {
  const p = memoryPaths(repoRoot, charId);
  if (!existsSync(p.history)) return { deleted: false, totalLines: 0 };
  const lines = readFileSync(p.history, 'utf8').split(/\r?\n/).filter(line => line.trim().length > 0);
  if (!Number.isInteger(index) || index < 0 || index >= lines.length) {
    return { deleted: false, totalLines: lines.length };
  }
  lines.splice(index, 1);
  writeFileSync(p.history, lines.length > 0 ? lines.join('\n') + '\n' : '', 'utf8');
  const state = readMemoryState(repoRoot, charId);
  if (index < state.lastConsolidatedLine) {
    state.lastConsolidatedLine = Math.max(0, state.lastConsolidatedLine - 1);
    writeMemoryState(repoRoot, charId, state);
  }
  return { deleted: true, totalLines: lines.length };
}

export function readRecentHistory(repoRoot: string, charId: string, limit: number): HistoryEntry[] {
  if (limit <= 0) return [];
  const p = memoryPaths(repoRoot, charId);
  if (!existsSync(p.history)) return [];
  const lines = readFileSync(p.history, 'utf8').split(/\r?\n/).filter(line => line.trim().length > 0);
  const slice = lines.slice(-limit);
  const out: HistoryEntry[] = [];
  for (const line of slice) {
    try {
      out.push(JSON.parse(line) as HistoryEntry);
    } catch {
      // skip malformed line
    }
  }
  return out;
}

export function formatLocalTime(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const days = ['日', '一', '二', '三', '四', '五', '六'];
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}（周${days[d.getDay()]}）`;
}

export function formatTimeGap(lastActiveIso: string | null, now: Date): string {
  if (!lastActiveIso) return '首次开启长期记忆对话';
  const prev = new Date(lastActiveIso);
  if (Number.isNaN(prev.getTime())) return '未知';
  const diffMin = Math.max(0, Math.round((now.getTime() - prev.getTime()) / 60_000));
  if (diffMin < 2) return '刚刚（不到 2 分钟前）';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `约 ${diffHours} 小时前`;
  const diffDays = Math.round(diffHours / 24);
  return `约 ${diffDays} 天前（${diffHours} 小时前）`;
}

/** Builds a compact, natural memory block to inject at the start of a conversation session. */
export function buildMemoryContext(repoRoot: string, charId: string, charName: string, state: CharacterMemoryState, now = new Date()): string {
  ensureMemoryFiles(repoRoot, charId, charName);
  const p = memoryPaths(repoRoot, charId);
  const userProfile = readFileSync(p.userProfile, 'utf8').trim();
  const worldEvents = readFileSync(p.worldEvents, 'utf8').trim();
  const charMemory = readFileSync(p.charMemory, 'utf8').trim();

  return [
    '【长期记忆与时间感知（内部参考，请自然融入聊天，绝不要提及“记忆文件”或生硬背诵）】',
    `- 当前本地时间：${formatLocalTime(now)}`,
    `- 距离你和用户上次对话：${formatTimeGap(state.lastActiveAt, now)}`,
    '',
    '### 1. 关于用户（共享画像）',
    userProfile,
    '',
    '### 2. 跨角色公共见闻（互相记忆：若看到其他角色相关的记录，请以“听别人提起/刚好听说”的自然口吻引用）',
    worldEvents,
    '',
    `### 3. 你（${charName}）与用户的专属私密记忆（仅你知晓）`,
    charMemory,
    '【长期记忆结束】',
  ].join('\n');
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function appendWorldEvent(worldEventsPath: string, charName: string, eventText: string, maxItems = 20): void {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const cleanEvent = eventText.replace(/\r?\n/g, ' ').trim();
  if (!cleanEvent) return;

  const existing = existsSync(worldEventsPath) ? readFileSync(worldEventsPath, 'utf8') : DEFAULT_WORLD_EVENTS;
  const lines = existing.split(/\r?\n/);
  const bullets = lines.filter(l => l.trim().startsWith('- '));
  const newLine = `- [${stamp}] [${charName}] ${cleanEvent}`;
  const nextBullets = [...bullets, newLine].slice(-maxItems);

  const rebuilt = [
    '# 跨角色公共见闻（互相记忆）',
    '',
    '<!-- 其他角色会以“听别人提起/刚好听说”的自然方式了解这里的近况 -->',
    ...nextBullets,
    '',
  ].join('\n');
  writeFileSync(worldEventsPath, rebuilt, 'utf8');
}

/**
 * Runs a lightweight background consolidation turn via the active harness to distill recent dialogue into:
 * 1) shared user-profile.md, 2) character-private memory.md, and 3) optional public world-event entry.
 * Returns true if memory was updated.
 */
export async function consolidateMemory(
  repoRoot: string,
  charId: string,
  charName: string,
  runDistill: MemoryDistillRunner,
  opts: MemoryOptions = {},
): Promise<boolean> {
  ensureMemoryFiles(repoRoot, charId, charName);
  const state = readMemoryState(repoRoot, charId);
  const { entries, totalLines } = readHistoryRange(repoRoot, charId, state.lastConsolidatedLine);
  if (entries.length === 0) return false;

  const p = memoryPaths(repoRoot, charId);
  const currentProfile = readFileSync(p.userProfile, 'utf8').trim();
  const currentCharMem = readFileSync(p.charMemory, 'utf8').trim();

  const transcript = entries
    .map((e, idx) => `第${idx + 1}轮:\n用户: ${e.user}\n${charName}: ${e.assistant}`)
    .join('\n\n');

  const prompt = [
    '你是一个静默后台记忆整理器。不要调用任何工具，不要解释，只输出一个合法 JSON 对象。',
    '任务：根据以下最新对话，更新「用户共享画像」「角色专属私密记忆」，并判断是否需要记录一条「跨角色公共见闻」。',
    '',
    '要求：',
    '1. userProfile：完整的 Markdown 文本（不超过 500 字），合并保留旧画像中仍然有效的稳定事实，补充新了解到的用户喜好、作息、项目或重要日程。无新增则原样返回。',
    '2. characterMemory：完整的 Markdown 文本（不超过 800 字），记录仅属于该角色与用户之间的私密回忆、情感关系变化、承诺/约定以及本次对话的简短摘要。',
    '3. worldEvent：字符串或 null。只有当对话中出现「其他角色也适合听说、能引发自然互动或吃醋/关心」的日常事件时，写 1 句 50 字以内的第三人称客观简述；纯私密内容或普通寒暄请填 null。',
    '',
    `【当前用户共享画像】\n${currentProfile}`,
    '',
    `【当前 ${charName} 专属私密记忆】\n${currentCharMem}`,
    '',
    `【本次新增对话（共 ${entries.length} 轮）】\n${transcript}`,
    '',
    '请严格只输出 JSON：{"userProfile":"...","characterMemory":"...","worldEvent":null}',
  ].join('\n');

  const rawResponse = await runDistill(prompt, opts.summaryModel);
  if (!rawResponse) return false;
  const distilled = extractJsonObject(rawResponse);
  if (!distilled) return false;

  if (typeof distilled.userProfile === 'string' && distilled.userProfile.trim()) {
    writeFileSync(p.userProfile, distilled.userProfile.trim() + '\n', 'utf8');
  }
  if (typeof distilled.characterMemory === 'string' && distilled.characterMemory.trim()) {
    writeFileSync(p.charMemory, distilled.characterMemory.trim() + '\n', 'utf8');
  }
  if (typeof distilled.worldEvent === 'string' && distilled.worldEvent.trim()) {
    appendWorldEvent(p.worldEvents, charName, distilled.worldEvent.trim(), opts.maxWorldEvents ?? 20);
  }

  // Re-read state so we don't clobber conversationId/turns updated concurrently during async run
  const latest = readMemoryState(repoRoot, charId);
  latest.lastConsolidatedLine = Math.max(latest.lastConsolidatedLine, totalLines);
  writeMemoryState(repoRoot, charId, latest);
  return true;
}
