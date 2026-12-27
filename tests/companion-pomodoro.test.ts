import { describe, expect, it } from 'vitest';
import {
  buildGenerateChatterBankPrompt,
  buildLiveIdleChatterPrompt,
  computeNextIdleDelayMs,
  FLANDRE_IDLE_LINES,
  getBuiltInIdleLines,
  getCurrentTimeSlot,
  normalizeChatterBank,
  pickNextChatterLine,
  pickPomodoroLine,
} from '../src/editor/companion-chatter';
import {
  clampPomodoroSettings,
  DEFAULT_POMODORO_SETTINGS,
  formatCountdown,
  nextBreakPhase,
  normalizeDailyStats,
  phaseDurationSeconds,
  playPomodoroChime,
  pomodoroAmbient,
} from '../src/editor/pomodoro';

describe('companion-chatter', () => {
  it('maps hours to expected time slots', () => {
    expect(getCurrentTimeSlot(new Date(2026, 0, 1, 8, 0))).toBe('morning');
    expect(getCurrentTimeSlot(new Date(2026, 0, 1, 14, 30))).toBe('afternoon');
    expect(getCurrentTimeSlot(new Date(2026, 0, 1, 20, 0))).toBe('evening');
    expect(getCurrentTimeSlot(new Date(2026, 0, 1, 2, 0))).toBe('night');
  });

  it('computes jittered idle delay within ±25% bounds and >= 30s', () => {
    expect(computeNextIdleDelayMs(4, () => 0)).toBe(180_000);
    expect(computeNextIdleDelayMs(4, () => 1)).toBe(300_000);
    expect(computeNextIdleDelayMs(0.2, () => 0)).toBe(45_000); // clamped to 1 min -> 0.75 * 60s
  });

  it('sanitizes invalid expressions/motions and deduplicates chatter banks', () => {
    const bank = normalizeChatterBank([
      { text: '（笑着挥手）早安！', expression: 'invalid_expr', motion: 'invalid_motion', timeSlot: 'morning' },
      { text: '（笑着挥手）早安！', expression: 'smile', motion: 'nod', timeSlot: 'morning' },
      { text: '', expression: 'smile', motion: 'nod' },
      { text: '（歪头看着你）在忙吗？', expression: 'shy', motion: 'tilt', timeSlot: 'unknown' },
    ]);
    expect(bank).toHaveLength(2);
    expect(bank[0]).toEqual({
      text: '（笑着挥手）早安！',
      expression: 'smile',
      motion: 'tilt',
      timeSlot: 'morning',
    });
    expect(bank[1].timeSlot).toBe('any');
    expect(bank[1].expression).toBe('shy');
  });

  it('avoids recently spoken lines and filters by time slot', () => {
    const morningLines = FLANDRE_IDLE_LINES.filter(l => l.timeSlot === 'morning' || l.timeSlot === 'any');
    const recent = [morningLines[0].text, morningLines[1].text];
    const picked = pickNextChatterLine(FLANDRE_IDLE_LINES, 'morning', recent, () => 0);
    expect(picked).not.toBeNull();
    expect(recent).not.toContain(picked!.text);
  });

  it('provides persona-specific Flandre lines and localized generic fallbacks', () => {
    expect(getBuiltInIdleLines('flandre', 'zh')).toBe(FLANDRE_IDLE_LINES);
    expect(getBuiltInIdleLines('custom-char', 'en').length).toBeGreaterThan(0);
    expect(pickPomodoroLine('flandre', 'focus-complete', 'zh', []).text).toContain('哥哥');
    expect(pickPomodoroLine('custom-char', 'focus-start', 'ja', []).text.length).toBeGreaterThan(5);
  });

  it('embeds existing persona text into AI generation prompts', () => {
    const bankPrompt = buildGenerateChatterBankPrompt('咲夜', '完美潇洒的女仆长，泡红茶、控时停');
    expect(bankPrompt).toContain('咲夜');
    expect(bankPrompt).toContain('完美潇洒的女仆长');
    const livePrompt = buildLiveIdleChatterPrompt('咲夜', '完美潇洒的女仆长', {
      recentLines: ['（擦拭银器）茶快凉了。'],
    });
    expect(livePrompt).toContain('茶快凉了');
  });
});

describe('pomodoro', () => {
  it('clamps settings and computes phase durations', () => {
    const s = clampPomodoroSettings({ focusMinutes: 999, shortBreakMinutes: 0, longBreakEvery: 1 });
    expect(s.focusMinutes).toBe(180);
    expect(s.shortBreakMinutes).toBe(1);
    expect(s.longBreakEvery).toBe(2);
    expect(phaseDurationSeconds('focus', DEFAULT_POMODORO_SETTINGS)).toBe(1500);
    expect(phaseDurationSeconds('short-break', DEFAULT_POMODORO_SETTINGS)).toBe(300);
  });

  it('switches to long break every N completed pomodoros', () => {
    expect(nextBreakPhase(1, DEFAULT_POMODORO_SETTINGS)).toBe('short-break');
    expect(nextBreakPhase(4, DEFAULT_POMODORO_SETTINGS)).toBe('long-break');
  });

  it('resets daily stats on a new calendar date', () => {
    const now = new Date(2026, 5, 10, 12, 0);
    expect(normalizeDailyStats({ date: '2026-06-10', completedCount: 3, totalFocusMinutes: 75 }, now)).toEqual({
      date: '2026-06-10',
      completedCount: 3,
      totalFocusMinutes: 75,
    });
    expect(normalizeDailyStats({ date: '2026-06-09', completedCount: 3, totalFocusMinutes: 75 }, now)).toEqual({
      date: '2026-06-10',
      completedCount: 0,
      totalFocusMinutes: 0,
    });
  });

  it('formats countdown mm:ss cleanly', () => {
    expect(formatCountdown(1500)).toBe('25:00');
    expect(formatCountdown(65)).toBe('01:05');
    expect(formatCountdown(0)).toBe('00:00');
  });

  it('validates and clamps audio, ambient, and immersive settings safely', () => {
    const fallback = clampPomodoroSettings({
      chimePreset: 'unknown' as never,
      ambientKind: 'invalid' as never,
      chimeVolume: 2.5,
      ambientVolume: -0.5,
    });
    expect(fallback.chimePreset).toBe('music-box');
    expect(fallback.ambientKind).toBe('off');
    expect(fallback.chimeVolume).toBe(1);
    expect(fallback.ambientVolume).toBe(0);
    expect(fallback.immersiveMode).toBe(true);
    expect(fallback.voiceEnabled).toBe(true);

    const custom = clampPomodoroSettings({
      chimePreset: 'singing-bowl',
      ambientKind: 'rain',
      chimeVolume: 0.6,
      ambientVolume: 0.35,
      immersiveMode: false,
      voiceEnabled: false,
    });
    expect(custom.chimePreset).toBe('singing-bowl');
    expect(custom.ambientKind).toBe('rain');
    expect(custom.chimeVolume).toBe(0.6);
    expect(custom.ambientVolume).toBe(0.35);
    expect(custom.immersiveMode).toBe(false);
    expect(custom.voiceEnabled).toBe(false);
  });

  it('no-ops Web Audio chime and ambient engine safely in headless Node', () => {
    expect(() => playPomodoroChime('start', 0.5, 'music-box')).not.toThrow();
    expect(() => playPomodoroChime('focus-done', 0.5, 'marimba')).not.toThrow();
    expect(() => playPomodoroChime('pause', 0.5, 'singing-bowl')).not.toThrow();
    expect(() => pomodoroAmbient.setState({ active: true, kind: 'rain', volume: 0.4, ducked: false })).not.toThrow();
    expect(() => pomodoroAmbient.stop()).not.toThrow();
  });
});
