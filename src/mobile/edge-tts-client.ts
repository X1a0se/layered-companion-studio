// Mobile TTS synthesis pipeline:
// 1. Primary: Native Android Microsoft Edge-TTS (free, high-quality Chinese/JP/EN voices)
//    OR Custom OpenAI-compatible /audio/speech TTS (GPT-SoVITS, Fish Audio, OpenAI TTS)
// 2. Decodes MP3/WAV into mono PCM via WebAudio (with WASM mpg123-decoder fallback)
// 3. Runs pure-TS Levinson-Durbin LPC vowel analysis (analyzeVowels) for exact lip-sync
// 4. Enqueues into talk-memory-queue so TalkClient plays audio + lip-sync + cues!
// 5. Offline / error fallback: Android native TextToSpeech (systemTtsSpeak) + synthetic mouth wave
import { MPEGDecoder } from 'mpg123-decoder';
import { analyzeVowels, type VowelsTimeline } from '../server/voice/analyze-vowels';
import type { ParsedCue } from '../server/harness/types';
import { isNativeAndroid, LasNative } from './native-plugin';
import { readMobileTtsConfig } from './storage';
import { stripNarration } from './default-data';
import { enqueueMobileSpeech } from './talk-memory-queue';

export function base64ToUint8Array(b64: string): Uint8Array {
  const cleaned = b64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodePcm16Wav(samples: Float32Array, sampleRate: number): Uint8Array {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(s < 0 ? s * 32768 : s * 32767), true);
  }
  return new Uint8Array(buf);
}

async function decodeAudioToMonoPcm(audioBytes: Uint8Array): Promise<{ samples: Float32Array; sampleRate: number }> {
  // Try WebAudio first (fast native hardware/Chromium decoder for MP3, WAV, OGG, AAC)
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    try {
      const copy = audioBytes.buffer.slice(audioBytes.byteOffset, audioBytes.byteOffset + audioBytes.byteLength) as ArrayBuffer;
      const decoded = await ctx.decodeAudioData(copy);
      return {
        samples: new Float32Array(decoded.getChannelData(0)),
        sampleRate: decoded.sampleRate,
      };
    } finally {
      void ctx.close().catch(() => {});
    }
  } catch {
    // Fallback to WASM MPEGDecoder for raw MP3 streams
    const decoder = new MPEGDecoder();
    try {
      await decoder.ready;
      const decoded = decoder.decode(audioBytes);
      if (!decoded.channelData || decoded.channelData.length === 0 || decoded.samplesDecoded === 0) {
        throw new Error('MP3 解码失败');
      }
      return {
        samples: decoded.channelData[0],
        sampleRate: decoded.sampleRate,
      };
    } finally {
      decoder.free();
    }
  }
}

/** Generates a silent WAV + gentle synthetic mouth movement for offline Android System TTS fallback. */
function buildSilentLipSyncWav(spokenText: string): { wavBytes: Uint8Array; vowels: VowelsTimeline } {
  const estDurationSec = Math.max(1.2, Math.min(18, spokenText.length * 0.2));
  const sampleRate = 8000;
  const numSamples = Math.floor(estDurationSec * sampleRate);
  const wavBytes = encodePcm16Wav(new Float32Array(numSamples), sampleRate);

  const rate = 20;
  const frames = Math.max(10, Math.floor(estDurationSec * rate));
  const w: number[][] = [];
  const vol: number[] = [];
  const close: number[] = [];
  for (let i = 0; i < frames; i++) {
    const phase = (i / rate) * 7.5;
    const env = Math.max(0, Math.sin(phase) * 0.55 + 0.35);
    const vowelIdx = i % 5;
    const row = [0, 0, 0, 0, 0];
    row[vowelIdx] = Math.round(env * 1000) / 1000;
    w.push(row);
    vol.push(Math.round(env * 0.75 * 1000) / 1000);
    close.push(env < 0.15 ? 1 : 0);
  }
  return {
    wavBytes,
    vowels: { version: 1, rate, vowels: 'aiueo', w, vol, close },
  };
}

export interface MobileSpeakOptions {
  model: string;
  text: string;
  speaker?: string;
  userText?: string;
  cues?: ParsedCue[];
  voice?: string;
  rate?: string;
  pitch?: string;
  scale?: number;
}

let mobileMuted = false;

export function setMobileMuted(muted: boolean): void {
  mobileMuted = Boolean(muted);
}

export function isMobileMuted(): boolean {
  return mobileMuted;
}

export function parseSpeechRate(rate?: string): number {
  if (!rate) return 1.0;
  const trimmed = rate.trim();
  const pct = /^([+-]?\d+(?:\.\d+)?)%$/.exec(trimmed);
  if (pct) {
    return Math.max(0.5, Math.min(2.0, 1 + Number(pct[1]) / 100));
  }
  const num = Number(trimmed);
  return Number.isFinite(num) && num > 0 ? Math.max(0.5, Math.min(2.0, num)) : 1.0;
}

export function parseSpeechPitch(pitch?: string): number {
  if (!pitch) return 1.0;
  const trimmed = pitch.trim();
  const hz = /^([+-]?\d+(?:\.\d+)?)Hz$/i.exec(trimmed);
  if (hz) {
    return Math.max(0.5, Math.min(2.0, 1 + Number(hz[1]) / 100));
  }
  const pct = /^([+-]?\d+(?:\.\d+)?)%$/.exec(trimmed);
  if (pct) {
    return Math.max(0.5, Math.min(2.0, 1 + Number(pct[1]) / 100));
  }
  const num = Number(trimmed);
  return Number.isFinite(num) && num > 0 ? Math.max(0.5, Math.min(2.0, num)) : 1.0;
}

export async function speakOnMobile(opts: MobileSpeakOptions): Promise<{ fallbackUsed?: string }> {
  const spokenText = stripNarration(opts.text) || opts.text.trim();
  if (!spokenText) return {};

  const ttsCfg = await readMobileTtsConfig();
  const voice = opts.voice?.trim() || 'zh-CN-XiaoyiNeural';
  const rate = opts.rate?.trim() || '+6%';
  const pitch = opts.pitch?.trim() || '+8Hz';
  const scale = typeof opts.scale === 'number' && Number.isFinite(opts.scale) ? opts.scale : 1.25;

  const tryNetworkSynthesis = async (): Promise<Uint8Array> => {
    if (ttsCfg.provider === 'openai-tts' && ttsCfg.openaiTts.baseUrl.trim()) {
      const base = ttsCfg.openaiTts.baseUrl.trim().replace(/\/+$/, '');
      const url = base.endsWith('/audio/speech') ? base : `${base}/audio/speech`;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (ttsCfg.openaiTts.apiKey.trim()) {
        headers.Authorization = `Bearer ${ttsCfg.openaiTts.apiKey.trim()}`;
      }
      const payload = JSON.stringify({
        model: ttsCfg.openaiTts.model.trim() || 'tts-1',
        voice: ttsCfg.openaiTts.voice.trim() || 'alloy',
        input: spokenText,
        speed: ttsCfg.openaiTts.speed || 1.0,
        response_format: 'mp3',
      });

      if (isNativeAndroid()) {
        const res = await LasNative.httpRequest({
          url,
          method: 'POST',
          headers,
          body: payload,
          responseType: 'base64',
          timeoutMs: 30000,
        });
        if (res.status < 200 || res.status >= 300) {
          throw new Error(`自定义 TTS 请求失败 (${res.status})`);
        }
        return base64ToUint8Array(res.body);
      } else {
        const res = await fetch(url, { method: 'POST', headers, body: payload });
        if (!res.ok) throw new Error(`自定义 TTS 请求失败 (${res.status})`);
        return new Uint8Array(await res.arrayBuffer());
      }
    }

    // Default: Native Edge-TTS
    if (!isNativeAndroid()) {
      throw new Error('浏览器预览模式不支持直连 Edge-TTS WebSocket，请在 Android APK 中体验完整语音');
    }
    const res = await LasNative.edgeTtsSynthesize({ text: spokenText, voice, rate, pitch });
    if (!res.audioBase64) throw new Error('Edge-TTS 未返回音频数据');
    return base64ToUint8Array(res.audioBase64);
  };

  if (ttsCfg.provider !== 'system') {
    try {
      const audioBytes = await tryNetworkSynthesis();
      const { samples, sampleRate } = await decodeAudioToMonoPcm(audioBytes);
      const wavBytes = encodePcm16Wav(samples, sampleRate);
      const vowels = analyzeVowels(samples, sampleRate, { scale });
      if (isNativeAndroid()) {
        void LasNative.systemTtsStop().catch(() => {});
      }
      enqueueMobileSpeech({
        model: opts.model,
        name: `mobile-${Date.now()}`,
        wavBytes,
        vowels,
        cuesPayload: {
          text: opts.text,
          speaker: opts.speaker,
          userText: opts.userText,
          cues: opts.cues ?? [],
        },
      });
      return {};
    } catch (err) {
      if (!ttsCfg.fallbackToSystemTts) {
        throw err;
      }
      // Fall through to Android System TTS fallback
      const reason = (err as Error).message || '在线语音暂不可用';
      if (isNativeAndroid()) {
        void LasNative.systemTtsStop().catch(() => {});
        if (!mobileMuted) {
          void LasNative.systemTtsSpeak({
            text: spokenText,
            lang: voice.slice(0, 5) || 'zh-CN',
            rate: parseSpeechRate(rate),
            pitch: parseSpeechPitch(pitch),
          }).catch(() => {});
        }
      }
      const { wavBytes, vowels } = buildSilentLipSyncWav(spokenText);
      enqueueMobileSpeech({
        model: opts.model,
        name: `mobile-sys-${Date.now()}`,
        wavBytes,
        vowels,
        cuesPayload: {
          text: opts.text,
          speaker: opts.speaker,
          userText: opts.userText,
          cues: opts.cues ?? [],
        },
      });
      return { fallbackUsed: `${reason}（已自动切换系统语音）` };
    }
  }

  // Explicit system TTS mode
  if (isNativeAndroid()) {
    void LasNative.systemTtsStop().catch(() => {});
    if (!mobileMuted) {
      void LasNative.systemTtsSpeak({
        text: spokenText,
        lang: voice.slice(0, 5) || 'zh-CN',
        rate: parseSpeechRate(rate),
        pitch: parseSpeechPitch(pitch),
      }).catch(() => {});
    }
  }
  const { wavBytes, vowels } = buildSilentLipSyncWav(spokenText);
  enqueueMobileSpeech({
    model: opts.model,
    name: `mobile-sys-${Date.now()}`,
    wavBytes,
    vowels,
    cuesPayload: {
      text: opts.text,
      speaker: opts.speaker,
      userText: opts.userText,
      cues: opts.cues ?? [],
    },
  });
  return {};
}
