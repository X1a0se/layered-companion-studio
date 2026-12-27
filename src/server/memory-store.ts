// Three-tier local file memory for multi-character long-term & cross-character shared memory:
//   memory/shared/user-profile.md          — stable user facts known by all characters
//   memory/shared/world-events.md          — recent cross-character public events ("mutual memory")
//   memory/characters/<id>/memory.md       — private long-term memory for one character
//   memory/characters/<id>/history.jsonl   — append-only raw dialogue archive
//   memory/characters/<id>/state.json      — session tracking (conversationId, turns, timestamps)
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

export interface CharacterMemoryState {
  conversationId: string | null;
  turnsInSession: number;
  lastActiveAt: string | null;
  /** Number of lines in history.jsonl already consolidated into memory files. */
  lastConsolidatedLine: number;
  /** Latest mtimeMs across user-profile.md, memory.md, and world-events.md seen by the active CLI session. */
  lastMemoryMtimeMs?: number;
}

export interface MemoryPatchOps {
  add?: string[];
  update?: Array<{ match: string; text: string }>;
  remove?: string[];
  lastSummary?: string;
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
  const backupDir = join(base, '.backups', charId);
  return {
    base,
    shared,
    charDir,
    backupDir,
    userProfile: join(shared, 'user-profile.md'),
    worldEvents: join(shared, 'world-events.md'),
    charMemory: join(charDir, 'memory.md'),
    history: join(charDir, 'history.jsonl'),
    state: join(charDir, 'state.json'),
  };
}

export function getFileMtimeMs(filePath: string): number {
  try {
    return existsSync(filePath) ? statSync(filePath).mtimeMs : 0;
  } catch {
    return 0;
  }
}

export function getLatestMemoryMtimeMs(repoRoot: string, charId: string): number {
  const p = memoryPaths(repoRoot, charId);
  return Math.max(
    getFileMtimeMs(p.userProfile),
    getFileMtimeMs(p.charMemory),
    getFileMtimeMs(p.worldEvents),
  );
}

export function backupMemoryFile(
  repoRoot: string,
  charId: string,
  filePath: string,
  maxBackups = 3,
): string | null {
  if (!existsSync(filePath)) return null;
  const backupDir = memoryPaths(repoRoot, charId).backupDir;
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
      ...(typeof raw.lastMemoryMtimeMs === 'number' && Number.isFinite(raw.lastMemoryMtimeMs)
        ? { lastMemoryMtimeMs: raw.lastMemoryMtimeMs }
        : {}),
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

export function sanitizeHistoryText(text: string): string {
  return text
    .replace(/<las-detail>[\s\S]*?<\/las-detail>/gi, '')
    .replace(/<las-cues>[\s\S]*?<\/las-cues>/gi, '')
    .replace(/\r?\n*【用户附加文件】[\s\S]*$/m, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function appendHistoryTurn(repoRoot: string, charId: string, user: string, assistant: string): number {
  const p = memoryPaths(repoRoot, charId);
  mkdirSync(p.charDir, { recursive: true });
  const cleanUser = sanitizeHistoryText(user);
  const cleanAssistant = sanitizeHistoryText(assistant);
  const entry: HistoryEntry = { ts: new Date().toISOString(), user: cleanUser, assistant: cleanAssistant };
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

/** Builds a compact incremental header for resumed CLI sessions when time gap or memory files changed. */
export function buildIncrementalContextHeader(
  repoRoot: string,
  charId: string,
  charName: string,
  state: CharacterMemoryState,
  now = new Date(),
): string {
  ensureMemoryFiles(repoRoot, charId, charName);
  const p = memoryPaths(repoRoot, charId);
  const userProfile = readFileSync(p.userProfile, 'utf8').trim();
  const worldEvents = readFileSync(p.worldEvents, 'utf8').trim();
  const charMemory = readFileSync(p.charMemory, 'utf8').trim();
  const recentWorldBullets = worldEvents
    .split(/\r?\n/)
    .filter(l => l.trim().startsWith('- '))
    .slice(-5)
    .join('\n');

  return [
    '【增量时间与记忆同步（内部参考，请自然承接，绝不要提及“记忆文件”或系统同步）】',
    `- 当前本地时间：${formatLocalTime(now)}`,
    `- 距离上次对话：${formatTimeGap(state.lastActiveAt, now)}`,
    recentWorldBullets ? `- 最新跨角色公共见闻：\n${recentWorldBullets}` : '',
    `- 用户画像摘录：\n${userProfile.slice(0, 420)}`,
    `- ${charName}私密记忆摘录：\n${charMemory.slice(0, 520)}`,
    '【增量同步结束】',
  ]
    .filter(Boolean)
    .join('\n');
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

export function isPinnedMemoryLine(line: string): boolean {
  return /\[PIN\]/i.test(line);
}

function normalizeSingleLine(text: string): string {
  return text.replace(/\r?\n/g, ' ').trim();
}

export function applyMemoryOps(
  currentContent: string,
  ops: MemoryPatchOps,
): { content: string; changed: boolean } {
  const rawLines = currentContent.replace(/\r\n/g, '\n').trimEnd().split('\n');
  const lines = rawLines.length === 1 && rawLines[0] === '' ? [] : [...rawLines];
  let changed = false;

  // 1. Remove matching non-pinned lines
  if (Array.isArray(ops.remove)) {
    for (const rawTarget of ops.remove) {
      if (typeof rawTarget !== 'string') continue;
      const target = normalizeSingleLine(rawTarget);
      if (!target) continue;
      const targetCore = target.replace(/^-\s+/, '').trim();
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i];
        if (line.trimStart().startsWith('#')) continue;
        if (line.includes(target) || (targetCore && line.includes(targetCore))) {
          if (isPinnedMemoryLine(line)) continue;
          lines.splice(i, 1);
          changed = true;
        }
      }
    }
  }

  // 2. Update matching non-pinned lines
  if (Array.isArray(ops.update)) {
    for (const item of ops.update) {
      if (!item || typeof item !== 'object') continue;
      const match = typeof item.match === 'string' ? normalizeSingleLine(item.match) : '';
      const text = typeof item.text === 'string' ? normalizeSingleLine(item.text) : '';
      if (!match || !text) continue;
      const matchCore = match.replace(/^-\s+/, '').trim();
      const idx = lines.findIndex(line => {
        if (line.trimStart().startsWith('#')) return false;
        return line.includes(match) || (Boolean(matchCore) && line.includes(matchCore));
      });
      if (idx === -1) continue;
      if (isPinnedMemoryLine(lines[idx])) continue;
      const keepBullet = lines[idx].trimStart().startsWith('- ') && !text.startsWith('- ');
      const replacement = keepBullet ? `- ${text}` : text;
      if (lines[idx] !== replacement) {
        lines[idx] = replacement;
        changed = true;
      }
    }
  }

  // 3. Add new bullet lines (skip exact duplicates)
  if (Array.isArray(ops.add)) {
    for (const rawAdd of ops.add) {
      if (typeof rawAdd !== 'string') continue;
      const text = normalizeSingleLine(rawAdd);
      if (!text) continue;
      const formatted = text.startsWith('- ') || text.startsWith('#') ? text : `- ${text}`;
      const core = formatted.replace(/^-\s+/, '').trim();
      const exists = lines.some(line => line.trim() === formatted || (core && line.replace(/^-\s+/, '').trim() === core));
      if (!exists) {
        lines.push(formatted);
        changed = true;
      }
    }
  }

  // 4. Update or append lastSummary line (unless pinned)
  if (typeof ops.lastSummary === 'string' && ops.lastSummary.trim()) {
    const summaryLine = `- 上次对话摘要：${normalizeSingleLine(ops.lastSummary)}`;
    const idx = lines.findIndex(line => /^-\s*上次对话摘要[：:]/.test(line.trim()));
    if (idx >= 0) {
      if (!isPinnedMemoryLine(lines[idx]) && lines[idx] !== summaryLine) {
        lines[idx] = summaryLine;
        changed = true;
      }
    } else {
      lines.push(summaryLine);
      changed = true;
    }
  }

  return {
    content: lines.join('\n') + '\n',
    changed,
  };
}

function preservePinnedLines(oldContent: string, newContent: string): string {
  const oldPinned = oldContent
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter(line => isPinnedMemoryLine(line));
  if (oldPinned.length === 0) return newContent;

  const newLines = newContent.replace(/\r\n/g, '\n').trimEnd().split('\n');
  const existingSet = new Set(newLines.map(l => l.trim()));
  for (const pinned of oldPinned) {
    if (!existingSet.has(pinned.trim())) {
      newLines.push(pinned);
    }
  }
  return newLines.join('\n') + '\n';
}

function isOpsObject(val: unknown): val is MemoryPatchOps {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const obj = val as Record<string, unknown>;
  return (
    Array.isArray(obj.add) ||
    Array.isArray(obj.update) ||
    Array.isArray(obj.remove) ||
    typeof obj.lastSummary === 'string'
  );
}

export function appendWorldEventText(
  existing: string,
  charName: string,
  eventText: string,
  maxItems = 20,
  now = new Date(),
): string | null {
  const cleanEvent = eventText.replace(/\r?\n/g, ' ').trim();
  if (!cleanEvent) return null;

  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const lines = (existing || DEFAULT_WORLD_EVENTS).split(/\r?\n/);
  const bullets = lines.filter(l => l.trim().startsWith('- '));
  const newLine = `- [${stamp}] [${charName}] ${cleanEvent}`;
  const nextBullets = [...bullets, newLine].slice(-maxItems);

  return [
    '# 跨角色公共见闻（互相记忆）',
    '',
    '<!-- 其他角色会以“听别人提起/刚好听说”的自然方式了解这里的近况 -->',
    ...nextBullets,
    '',
  ].join('\n');
}

/**
 * Runs a lightweight background consolidation turn via the active harness to distill recent dialogue into:
 * 1) shared user-profile.md, 2) character-private memory.md, and 3) optional public world-event entry.
 * Uses incremental JSON ops with [PIN] protection, mtime conflict detection, and rolling backups (max 3).
 * Returns true if memory was updated or consolidated cleanly without conflict.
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
  const initialProfileMtime = getFileMtimeMs(p.userProfile);
  const initialCharMemMtime = getFileMtimeMs(p.charMemory);
  const initialWorldEventsMtime = getFileMtimeMs(p.worldEvents);

  const currentProfile = readFileSync(p.userProfile, 'utf8').trim();
  const currentCharMem = readFileSync(p.charMemory, 'utf8').trim();
  const currentWorldEvents = readFileSync(p.worldEvents, 'utf8');

  const transcript = entries
    .map((e, idx) => `第${idx + 1}轮:\n用户: ${e.user}\n${charName}: ${e.assistant}`)
    .join('\n\n');

  const prompt = [
    '你是一个静默后台记忆整理器。不要调用任何工具，不要解释，只输出一个合法 JSON 对象。',
    '任务：根据以下最新对话，输出对「用户共享画像」「角色专属私密记忆」的增量操作，以及可选的「跨角色公共见闻」。',
    '',
    '严格规则：',
    '1. 带有 `[PIN]` 标记的行是用户置顶的不可变记忆，绝对禁止修改或删除！',
    '2. profileOps（可选）：对用户共享画像的增量更新，包含 add（新增条目数组）、update（{match, text} 数组，match 为原行中唯一子串）、remove（待删原行子串数组）。无变化可省略或留空数组。',
    '3. charOps（可选）：对角色专属私密记忆的增量更新，包含 add、update、remove，以及 lastSummary（本次对话的 1 句简短摘要）。',
    '4. worldEvent：字符串或 null。只有当对话中出现「其他角色也适合听说、能引发自然互动或吃醋/关心」的日常事件时，写 1 句 50 字以内的第三人称客观简述；纯私密内容或普通寒暄请填 null。',
    '',
    `【当前用户共享画像】\n${currentProfile}`,
    '',
    `【当前 ${charName} 专属私密记忆】\n${currentCharMem}`,
    '',
    `【本次新增对话（共 ${entries.length} 轮）】\n${transcript}`,
    '',
    '请严格只输出 JSON：{"profileOps":{"add":[],"update":[],"remove":[]},"charOps":{"add":[],"update":[],"remove":[],"lastSummary":""},"worldEvent":null}',
  ].join('\n');

  const rawResponse = await runDistill(prompt, opts.summaryModel);
  if (!rawResponse) return false;
  const distilled = extractJsonObject(rawResponse);
  if (!distilled) return false;

  let skippedConflict = false;
  let wroteAny = false;

  const safeOverwrite = (filePath: string, initialMtime: number, nextContent: string, label: string): boolean => {
    const currentMtime = getFileMtimeMs(filePath);
    if (currentMtime !== initialMtime) {
      console.warn(`[memory] ${charId} skipped overwriting ${label}: file was modified externally during consolidation`);
      skippedConflict = true;
      return false;
    }
    backupMemoryFile(repoRoot, charId, filePath, 3);
    writeFileSync(filePath, nextContent, 'utf8');
    wroteAny = true;
    return true;
  };

  // 1. Update user-profile.md (incremental ops preferred, legacy full-text fallback supported)
  if (isOpsObject(distilled.profileOps)) {
    const res = applyMemoryOps(currentProfile, distilled.profileOps);
    if (res.changed) {
      safeOverwrite(p.userProfile, initialProfileMtime, res.content, 'user-profile.md');
    }
  } else if (typeof distilled.userProfile === 'string' && distilled.userProfile.trim()) {
    const merged = preservePinnedLines(currentProfile, distilled.userProfile.trim() + '\n');
    if (merged.trim() !== currentProfile.trim()) {
      safeOverwrite(p.userProfile, initialProfileMtime, merged, 'user-profile.md');
    }
  }

  // 2. Update memory.md (incremental ops preferred, legacy full-text fallback supported)
  if (isOpsObject(distilled.charOps)) {
    const res = applyMemoryOps(currentCharMem, distilled.charOps);
    if (res.changed) {
      safeOverwrite(p.charMemory, initialCharMemMtime, res.content, 'memory.md');
    }
  } else if (typeof distilled.characterMemory === 'string' && distilled.characterMemory.trim()) {
    const merged = preservePinnedLines(currentCharMem, distilled.characterMemory.trim() + '\n');
    if (merged.trim() !== currentCharMem.trim()) {
      safeOverwrite(p.charMemory, initialCharMemMtime, merged, 'memory.md');
    }
  }

  // 3. Append world-events.md (with mtime check + rolling backup)
  if (typeof distilled.worldEvent === 'string' && distilled.worldEvent.trim()) {
    const rebuilt = appendWorldEventText(
      currentWorldEvents,
      charName,
      distilled.worldEvent.trim(),
      opts.maxWorldEvents ?? 20,
    );
    if (rebuilt) {
      safeOverwrite(p.worldEvents, initialWorldEventsMtime, rebuilt, 'world-events.md');
    }
  }

  // Re-read state so we don't clobber conversationId/turns updated concurrently during async run.
  // If a file was skipped due to concurrent user edit, keep lastConsolidatedLine so next run can re-merge.
  if (!skippedConflict) {
    const latest = readMemoryState(repoRoot, charId);
    latest.lastConsolidatedLine = Math.max(latest.lastConsolidatedLine, totalLines);
    writeMemoryState(repoRoot, charId, latest);
  }
  return wroteAny || !skippedConflict;
}
