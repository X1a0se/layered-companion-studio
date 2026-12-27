import { useEffect, useRef, useState } from 'react';
import type { UiLanguage } from './i18n';
import {
  formatCountdown,
  POMODORO_PRESETS,
  type PomodoroAmbientKind,
  type PomodoroChimePreset,
  type PomodoroDailyStats,
  type PomodoroPhase,
  type PomodoroSettings,
} from './pomodoro';

export interface PomodoroTriggerProps {
  lang: UiLanguage;
  phase: PomodoroPhase;
  running: boolean;
  remainingSec: number;
  totalSec: number;
  open: boolean;
  variant: 'desktop' | 'mobile';
  ambientActive: boolean;
  onToggleOpen: () => void;
}

export interface PomodoroFocusHudProps {
  lang: UiLanguage;
  phase: PomodoroPhase;
  running: boolean;
  remainingSec: number;
  totalSec: number;
  ambientKind: PomodoroAmbientKind;
  open: boolean;
  onPauseToggle: () => void;
  onSkipPhase: () => void;
  onToggleOpen: () => void;
  onPeekToolbar: () => void;
}

export interface PomodoroPanelProps {
  lang: UiLanguage;
  open: boolean;
  phase: PomodoroPhase;
  running: boolean;
  remainingSec: number;
  totalSec: number;
  settings: PomodoroSettings;
  stats: PomodoroDailyStats;
  immersiveActive: boolean;
  onClose: () => void;
  onStartFocus: () => void;
  onPauseToggle: () => void;
  onSkipPhase: () => void;
  onAbandon: () => void;
  onUpdateSettings: (patch: Partial<PomodoroSettings>) => void;
  onPreviewChime: (preset?: PomodoroChimePreset) => void;
}

interface PomodoroCopy {
  pomodoro: string;
  idle: string;
  focus: string;
  shortBreak: string;
  longBreak: string;
  startFocus: string;
  pause: string;
  resume: string;
  skip: string;
  abandon: string;
  focusMin: string;
  breakMin: string;
  longBreakMin: string;
  autoCycle: string;
  immersiveMode: string;
  voiceAnnounce: string;
  todayStats: (count: number, mins: number) => string;
  focusDndHint: string;
  soundSection: string;
  chimeLabel: string;
  preview: string;
  volume: string;
  ambientLabel: string;
  chimePresets: Record<PomodoroChimePreset, string>;
  ambientKinds: Record<PomodoroAmbientKind, string>;
  peekToolbar: string;
  openSettings: string;
}

const COPY: Record<UiLanguage, PomodoroCopy> = {
  zh: {
    pomodoro: '番茄钟',
    idle: '准备专注',
    focus: '专注中',
    shortBreak: '短休息',
    longBreak: '长休息',
    startFocus: '开始专注',
    pause: '暂停',
    resume: '继续',
    skip: '跳过',
    abandon: '放弃',
    focusMin: '专注(分)',
    breakMin: '短休(分)',
    longBreakMin: '长休(分)',
    autoCycle: '自动循环',
    immersiveMode: '半沉浸',
    voiceAnnounce: '芙兰播报',
    todayStats: (c, m) => `今日 ${c} 个番茄 · ${m} 分钟`,
    focusDndHint: '专注中已自动静音闲置碎碎念',
    soundSection: '音效与专注环境音',
    chimeLabel: '提示音',
    preview: '试听',
    volume: '音量',
    ambientLabel: '环境音',
    chimePresets: {
      'music-box': '八音盒',
      marimba: '马林巴',
      'singing-bowl': '风铃颂钵',
      minimal: '极简滴答',
    },
    ambientKinds: {
      off: '关闭',
      rain: '细雨',
      fireplace: '壁炉',
      tick: '滴答',
    },
    peekToolbar: '展开工具栏',
    openSettings: '设置',
  },
  en: {
    pomodoro: 'Pomodoro',
    idle: 'Ready',
    focus: 'Focus',
    shortBreak: 'Short Break',
    longBreak: 'Long Break',
    startFocus: 'Start Focus',
    pause: 'Pause',
    resume: 'Resume',
    skip: 'Skip',
    abandon: 'Give Up',
    focusMin: 'Focus (m)',
    breakMin: 'Break (m)',
    longBreakMin: 'Long (m)',
    autoCycle: 'Auto-cycle',
    immersiveMode: 'Immersive',
    voiceAnnounce: 'Voice',
    todayStats: (c, m) => `Today: ${c} · ${m} min`,
    focusDndHint: 'Idle chatter paused while focusing',
    soundSection: 'Chimes & Focus Soundscape',
    chimeLabel: 'Chime',
    preview: 'Test',
    volume: 'Vol',
    ambientLabel: 'Ambient',
    chimePresets: {
      'music-box': 'Music Box',
      marimba: 'Marimba',
      'singing-bowl': 'Windchime',
      minimal: 'Minimal',
    },
    ambientKinds: {
      off: 'Off',
      rain: 'Rain',
      fireplace: 'Fireplace',
      tick: 'Tick',
    },
    peekToolbar: 'Show UI',
    openSettings: 'Settings',
  },
  ja: {
    pomodoro: 'ポモドーロ',
    idle: '準備OK',
    focus: '集中中',
    shortBreak: '小休憩',
    longBreak: '長休憩',
    startFocus: '集中スタート',
    pause: '一時停止',
    resume: '再開',
    skip: 'スキップ',
    abandon: '中断',
    focusMin: '集中(分)',
    breakMin: '休憩(分)',
    longBreakMin: '長休(分)',
    autoCycle: '自動ループ',
    immersiveMode: '没入表示',
    voiceAnnounce: '音声案内',
    todayStats: (c, m) => `今日 ${c} 回 · ${m} 分`,
    focusDndHint: '集中中はひとりごとを停止中',
    soundSection: 'チャイムと環境音',
    chimeLabel: 'チャイム',
    preview: '試聴',
    volume: '音量',
    ambientLabel: '環境音',
    chimePresets: {
      'music-box': 'オルゴール',
      marimba: 'マリンバ',
      'singing-bowl': '風鈴',
      minimal: 'ミニマル',
    },
    ambientKinds: {
      off: 'オフ',
      rain: '雨音',
      fireplace: '暖炉',
      tick: '秒針',
    },
    peekToolbar: 'ツール表示',
    openSettings: '設定',
  },
};

function ProgressRing({ progress, size = 16, radius = 6.5 }: { progress: number; size?: number; radius?: number }) {
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);
  const half = size / 2;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} className="pomo-ring" aria-hidden="true">
      <circle cx={half} cy={half} r={radius} className="pomo-ring-bg" />
      <circle
        cx={half}
        cy={half}
        r={radius}
        className="pomo-ring-fg"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
      />
    </svg>
  );
}

/** Compact trigger button integrated into Desktop .stage-toolbar or Mobile .mobile-top-actions. */
export function PomodoroTriggerPill(props: PomodoroTriggerProps) {
  const { lang, phase, running, remainingSec, totalSec, open, variant, ambientActive, onToggleOpen } = props;
  const c = COPY[lang] ?? COPY.zh;
  const isActive = phase !== 'idle';
  const progress = totalSec > 0 ? Math.min(1, Math.max(0, 1 - remainingSec / totalSec)) : 0;

  if (variant === 'mobile') {
    return (
      <button
        type="button"
        className={`pomo-mobile-pill phase-${phase}${running ? ' running' : ''}${open ? ' open' : ''}`}
        aria-expanded={open}
        aria-label={c.pomodoro}
        title={c.pomodoro}
        onClick={onToggleOpen}
      >
        <span className="pomo-pill-icon" aria-hidden="true">
          {isActive ? <ProgressRing progress={progress} size={15} radius={6} /> : '🍅'}
        </span>
        {isActive && <span className="pomo-pill-text">{formatCountdown(remainingSec)}</span>}
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`toolbar-btn pomo-toolbar-pill phase-${phase}${running ? ' running' : ''}${open ? ' open' : ''}`}
      aria-expanded={open}
      title={c.pomodoro}
      onClick={onToggleOpen}
    >
      <span className="pomo-pill-icon" aria-hidden="true">
        {isActive ? <ProgressRing progress={progress} size={15} radius={6} /> : '🍅'}
      </span>
      <span className="pomo-pill-text">
        {isActive ? formatCountdown(remainingSec) : c.pomodoro}
      </span>
      {ambientActive && <span className="pomo-ambient-dot" aria-hidden="true" />}
    </button>
  );
}

/** Sleek top-center frosted glass HUD shown during Light Semi-Immersive Focus Mode. */
export function PomodoroFocusHud(props: PomodoroFocusHudProps) {
  const {
    lang,
    phase,
    running,
    remainingSec,
    totalSec,
    ambientKind,
    open,
    onPauseToggle,
    onSkipPhase,
    onToggleOpen,
    onPeekToolbar,
  } = props;
  const c = COPY[lang] ?? COPY.zh;
  const progress = totalSec > 0 ? Math.min(1, Math.max(0, 1 - remainingSec / totalSec)) : 0;
  const phaseLabel =
    phase === 'focus' ? c.focus
    : phase === 'short-break' ? c.shortBreak
    : phase === 'long-break' ? c.longBreak
    : c.idle;

  return (
    <div
      className={`pomo-focus-hud phase-${phase}${running ? ' running' : ''}`}
      onPointerDown={e => e.stopPropagation()}
      onWheel={e => e.stopPropagation()}
    >
      <button
        type="button"
        className="pomo-hud-main"
        aria-expanded={open}
        title={c.openSettings}
        onClick={onToggleOpen}
      >
        <span className="pomo-hud-ring">
          <ProgressRing progress={progress} size={18} radius={7} />
        </span>
        <span className="pomo-hud-label">{phaseLabel}</span>
        <span className="pomo-hud-time">{formatCountdown(remainingSec)}</span>
        {ambientKind !== 'off' && (
          <span className="pomo-hud-ambient" title={c.ambientKinds[ambientKind]}>
            {ambientKind === 'rain' ? '🌧' : ambientKind === 'fireplace' ? '🔥' : '🕰'}
          </span>
        )}
      </button>

      <div className="pomo-hud-actions">
        <button
          type="button"
          className="pomo-hud-btn"
          title={running ? c.pause : c.resume}
          aria-label={running ? c.pause : c.resume}
          onClick={onPauseToggle}
        >
          {running ? '⏸' : '▶'}
        </button>
        <button
          type="button"
          className="pomo-hud-btn"
          title={c.skip}
          aria-label={c.skip}
          onClick={onSkipPhase}
        >
          ⏭
        </button>
        <button
          type="button"
          className={`pomo-hud-btn${open ? ' active' : ''}`}
          title={c.openSettings}
          aria-label={c.openSettings}
          onClick={onToggleOpen}
        >
          ⚙
        </button>
        <button
          type="button"
          className="pomo-hud-btn subtle"
          title={c.peekToolbar}
          aria-label={c.peekToolbar}
          onClick={onPeekToolbar}
        >
          ⤢
        </button>
      </div>

      <div className="pomo-hud-progress-track" aria-hidden="true">
        <div className="pomo-hud-progress-fill" style={{ width: `${(progress * 100).toFixed(1)}%` }} />
      </div>
    </div>
  );
}

/** Pomodoro control panel: Desktop floating popover / Mobile Bottom Sheet. */
export function PomodoroPanel(props: PomodoroPanelProps) {
  const {
    lang,
    open,
    phase,
    running,
    remainingSec,
    totalSec,
    settings,
    stats,
    immersiveActive,
    onClose,
    onStartFocus,
    onPauseToggle,
    onSkipPhase,
    onAbandon,
    onUpdateSettings,
    onPreviewChime,
  } = props;

  const [showCustom, setShowCustom] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const c = COPY[lang] ?? COPY.zh;

  // Click-outside dismissal on desktop (ignores clicks on trigger pills/HUD)
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (target.closest('.pomo-toolbar-pill, .pomo-mobile-pill, .pomo-focus-hud')) return;
      onClose();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const progress = totalSec > 0 ? Math.min(1, Math.max(0, 1 - remainingSec / totalSec)) : 0;
  const phaseLabel =
    phase === 'focus' ? c.focus
    : phase === 'short-break' ? c.shortBreak
    : phase === 'long-break' ? c.longBreak
    : c.idle;
  const isActive = phase !== 'idle';

  const chimePresetKeys: PomodoroChimePreset[] = ['music-box', 'marimba', 'singing-bowl', 'minimal'];
  const ambientKindKeys: PomodoroAmbientKind[] = ['off', 'rain', 'fireplace', 'tick'];

  return (
    <div
      className={`pomo-panel-layer${immersiveActive ? ' is-centered' : ''}`}
      onPointerDown={e => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      onWheel={e => e.stopPropagation()}
    >
      <div
        ref={panelRef}
        className="pomo-popover"
        role="dialog"
        aria-label={c.pomodoro}
      >
        <div className="pomo-sheet-handle" aria-hidden="true" />

        <div className="pomo-head">
          <span className={`pomo-phase-badge phase-${phase}`}>{phaseLabel}</span>
          <span className="pomo-stats-mini">{c.todayStats(stats.completedCount, stats.totalFocusMinutes)}</span>
          <button type="button" className="pomo-close" aria-label="Close" onClick={onClose}>✕</button>
        </div>

        <div className="pomo-clock-box">
          <div className="pomo-clock">{formatCountdown(remainingSec)}</div>
          <div className="pomo-progress-bar">
            <div className={`pomo-progress-fill phase-${phase}`} style={{ width: `${(progress * 100).toFixed(1)}%` }} />
          </div>
          {phase === 'focus' && <div className="pomo-dnd-hint">🤫 {c.focusDndHint}</div>}
        </div>

        <div className="pomo-controls">
          {!isActive ? (
            <button type="button" className="pomo-btn primary" onClick={onStartFocus}>
              ▶ {c.startFocus}
            </button>
          ) : (
            <>
              <button type="button" className="pomo-btn primary" onClick={onPauseToggle}>
                {running ? `⏸ ${c.pause}` : `▶ ${c.resume}`}
              </button>
              <button type="button" className="pomo-btn" onClick={onSkipPhase}>
                ⏭ {c.skip}
              </button>
              <button type="button" className="pomo-btn danger" onClick={onAbandon}>
                ✕ {c.abandon}
              </button>
            </>
          )}
        </div>

        <div className="pomo-presets">
          {POMODORO_PRESETS.map(p => {
            const active = settings.focusMinutes === p.focusMinutes && settings.shortBreakMinutes === p.shortBreakMinutes;
            return (
              <button
                key={p.id}
                type="button"
                className={`pomo-preset-btn${active ? ' on' : ''}`}
                disabled={isActive}
                onClick={() => onUpdateSettings({
                  focusMinutes: p.focusMinutes,
                  shortBreakMinutes: p.shortBreakMinutes,
                  longBreakMinutes: p.longBreakMinutes,
                })}
              >
                {p.label}
              </button>
            );
          })}
          <button
            type="button"
            className={`pomo-preset-btn${showCustom ? ' on' : ''}`}
            onClick={() => setShowCustom(v => !v)}
          >
            ⚙
          </button>
        </div>

        {showCustom && (
          <div className="pomo-custom-grid">
            <label>
              <span>{c.focusMin}</span>
              <input
                type="number"
                min={1}
                max={180}
                disabled={isActive}
                value={settings.focusMinutes}
                onChange={e => onUpdateSettings({ focusMinutes: Math.max(1, Math.min(180, Number(e.target.value) || 25)) })}
              />
            </label>
            <label>
              <span>{c.breakMin}</span>
              <input
                type="number"
                min={1}
                max={60}
                disabled={isActive}
                value={settings.shortBreakMinutes}
                onChange={e => onUpdateSettings({ shortBreakMinutes: Math.max(1, Math.min(60, Number(e.target.value) || 5)) })}
              />
            </label>
            <label>
              <span>{c.longBreakMin}</span>
              <input
                type="number"
                min={1}
                max={90}
                disabled={isActive}
                value={settings.longBreakMinutes}
                onChange={e => onUpdateSettings({ longBreakMinutes: Math.max(1, Math.min(90, Number(e.target.value) || 15)) })}
              />
            </label>
          </div>
        )}

        <div className="pomo-toggles">
          <label className="pomo-check">
            <input
              type="checkbox"
              checked={settings.autoCycle}
              onChange={e => onUpdateSettings({ autoCycle: e.target.checked })}
            />
            <span>{c.autoCycle}</span>
          </label>
          <label className="pomo-check">
            <input
              type="checkbox"
              checked={settings.immersiveMode}
              onChange={e => onUpdateSettings({ immersiveMode: e.target.checked })}
            />
            <span>{c.immersiveMode}</span>
          </label>
          <label className="pomo-check">
            <input
              type="checkbox"
              checked={settings.voiceEnabled}
              onChange={e => onUpdateSettings({ voiceEnabled: e.target.checked })}
            />
            <span>{c.voiceAnnounce}</span>
          </label>
        </div>

        <div className="pomo-divider" />

        <div className="pomo-audio-section">
          <div className="pomo-audio-head">
            <label className="pomo-check">
              <input
                type="checkbox"
                checked={settings.chimeEnabled}
                onChange={e => onUpdateSettings({ chimeEnabled: e.target.checked })}
              />
              <span className="pomo-audio-title">🔔 {c.chimeLabel}</span>
            </label>
            <button
              type="button"
              className="pomo-mini-btn accent"
              onClick={() => onPreviewChime()}
            >
              🔊 {c.preview}
            </button>
          </div>

          <div className="pomo-chip-row">
            {chimePresetKeys.map(preset => (
              <button
                key={preset}
                type="button"
                className={`pomo-mini-btn${settings.chimePreset === preset ? ' on' : ''}`}
                disabled={!settings.chimeEnabled}
                onClick={() => {
                  onUpdateSettings({ chimePreset: preset });
                  onPreviewChime(preset);
                }}
              >
                {c.chimePresets[preset]}
              </button>
            ))}
          </div>

          {settings.chimeEnabled && (
            <label className="pomo-slider-row">
              <span>{c.volume}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(settings.chimeVolume * 100)}
                onChange={e => onUpdateSettings({ chimeVolume: Number(e.target.value) / 100 })}
              />
              <span className="pomo-slider-val">{Math.round(settings.chimeVolume * 100)}%</span>
            </label>
          )}

          <div className="pomo-audio-subhead">
            <span className="pomo-audio-title">🎧 {c.ambientLabel}</span>
          </div>

          <div className="pomo-chip-row">
            {ambientKindKeys.map(kind => (
              <button
                key={kind}
                type="button"
                className={`pomo-mini-btn${settings.ambientKind === kind ? ' on' : ''}`}
                onClick={() => onUpdateSettings({ ambientKind: kind })}
              >
                {c.ambientKinds[kind]}
              </button>
            ))}
          </div>

          {settings.ambientKind !== 'off' && (
            <label className="pomo-slider-row">
              <span>{c.volume}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(settings.ambientVolume * 100)}
                onChange={e => onUpdateSettings({ ambientVolume: Number(e.target.value) / 100 })}
              />
              <span className="pomo-slider-val">{Math.round(settings.ambientVolume * 100)}%</span>
            </label>
          )}
        </div>
      </div>
    </div>
  );
}
