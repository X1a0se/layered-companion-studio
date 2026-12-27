import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ParsedCue } from './types';
import { speakToInbox, stripNarration } from '../voice/say';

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

/** Matches the inner body of an inline cue tag such as `expr:shy,motion:tilt,sweat:small`. */
const INLINE_CUE_PAIR_RE = /^\s*(expr|expression|motion|sweat)\s*[:：]\s*([^,，\]\s]+)\s*$/i;
const INLINE_CUE_TAG_GLOBAL_RE = /\[(\s*(?:expr|expression|motion|sweat)\s*[:：][^\]]*)\]\s*/gi;
const PARTIAL_INLINE_CUE_TAIL_RE = /\[(?:\s*(?:e(?:x(?:p(?:r(?:e(?:s(?:s(?:i(?:o(?:n)?)?)?)?)?)?)?)?)?|m(?:o(?:t(?:i(?:o(?:n)?)?)?)?)?|s(?:w(?:e(?:a(?:t)?)?)?)?)?(?:\s*[:：][^\]]*)?)?$/i;
const PARTIAL_LAS_TAG_TAIL_RE = /<(?:l(?:a(?:s(?:-(?:c(?:u(?:e(?:s)?)?)?)?)?)?)?)?$/i;

export interface ParsedAvatarReply {
  replyText: string;
  cues: ParsedCue[];
}

export interface StreamedSentence {
  index: number;
  displayText: string;
  spokenText: string;
  cue: ParsedCue | null;
}

export function isInlineCueTagBody(body: string): boolean {
  const parts = body.split(/[,，]/).map(s => s.trim()).filter(Boolean);
  if (parts.length === 0) return false;
  return parts.every(part => INLINE_CUE_PAIR_RE.test(part));
}

export function parseInlineCueTag(
  body: string,
  validExprs: Set<string>,
  validMotions: Set<string>,
  t = 0,
): ParsedCue | null {
  if (!isInlineCueTagBody(body)) return null;
  const cue: ParsedCue = { t };
  for (const part of body.split(/[,，]/)) {
    const m = INLINE_CUE_PAIR_RE.exec(part.trim());
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if ((key === 'expr' || key === 'expression') && validExprs.has(val)) {
      cue.expression = val;
    } else if (key === 'motion' && validMotions.has(val)) {
      cue.motion = val;
    } else if (key === 'sweat' && VALID_SWEAT.has(val)) {
      cue.sweat = val as ParsedCue['sweat'];
    }
  }
  return cue.expression || cue.motion || cue.sweat ? cue : null;
}

function hasSpeakableContent(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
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
 * Strips complete or in-progress `<las-cues>...</las-cues>`
 * and inline `[expr:...,motion:...,sweat:...]` tags while streaming LLM output,
 * so control tags never flash in the live dialogue preview.
 */
export function stripStreamingCues(rawText: string): string {
  // Remove any complete <las-cues>...</las-cues> blocks
  let text = rawText.replace(/<las-cues>[\s\S]*?<\/las-cues>/gi, '');
  // Remove an unclosed <las-cues... tail
  const openIdx = text.search(/<las-cues\b/i);
  if (openIdx >= 0) {
    text = text.slice(0, openIdx);
  } else {
    // Also hide a partial opening tag prefix at the very end (e.g. "<", "<las-", "<las-cues")
    text = text.replace(PARTIAL_LAS_TAG_TAIL_RE, '');
  }
  // Remove complete inline cue tags [expr:...,motion:...,sweat:...]
  text = text.replace(INLINE_CUE_TAG_GLOBAL_RE, '');
  // Hide an unclosed inline cue tag prefix at the very end (e.g. "[", "[expr", "[expr:shy,")
  text = text.replace(PARTIAL_INLINE_CUE_TAIL_RE, '');
  return text.trimEnd();
}

/**
 * Streaming sentence splitter state machine:
 * - Buffers unclosed `[` (inline cue tags) and `（` / `(` (parenthetical narration)
 *   so partial tags never flash into subtitles or get spoken by TTS.
 * - Splits on sentence-ending punctuation (`。！？!?~\n`) outside parentheses and emits
 *   `{ index, displayText, spokenText, cue }` immediately for low-latency per-sentence TTS.
 */
export class StreamingSentenceSplitter {
  private readonly validExprs: Set<string>;
  private readonly validMotions: Set<string>;
  private buffer = '';
  private pendingCue: ParsedCue | null = null;
  private pendingNarration = '';
  private inLasCues = false;
  private nextIndex = 0;
  private readonly completedDisplayParts: string[] = [];

  constructor(
    validExprList: string[] = DEFAULT_EXPRESSION_IDS,
    validMotionList: string[] = DEFAULT_MOTION_IDS,
  ) {
    this.validExprs = new Set(validExprList);
    this.validMotions = new Set(validMotionList);
  }

  push(delta: string): StreamedSentence[] {
    if (!delta) return [];
    this.buffer += delta;
    return this.drain(false);
  }

  flush(): StreamedSentence[] {
    return this.drain(true);
  }

  /**
   * Returns safe display text accumulated so far, buffering any unclosed `[` cue tag,
   * unclosed `（`/`(` narration, or `<las-...` control tag so nothing flickers in live captions.
   */
  getSafeDisplayPreview(): string {
    const parts: string[] = [...this.completedDisplayParts];
    if (this.pendingNarration) parts.push(this.pendingNarration);
    if (!this.inLasCues && this.buffer) {
      const safeTail = this.computeSafeBufferPreview(this.buffer);
      if (safeTail) parts.push(safeTail);
    }
    return parts.join('').trim();
  }

  private computeSafeBufferPreview(buf: string): string {
    let text = buf.replace(/<las-cues>[\s\S]*?<\/las-cues>/gi, '');
    const lasIdx = text.search(/<las-cues\b/i);
    if (lasIdx >= 0) {
      text = text.slice(0, lasIdx);
    } else {
      text = text.replace(PARTIAL_LAS_TAG_TAIL_RE, '');
    }
    text = text.replace(INLINE_CUE_TAG_GLOBAL_RE, '');

    // Walk text to find any unclosed `[` or `（`/`(` and truncate before it
    let parenDepth = 0;
    let firstUnclosedParen = -1;
    let bracketDepth = 0;
    let firstUnclosedBracket = -1;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '[') {
        if (bracketDepth === 0) firstUnclosedBracket = i;
        bracketDepth++;
      } else if (ch === ']') {
        if (bracketDepth > 0) {
          bracketDepth--;
          if (bracketDepth === 0) firstUnclosedBracket = -1;
        }
      } else if (bracketDepth === 0) {
        if (ch === '（' || ch === '(') {
          if (parenDepth === 0) firstUnclosedParen = i;
          parenDepth++;
        } else if (ch === '）' || ch === ')') {
          if (parenDepth > 0) {
            parenDepth--;
            if (parenDepth === 0) firstUnclosedParen = -1;
          }
        }
      }
    }

    let cutAt = text.length;
    if (firstUnclosedBracket >= 0) cutAt = Math.min(cutAt, firstUnclosedBracket);
    if (firstUnclosedParen >= 0) cutAt = Math.min(cutAt, firstUnclosedParen);
    return text.slice(0, cutAt).trimEnd();
  }

  private emitFromRaw(rawChunk: string, emitted: StreamedSentence[]): void {
    const cleaned = rawChunk.replace(INLINE_CUE_TAG_GLOBAL_RE, '').trim();
    const combinedDisplay = [this.pendingNarration, cleaned].filter(Boolean).join(
      this.pendingNarration && cleaned && !/^[（(]/.test(cleaned) ? '' : '',
    ).trim();
    if (!combinedDisplay) return;
    const spokenText = stripNarration(combinedDisplay);
    if (hasSpeakableContent(spokenText)) {
      emitted.push({
        index: this.nextIndex++,
        displayText: combinedDisplay,
        spokenText,
        cue: this.pendingCue,
      });
      this.completedDisplayParts.push(combinedDisplay);
      this.pendingCue = null;
      this.pendingNarration = '';
    } else {
      // Narration-only or punctuation-only chunk: keep attached to the upcoming sentence
      this.pendingNarration = combinedDisplay;
    }
  }

  private drain(isFinal: boolean): StreamedSentence[] {
    const emitted: StreamedSentence[] = [];

    while (this.buffer.length > 0) {
      if (this.inLasCues) {
        const m = /<\/las-cues>/i.exec(this.buffer);
        if (m) {
          this.buffer = this.buffer.slice(m.index + m[0].length);
          this.inLasCues = false;
          continue;
        }
        if (isFinal) {
          this.buffer = '';
          this.inLasCues = false;
        } else if (this.buffer.length > 20) {
          this.buffer = this.buffer.slice(-20);
        }
        break;
      }

      let parenDepth = 0;
      let progressed = false;

      for (let i = 0; i < this.buffer.length; i++) {
        const ch = this.buffer[i];

        // Handle <las-cues> opening outside parentheses
        if (ch === '<' && parenDepth === 0) {
          const rest = this.buffer.slice(i);
          const openMatch = /^<las-cues\b[^>]*>/i.exec(rest);
          if (openMatch) {
            const before = this.buffer.slice(0, i);
            if (before.trim()) this.emitFromRaw(before, emitted);
            this.buffer = this.buffer.slice(i + openMatch[0].length);
            this.inLasCues = true;
            progressed = true;
            break;
          }
          if (!isFinal && PARTIAL_LAS_TAG_TAIL_RE.test(rest)) {
            // Wait for more characters to disambiguate <las-cues>
            break;
          }
        }

        // Handle inline cue tags `[expr:...,motion:...,sweat:...]` outside parentheses
        if (ch === '[' && parenDepth === 0) {
          const closeIdx = this.buffer.indexOf(']', i + 1);
          if (closeIdx === -1) {
            if (!isFinal) break; // Buffer unclosed `[`
            // On final flush, strip trailing partial inline cue tag if it looks like one
            const tail = this.buffer.slice(i);
            if (PARTIAL_INLINE_CUE_TAIL_RE.test(tail)) {
              this.buffer = this.buffer.slice(0, i);
            }
            break;
          }
          const inner = this.buffer.slice(i + 1, closeIdx);
          if (isInlineCueTagBody(inner)) {
            const parsedCue = parseInlineCueTag(inner, this.validExprs, this.validMotions, 0);
            const before = this.buffer.slice(0, i);
            // If there is already speakable text before a new inline cue tag, emit it first
            if (hasSpeakableContent(stripNarration(before))) {
              this.emitFromRaw(before, emitted);
              this.buffer = this.buffer.slice(i);
              progressed = true;
              break;
            }
            if (parsedCue) {
              this.pendingCue = this.pendingCue
                ? { ...this.pendingCue, ...parsedCue, t: 0 }
                : parsedCue;
            }
            // Strip the tag and a single optional trailing space
            let afterTag = closeIdx + 1;
            if (this.buffer[afterTag] === ' ') afterTag++;
            this.buffer = before + this.buffer.slice(afterTag);
            progressed = true;
            break;
          }
          // Not a cue tag (normal bracketed text like `[1]`): jump past `]`
          i = closeIdx;
          continue;
        }

        if (ch === '（' || ch === '(') {
          parenDepth++;
          continue;
        }
        if (ch === '）' || ch === ')') {
          if (parenDepth > 0) parenDepth--;
          continue;
        }

        // Sentence boundary outside parentheses
        if (parenDepth === 0 && (ch === '。' || ch === '！' || ch === '？' || ch === '!' || ch === '?' || ch === '~' || ch === '\n')) {
          let end = i + 1;
          if (ch !== '\n') {
            while (end < this.buffer.length && /[。！？!?~”’」』"']/.test(this.buffer[end])) {
              end++;
            }
          }
          const rawChunk = this.buffer.slice(0, end);
          this.buffer = this.buffer.slice(end);
          this.emitFromRaw(rawChunk, emitted);
          progressed = true;
          break;
        }
      }

      if (!progressed) {
        if (isFinal) {
          const remaining = this.buffer.replace(PARTIAL_INLINE_CUE_TAIL_RE, '').replace(PARTIAL_LAS_TAG_TAIL_RE, '');
          this.buffer = '';
          if (remaining.trim()) {
            this.emitFromRaw(remaining, emitted);
          }
        }
        break;
      }
    }

    if (isFinal) {
      this.pendingNarration = '';
      this.pendingCue = null;
    }

    return emitted;
  }
}

/**
 * Extracts clean dialogue text + valid avatar cues from a model response.
 * Supports:
 *  1) Sentence-leading inline cue tags: `[expr:shy,motion:tilt,sweat:small] ...`
 *  2) Legacy `<las-cues>[...]</las-cues>` tag appended to natural dialogue (full fallback)
 *  3) Pure JSON object `{"reply": "...", "cues": [...]}`
 *  4) Plain dialogue text fallback (assigns a gentle default expression/motion)
 */
export function parseAvatarReply(
  rawText: string,
  validExprList: string[] = DEFAULT_EXPRESSION_IDS,
  validMotionList: string[] = DEFAULT_MOTION_IDS,
): ParsedAvatarReply {
  const validExprs = new Set(validExprList);
  const validMotions = new Set(validMotionList);
  const trimmed = rawText.trim();

  // Extract inline cue tags if present
  const inlineCues: ParsedCue[] = [];
  let inlineMatchCount = 0;
  const withoutInline = trimmed.replace(INLINE_CUE_TAG_GLOBAL_RE, (_full, inner: string) => {
    const parsed = parseInlineCueTag(inner, validExprs, validMotions, inlineMatchCount * 2.0);
    if (parsed) {
      inlineCues.push(parsed);
      inlineMatchCount++;
    }
    return '';
  }).trim();

  // Format 1: <las-cues>[...]</las-cues> (legacy fallback or combined)
  const tagMatch = /<las-cues>\s*([\s\S]*?)\s*<\/las-cues>/i.exec(withoutInline);
  if (tagMatch) {
    let cues: ParsedCue[] = [];
    try {
      cues = sanitizeCues(JSON.parse(tagMatch[1]), validExprs, validMotions);
    } catch {
      cues = [];
    }
    const cleanReply = withoutInline.replace(tagMatch[0], '').trim();
    const resolvedCues = cues.length > 0 ? cues : (inlineCues.length > 0 ? inlineCues : defaultFallbackCue(validExprs, validMotions));
    return {
      replyText: cleanReply,
      cues: resolvedCues,
    };
  }

  // If inline tags were found, return stripped reply + inline cues
  if (withoutInline !== trimmed) {
    return {
      replyText: withoutInline,
      cues: inlineCues.length > 0 ? inlineCues : defaultFallbackCue(validExprs, validMotions),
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
    `2. 句首内联表情动作标签格式：每句话开头可附带一个方括号标签 \`[expr:表情,motion:动作,sweat:汗滴]\`（三个字段均可选，用逗号分隔），紧接着用全角括号写 12~35 字动作与神态描写，再写纯净自然口语对话。`,
    `   示例：[expr:shy,motion:tilt,sweat:small] （七彩水晶翅膀轻轻扑扇着凑近）哥哥你终于来啦！[expr:smile,motion:flutter,sweat:off] （眉眼弯弯地笑起来）今天想和芙兰聊点什么呢？`,
    `3. 括号内文字仅在对话框以斜体显示不会被朗读，括号外文字会按句实时送去 TTS 朗读，因此括号外严禁使用 Markdown、星号、项目符号或 emoji，也不要再附加 <las-cues> 标签。`,
    `4. 仅可使用以下合法 ID，严禁编造：`,
    `   - expr: ${validExprs.join(', ')}`,
    `   - motion: ${validMotions.join(', ')}`,
    `   - sweat (可选): small, big, both, off`,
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
