// Ported from Keshin2D (MIT, https://github.com/rotejin/Keshin2D): js/lipsync.js via tools/voice/analyze_vowels.py.
// Modified: pure TypeScript port with zero Python/NumPy dependency, matching exact .vowels.json schema.
//
// Estimates F1/F2 formants via Levinson-Durbin LPC and maps them to 5 vowel weights (a, i, u, e, o)
// with smoothed volume (attack 30ms / release 75ms), weight smoothing (tau 50ms), and bilabial close detection.

export interface VowelsTimeline {
  version: 1;
  rate: number;
  vowels: 'aiueo';
  w: number[][];
  vol: number[];
  close: number[];
}

export interface AnalyzeVowelsOptions {
  rate?: number;
  scale?: number;
}

const VOWELS = ['a', 'i', 'u', 'e', 'o'] as const;
type Vowel = (typeof VOWELS)[number];

const BASE: Record<Vowel, readonly [number, number]> = {
  a: [780.0, 1250.0],
  i: [290.0, 2300.0],
  u: [330.0, 1350.0],
  e: [480.0, 1900.0],
  o: [480.0, 850.0],
};

const GATE = 0.012;
const GAIN = 1.0;
const SIGMA = 0.2;

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

function lpc(x: Float64Array, order: number): Float64Array | null {
  const n = x.length;
  const r = new Float64Array(order + 1);
  for (let k = 0; k <= order; k++) {
    let acc = 0;
    const limit = n - k;
    for (let i = 0; i < limit; i++) {
      acc += x[i + k] * x[i];
    }
    r[k] = acc;
  }
  if (r[0] < 1e-9) return null;
  r[0] *= 1.0001;

  const a = new Float64Array(order + 1);
  a[0] = 1.0;
  let err = r[0];

  for (let i = 1; i <= order; i++) {
    let acc = r[i];
    for (let j = 1; j < i; j++) {
      acc += a[j] * r[i - j];
    }
    const k = -acc / err;
    const prev = a.slice();
    for (let j = 1; j < i; j++) {
      a[j] = prev[j] + k * prev[i - j];
    }
    a[i] = k;
    err *= 1 - k * k;
    if (err <= 0) return null;
  }
  return a;
}

function formants(a: Float64Array, fs: number): Array<[number, number]> {
  const order = a.length - 1;
  const peaks: Array<[number, number]> = [];
  let p2 = 0.0;
  let p1 = 0.0;

  for (let f = 150; f <= 3600; f += 20) {
    const w = (2 * Math.PI * f) / fs;
    let re = 1.0;
    let im = 0.0;
    for (let k = 1; k <= order; k++) {
      re += a[k] * Math.cos(k * w);
      im -= a[k] * Math.sin(k * w);
    }
    const p = 1.0 / (re * re + im * im);
    if (p1 > p2 && p1 >= p && f > 190) {
      peaks.push([f - 20, p1]);
    }
    p2 = p1;
    p1 = p;
  }
  return peaks;
}

function pickF2(peaks: Array<[number, number]>, f1: number): [number, number] | null {
  let best: [number, number] | null = null;
  const lo = Math.max(f1 + 250, 650);
  for (const q of peaks) {
    if (q[0] >= lo && q[0] <= 3000 && (best === null || q[1] > best[1])) {
      best = q;
    }
  }
  return best;
}

function analyseWindow(
  buf: Float64Array,
  sr: number,
  dec: number,
  fs: number,
  order: number,
): { rms: number; zcr: number; f1: number; f2: number } {
  const len = buf.length;
  let sumSq = 0;
  let zc = 0;
  for (let i = 0; i < len; i++) {
    sumSq += buf[i] * buf[i];
    if (i > 0 && (buf[i] >= 0) !== (buf[i - 1] >= 0)) {
      zc++;
    }
  }
  const rms = len > 0 ? Math.sqrt(sumSq / len) : 0.0;
  const zcr = len > 0 ? (zc * sr) / (2 * len) : 0.0;

  const n = Math.floor(len / dec);
  const x = new Float64Array(n);
  let prev = 0.0;
  const denom = Math.max(1, n - 1);
  for (let i = 0; i < n; i++) {
    let avg = 0;
    const base = i * dec;
    for (let j = 0; j < dec; j++) {
      avg += buf[base + j];
    }
    avg /= dec;
    x[i] = (avg - 0.97 * prev) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / denom));
    prev = avg;
  }

  let f1 = 0.0;
  let f2 = 0.0;
  if (rms > GATE * 0.6 && n > order + 1) {
    const a = lpc(x, order);
    if (a !== null) {
      const pk = formants(a, fs);
      const c1 = pk.find(q => q[0] >= 220 && q[0] <= 1200);
      if (c1) {
        f1 = c1[0];
        const c2 = pickF2(pk, f1);
        if (c2) {
          f2 = c2[0];
        }
      }
    }
  }
  return { rms, zcr, f1, f2 };
}

export function analyzeVowels(
  samples: ArrayLike<number>,
  sampleRate: number,
  opts: AnalyzeVowelsOptions = {},
): VowelsTimeline {
  const rate = opts.rate ?? 100;
  const scale = opts.scale ?? 1.25;

  const dec = Math.max(1, Math.round(sampleRate / 11025));
  const fs = sampleRate / dec;
  const order = Math.round(fs / 1000) + 3;
  const win = 2048;
  const hop = Math.max(1, Math.floor(sampleRate / rate));
  const nFrames = samples.length > 0 ? Math.ceil(samples.length / hop) : 0;

  const centers: Record<Vowel, readonly [number, number]> = {
    a: [BASE.a[0] * scale, BASE.a[1] * scale],
    i: [BASE.i[0] * scale, BASE.i[1] * scale],
    u: [BASE.u[0] * scale, BASE.u[1] * scale],
    e: [BASE.e[0] * scale, BASE.e[1] * scale],
    o: [BASE.o[0] * scale, BASE.o[1] * scale],
  };

  const dt = 1.0 / rate;
  const buf = new Float64Array(win);
  let stVol = 0.0;
  let stVoiced = 0.0;
  let stF1 = 0.0;
  let stF2 = 0.0;
  const stW: Record<Vowel, number> = { a: 0, i: 0, u: 0, e: 0, o: 0 };

  const outW: number[][] = [];
  const outVol: number[] = [];
  const rawLevel: number[] = [];

  const kWeight = 1 - Math.exp(-dt / 0.05);
  const twoSigmaSq = 2 * SIGMA * SIGMA;

  for (let i = 0; i < nFrames; i++) {
    const start = i * hop;
    const end = Math.min(samples.length, start + win);
    const copyLen = Math.max(0, end - start);
    for (let j = 0; j < copyLen; j++) buf[j] = samples[start + j];
    for (let j = copyLen; j < win; j++) buf[j] = 0;

    const { rms, zcr, f1, f2 } = analyseWindow(buf, sampleRate, dec, fs, order);
    const level = Math.min(1.0, Math.max(0.0, (rms - GATE) / (GATE * 9))) * GAIN;
    const ok = f1 > 0 && f2 > 0 && zcr < 3000;
    const tau = level > stVol ? 0.03 : 0.075;
    stVol += (level - stVol) * (1 - Math.exp(-dt / tau));
    stVoiced += ((ok && level > 0.02 ? 1.0 : 0.0) - stVoiced) * (1 - Math.exp(-dt / 0.05));

    if (ok && level > 0.02) {
      stF1 = stF1 > 0 ? stF1 + (f1 - stF1) * 0.5 : f1;
      stF2 = stF2 > 0 ? stF2 + (f2 - stF2) * 0.5 : f2;
      let sum = 0.0;
      const d: Record<Vowel, number> = { a: 0, i: 0, u: 0, e: 0, o: 0 };
      for (const v of VOWELS) {
        const aa = Math.log(stF1 / centers[v][0]);
        const bb = Math.log(stF2 / centers[v][1]);
        const val = Math.exp(-(aa * aa + bb * bb) / twoSigmaSq) + 1e-6;
        d[v] = val;
        sum += val;
      }
      for (const v of VOWELS) {
        stW[v] += (d[v] / sum - stW[v]) * kWeight;
      }
    }

    outW.push([round3(stW.a), round3(stW.i), round3(stW.u), round3(stW.e), round3(stW.o)]);
    outVol.push(round3(stVol));
    rawLevel.push(level);
  }

  // Bilabial consonant (m/b/p) valley detection on raw level
  const close = new Array<number>(nFrames).fill(0);
  const halfWin = Math.max(2, Math.floor(0.15 * rate));
  const cand = new Array<boolean>(nFrames).fill(false);

  for (let i = 0; i < nFrames; i++) {
    const lo = Math.max(0, i - halfWin);
    const hi = Math.min(nFrames, i + halfWin + 1);
    let peak = 0;
    for (let k = lo; k < hi; k++) if (rawLevel[k] > peak) peak = rawLevel[k];
    cand[i] = peak > 0.3 && rawLevel[i] < 0.4 * peak;
  }

  const maxRun = Math.max(2, Math.floor(0.10 * rate));
  let idx = 0;
  while (idx < nFrames) {
    if (!cand[idx]) {
      idx++;
      continue;
    }
    let j = idx;
    while (j < nFrames && cand[j]) j++;
    const run = j - idx;
    if (run >= 2 && run <= maxRun) {
      const lo = Math.max(0, idx - halfWin);
      const hi = Math.min(nFrames, j + halfWin);
      let peak = 0;
      for (let k = lo; k < hi; k++) if (rawLevel[k] > peak) peak = rawLevel[k];
      let before = 0;
      for (let k = Math.max(0, idx - 10); k < idx; k++) if (rawLevel[k] > before) before = rawLevel[k];
      let after = 0;
      for (let k = j; k < Math.min(nFrames, j + 10); k++) if (rawLevel[k] > after) after = rawLevel[k];
      if (before > 0.5 * peak && after > 0.5 * peak) {
        for (let k = idx; k < j; k++) close[k] = 1;
      }
    }
    idx = j;
  }

  return {
    version: 1,
    rate,
    vowels: 'aiueo',
    w: outW,
    vol: outVol,
    close,
  };
}
