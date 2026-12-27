// Pure TypeScript voice synthesis + MP3 decode + LPC vowel analysis + Speech Inbox delivery.
// Replaces tools/voice/say.py and removes all runtime dependencies on Python / .venv-voice.
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomInt } from 'node:crypto';
import { MPEGDecoder } from 'mpg123-decoder';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import type { ParsedCue } from '../harness/types';
import { analyzeVowels, type VowelsTimeline } from './analyze-vowels';

export const DEFAULT_VOICE = 'zh-CN-XiaoyiNeural';
export const DEFAULT_RATE = '+6%';
export const DEFAULT_PITCH = '+8Hz';
export const DEFAULT_SCALE = 1.25;

const NARRATION_RE = /[（(][^）)]*[）)]/g;

function createAbortError(message = '语音合成已取消'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

/** Removes parenthetical narration (both full-width and ASCII) so only spoken dialogue is sent to TTS. */
export function stripNarration(text: string): string {
  return text.replace(NARRATION_RE, '').replace(/\s+/g, ' ').trim();
}

/** Encodes mono Float32 PCM samples (-1..1) into a standard 16-bit PCM RIFF WAV buffer. */
export function encodePcm16Wav(samples: Float32Array, sampleRate: number): Buffer {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buf = Buffer.allocUnsafe(44 + dataBytes);

  buf.write('RIFF', 0, 'latin1');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'latin1');
  buf.write('fmt ', 12, 'latin1');
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20);  // PCM format
  buf.writeUInt16LE(1, 22);  // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32);  // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36, 'latin1');
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s < 0 ? s * 32768 : s * 32767), 44 + i * 2);
  }
  return buf;
}

/** Decodes an MP3 buffer into mono Float32 PCM via WASM (zero native addons / ffmpeg). */
export async function decodeMp3ToMonoPcm(mp3Buffer: Uint8Array): Promise<{ samples: Float32Array; sampleRate: number }> {
  const decoder = new MPEGDecoder();
  try {
    await decoder.ready;
    const decoded = decoder.decode(mp3Buffer);
    if (!decoded.channelData || decoded.channelData.length === 0 || decoded.samplesDecoded === 0) {
      throw new Error('MP3 解码结果为空');
    }
    return {
      samples: decoded.channelData[0],
      sampleRate: decoded.sampleRate,
    };
  } finally {
    decoder.free();
  }
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Synthesizes spoken text into an MP3 buffer using Microsoft Edge TTS over WebSocket. */
export async function synthesizeSpeechMp3(
  text: string,
  opts: { voice?: string; rate?: string; pitch?: string; signal?: AbortSignal } = {},
): Promise<Buffer> {
  if (opts.signal?.aborted) {
    throw createAbortError();
  }

  const voice = opts.voice?.trim() || DEFAULT_VOICE;
  const rate = opts.rate?.trim() || DEFAULT_RATE;
  const pitch = opts.pitch?.trim() || DEFAULT_PITCH;

  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  if (opts.signal?.aborted) {
    try { tts.close(); } catch { /* ignore */ }
    throw createAbortError();
  }

  const { audioStream } = tts.toStream(escapeXml(text), { rate, pitch });

  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      opts.signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try { tts.close(); } catch { /* ignore */ }
      reject(createAbortError());
    };
    opts.signal?.addEventListener('abort', onAbort, { once: true });

    audioStream.on('data', (chunk: Buffer | Uint8Array) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    audioStream.on('end', () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    });
    audioStream.on('error', err => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    });
  });

  try {
    tts.close();
  } catch {
    // ignore close errors
  }

  if (opts.signal?.aborted) {
    throw createAbortError();
  }

  const audio = Buffer.concat(chunks);
  if (audio.length === 0) {
    throw new Error('Edge TTS 未返回任何音频数据，请检查网络连接');
  }
  return audio;
}

interface CharacterTtsDefaults {
  model?: string;
  name?: string;
  tts?: { voice?: string; rate?: string; pitch?: string; scale?: number };
}

function loadCharacterDefaults(dataRoot: string, characterId: string): CharacterTtsDefaults {
  const cfgPath = join(dataRoot, 'characters', `${characterId}.json`);
  if (!existsSync(cfgPath)) return {};
  try {
    return JSON.parse(readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, '')) as CharacterTtsDefaults;
  } catch {
    return {};
  }
}

export function resolveInboxDir(dataRoot: string, model: string): string {
  return process.env.LAS_TALK_ROOT
    ? join(process.env.LAS_TALK_ROOT, model, 'inbox')
    : join(dataRoot, 'models', model, 'talk', 'inbox');
}

export interface SpeakToInboxOptions {
  text: string;
  characterId: string;
  model: string;
  speaker?: string;
  userText?: string;
  display?: string;
  noCaption?: boolean;
  cues?: ParsedCue[];
  voice?: string;
  rate?: string;
  pitch?: string;
  scale?: number;
  signal?: AbortSignal;
  batchId?: string;
  index?: number;
}

export interface SynthesizedSpeechSegment {
  model: string;
  inboxDir: string;
  wav: Buffer;
  vowels: VowelsTimeline;
  metaPayload: unknown;
  duration: number;
  spokenText: string;
  displayText: string;
}

export interface DeliverSegmentOptions {
  batchId?: string;
  index?: number;
  stem?: string;
}

/**
 * Synthesizes a single speech segment (Edge TTS + MP3 decode + WAV encode + LPC vowel analysis)
 * entirely in memory without touching the Speech Inbox, so multiple sentences can run in parallel.
 */
export async function synthesizeSpeechSegment(
  dataRoot: string,
  opts: SpeakToInboxOptions,
): Promise<SynthesizedSpeechSegment> {
  if (opts.signal?.aborted) {
    throw createAbortError();
  }
  const cfg = loadCharacterDefaults(dataRoot, opts.characterId);
  const model = opts.model || cfg.model || 'flandre';
  const speaker = opts.speaker ?? cfg.name;
  const voice = opts.voice?.trim() || cfg.tts?.voice || DEFAULT_VOICE;
  const rate = opts.rate?.trim() || cfg.tts?.rate || DEFAULT_RATE;
  const pitch = opts.pitch?.trim() || cfg.tts?.pitch || DEFAULT_PITCH;
  const scale = typeof opts.scale === 'number' && Number.isFinite(opts.scale)
    ? opts.scale
    : (cfg.tts?.scale ?? DEFAULT_SCALE);

  const rawText = opts.text.trim();
  const displayText = (opts.display ?? rawText).trim();
  const spokenText = stripNarration(rawText);
  if (!spokenText) {
    throw new Error('剥离括号描写后没有可朗读的对话内容');
  }

  const inboxDir = resolveInboxDir(dataRoot, model);

  const mp3 = await synthesizeSpeechMp3(spokenText, { voice, rate, pitch, signal: opts.signal });
  if (opts.signal?.aborted) {
    throw createAbortError();
  }
  const { samples, sampleRate } = await decodeMp3ToMonoPcm(mp3);
  if (opts.signal?.aborted) {
    throw createAbortError();
  }
  const wav = encodePcm16Wav(samples, sampleRate);
  const vowels = analyzeVowels(samples, sampleRate, { rate: 100, scale });
  const duration = samples.length / sampleRate;

  let metaPayload: unknown = null;
  if (!opts.noCaption && displayText) {
    const obj: Record<string, unknown> = { text: displayText };
    if (speaker) obj.speaker = speaker;
    if (opts.userText?.trim()) obj.userText = opts.userText.trim();
    if (opts.cues && opts.cues.length > 0) obj.cues = opts.cues;
    metaPayload = obj;
  } else if (opts.cues && opts.cues.length > 0) {
    metaPayload = opts.cues;
  }

  return {
    model,
    inboxDir,
    wav,
    vowels,
    metaPayload,
    duration,
    spokenText,
    displayText,
  };
}

/**
 * Delivers a synthesized speech segment to the Speech Inbox strictly in order:
 * `.vowels.json -> .json -> .wav` (WAV trigger placed last).
 * When `batchId` + `index` are supplied, generates a lexicographically ordered stem
 * (`say-<batchId>-<paddedIndex>`) so TalkInbox plays multi-sentence replies in strict order.
 */
export function deliverSegmentToInbox(
  segment: SynthesizedSpeechSegment,
  opts: DeliverSegmentOptions = {},
): string {
  mkdirSync(segment.inboxDir, { recursive: true });
  const stem = opts.stem
    ?? (opts.batchId !== undefined && opts.index !== undefined
      ? `say-${opts.batchId}-${String(opts.index).padStart(4, '0')}`
      : `say-${Date.now()}-${randomInt(1000, 9999)}`);

  // Deliver in Speech Inbox order: .vowels.json -> .json -> .wav (trigger placed last)
  writeFileSync(join(segment.inboxDir, `${stem}.vowels.json`), JSON.stringify(segment.vowels), 'utf8');
  if (segment.metaPayload !== null) {
    writeFileSync(join(segment.inboxDir, `${stem}.json`), JSON.stringify(segment.metaPayload), 'utf8');
  }
  writeFileSync(join(segment.inboxDir, `${stem}.wav`), segment.wav);

  return `[ok] 已投递 ${stem} (${segment.duration.toFixed(2)}s) -> ${segment.inboxDir}`;
}

/**
 * Removes any unplayed files belonging to `batchId` from the model's Speech Inbox.
 * Used when the user aborts generation mid-turn to clear queued speech segments.
 */
export function cleanupInboxBatch(dataRoot: string, model: string, batchId: string): number {
  if (!batchId) return 0;
  const inboxDir = resolveInboxDir(dataRoot, model);
  if (!existsSync(inboxDir)) return 0;
  const prefix = `say-${batchId}-`;
  let removed = 0;
  try {
    for (const file of readdirSync(inboxDir)) {
      if (!file.startsWith(prefix)) continue;
      try {
        unlinkSync(join(inboxDir, file));
        removed++;
      } catch {
        // ignore locked or already moved files
      }
    }
  } catch {
    return removed;
  }
  return removed;
}

export async function speakToInbox(dataRoot: string, opts: SpeakToInboxOptions): Promise<string> {
  const segment = await synthesizeSpeechSegment(dataRoot, opts);
  return deliverSegmentToInbox(segment, { batchId: opts.batchId, index: opts.index });
}
