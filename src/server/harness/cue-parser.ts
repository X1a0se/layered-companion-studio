import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { ParsedCue } from './types';
import { speakToInbox } from '../voice/say';

export const DEFAULT_EXPRESSION_IDS = [
  'smile', 'shy', 'smug', 'smirk', 'surprise',
  'pout', 'flat', 'angry', 'jito', 'jito_angry', 'jito_worried',
  'worried', 'teary', 'teary_worried', 'sad',
  'void', 'gloom', 'dark', 'brow_up', 'brow_down', 'sleepy', 'neutral',
];

export const DEFAULT_MOTION_IDS = [
  'flutter', 'tilt', 'tiltL', 'nod', 'nodSmall', 'shake',
  'lean', 'leanL', 'yura', 'sway', 'breeze', 'lookAround', 'sigh',
];

const VALID_SWEAT = new Set(['big', 'small', 'both', 'off']);

export interface ParsedAvatarReply {
  replyText: string;
  cues: ParsedCue[];
}

function sanitizeCues(
  raw: unknown,
  validExprs: Set<string>,
  validMotions: Set<string>,
): ParsedCue[] {
  if (!Array.isArray(raw)) return [];
  const out: ParsedCue[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const t = typeof obj.t === 'number' && Number.isFinite(obj.t) && obj.t >= 0 ? obj.t : 0;
    const cue: ParsedCue = { t };
    if (typeof obj.expression === 'string' && validExprs.has(obj.expression)) {
      cue.expression = obj.expression;
    }
    if (typeof obj.motion === 'string' && validMotions.has(obj.motion)) {
      cue.motion = obj.motion;
    }
    if (typeof obj.sweat === 'string' && VALID_SWEAT.has(obj.sweat)) {
      cue.sweat = obj.sweat as ParsedCue['sweat'];
    }
    if (cue.expression || cue.motion || cue.sweat) {
      out.push(cue);
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

/**
 * Extracts clean dialogue text + valid avatar cues from a model response.
 * Supports:
 *  1) <las-cues>[...]</las-cues> tag appended to natural dialogue
 *  2) Pure JSON object {"reply": "...", "cues": [...]}
 *  3) Plain dialogue text fallback (assigns a gentle default expression/motion)
 */
/**
 * Strips complete or in-progress `<las-cues>...</las-cues>` tags while streaming LLM output,
 * so control tags never flash in the live dialogue preview.
 */
export function stripStreamingCues(rawText: string): string {
  // Remove any complete <las-cues>...</las-cues> blocks
  let text = rawText.replace(/<las-cues>[\s\S]*?<\/las-cues>/gi, '');
  // Remove an unclosed <las-cues>... tail
  const openIdx = text.search(/<las-cues\b/i);
  if (openIdx >= 0) {
    text = text.slice(0, openIdx);
  } else {
    // Also hide a partial opening tag prefix at the very end (e.g. "<", "<las-", "<las-cues")
    text = text.replace(/<(?:l(?:a(?:s(?:-(?:c(?:u(?:e(?:s)?)?)?)?)?)?)?)?$/i, '');
  }
  return text.trimEnd();
}

export function parseAvatarReply(
  rawText: string,
  validExprList: string[] = DEFAULT_EXPRESSION_IDS,
  validMotionList: string[] = DEFAULT_MOTION_IDS,
): ParsedAvatarReply {
  const validExprs = new Set(validExprList);
  const validMotions = new Set(validMotionList);
  const trimmed = rawText.trim();

  // Format 1: <las-cues>[...]</las-cues>
  const tagMatch = /<las-cues>\s*([\s\S]*?)\s*<\/las-cues>/i.exec(trimmed);
  if (tagMatch) {
    let cues: ParsedCue[] = [];
    try {
      cues = sanitizeCues(JSON.parse(tagMatch[1]), validExprs, validMotions);
    } catch {
      cues = [];
    }
    const cleanReply = trimmed.replace(tagMatch[0], '').trim();
    return {
      replyText: cleanReply,
      cues: cues.length > 0 ? cues : defaultFallbackCue(validExprs, validMotions),
    };
  }

  // Format 2: JSON object (possibly inside ```json ... ```)
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  if (candidate.startsWith('{') && candidate.endsWith('}')) {
    try {
      const obj = JSON.parse(candidate) as Record<string, unknown>;
      const reply =
        (typeof obj.reply === 'string' && obj.reply.trim()) ||
        (typeof obj.text === 'string' && obj.text.trim()) ||
        '';
      if (reply) {
        const cues = sanitizeCues(obj.cues, validExprs, validMotions);
        return {
          replyText: reply,
          cues: cues.length > 0 ? cues : defaultFallbackCue(validExprs, validMotions),
        };
      }
    } catch {
      // fall through to plain text
    }
  }

  // Format 3: Plain text fallback
  return {
    replyText: trimmed,
    cues: defaultFallbackCue(validExprs, validMotions),
  };
}

function defaultFallbackCue(validExprs: Set<string>, validMotions: Set<string>): ParsedCue[] {
  const cue: ParsedCue = { t: 0 };
  if (validExprs.has('smile')) cue.expression = 'smile';
  if (validMotions.has('nodSmall')) cue.motion = 'nodSmall';
  return cue.expression || cue.motion ? [cue] : [];
}

export function buildCompanionStageProtocol(
  charName: string,
  validExprs: string[] = DEFAULT_EXPRESSION_IDS,
  validMotions: string[] = DEFAULT_MOTION_IDS,
): string {
  return [
    `【桌宠舞台演出协议（必须遵守）】`,
    `1. 你正在桌面 Live2D 舞台上扮演「${charName}」与用户直接语音互动。`,
    `2. 回复格式：使用「（括号内写 12~35 字动作与神态描写）括号外写 1~3 句纯净自然口语对话」。括号内文字仅在对话框以斜体显示不会被朗读，括号外文字会直接送去 TTS 朗读，因此括号外严禁使用 Markdown、星号、项目符号或 emoji。`,
    `3. 在回复末尾另起一行附加一个 <las-cues> JSON 数组标签，用来控制表情与动作时间轴（可 1~2 段，t 为秒数）。`,
    `   示例：<las-cues>[{"t":0,"expression":"shy","motion":"tilt","sweat":"small"},{"t":2.2,"expression":"smile","motion":"flutter","sweat":"off"}]</las-cues>`,
    `4. 仅可使用以下合法 ID，严禁编造：`,
    `   - expression: ${validExprs.join(', ')}`,
    `   - motion: ${validMotions.join(', ')}`,
    `   - sweat (可选): small, big, both, off`,
  ].join('\n');
}

export function buildAgentStageProtocol(
  charId: string,
  charName: string,
  validExprs: string[] = DEFAULT_EXPRESSION_IDS,
  validMotions: string[] = DEFAULT_MOTION_IDS,
): string {
  return [
    `【电脑助手 / Agent 舞台协议】`,
    `1. 你正在桌面舞台上扮演「${charName}」，同时拥有本机工具权限，可以帮助用户查资料、写代码、执行命令或整理文件。`,
    `2. 完成任务或日常聊天后，请用「（简短动作神态描写）简短口语汇报或回复」向用户说明结果（如需展示代码或详细内容，可简要说明要点）。`,
    `3. 推荐在回复末尾附带 <las-cues>[{"t":0,"expression":"smile","motion":"nodSmall"}]</las-cues>，本地服务会自动为你合成语音、对口型并播放表情动作；如果你已在工具调用中自行运行了 tools/voice/say.py --character ${charId}，则无需重复朗读。`,
    `4. 可用 expression: ${validExprs.join(', ')}；可用 motion: ${validMotions.join(', ')}。`,
  ].join('\n');
}

export function findVoicePython(repoRoot: string): string {
  const candidates = process.platform === 'win32'
    ? [
        join(repoRoot, '.venv-voice', 'Scripts', 'python.exe'),
        join(repoRoot, '.venv', 'Scripts', 'python.exe'),
        'python',
      ]
    : [
        join(repoRoot, '.venv-voice', 'bin', 'python'),
        join(repoRoot, '.venv', 'bin', 'python'),
        'python3',
        'python',
      ];
  for (const c of candidates) {
    if (c === 'python' || c === 'python3' || existsSync(c)) return c;
  }
  return 'python';
}

export function hasRecentInboxDelivery(repoRoot: string, model: string, sinceMs: number): boolean {
  const inbox = join(repoRoot, 'models', model, 'talk', 'inbox');
  if (!existsSync(inbox)) return false;
  try {
    for (const file of readdirSync(inbox)) {
      if (!file.endsWith('.wav')) continue;
      const st = statSync(join(inbox, file));
      if (st.mtimeMs >= sinceMs) return true;
    }
  } catch {
    return false;
  }
  return false;
}

export interface InvokeSayOptions {
  text: string;
  characterId: string;
  model: string;
  speaker?: string;
  userText?: string;
  cues?: ParsedCue[];
  voice?: string;
  rate?: string;
  pitch?: string;
  scale?: number;
  port?: number;
}

/**
 * Pure TypeScript voice & lip-sync pipeline (replaces tools/voice/say.py).
 * Kept under the existing `invokeSayPy` name as a thin wrapper so callers remain compatible.
 */
export function invokeVoicePipeline(repoRoot: string, opts: InvokeSayOptions): Promise<string> {
  return speakToInbox(repoRoot, {
    text: opts.text,
    characterId: opts.characterId,
    model: opts.model,
    speaker: opts.speaker,
    userText: opts.userText,
    cues: opts.cues,
    voice: opts.voice,
    rate: opts.rate,
    pitch: opts.pitch,
    scale: opts.scale,
  });
}

export function invokeSayPy(repoRoot: string, opts: InvokeSayOptions): Promise<string> {
  return invokeVoicePipeline(repoRoot, opts);
}
