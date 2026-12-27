// Pure Pomodoro timer domain model, presets, daily stats, and instrument-grade Web Audio engine
// (multi-preset chimes + synthesized focus ambient soundscapes with auto-ducking).
// Zero Node.js dependencies; works identically on Desktop (Web/Electron) and Android.

export type PomodoroPhase = 'idle' | 'focus' | 'short-break' | 'long-break';
export type PomodoroChimePreset = 'music-box' | 'marimba' | 'singing-bowl' | 'minimal';
export type PomodoroAmbientKind = 'off' | 'rain' | 'fireplace' | 'tick';
export type PomodoroChimeEvent = 'start' | 'focus-done' | 'break-done' | 'pause' | 'resume' | 'abandon';

export interface PomodoroSettings {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  longBreakEvery: number;
  autoCycle: boolean;
  chimeEnabled: boolean;
  chimePreset: PomodoroChimePreset;
  chimeVolume: number;
  ambientKind: PomodoroAmbientKind;
  ambientVolume: number;
  immersiveMode: boolean;
  voiceEnabled: boolean;
}

export interface PomodoroDailyStats {
  /** YYYY-MM-DD in local time. */
  date: string;
  completedCount: number;
  totalFocusMinutes: number;
}

export interface PomodoroPreset {
  id: string;
  label: string;
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
}

export const POMODORO_PRESETS: PomodoroPreset[] = [
  { id: 'classic', label: '25 / 5', focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15 },
  { id: 'deep', label: '50 / 10', focusMinutes: 50, shortBreakMinutes: 10, longBreakMinutes: 20 },
  { id: 'sprint', label: '15 / 3', focusMinutes: 15, shortBreakMinutes: 3, longBreakMinutes: 10 },
  { id: 'study', label: '45 / 15', focusMinutes: 45, shortBreakMinutes: 15, longBreakMinutes: 25 },
];

export const VALID_CHIME_PRESETS: readonly PomodoroChimePreset[] = [
  'music-box',
  'marimba',
  'singing-bowl',
  'minimal',
] as const;

export const VALID_AMBIENT_KINDS: readonly PomodoroAmbientKind[] = [
  'off',
  'rain',
  'fireplace',
  'tick',
] as const;

export const DEFAULT_POMODORO_SETTINGS: PomodoroSettings = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  longBreakEvery: 4,
  autoCycle: false,
  chimeEnabled: true,
  chimePreset: 'music-box',
  chimeVolume: 0.75,
  ambientKind: 'off',
  ambientVolume: 0.45,
  immersiveMode: true,
  voiceEnabled: true,
};

export function localDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeDailyStats(raw: Partial<PomodoroDailyStats> | null | undefined, now = new Date()): PomodoroDailyStats {
  const today = localDateKey(now);
  if (!raw || raw.date !== today) {
    return { date: today, completedCount: 0, totalFocusMinutes: 0 };
  }
  return {
    date: today,
    completedCount: Math.max(0, Math.floor(Number(raw.completedCount) || 0)),
    totalFocusMinutes: Math.max(0, Math.floor(Number(raw.totalFocusMinutes) || 0)),
  };
}

export function clampPomodoroSettings(raw: Partial<PomodoroSettings> | null | undefined): PomodoroSettings {
  const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const clampFloat = (v: unknown, min: number, max: number, fallback: number): number => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const chimePreset: PomodoroChimePreset = VALID_CHIME_PRESETS.includes(raw?.chimePreset as PomodoroChimePreset)
    ? (raw!.chimePreset as PomodoroChimePreset)
    : DEFAULT_POMODORO_SETTINGS.chimePreset;
  const ambientKind: PomodoroAmbientKind = VALID_AMBIENT_KINDS.includes(raw?.ambientKind as PomodoroAmbientKind)
    ? (raw!.ambientKind as PomodoroAmbientKind)
    : DEFAULT_POMODORO_SETTINGS.ambientKind;

  return {
    focusMinutes: clampInt(raw?.focusMinutes, 1, 180, DEFAULT_POMODORO_SETTINGS.focusMinutes),
    shortBreakMinutes: clampInt(raw?.shortBreakMinutes, 1, 60, DEFAULT_POMODORO_SETTINGS.shortBreakMinutes),
    longBreakMinutes: clampInt(raw?.longBreakMinutes, 1, 90, DEFAULT_POMODORO_SETTINGS.longBreakMinutes),
    longBreakEvery: clampInt(raw?.longBreakEvery, 2, 10, DEFAULT_POMODORO_SETTINGS.longBreakEvery),
    autoCycle: typeof raw?.autoCycle === 'boolean' ? raw.autoCycle : DEFAULT_POMODORO_SETTINGS.autoCycle,
    chimeEnabled: typeof raw?.chimeEnabled === 'boolean' ? raw.chimeEnabled : DEFAULT_POMODORO_SETTINGS.chimeEnabled,
    chimePreset,
    chimeVolume: clampFloat(raw?.chimeVolume, 0, 1, DEFAULT_POMODORO_SETTINGS.chimeVolume),
    ambientKind,
    ambientVolume: clampFloat(raw?.ambientVolume, 0, 1, DEFAULT_POMODORO_SETTINGS.ambientVolume),
    immersiveMode: typeof raw?.immersiveMode === 'boolean' ? raw.immersiveMode : DEFAULT_POMODORO_SETTINGS.immersiveMode,
    voiceEnabled: typeof raw?.voiceEnabled === 'boolean' ? raw.voiceEnabled : DEFAULT_POMODORO_SETTINGS.voiceEnabled,
  };
}

export function phaseDurationSeconds(phase: PomodoroPhase, settings: PomodoroSettings): number {
  switch (phase) {
    case 'focus':
      return settings.focusMinutes * 60;
    case 'short-break':
      return settings.shortBreakMinutes * 60;
    case 'long-break':
      return settings.longBreakMinutes * 60;
    case 'idle':
    default:
      return settings.focusMinutes * 60;
  }
}

export function nextBreakPhase(completedCountAfterFinish: number, settings: PomodoroSettings): 'short-break' | 'long-break' {
  const every = Math.max(2, settings.longBreakEvery);
  return completedCountAfterFinish > 0 && completedCountAfterFinish % every === 0
    ? 'long-break'
    : 'short-break';
}

export function formatCountdown(remainingSeconds: number): string {
  const clamped = Math.max(0, Math.ceil(remainingSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// ── Shared Web Audio Context ─────────────────────────────────────────────────

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function createSoftReverbBus(ctx: AudioContext, destination: AudioNode, wet = 0.24): { input: GainNode; dispose: () => void } {
  const input = ctx.createGain();
  const dry = ctx.createGain();
  dry.gain.value = 1;
  input.connect(dry);
  dry.connect(destination);

  const delayA = ctx.createDelay(0.5);
  delayA.delayTime.value = 0.145;
  const delayB = ctx.createDelay(0.5);
  delayB.delayTime.value = 0.235;

  const fbA = ctx.createGain();
  fbA.gain.value = 0.28;
  const fbB = ctx.createGain();
  fbB.gain.value = 0.24;

  const damp = ctx.createBiquadFilter();
  damp.type = 'lowpass';
  damp.frequency.value = 3200;

  const wetGain = ctx.createGain();
  wetGain.gain.value = wet;

  input.connect(damp);
  damp.connect(delayA);
  damp.connect(delayB);
  delayA.connect(fbA);
  fbA.connect(delayB);
  delayB.connect(fbB);
  fbB.connect(delayA);
  delayA.connect(wetGain);
  delayB.connect(wetGain);
  wetGain.connect(destination);

  return {
    input,
    dispose: () => {
      try {
        input.disconnect();
        dry.disconnect();
        damp.disconnect();
        delayA.disconnect();
        delayB.disconnect();
        fbA.disconnect();
        fbB.disconnect();
        wetGain.disconnect();
      } catch {
        // Ignore already disconnected nodes
      }
    },
  };
}

interface ChimeNote {
  freq: number;
  offset: number;
  gainScale?: number;
}

const CHIME_MELODIES: Record<PomodoroChimeEvent, ChimeNote[]> = {
  start: [
    { freq: 523.25, offset: 0, gainScale: 0.9 },     // C5
    { freq: 659.25, offset: 0.11, gainScale: 0.95 }, // E5
    { freq: 783.99, offset: 0.22, gainScale: 1.0 },  // G5
  ],
  'focus-done': [
    { freq: 523.25, offset: 0, gainScale: 0.85 },     // C5
    { freq: 659.25, offset: 0.12, gainScale: 0.92 },  // E5
    { freq: 783.99, offset: 0.24, gainScale: 0.98 },  // G5
    { freq: 987.77, offset: 0.36, gainScale: 0.95 },  // B5
    { freq: 1046.5, offset: 0.50, gainScale: 1.05 },  // C6
  ],
  'break-done': [
    { freq: 659.25, offset: 0, gainScale: 0.9 },     // E5
    { freq: 783.99, offset: 0.14, gainScale: 1.0 },  // G5
    { freq: 880.0, offset: 0.28, gainScale: 0.92 },  // A5
    { freq: 783.99, offset: 0.44, gainScale: 0.85 }, // G5
  ],
  pause: [
    { freq: 659.25, offset: 0, gainScale: 0.48 },    // E5
    { freq: 523.25, offset: 0.08, gainScale: 0.42 }, // C5
  ],
  resume: [
    { freq: 523.25, offset: 0, gainScale: 0.42 },    // C5
    { freq: 659.25, offset: 0.08, gainScale: 0.50 }, // E5
  ],
  abandon: [
    { freq: 587.33, offset: 0, gainScale: 0.46 },    // D5
    { freq: 440.0, offset: 0.11, gainScale: 0.40 },  // A4
  ],
};

function schedulePresetNote(
  ctx: AudioContext,
  target: AudioNode,
  preset: PomodoroChimePreset,
  freq: number,
  startAt: number,
  gainLevel: number,
): number {
  if (preset === 'music-box') {
    // Crystal music box: fundamental + bright 2nd harmonic + metallic bell shimmer
    const dur = 1.05;
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, startAt);
    g1.gain.linearRampToValueAtTime(gainLevel, startAt + 0.008);
    g1.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(freq, startAt);
    o1.connect(g1);
    g1.connect(target);
    o1.start(startAt);
    o1.stop(startAt + dur + 0.04);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, startAt);
    g2.gain.linearRampToValueAtTime(gainLevel * 0.26, startAt + 0.005);
    g2.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.45);
    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(freq * 2, startAt);
    o2.connect(g2);
    g2.connect(target);
    o2.start(startAt);
    o2.stop(startAt + 0.48);

    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.0001, startAt);
    g3.gain.linearRampToValueAtTime(gainLevel * 0.11, startAt + 0.003);
    g3.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.22);
    const o3 = ctx.createOscillator();
    o3.type = 'sine';
    o3.frequency.setValueAtTime(freq * 5.4, startAt);
    o3.connect(g3);
    g3.connect(target);
    o3.start(startAt);
    o3.stop(startAt + 0.25);
    return dur;
  }

  if (preset === 'marimba') {
    // Warm wooden marimba: mellow sine + woody 4x overtone with fast decay
    const dur = 0.52;
    const baseFreq = freq * 0.5; // warmer register
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, startAt);
    g1.gain.linearRampToValueAtTime(gainLevel * 1.15, startAt + 0.007);
    g1.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(baseFreq, startAt);
    o1.connect(g1);
    g1.connect(target);
    o1.start(startAt);
    o1.stop(startAt + dur + 0.03);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, startAt);
    g2.gain.linearRampToValueAtTime(gainLevel * 0.24, startAt + 0.004);
    g2.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.09);
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(baseFreq * 4, startAt);
    o2.connect(g2);
    g2.connect(target);
    o2.start(startAt);
    o2.stop(startAt + 0.11);
    return dur;
  }

  if (preset === 'singing-bowl') {
    // Ethereal windchime / singing bowl: detuned beating pair + 2.76x metallic partial
    const dur = 1.65;
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, startAt);
    g1.gain.linearRampToValueAtTime(gainLevel * 0.72, startAt + 0.045);
    g1.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);

    const o1a = ctx.createOscillator();
    const o1b = ctx.createOscillator();
    o1a.type = 'sine';
    o1b.type = 'sine';
    o1a.frequency.setValueAtTime(freq - 1.6, startAt);
    o1b.frequency.setValueAtTime(freq + 1.6, startAt);
    o1a.connect(g1);
    o1b.connect(g1);
    g1.connect(target);
    o1a.start(startAt);
    o1b.start(startAt);
    o1a.stop(startAt + dur + 0.05);
    o1b.stop(startAt + dur + 0.05);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, startAt);
    g2.gain.linearRampToValueAtTime(gainLevel * 0.16, startAt + 0.02);
    g2.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.75);
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq * 2.76, startAt);
    o2.connect(g2);
    g2.connect(target);
    o2.start(startAt);
    o2.stop(startAt + 0.8);
    return dur;
  }

  // 'minimal': crisp filtered triangle tone
  const dur = 0.24;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(2400, startAt);
  const g1 = ctx.createGain();
  g1.gain.setValueAtTime(0.0001, startAt);
  g1.gain.linearRampToValueAtTime(gainLevel * 0.85, startAt + 0.006);
  g1.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
  const o1 = ctx.createOscillator();
  o1.type = 'triangle';
  o1.frequency.setValueAtTime(freq, startAt);
  o1.connect(filter);
  filter.connect(g1);
  g1.connect(target);
  o1.start(startAt);
  o1.stop(startAt + dur + 0.03);
  return dur;
}

/**
 * Plays an instrument-grade synthesized chime using Web Audio API (no external audio assets needed).
 * Gracefully no-ops in headless / unsupported environments.
 */
export function playPomodoroChime(
  kind: PomodoroChimeEvent,
  volume = 0.5,
  preset: PomodoroChimePreset = 'music-box',
): void {
  const ctx = getAudioContext();
  if (!ctx || volume <= 0.001) return;

  try {
    const notes = CHIME_MELODIES[kind] ?? CHIME_MELODIES.start;
    const now = ctx.currentTime + 0.015;
    const baseGain = Math.min(0.55, Math.max(0.02, volume * 0.34));
    const wet = preset === 'minimal' ? 0.08 : preset === 'singing-bowl' ? 0.36 : 0.24;
    const bus = createSoftReverbBus(ctx, ctx.destination, wet);

    let maxEnd = 0;
    notes.forEach(note => {
      const startAt = now + note.offset;
      const dur = schedulePresetNote(
        ctx,
        bus.input,
        preset,
        note.freq,
        startAt,
        baseGain * (note.gainScale ?? 1),
      );
      maxEnd = Math.max(maxEnd, note.offset + dur);
    });

    const cleanupMs = Math.round((maxEnd + 1.2) * 1000);
    window.setTimeout(() => {
      bus.dispose();
    }, cleanupMs);
  } catch {
    // Ignore audio context restrictions
  }
}

// ── Synthesized Ambient Focus Soundscape Engine ──────────────────────────────

export interface AmbientEngineState {
  active: boolean;
  kind: PomodoroAmbientKind;
  volume: number;
  ducked: boolean;
}

class PomodoroAmbientEngine {
  private activeKind: PomodoroAmbientKind = 'off';
  private masterGain: GainNode | null = null;
  private cleanupNodes: Array<() => void> = [];
  private stopTimer: number | null = null;
  private currentTargetGain = 0;

  setState(state: AmbientEngineState): void {
    const shouldPlay = state.active && state.kind !== 'off' && state.volume > 0.001;
    if (!shouldPlay) {
      this.fadeOutAndStop();
      return;
    }

    const ctx = getAudioContext();
    if (!ctx) return;

    if (this.stopTimer !== null) {
      window.clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }

    if (this.activeKind !== state.kind || !this.masterGain) {
      this.teardownImmediate();
      this.startKind(ctx, state.kind);
    }

    const duckFactor = state.ducked ? 0.26 : 1;
    const targetGain = Math.min(0.45, Math.max(0.001, state.volume * 0.34)) * duckFactor;
    if (this.masterGain && Math.abs(targetGain - this.currentTargetGain) > 0.0005) {
      const tau = state.ducked ? 0.16 : 0.35;
      this.masterGain.gain.setTargetAtTime(targetGain, ctx.currentTime, tau);
      this.currentTargetGain = targetGain;
    }
  }

  stop(): void {
    this.fadeOutAndStop();
  }

  private fadeOutAndStop(): void {
    if (!this.masterGain) return;
    const ctx = getAudioContext();
    if (ctx) {
      this.masterGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.22);
    }
    this.currentTargetGain = 0;
    if (this.stopTimer !== null) window.clearTimeout(this.stopTimer);
    this.stopTimer = window.setTimeout(() => {
      this.stopTimer = null;
      this.teardownImmediate();
    }, 900);
  }

  private teardownImmediate(): void {
    for (const fn of this.cleanupNodes) {
      try {
        fn();
      } catch {
        // Ignore teardown errors
      }
    }
    this.cleanupNodes = [];
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore
      }
      this.masterGain = null;
    }
    this.activeKind = 'off';
    this.currentTargetGain = 0;
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number, color: 'pink' | 'brown'): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    if (color === 'brown') {
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 3.2;
      }
    } else {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;
      }
    }
    return buffer;
  }

  private startKind(ctx: AudioContext, kind: PomodoroAmbientKind): void {
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.connect(ctx.destination);
    this.masterGain = master;
    this.activeKind = kind;
    this.currentTargetGain = 0;

    if (kind === 'rain') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 3.2, 'pink');
      src.loop = true;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 320;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600;

      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.12;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 340;
      lfo.connect(lfoGain);
      lfoGain.connect(lp.frequency);

      src.connect(hp);
      hp.connect(lp);
      lp.connect(master);
      src.start();
      lfo.start();

      // Subtle random raindrop sparkles
      const dropTimer = window.setInterval(() => {
        if (!this.masterGain || Math.random() > 0.55) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const freq = 1400 + Math.random() * 1800;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + 0.045);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.04 + Math.random() * 0.04, now + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
        osc.connect(g);
        g.connect(master);
        osc.start(now);
        osc.stop(now + 0.065);
      }, 360);

      this.cleanupNodes.push(
        () => window.clearInterval(dropTimer),
        () => { src.stop(); src.disconnect(); },
        () => { lfo.stop(); lfo.disconnect(); },
        () => { hp.disconnect(); lp.disconnect(); lfoGain.disconnect(); },
      );
      return;
    }

    if (kind === 'fireplace') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 3.5, 'brown');
      src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 280;

      const rumbleGain = ctx.createGain();
      rumbleGain.gain.value = 1.45;

      src.connect(lp);
      lp.connect(rumbleGain);
      rumbleGain.connect(master);
      src.start();

      // Soft cozy wood crackle pops
      const crackleBuf = this.createNoiseBuffer(ctx, 0.05, 'pink');
      const crackleTimer = window.setInterval(() => {
        if (!this.masterGain || Math.random() > 0.45) return;
        const now = ctx.currentTime;
        const pop = ctx.createBufferSource();
        pop.buffer = crackleBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1800 + Math.random() * 2400;
        bp.Q.value = 2.2;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.14 + Math.random() * 0.16, now + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
        pop.connect(bp);
        bp.connect(g);
        g.connect(master);
        pop.start(now);
        pop.stop(now + 0.04);
      }, 420);

      this.cleanupNodes.push(
        () => window.clearInterval(crackleTimer),
        () => { src.stop(); src.disconnect(); },
        () => { lp.disconnect(); rumbleGain.disconnect(); },
      );
      return;
    }

    if (kind === 'tick') {
      let isTock = false;
      const fireTick = () => {
        if (!this.masterGain) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const bp = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'triangle';
        const f = isTock ? 940 : 1220;
        isTock = !isTock;
        osc.frequency.setValueAtTime(f, now);
        osc.frequency.exponentialRampToValueAtTime(f * 0.55, now + 0.022);
        bp.type = 'bandpass';
        bp.frequency.value = f;
        bp.Q.value = 3;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.42, now + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.026);
        osc.connect(bp);
        bp.connect(g);
        g.connect(master);
        osc.start(now);
        osc.stop(now + 0.035);
      };
      fireTick();
      const tickTimer = window.setInterval(fireTick, 1000);
      this.cleanupNodes.push(() => window.clearInterval(tickTimer));
    }
  }
}

export const pomodoroAmbient = new PomodoroAmbientEngine();
