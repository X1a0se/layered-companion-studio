import { describe, expect, it } from 'vitest';
import { analyzeVowels } from '../src/server/voice/analyze-vowels';
import { encodePcm16Wav, stripNarration } from '../src/server/voice/say';

describe('stripNarration', () => {
  it('removes full-width and ASCII parenthetical descriptions', () => {
    expect(stripNarration('（七彩水晶翅膀扑扇着）哥哥，我好想你呀！')).toBe('哥哥，我好想你呀！');
    expect(stripNarration('(smiles gently) Hello there! (waves)')).toBe('Hello there!');
    expect(stripNarration('（歪头）  嗯？  (blinks)  你在叫芙兰吗？')).toBe('嗯？ 你在叫芙兰吗？');
  });

  it('returns empty string when only narration is present', () => {
    expect(stripNarration('（安静地看着窗外）')).toBe('');
  });
});

describe('encodePcm16Wav', () => {
  it('writes a valid 16-bit mono RIFF PCM WAV header matching sample count', () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1, -1, 1.5, -1.5]);
    const wav = encodePcm16Wav(samples, 24000);
    expect(wav.toString('latin1', 0, 4)).toBe('RIFF');
    expect(wav.readUInt32LE(4)).toBe(wav.length - 8);
    expect(wav.toString('latin1', 8, 12)).toBe('WAVE');
    expect(wav.readUInt16LE(20)).toBe(1); // PCM
    expect(wav.readUInt16LE(22)).toBe(1); // mono
    expect(wav.readUInt32LE(24)).toBe(24000);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.readUInt32LE(40)).toBe(samples.length * 2);
    // Clamping check
    expect(wav.readInt16LE(44 + 5 * 2)).toBe(32767);
    expect(wav.readInt16LE(44 + 6 * 2)).toBe(-32768);
  });
});

describe('analyzeVowels', () => {
  it('matches the .vowels.json schema and handles silence cleanly', () => {
    const sr = 24000;
    const silence = new Float32Array(sr * 0.5);
    const out = analyzeVowels(silence, sr, { rate: 100, scale: 1.25 });
    expect(out.version).toBe(1);
    expect(out.rate).toBe(100);
    expect(out.vowels).toBe('aiueo');
    expect(out.w.length).toBe(50);
    expect(out.vol.length).toBe(50);
    expect(out.close.length).toBe(50);
    expect(out.vol.every(v => v === 0)).toBe(true);
    expect(out.close.every(c => c === 0)).toBe(true);
  });

  it('produces non-zero smoothed volume and normalized vowel weights on voiced-like signal', () => {
    const sr = 24000;
    const dur = 0.6;
    const n = Math.floor(sr * dur);
    const buf = new Float32Array(n);
    // Simple voiced harmonic-like mix around ~900Hz + ~1500Hz (near 'a' scaled)
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      buf[i] = 0.25 * Math.sin(2 * Math.PI * 950 * t) + 0.18 * Math.sin(2 * Math.PI * 1550 * t);
    }
    const out = analyzeVowels(buf, sr, { rate: 100, scale: 1.25 });
    expect(out.w.length).toBe(60);
    const maxVol = Math.max(...out.vol);
    expect(maxVol).toBeGreaterThan(0.5);
    const lastW = out.w[out.w.length - 1];
    const sumW = lastW.reduce((a, b) => a + b, 0);
    expect(sumW).toBeGreaterThan(0.9);
    expect(sumW).toBeLessThan(1.05);
  });
});
