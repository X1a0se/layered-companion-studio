// Stage-5 preview: renders the layered model with the auto rig, idle motion, pointer follow &
// preset motions (E5), mesh wireframe overlay & parts layer inspector (E6), and sliders for every
// parameter. Comparison overlays (base.png / difference) check the layer reconstruction.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildAutoRig, DEFAULT_AUTORIG, mergeAutoRigOptions } from '../engine/autorig';
import { RigEvaluator } from '../engine/deform';
import { computeHeadpatZone, hitTestHeadpatZone, type HeadpatSpecLike } from '../engine/headpat';
import { loadModel, type LoadedModel, type RigSource } from '../engine/load';
import {
  ALL_MOTIONS, EXPRESSIONS, IDLE_MOTIONS, MOTIONS, MotionDriver, softLimit, softLimitInput, type MotionToggles,
} from '../engine/motion';
import { LipTrack, parseVowelTimeline, type VowelTimeline } from '../engine/lipsync';
import { NO_HOP, offeredMotions } from '../engine/motions';
import { parseCues } from '../engine/talk';
import { PARAMS, defaultParams, type Params } from '../engine/params';
import { TENSHI_CHAINS, type PhysicsSettings } from '../engine/physics';
import { LayeredRenderer } from '../engine/renderer';
import { createPortableRig, parseRig, serializeRig, summarizeRig } from '../engine/rig-io';
import type { AutoRigOptions, LayeredRig } from '../engine/rig-types';
import { TalkClient, type TalkState } from '../live/talk-client';
import { deletePicture, storePicture, storedPictures } from './bg-store';
import { clearMeshOverlay, deformerChainOf, drawMeshOverlay } from './mesh-overlay';
import { ModelImportModal } from './ModelImportModal';
import { PersonaStudioModal } from './PersonaStudioModal';
import { HarnessSettingsModal } from './HarnessSettingsModal';
import { ChatHistoryModal } from './ChatHistoryModal';
import { OnboardingTour, type TourStep } from './OnboardingTour';
import { PomodoroFocusHud, PomodoroPanel, PomodoroTriggerPill } from './PomodoroCapsule';
import {
  computeNextIdleDelayMs,
  DEFAULT_IDLE_CHATTER_SETTINGS,
  getBuiltInIdleLines,
  getCurrentTimeSlot,
  normalizeChatterBank,
  pickNextChatterLine,
  pickPomodoroLine,
  type ChatterLine,
  type IdleChatterMode,
  type IdleChatterSettings,
  type PomodoroDialogueEvent,
} from './companion-chatter';
import {
  clampPomodoroSettings,
  DEFAULT_POMODORO_SETTINGS,
  formatCountdown,
  nextBreakPhase,
  normalizeDailyStats,
  phaseDurationSeconds,
  playPomodoroChime,
  pomodoroAmbient,
  type PomodoroChimeEvent,
  type PomodoroChimePreset,
  type PomodoroDailyStats,
  type PomodoroPhase,
  type PomodoroSettings,
} from './pomodoro';
import { MobileSettingsModal } from '../mobile/MobileSettingsModal';
import { setMobileMuted } from '../mobile/edge-tts-client';
import { getTouchReactions } from '../mobile/default-data';
import { getConnectionConfigSync } from '../mobile/storage';
import { isMobileStandaloneMode, isNativeAndroid, isOverlayMode, LasNative, saveBlobAsFile } from '../mobile/native-plugin';
import {
  HTML_LANG,
  I18N,
  TUNING_SLIDER_LABELS,
  UI_LANGUAGES,
  loadInitialLanguage,
  localizeExpressionLabel,
  localizeMotionLabel,
  localizeParamGroup,
  localizeParamLabel,
  type UiLanguage,
} from './i18n';

type Compare = 'none' | 'base' | 'diff';
type Bg = 'gray' | 'checker' | 'none' | 'green';
interface View { cx: number; cy: number; s: number } // s = canvas px per CSS px

const BG: Record<Bg, [number, number, number, number] | null> = {
  gray: [0x2b / 255, 0x2d / 255, 0x33 / 255, 1],
  checker: null, // transparent, the page shows a checkerboard behind it
  none: null,    // transparent down to the page itself (OBS browser source, window capture with alpha)
  green: [0, 177 / 255, 64 / 255, 1],
};

/** Choices of the background row. 'art' = the painted background part of the model (flandre), shown over the gray. */
type BgChoice = Bg | 'art';
const BG_CHOICES: BgChoice[] = ['art', 'checker', 'none', 'gray', 'green'];
const isBgChoice = (v: unknown): v is BgChoice => BG_CHOICES.includes(v as BgChoice);
/** How an imported background picture fits the stage: CSS object-fit, always centred. */
type BgFit = 'cover' | 'contain' | 'none';
const BG_FIT_CHOICES: BgFit[] = ['cover', 'contain', 'none'];
/** `id`: its number in the browser's store; a preset has none, nor a picture that could not be stored. */
type BgImage = { url: string; name: string; id?: number; presetKey?: 'flandre-room' };
/** Background pictures that come with the app (public/backgrounds/), for every model. */
const BG_PRESETS: BgImage[] = [];
/** The picture shown last, for every model: a preset by its address, an imported one by its number, and how it fits. */
const BG_SHOWN = 'las.bgImage';
const ONBOARDING_SEEN_KEY = 'las.onboardingSeen';
function lastBgImage(): { key: string | number; fit: BgFit } | null {
  if (isOverlayMode()) return null;
  if (isBgChoice(new URLSearchParams(location.search).get('bg'))) return null; // the address wins, as for the other backgrounds
  try {
    const raw = localStorage.getItem(BG_SHOWN);
    if (raw === null && isMobileStandaloneMode() && BG_PRESETS.length > 0) {
      return { key: BG_PRESETS[0].url, fit: 'cover' };
    }
    const s = JSON.parse(raw ?? 'null') as { key: string | number; fit: BgFit } | null;
    return s && BG_FIT_CHOICES.includes(s.fit) ? s : null;
  } catch { return null; }
}
/** ?bg=none|checker|gray|green|art wins over the choice remembered for this model. */
function initialBg(model: string): BgChoice | null {
  const url = new URLSearchParams(location.search).get('bg');
  if (isBgChoice(url)) return url;
  try { const s = localStorage.getItem(`las.bg.${model}`); return isBgChoice(s) ? s : null; } catch { return null; }
}
/** ?ui=0: the figure alone, no panel (for OBS). */
const SHOW_UI = new URLSearchParams(location.search).get('ui') !== '0';
/** ?menu=1 opens the panel on startup; otherwise default to a clean companion stage until user preference is saved. */
const MENU_PARAM = new URLSearchParams(location.search).get('menu');
const INITIAL_MENU_OPEN = MENU_PARAM === '1';

const SPEECH_LANG: Record<UiLanguage, string> = {
  zh: 'zh-CN',
  en: 'en-US',
  ja: 'ja-JP',
};

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionErrorEventLike {
  error: string;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}
/** ?caption=0: hide the dialogue subtitle box while speaking. */
const SHOW_CAPTION = new URLSearchParams(location.search).get('caption') !== '0';
/** ?chat=0: hide the in-stage chat input bar (default on whenever UI is shown, or forced with ?chat=1). */
const CHAT_PARAM = new URLSearchParams(location.search).get('chat');
const SHOW_CHAT = CHAT_PARAM === '1' || (CHAT_PARAM !== '0' && SHOW_UI);
/** Speech inbox: ?talk=0 = off (captures); ?sound=0 = never the voice, ?sound=1 = always audible, else the server picks one page. */
const TALK = new URLSearchParams(location.search).get('talk') !== '0';
const TALK_SOUND = ({ '0': 'mute', '1': 'force' } as const)[new URLSearchParams(location.search).get('sound') ?? ''] ?? 'auto';
const MAX_EXPORT = 4096; // px, longer side of an exported image

/** Split a dialogue line into parenthetical narration `(…)` / `（…）` and spoken text outside parentheses. */
function parseDialogueSegments(text: string): { kind: 'narration' | 'speech'; text: string }[] {
  const out: { kind: 'narration' | 'speech'; text: string }[] = [];
  for (const part of text.split(/([（(][^）)]*[）)])/g)) {
    if (!part) continue;
    const isNarration = /^[（(][\s\S]*[）)]$/.test(part);
    const cleaned = part.trim();
    if (!cleaned) continue;
    out.push({ kind: isNarration ? 'narration' : 'speech', text: cleaned });
  }
  return out;
}

const TOGGLE_KEYS: (keyof MotionToggles)[] = [
  'breath', 'head', 'blink', 'gaze', 'physics', 'pointer', 'autoIdle',
];

const GROUPS = [...new Set(PARAMS.map(p => p.group))];

type NumericAutoRigKey =
  | 'turnYaw' | 'turnPitch' | 'bodyTurnYaw' | 'bodyTurnPitch'
  | 'featureDepth' | 'bangsDepth' | 'sideDepth' | 'backDepth' | 'neckDepth' | 'bodyBackDepth'
  | 'hairBackSwayPx' | 'hairSideSwayPx' | 'bangsSwayPx' | 'skirtSwayPx' | 'apronSwayPx' | 'chestBouncePx'
  | 'eyeSmileShut';

const TUNING_SLIDERS: { key: NumericAutoRigKey; min: number; max: number; step: number }[] = [
  { key: 'turnYaw', min: 4, max: 28, step: 0.5 },
  { key: 'turnPitch', min: 2, max: 18, step: 0.5 },
  { key: 'bodyTurnYaw', min: 0, max: 16, step: 0.5 },
  { key: 'bodyTurnPitch', min: 0, max: 12, step: 0.5 },
  { key: 'featureDepth', min: -0.2, max: 0.4, step: 0.01 },
  { key: 'bangsDepth', min: -0.2, max: 0.5, step: 0.01 },
  { key: 'sideDepth', min: -0.2, max: 0.8, step: 0.01 },
  { key: 'backDepth', min: -0.5, max: 0.2, step: 0.01 },
  { key: 'neckDepth', min: 0, max: 0.8, step: 0.01 },
  { key: 'bodyBackDepth', min: -0.6, max: 0.2, step: 0.01 },
  { key: 'hairBackSwayPx', min: 0, max: 80, step: 1 },
  { key: 'hairSideSwayPx', min: 0, max: 60, step: 1 },
  { key: 'bangsSwayPx', min: 0, max: 24, step: 0.5 },
  { key: 'skirtSwayPx', min: 0, max: 10, step: 0.5 },
  { key: 'apronSwayPx', min: 0, max: 8, step: 0.5 },
  { key: 'chestBouncePx', min: 0, max: 14, step: 0.5 },
  { key: 'eyeSmileShut', min: 0.3, max: 0.8, step: 0.02 },
];

interface ChatAttachmentItem {
  id: string;
  name: string;
  mime: string;
  size: number;
  path?: string;
  dataUrl?: string;
  previewUrl?: string;
  uploading?: boolean;
}

function formatShortSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

export function PreviewApp({ model }: { model: string }) {
  const canHop = !NO_HOP.includes(model);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const meshCanvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState<LoadedModel | null>(null);
  const [lang, setLang] = useState<UiLanguage>(loadInitialLanguage);
  const t = I18N[lang];
  const tRef = useRef(t);
  tRef.current = t;
  useEffect(() => {
    document.documentElement.lang = HTML_LANG[lang];
    document.title = t.appTitle;
  }, [lang, t.appTitle]);
  const [progress, setProgress] = useState(() => I18N[loadInitialLanguage()].loading);
  const [error, setError] = useState<string | null>(null);
  const [rigStatus, setRigStatus] = useState<string | null>(null);
  const [autoRigOpt, setAutoRigOpt] = useState<AutoRigOptions>(() => mergeAutoRigOptions(DEFAULT_AUTORIG));
  const driver = useMemo(() => new MotionDriver(), []);
  const [toggles, setToggles] = useState<MotionToggles>({ ...driver.toggles });
  const [compare, setCompare] = useState<Compare>('none');
  const [bg, setBg] = useState<Bg>('gray');
  const [browGhost, setBrowGhost] = useState(0);
  const [physIntensity, setPhysIntensity] = useState(1);
  const [physWind, setPhysWind] = useState(0);
  const [paused, setPaused] = useState(false);
  const [expr, setExpr] = useState<string | null>(null);
  const [wet, setWet] = useState({ big: false, small: false });
  const [activeMotion, setActiveMotion] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Params>({});
  const [live, setLive] = useState<Params>(defaultParams());
  const [view, setView] = useState<View>({ cx: 1105, cy: 1660, s: 3.6 });
  const [stageSize, setStageSize] = useState({ w: 800, h: 900 });
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [showMesh, setShowMesh] = useState(false);
  const [selectedPart, setSelectedPart] = useState<string | null>(null);
  const [panning, setPanning] = useState(false);
  const [headpatCursor, setHeadpatCursor] = useState<'none' | 'hover' | 'active'>('none');
  const [menuOpen, setMenuOpen] = useState(INITIAL_MENU_OPEN);
  const [panelTab, setPanelTab] = useState<'companion' | 'debug'>('companion');
  const [voice, setVoice] = useState<{ name: string; timeline: VowelTimeline | null; url: string | null }>({ name: '', timeline: null, url: null });
  const [voiceVowels, setVoiceVowels] = useState(true);
  const [voiceAutoSend, setVoiceAutoSend] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('');
  const [micListening, setMicListening] = useState(false);
  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()) || isNativeAndroid(), []);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileQuickOpen, setMobileQuickOpen] = useState(false);
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false);
  const [touchRipples, setTouchRipples] = useState<Array<{ id: number; x: number; y: number; icon: string }>>([]);
  const [remoteModeActive, setRemoteModeActive] = useState(() => getConnectionConfigSync().mode === 'remote');
  const overlayMode = useMemo(() => isOverlayMode(), []);
  const [isNarrowScreen, setIsNarrowScreen] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 768px)').matches : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => setIsNarrowScreen(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const isMobileLayout = isMobileStandaloneMode() || isNarrowScreen;
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{ dist: number; cx: number; cy: number; v: View } | null>(null);
  const lastTouchReactRef = useRef(0);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const micHoldTimerRef = useRef<number | null>(null);
  const micHoldActiveRef = useRef(false);
  const micBaseTextRef = useRef('');
  const micLatestTranscriptRef = useRef('');
  const micErroredRef = useRef(false);
  const voiceAutoSendRef = useRef(voiceAutoSend);
  voiceAutoSendRef.current = voiceAutoSend;
  const sendChatRef = useRef<(overrideMsg?: string) => Promise<void>>(async () => {});
  const voiceAudio = useRef<HTMLAudioElement>(null);
  const voiceInput = useRef<HTMLInputElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);
  const chatFileInputRef = useRef<HTMLInputElement>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const lastFailedMsgRef = useRef<string | null>(null);
  const lastSentMsgRef = useRef<string | null>(null);
  const [attachments, setAttachments] = useState<ChatAttachmentItem[]>([]);
  const [chatDragOver, setChatDragOver] = useState(false);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const pendingBgChoiceRef = useRef<BgChoice | null>(null);
  const [talk, setTalk] = useState<TalkState | null>(null);
  const [streamingCaption, setStreamingCaption] = useState<{ text: string; speaker?: string; userText?: string; textOnly?: boolean } | null>(null);
  const [lastUserMessage, setLastUserMessage] = useState<string | null>(null);
  const streamingClearTimerRef = useRef<number | null>(null);
  const talkClientRef = useRef<TalkClient | null>(null);
  const talkRef = useRef<TalkState | null>(null);
  talkRef.current = talk;
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const chatBusyRef = useRef(chatBusy);
  chatBusyRef.current = chatBusy;
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatModel, setChatModel] = useState('');
  const [summaryModel, setSummaryModel] = useState('Gemini Carbon (Low)');
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [chatTurns, setChatTurns] = useState(0);
  const [memoryUpdating, setMemoryUpdating] = useState(false);
  const [modelSaveStatus, setModelSaveStatus] = useState('');
  const [harnessKind, setHarnessKind] = useState('antigravity');
  const [busyElapsedSec, setBusyElapsedSec] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  const [personaOpen, setPersonaOpen] = useState(false);
  const [harnessOpen, setHarnessOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [onboardingSeen, setOnboardingSeen] = useState<boolean>(() => {
    try { return localStorage.getItem(ONBOARDING_SEEN_KEY) === '1'; } catch { return false; }
  });
  const tourAutoTriggeredRef = useRef(false);
  const tourPrevMenuOpenRef = useRef<boolean | null>(null);
  const menuOpenRef = useRef(menuOpen);
  menuOpenRef.current = menuOpen;
  const [settingsStatus, setSettingsStatus] = useState('');
  const [idleChatter, setIdleChatter] = useState<IdleChatterSettings>(DEFAULT_IDLE_CHATTER_SETTINGS);
  const idleChatterRef = useRef(idleChatter);
  idleChatterRef.current = idleChatter;
  const [customChatterBank, setCustomChatterBank] = useState<ChatterLine[]>([]);
  const customChatterBankRef = useRef(customChatterBank);
  customChatterBankRef.current = customChatterBank;
  const [chatterBusy, setChatterBusy] = useState(false);
  const chatterBusyRef = useRef(chatterBusy);
  chatterBusyRef.current = chatterBusy;
  const [generatingChatterBank, setGeneratingChatterBank] = useState(false);
  const [chatterStatus, setChatterStatus] = useState('');
  const [chatterPreviewOpen, setChatterPreviewOpen] = useState(false);
  const recentChatterTextsRef = useRef<string[]>([]);
  const stageEventsRef = useRef<Array<{ ts: string; kind: 'chatter' | 'pomodoro' | 'headpat'; text: string }>>([]);
  const lastHeadpatEventAtRef = useRef<number>(0);
  const silentCaptionTimerRef = useRef<number | null>(null);
  const lastActivityAtRef = useRef<number>(Date.now());

  const pushStageEvent = useCallback((kind: 'chatter' | 'pomodoro' | 'headpat', rawText: string) => {
    const text = rawText.replace(/\r?\n/g, ' ').trim().slice(0, 200);
    if (!text) return;
    const nowMs = Date.now();
    if (kind === 'headpat') {
      if (nowMs - lastHeadpatEventAtRef.current < 5000) return;
      lastHeadpatEventAtRef.current = nowMs;
    }
    const validPrev = stageEventsRef.current.filter(e => {
      const t = Date.parse(e.ts);
      return !Number.isNaN(t) && nowMs - t <= 10 * 60_000;
    });
    stageEventsRef.current = [...validPrev, { ts: new Date(nowMs).toISOString(), kind, text }].slice(-3);
  }, []);

  const [pomoSettings, setPomoSettings] = useState<PomodoroSettings>(DEFAULT_POMODORO_SETTINGS);
  const pomoSettingsRef = useRef(pomoSettings);
  pomoSettingsRef.current = pomoSettings;
  const [pomoStats, setPomoStats] = useState<PomodoroDailyStats>(() => normalizeDailyStats(null));
  const pomoStatsRef = useRef(pomoStats);
  pomoStatsRef.current = pomoStats;
  const [pomoPhase, setPomoPhase] = useState<PomodoroPhase>('idle');
  const pomoPhaseRef = useRef(pomoPhase);
  pomoPhaseRef.current = pomoPhase;
  const [pomoRunning, setPomoRunning] = useState(false);
  const [pomoOpen, setPomoOpen] = useState(false);
  const [pomoImmersivePeek, setPomoImmersivePeek] = useState(false);
  const pomoPrevMenuOpenRef = useRef<boolean | null>(null);
  const pomoVoiceTimerRef = useRef<number | null>(null);
  const [pomoRemainingSec, setPomoRemainingSec] = useState<number>(DEFAULT_POMODORO_SETTINGS.focusMinutes * 60);
  const [pomoTotalSec, setPomoTotalSec] = useState<number>(DEFAULT_POMODORO_SETTINGS.focusMinutes * 60);
  const pomoEndAtRef = useRef<number | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const langRef = useRef(lang);
  langRef.current = lang;
  const bgImageDisplayName = (img: BgImage) => (img.presetKey === 'flandre-room' ? t.bgPresetFlandreRoom : img.name);
  const rigSourceLabels: Record<RigSource, string> = {
    file: t.rigSourceFile,
    'stale-fallback': t.rigSourceStale,
    auto: t.rigSourceAuto,
    imported: t.rigSourceImported,
    tuned: t.rigSourceTuned,
  };
  const bgLabels: [BgChoice, string, string][] = [
    ['art', t.bgArt, t.bgArtTitle],
    ['checker', t.bgChecker, t.bgCheckerTitle],
    ['none', t.bgNone, t.bgNoneTitle],
    ['gray', t.bgGray, t.bgGrayTitle],
    ['green', t.bgGreen, t.bgGreenTitle],
  ];
  const bgFits: [BgFit, string, string][] = [
    ['cover', t.bgFitCover, t.bgFitCoverTitle],
    ['contain', t.bgFitContain, t.bgFitContainTitle],
    ['none', t.bgFitNone, t.bgFitNoneTitle],
  ];
  const toggleLabels: Record<keyof MotionToggles, string> = {
    breath: t.toggleBreath,
    head: t.toggleHead,
    blink: t.toggleBlink,
    gaze: t.toggleGaze,
    physics: t.togglePhysics,
    pointer: t.togglePointer,
    autoIdle: t.toggleAutoIdle,
  };
  /** The mouth has the vowel shapes (flandre); other models degrade gracefully to loudness-driven mouth or subtitle-only. */
  const canTalk = useMemo(() => Boolean(loaded?.rig.parts.some(p => p.keyforms.some(b => b.axes.some(a => a.param === 'mouthWide')))), [loaded]);
  useEffect(() => {
    if (!TALK) return;
    const c = new TalkClient(model, driver, {
      sound: TALK_SOUND,
      obs: !SHOW_UI,
      vowels: canTalk,
      volume,
      muted,
      onState: setTalk,
      onBegin: () => {
        voiceAudio.current?.pause();
        if (streamingClearTimerRef.current !== null) {
          window.clearTimeout(streamingClearTimerRef.current);
          streamingClearTimerRef.current = null;
        }
        setStreamingCaption(null);
        if (!chatBusyRef.current) setLastUserMessage(null);
      },
    });
    talkClientRef.current = c;
    const onVis = () => {
      if (!overlayMode) c.setPaused(document.visibilityState === 'hidden');
    };
    document.addEventListener('visibilitychange', onVis);
    let removeAppState: (() => void) | null = null;
    if (isNativeAndroid() && !overlayMode) {
      void import('@capacitor/app')
        .then(({ App }) => {
          void App.addListener('appStateChange', ({ isActive }) => {
            c.setPaused(!isActive);
          }).then(h => {
            removeAppState = () => { void h.remove(); };
          });
        })
        .catch(() => {});
    }
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      removeAppState?.();
      c.stop();
      talkClientRef.current = null;
      setTalk(null);
    };
  }, [canTalk, model, driver]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    talkClientRef.current?.setVolume(volume);
    if (voiceAudio.current) voiceAudio.current.volume = Math.min(1, Math.max(0, volume));
  }, [volume]);

  useEffect(() => {
    talkClientRef.current?.setMuted(muted);
    if (voiceAudio.current) voiceAudio.current.muted = muted;
    setMobileMuted(muted);
    if (muted && isNativeAndroid()) {
      void LasNative.systemTtsStop().catch(() => {});
    }
  }, [muted]);

  const refreshChatStatus = async () => {
    try {
      const r = await fetch(`/__chat/${model}/status`);
      if (!r.ok) return;
      const d = await r.json() as {
        chatModel?: string;
        summaryModel?: string;
        availableModels?: string[];
        turnsInSession?: number;
        memoryUpdating?: boolean;
        harnessKind?: string;
      };
      if (typeof d.chatModel === 'string') setChatModel(d.chatModel);
      if (typeof d.summaryModel === 'string') setSummaryModel(d.summaryModel);
      if (Array.isArray(d.availableModels)) setAvailableModels(d.availableModels);
      if (typeof d.turnsInSession === 'number') setChatTurns(d.turnsInSession);
      if (typeof d.memoryUpdating === 'boolean') setMemoryUpdating(d.memoryUpdating);
      if (typeof d.harnessKind === 'string') setHarnessKind(d.harnessKind);
    } catch {
      // ignore if dev server unavailable
    }
  };

  useEffect(() => {
    if (!SHOW_UI) return;
    void refreshChatStatus();
  }, [model]); // eslint-disable-line react-hooks/exhaustive-deps

  const removeAttachment = useCallback((id: string) => {
    setAttachments(prev => {
      const target = prev.find(a => a.id === id);
      if (target?.previewUrl && target.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter(a => a.id !== id);
    });
  }, []);

  const uploadChatFiles = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    const isLocalMobile = isMobileStandaloneMode() && !remoteModeActive;
    const MAX_BYTES = 20 * 1024 * 1024;

    for (const file of files) {
      if (file.size > MAX_BYTES) {
        setChatError(`文件「${file.name}」超过 20MB 上限`);
        continue;
      }
      const mime = file.type || 'application/octet-stream';
      const isImage = mime.startsWith('image/');
      const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      if (isLocalMobile) {
        const dataUrl = await new Promise<string>((resolveUrl, rejectUrl) => {
          const reader = new FileReader();
          reader.onload = () => resolveUrl(String(reader.result || ''));
          reader.onerror = () => rejectUrl(new Error('读取文件失败'));
          reader.readAsDataURL(file);
        }).catch(err => {
          setChatError((err as Error).message);
          return '';
        });
        if (!dataUrl) continue;
        setAttachments(prev => [
          ...prev,
          {
            id: tempId,
            name: file.name || 'image.png',
            mime,
            size: file.size,
            dataUrl,
            previewUrl: isImage ? dataUrl : undefined,
          },
        ]);
        continue;
      }

      const previewUrl = isImage ? URL.createObjectURL(file) : undefined;
      setAttachments(prev => [
        ...prev,
        { id: tempId, name: file.name || 'upload.bin', mime, size: file.size, previewUrl, uploading: true },
      ]);

      try {
        const qs = new URLSearchParams({
          name: file.name || 'upload.bin',
          mime,
        });
        const r = await fetch(`/__chat/${model}/upload?${qs.toString()}`, {
          method: 'POST',
          headers: {
            'X-LAS-Chat': '1',
            'Content-Type': mime,
          },
          body: file,
        });
        const data = (await r.json().catch(() => ({}))) as {
          id?: string;
          name?: string;
          mime?: string;
          size?: number;
          path?: string;
          dataUrl?: string;
          error?: string;
        };
        if (!r.ok) {
          throw new Error(data.error || `上传失败 (HTTP ${r.status})`);
        }
        setAttachments(prev =>
          prev.map(item =>
            item.id === tempId
              ? {
                  id: data.id || tempId,
                  name: data.name || file.name || 'upload.bin',
                  mime: data.mime || mime,
                  size: typeof data.size === 'number' ? data.size : file.size,
                  path: data.path,
                  dataUrl: data.dataUrl,
                  previewUrl,
                  uploading: false,
                }
              : item,
          ),
        );
      } catch (err) {
        if (previewUrl && previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
        setAttachments(prev => prev.filter(item => item.id !== tempId));
        setChatError((err as Error).message || '文件上传失败');
      }
    }
  }, [model, remoteModeActive]);

  const handleChatPaste = useCallback((e: React.ClipboardEvent<HTMLInputElement>) => {
    const items = e.clipboardData?.items;
    if (!items || items.length === 0) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) {
          const named = f.name ? f : new File([f], `paste-${Date.now()}.png`, { type: f.type || 'image/png' });
          files.push(named);
        }
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void uploadChatFiles(files);
    }
  }, [uploadChatFiles]);

  // Load persisted local studio settings from config/studio-settings.local.json on startup
  useEffect(() => {
    fetch('/__settings')
      .then(r => (r.ok ? r.json() : null))
      .then((d: { settings?: {
        language?: UiLanguage;
        menuOpen?: boolean;
        bgChoice?: string;
        bgFit?: BgFit;
        brightness?: number;
        browGhost?: number;
        physIntensity?: number;
        physWind?: number;
        showMesh?: boolean;
        voiceVowels?: boolean;
        voiceAutoSend?: boolean;
        volume?: number;
        muted?: boolean;
        onboardingSeen?: boolean;
        toggles?: Partial<MotionToggles>;
        idleChatter?: Partial<IdleChatterSettings>;
        pomodoro?: Partial<PomodoroSettings>;
        pomodoroStats?: Partial<PomodoroDailyStats>;
      } } | null) => {
        const s = d?.settings;
        if (!s) return;
        if (s.onboardingSeen === true) {
          setOnboardingSeen(true);
          try { localStorage.setItem(ONBOARDING_SEEN_KEY, '1'); } catch { /* ignore */ }
        }
        if (s.language === 'zh' || s.language === 'en' || s.language === 'ja') {
          setLang(s.language);
          try { localStorage.setItem('las.lang', s.language); } catch { /* ignore */ }
        }
        if (typeof s.menuOpen === 'boolean' && !new URLSearchParams(location.search).has('menu')) {
          setMenuOpen(s.menuOpen);
        }
        if (isBgChoice(s.bgChoice) && !new URLSearchParams(location.search).has('bg')) {
          pendingBgChoiceRef.current = s.bgChoice;
        }
        if (s.bgFit === 'cover' || s.bgFit === 'contain' || s.bgFit === 'none') setBgFit(s.bgFit);
        if (typeof s.brightness === 'number') setBrightness(s.brightness);
        if (typeof s.browGhost === 'number') setBrowGhost(s.browGhost);
        if (typeof s.physIntensity === 'number') setPhysIntensity(s.physIntensity);
        if (typeof s.physWind === 'number') setPhysWind(s.physWind);
        if (typeof s.showMesh === 'boolean') setShowMesh(s.showMesh);
        if (typeof s.voiceVowels === 'boolean') setVoiceVowels(s.voiceVowels);
        if (typeof s.voiceAutoSend === 'boolean') setVoiceAutoSend(s.voiceAutoSend);
        if (typeof s.volume === 'number' && Number.isFinite(s.volume)) setVolume(Math.min(1, Math.max(0, s.volume)));
        if (typeof s.muted === 'boolean') setMuted(s.muted);
        if (s.toggles && typeof s.toggles === 'object') {
          setToggles(prev => ({ ...prev, ...s.toggles }));
        }
        if (s.idleChatter && typeof s.idleChatter === 'object') {
          setIdleChatter(prev => ({
            enabled: typeof s.idleChatter?.enabled === 'boolean' ? s.idleChatter.enabled : prev.enabled,
            mode: s.idleChatter?.mode === 'ai-live' ? 'ai-live' : 'preset',
            intervalMin: typeof s.idleChatter?.intervalMin === 'number' && Number.isFinite(s.idleChatter.intervalMin)
              ? Math.min(60, Math.max(1, Math.round(s.idleChatter.intervalMin)))
              : prev.intervalMin,
            silent: typeof s.idleChatter?.silent === 'boolean' ? s.idleChatter.silent : prev.silent,
          }));
        }
        if (s.pomodoro && typeof s.pomodoro === 'object') {
          const nextPomo = clampPomodoroSettings(s.pomodoro);
          setPomoSettings(nextPomo);
          if (pomoPhaseRef.current === 'idle') {
            const secs = nextPomo.focusMinutes * 60;
            setPomoRemainingSec(secs);
            setPomoTotalSec(secs);
          }
        }
        if (s.pomodoroStats && typeof s.pomodoroStats === 'object') {
          setPomoStats(normalizeDailyStats(s.pomodoroStats));
        }
      })
      .catch(() => {})
      .finally(() => { setSettingsLoaded(true); });
  }, []);

  const changeLanguage = (nextLang: UiLanguage) => {
    setLang(nextLang);
    try { localStorage.setItem('las.lang', nextLang); } catch { /* ignore */ }
  };

  const resetLocalSettings = async () => {
    try {
      await fetch('/__settings', {
        method: 'DELETE',
        headers: { 'X-LAS-Chat': '1' },
      });
      setBrightness(1);
      setBrowGhost(0);
      setPhysIntensity(1);
      setPhysWind(0);
      setShowMesh(false);
      setVoiceVowels(true);
      setVoiceAutoSend(false);
      setVolume(1);
      setMuted(false);
      setBgFit('cover');
      setMenuOpen(INITIAL_MENU_OPEN);
      setToggles({ breath: true, head: true, blink: true, gaze: true, physics: true, pointer: true, autoIdle: false });
      setIdleChatter(DEFAULT_IDLE_CHATTER_SETTINGS);
      setPomoSettings(DEFAULT_POMODORO_SETTINGS);
      if (pomoPhaseRef.current === 'idle') {
        const secs = DEFAULT_POMODORO_SETTINGS.focusMinutes * 60;
        setPomoRemainingSec(secs);
        setPomoTotalSec(secs);
      }
      chooseBg(artIds.length > 0 ? 'art' : 'gray');
      try { localStorage.removeItem(`las.bg.${model}`); } catch { /* ignore */ }
      setSettingsStatus(t.resetLocalSettings);
      setTimeout(() => setSettingsStatus(''), 2400);
    } catch { /* ignore */ }
  };

  const saveModelConfig = async (patch: { chatModel?: string; summaryModel?: string }) => {
    setModelSaveStatus(t.saving);
    try {
      const r = await fetch(`/__chat/${model}/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify(patch),
      });
      const d = await r.json().catch(() => ({})) as { chatModel?: string; summaryModel?: string; error?: string };
      if (!r.ok) {
        setModelSaveStatus(t.saveFailed(String(d.error || r.status)));
        return;
      }
      if (typeof d.chatModel === 'string') setChatModel(d.chatModel);
      if (typeof d.summaryModel === 'string') setSummaryModel(d.summaryModel);
      setModelSaveStatus(t.savedNextTurn);
    } catch (e) {
      setModelSaveStatus(t.saveFailed((e as Error).message));
    }
  };

  const triggerConsolidateMemory = async () => {
    setModelSaveStatus(t.memoryConsolidateTriggered);
    try {
      const r = await fetch(`/__chat/${model}/consolidate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: '{}',
      });
      if (r.ok) {
        setMemoryUpdating(true);
        setTimeout(() => void refreshChatStatus(), 4000);
      }
    } catch {
      setModelSaveStatus(t.memoryConsolidateFailed);
    }
  };

  const dismissCaption = () => {
    setStreamingCaption(null);
    setLastUserMessage(null);
    talkClientRef.current?.dismissCaption();
    setTalk(cur => (cur?.caption ? { ...cur, caption: null } : cur));
  };

  const skipSpeech = () => {
    talkClientRef.current?.skipCurrent();
    voiceAudio.current?.pause();
    if (isNativeAndroid()) {
      void LasNative.systemTtsStop().catch(() => {});
    }
    setTalk(cur => (cur?.playing ? { ...cur, playing: null } : cur));
  };

  const abortChat = () => {
    void fetch(`/__chat/${model}/abort`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
      body: '{}',
      keepalive: true,
    }).catch(() => {});
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    skipSpeech();
    setStreamingCaption(null);
  };

  useEffect(() => {
    if (!chatBusy) {
      setBusyElapsedSec(0);
      return;
    }
    setBusyElapsedSec(0);
    const id = window.setInterval(() => {
      setBusyElapsedSec(s => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [chatBusy]);

  const stopVoiceInput = () => {
    if (micHoldTimerRef.current !== null) {
      window.clearTimeout(micHoldTimerRef.current);
      micHoldTimerRef.current = null;
    }
    micHoldActiveRef.current = false;
    try {
      recognitionRef.current?.stop();
    } catch {
      setMicListening(false);
    }
  };

  const startVoiceInput = () => {
    if (chatBusy) return;
    if (isNativeAndroid()) {
      setMicListening(true);
      setChatError(null);
      void LasNative.startSpeechRecognition({ lang: SPEECH_LANG[lang] })
        .then(res => {
          const spoken = (res.text || '').trim();
          if (!spoken) return;
          const prefix = chatInput.trim() ? `${chatInput.trim()} ` : '';
          const fullText = `${prefix}${spoken}`.trim();
          setChatInput(fullText);
          if (voiceAutoSendRef.current) void sendChatRef.current(fullText);
        })
        .catch(err => {
          const msg = (err as Error)?.message || '';
          if (msg && !/cancel/i.test(msg)) setChatError(tRef.current.micError(msg));
        })
        .finally(() => setMicListening(false));
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    if (recognitionRef.current) {
      try { recognitionRef.current.abort(); } catch { /* ignore */ }
      recognitionRef.current = null;
    }
    const rec = new Ctor();
    rec.lang = SPEECH_LANG[lang];
    rec.continuous = false;
    rec.interimResults = true;
    micBaseTextRef.current = chatInput.trim() ? `${chatInput.trim()} ` : '';
    micLatestTranscriptRef.current = '';
    micErroredRef.current = false;
    setChatError(null);

    rec.onresult = evt => {
      let combined = '';
      for (let i = 0; i < evt.results.length; i++) {
        combined += evt.results[i][0]?.transcript ?? '';
      }
      const clean = combined.trim();
      micLatestTranscriptRef.current = clean;
      setChatInput(`${micBaseTextRef.current}${clean}`);
    };
    rec.onerror = evt => {
      micErroredRef.current = true;
      setMicListening(false);
      if (evt.error && evt.error !== 'aborted' && evt.error !== 'no-speech') {
        setChatError(tRef.current.micError(evt.error));
      }
    };
    rec.onend = () => {
      recognitionRef.current = null;
      setMicListening(false);
      const spoken = micLatestTranscriptRef.current.trim();
      const fullText = `${micBaseTextRef.current}${spoken}`.trim();
      if (!micErroredRef.current && spoken && voiceAutoSendRef.current) {
        void sendChatRef.current(fullText);
      } else if (fullText) {
        chatInputRef.current?.focus();
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
      setMicListening(true);
    } catch (err) {
      recognitionRef.current = null;
      setMicListening(false);
      setChatError(tRef.current.micError((err as Error).message));
    }
  };

  const onMicPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || chatBusy) return;
    e.preventDefault();
    if (micListening) return;
    micHoldActiveRef.current = false;
    micHoldTimerRef.current = window.setTimeout(() => {
      micHoldTimerRef.current = null;
      micHoldActiveRef.current = true;
      startVoiceInput();
    }, 240);
  };

  const onMicPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    if (micHoldTimerRef.current !== null) {
      window.clearTimeout(micHoldTimerRef.current);
      micHoldTimerRef.current = null;
      // Short click: toggle recording
      if (micListening) stopVoiceInput();
      else startVoiceInput();
      return;
    }
    if (micHoldActiveRef.current) {
      micHoldActiveRef.current = false;
      stopVoiceInput();
    }
  };

  const sendChat = async (overrideMsg?: string, sendOpts?: { regenerate?: boolean }) => {
    const isRegenerate = sendOpts?.regenerate === true;
    const msg = isRegenerate ? '' : (overrideMsg ?? chatInput).trim();
    const readyAttachments = isRegenerate ? [] : attachments.filter(a => !a.uploading);
    if (!isRegenerate && attachments.some(a => a.uploading)) return;
    if ((!isRegenerate && !msg && readyAttachments.length === 0) || chatBusy) return;
    if (micListening) stopVoiceInput();
    if (isRegenerate) skipSpeech();
    if (streamingClearTimerRef.current !== null) {
      window.clearTimeout(streamingClearTimerRef.current);
      streamingClearTimerRef.current = null;
    }
    const sentAttachments = readyAttachments;
    const displayUserMsg = isRegenerate
      ? (lastUserMessage ?? talk?.caption?.userText ?? '')
      : (msg || `[附件: ${sentAttachments.map(a => a.name).join(', ')}]`);

    if (!isRegenerate) lastSentMsgRef.current = msg;
    lastFailedMsgRef.current = null;
    const prevUserMessage = lastUserMessage;
    if (displayUserMsg) setLastUserMessage(displayUserMsg);
    const ac = new AbortController();
    chatAbortRef.current = ac;
    setChatBusy(true);
    setChatError(null);
    if (!isRegenerate) {
      setChatInput('');
      setAttachments([]);
    }

    const handleFinalPayload = (data: {
      turnsInSession?: number;
      speaker?: string;
      response?: string;
      voiceWarning?: string;
    }) => {
      if (typeof data.turnsInSession === 'number') setChatTurns(data.turnsInSession);
      if (data.voiceWarning) {
        setStreamingCaption(null);
        setChatError(t.replyVoiceWarning(data.voiceWarning));
        const fallbackText = typeof data.response === 'string' ? data.response.trim() : '';
        if (fallbackText) {
          const fallbackCaption = {
            text: fallbackText,
            ...(typeof data.speaker === 'string' && data.speaker.trim() ? { speaker: data.speaker.trim() } : {}),
            userText: displayUserMsg,
            textOnly: true,
          };
          if (talkClientRef.current) {
            talkClientRef.current.showCaption(fallbackCaption);
          } else {
            setTalk(cur => ({
              playing: cur?.playing ?? null,
              blocked: cur?.blocked ?? false,
              offline: cur?.offline ?? false,
              caption: fallbackCaption,
            }));
          }
        }
      } else {
        // Keep streaming caption briefly until TalkClient begins playback to prevent blank flicker
        streamingClearTimerRef.current = window.setTimeout(() => {
          streamingClearTimerRef.current = null;
          setStreamingCaption(null);
        }, 1600);
      }
    };

    const nowMs = Date.now();
    const pendingStageEvents = isRegenerate
      ? []
      : stageEventsRef.current
          .filter(e => {
            const t = Date.parse(e.ts);
            return !Number.isNaN(t) && nowMs - t <= 10 * 60_000;
          })
          .slice(-3);
    if (!isRegenerate) stageEventsRef.current = [];

    const requestBody: Record<string, unknown> = {
      message: msg,
      stream: true,
    };
    if (isRegenerate) {
      requestBody.regenerate = true;
    }
    if (pendingStageEvents.length > 0 && !isRegenerate) {
      requestBody.stageEvents = pendingStageEvents;
    }
    if (sentAttachments.length > 0) {
      requestBody.attachments = sentAttachments.map(a => ({
        id: a.id,
        name: a.name,
        mime: a.mime,
        size: a.size,
        ...(a.path ? { path: a.path } : {}),
        ...(a.dataUrl ? { dataUrl: a.dataUrl } : {}),
      }));
    }

    try {
      const r = await fetch(`/__chat/${model}/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
          'X-LAS-Chat': '1',
        },
        body: JSON.stringify(requestBody),
        signal: ac.signal,
      });

      const contentType = r.headers.get('content-type') || '';
      if (r.ok && contentType.includes('text/event-stream') && r.body) {
        const reader = r.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let receivedDone = false;

        const processBlock = (block: string) => {
          let evtName = 'message';
          const dataLines: string[] = [];
          for (const rawLine of block.split(/\r?\n/)) {
            if (rawLine.startsWith('event:')) evtName = rawLine.slice(6).trim();
            else if (rawLine.startsWith('data:')) dataLines.push(rawLine.slice(5).trim());
          }
          if (dataLines.length === 0) return;
          let payload: Record<string, unknown> = {};
          try { payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>; } catch { return; }

          if (evtName === 'start') {
            const speaker = typeof payload.speaker === 'string' ? payload.speaker : undefined;
            setStreamingCaption({ text: '', speaker, userText: displayUserMsg });
          } else if (evtName === 'delta' || evtName === 'text_done') {
            const text = typeof payload.text === 'string' ? payload.text : '';
            const speaker = typeof payload.speaker === 'string' ? payload.speaker : undefined;
            setStreamingCaption({ text, speaker, userText: displayUserMsg });
          } else if (evtName === 'done') {
            receivedDone = true;
            handleFinalPayload({
              turnsInSession: typeof payload.turnsInSession === 'number' ? payload.turnsInSession : undefined,
              speaker: typeof payload.speaker === 'string' ? payload.speaker : undefined,
              response: typeof payload.response === 'string' ? payload.response : undefined,
              voiceWarning: typeof payload.voiceWarning === 'string' ? payload.voiceWarning : undefined,
            });
          } else if (evtName === 'error') {
            receivedDone = true;
            setStreamingCaption(null);
            setLastUserMessage(prevUserMessage);
            lastFailedMsgRef.current = msg;
            setChatError(typeof payload.error === 'string' ? payload.error : t.sendFailedHttp(500));
            setChatInput(msg);
            if (sentAttachments.length > 0) setAttachments(sentAttachments);
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split(/\r?\n\r?\n/);
          buffer = blocks.pop() ?? '';
          for (const block of blocks) {
            if (block.trim()) processBlock(block);
          }
        }
        if (buffer.trim()) processBlock(buffer);
        if (!receivedDone) setStreamingCaption(null);
        return;
      }

      const data = await r.json().catch(() => ({})) as {
        error?: string;
        turnsInSession?: number;
        speaker?: string;
        response?: string;
        voiceWarning?: string;
      };
      if (!r.ok) {
        setLastUserMessage(prevUserMessage);
        lastFailedMsgRef.current = msg;
        setChatError(data.error || t.sendFailedHttp(r.status));
        setChatInput(msg);
        if (sentAttachments.length > 0) setAttachments(sentAttachments);
      } else {
        handleFinalPayload(data);
      }
    } catch (e) {
      setStreamingCaption(null);
      setLastUserMessage(prevUserMessage);
      if ((e as Error).name === 'AbortError') {
        setChatInput(cur => cur || msg);
        if (sentAttachments.length > 0) setAttachments(sentAttachments);
      } else {
        lastFailedMsgRef.current = msg;
        setChatError(t.chatServiceUnreachable((e as Error).message));
        setChatInput(msg);
        if (sentAttachments.length > 0) setAttachments(sentAttachments);
      }
    } finally {
      if (chatAbortRef.current === ac) chatAbortRef.current = null;
      setChatBusy(false);
    }
  };
  sendChatRef.current = sendChat;

  useEffect(() => {
    setLastUserMessage(null);
    setStreamingCaption(null);
    return () => {
      chatAbortRef.current?.abort();
      if (streamingClearTimerRef.current !== null) {
        window.clearTimeout(streamingClearTimerRef.current);
        streamingClearTimerRef.current = null;
      }
      if (micHoldTimerRef.current !== null) {
        window.clearTimeout(micHoldTimerRef.current);
        micHoldTimerRef.current = null;
      }
      try { recognitionRef.current?.abort(); } catch { /* ignore */ }
      recognitionRef.current = null;
    };
  }, [model]);

  useEffect(() => {
    if (!SHOW_CHAT) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (importOpen || personaOpen || harnessOpen || historyOpen) return;
      const el = document.activeElement;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement | null)?.isContentEditable) return;
      e.preventDefault();
      chatInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [importOpen, personaOpen, harnessOpen, historyOpen]);

  const resetChat = async () => {
    if (chatBusy) return;
    setChatError(null);
    try {
      const r = await fetch(`/__chat/${model}/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: '{}',
      });
      if (!r.ok) {
        const data = await r.json().catch(() => ({})) as { error?: string };
        setChatError(data.error || t.resetFailed);
      } else {
        setChatTurns(0);
        dismissCaption();
        setModelSaveStatus(t.newChatArchiving);
      }
    } catch (e) {
      setChatError(t.chatServiceUnreachable((e as Error).message));
    }
  };

  const viewRef = useRef(view); viewRef.current = view;
  const loadedRef = useRef(loaded); loadedRef.current = loaded;
  const stageSizeRef = useRef(stageSize); stageSizeRef.current = stageSize;
  const autoRigOptRef = useRef(autoRigOpt); autoRigOptRef.current = autoRigOpt;
  /** Painted background parts of the model: opaque over the whole canvas, so nothing is transparent while they are drawn. */
  const artIds = useMemo(() => (loaded ? loaded.spec.parts.filter(p => p.role === 'background' && loaded.images.has(p.id)).map(p => p.id) : []), [loaded]);
  /** Models of the server for the select, each one a folder under models/; the one shown is always among them. */
  const [models, setModels] = useState<string[]>([model]);
  useEffect(() => {
    if (!SHOW_UI) return;
    fetch('/models/index.json').then(r => r.json()).then((names: string[]) => setModels([...new Set([...names, model])].sort())).catch(() => { /* no list: only the one shown */ });
  }, [model]);
  const openModel = (name: string) => {
    const url = new URL(location.href);
    url.searchParams.set('model', name);
    location.assign(url);
  };

  /**
   * Background picture, a preset or an imported one: a plain <img> behind the canvas (no part of the model, not in the PNG export).
   * Imported ones are kept in the browser (bg-store.ts) and come back with the next page, as does the one shown. While it is on, the page draws the figure alone; `bg` and `hidden` stay as chosen, so off = as before.
   */
  const [bgImage, setBgImage] = useState<BgImage | null>(null);
  const [imported, setImported] = useState<BgImage[]>([]); // listed until they are deleted
  const [bgImageOn, setBgImageOn] = useState(false);
  const [bgFit, setBgFit] = useState<BgFit>('cover');
  const [bgStatus, setBgStatus] = useState('');
  const bgInput = useRef<HTMLInputElement>(null);
  const imageShown = bgImageOn && bgImage !== null;
  const bgPick = useRef(0); // the last background picked wins over a picture still loading
  /** Shows the picture once it is decoded; if it cannot be, the background stays as it is. True = it is a picture. */
  const showBgImage = async (image: BgImage): Promise<boolean> => {
    const pick = ++bgPick.current, probe = new Image();
    probe.src = image.url;
    const ok = await probe.decode().then(() => true, () => false);
    if (pick === bgPick.current) {
      if (ok) { setBgImage(image); setBgImageOn(true); }
      setBgStatus(ok ? '' : tRef.current.bgLoadFailed(image.name));
    }
    return ok;
  };
  const loadBgImage = async (file: File | undefined) => {
    if (!file) return;
    const image: BgImage = { url: URL.createObjectURL(file), name: file.name };
    if (!await showBgImage(image)) { URL.revokeObjectURL(image.url); return; }
    const id = await storePicture(file.name, file).catch(() => undefined);
    const kept = { ...image, id };
    setImported(all => [...all.filter(i => id === undefined || i.id !== id), kept]); // the list may have been read from the store meanwhile
    setBgImage(shown => (shown === image ? kept : shown));
    if (id === undefined) setBgStatus(tRef.current.bgStoreFailed(file.name));
  };
  /** Takes an imported picture off the list; if it is the one shown, the background chosen before comes back. */
  const deleteBgImage = (image: BgImage) => {
    bgPick.current++;
    setImported(all => all.filter(i => i !== image));
    if (bgImage === image) { setBgImage(null); setBgImageOn(false); }
    setBgStatus('');
    URL.revokeObjectURL(image.url);
    if (image.id !== undefined) deletePicture(image.id).catch(() => setBgStatus(tRef.current.bgDeleteFailed(image.name)));
  };
  const dropBgImage = SHOW_UI ? {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); },
    onDrop: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); void loadBgImage(e.dataTransfer.files[0]); } },
  } : {};

  /** Brightness of the figure alone, to match it to a background; for this page only, 1 = as drawn. */
  const [brightness, setBrightness] = useState(1);
  const unlit = useMemo(() => new Set(artIds), [artIds]);

  const drawnBg: Bg = imageShown ? 'none' : bg;
  const drawnHidden = useMemo(() => (imageShown ? new Set([...hidden, ...artIds]) : hidden), [imageShown, hidden, artIds]);
  const opts = { bg: drawnBg, browGhost, paused, hidden: drawnHidden, showMesh, selectedPart, physIntensity, physWind, brightness, unlit };
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const artShown = artIds.some(id => !hidden.has(id));
  const bgChoice: BgChoice | 'image' = imageShown ? 'image' : artShown ? 'art' : bg;
  const chooseBg = (c: BgChoice, ids = artIds) => {
    bgPick.current++;
    setBgImageOn(false);
    setBg(c === 'art' ? 'gray' : c);
    setHidden(h => { const n = new Set(h); for (const id of ids) if (c === 'art') n.delete(id); else n.add(id); return n; });
  };
  const pickBg = (c: BgChoice) => {
    chooseBg(c);
    try { localStorage.setItem(`las.bg.${model}`, c); } catch { /* private window: just not remembered */ }
  };
  useEffect(() => {
    const c = loaded && initialBg(model);
    if (c) chooseBg(c === 'art' && artIds.length === 0 ? 'gray' : c);
  }, [loaded !== null, model]); // eslint-disable-line react-hooks/exhaustive-deps
  // Restore bgChoice from /__settings once both settings and model are ready (unless URL ?bg= or saved bgImage wins).
  useEffect(() => {
    if (!settingsLoaded || !loaded) return;
    const savedBg = pendingBgChoiceRef.current;
    if (!savedBg) return;
    pendingBgChoiceRef.current = null;
    if (new URLSearchParams(location.search).has('bg')) return;
    if (lastBgImage()) return;
    chooseBg(savedBg === 'art' && artIds.length === 0 ? 'gray' : savedBg);
  }, [settingsLoaded, loaded !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  // Debounced auto-save (~500ms) for local studio settings.
  const autosaveMountedRef = useRef(false);
  useEffect(() => {
    if (!settingsLoaded) return;
    if (!autosaveMountedRef.current) {
      autosaveMountedRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      const payload: Record<string, unknown> = {
        language: lang,
        menuOpen,
        bgFit,
        brightness,
        browGhost,
        physIntensity,
        physWind,
        showMesh,
        voiceVowels,
        voiceAutoSend,
        volume,
        muted,
        onboardingSeen,
        toggles,
        idleChatter,
        pomodoro: pomoSettings,
        pomodoroStats: pomoStats,
      };
      if (isBgChoice(bgChoice)) payload.bgChoice = bgChoice;
      fetch('/__settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify(payload),
      })
        .then(r => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          setSettingsStatus(tRef.current.settingsSavedToast);
          window.setTimeout(() => setSettingsStatus(cur => (cur === tRef.current.settingsSavedToast ? '' : cur)), 1800);
        })
        .catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [settingsLoaded, lang, menuOpen, bgChoice, bgFit, brightness, browGhost, physIntensity, physWind, showMesh, voiceVowels, voiceAutoSend, volume, muted, onboardingSeen, toggles, idleChatter, pomoSettings, pomoStats]);

  // Load per-character AI-generated custom idle chatter bank when model changes or Persona Studio closes
  useEffect(() => {
    if (personaOpen) return;
    let alive = true;
    fetch(`/__persona/${model}/chatter-bank`)
      .then(r => (r.ok ? r.json() : null))
      .then((d: { lines?: unknown } | null) => {
        if (!alive) return;
        setCustomChatterBank(normalizeChatterBank(d?.lines));
      })
      .catch(() => {
        if (alive) setCustomChatterBank([]);
      });
    return () => { alive = false; };
  }, [model, personaOpen]);

  useEffect(() => {
    stageEventsRef.current = [];
    lastHeadpatEventAtRef.current = 0;
  }, [model]);

  // Perform a companion stage line (ephemeral: never written to chat history or memory)
  const performCompanionLine = useCallback(async (
    line: ChatterLine,
    opts: { silent?: boolean; stageKind?: 'chatter' | 'pomodoro' } = {},
  ) => {
    const speaker = model === 'flandre' ? '芙兰朵露' : model;
    recentChatterTextsRef.current = [...recentChatterTextsRef.current.slice(-7), line.text];
    if (opts.stageKind) {
      pushStageEvent(opts.stageKind, line.text);
    }

    const showSilent = () => {
      if (line.expression && line.expression in EXPRESSIONS) {
        setExpr(line.expression);
      }
      if (line.motion && line.motion in MOTIONS) {
        driver.playMotion(line.motion);
      }
      if (line.sweat === 'small') setWet({ big: false, small: true });
      else if (line.sweat === 'big') setWet({ big: true, small: false });
      else if (line.sweat === 'both') setWet({ big: true, small: true });
      talkClientRef.current?.showCaption({ text: line.text, speaker, textOnly: true });
      if (silentCaptionTimerRef.current !== null) clearTimeout(silentCaptionTimerRef.current);
      silentCaptionTimerRef.current = window.setTimeout(() => {
        silentCaptionTimerRef.current = null;
        if (!chatBusyRef.current && !talkRef.current?.playing) {
          talkClientRef.current?.dismissCaption();
        }
      }, 7500);
    };

    if (opts.silent || mutedRef.current || !TALK || TALK_SOUND === 'mute') {
      showSilent();
      return;
    }

    try {
      const r = await fetch(`/__persona/${model}/preview-voice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify({
          text: line.text,
          expression: line.expression,
          motion: line.motion,
          speaker,
        }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    } catch {
      showSilent();
    }
  }, [driver, model, pushStageEvent]);

  const triggerIdleChatter = useCallback(async (force = false) => {
    if (chatterBusyRef.current) return;
    if (!force) {
      if (!idleChatterRef.current.enabled) return;
      if (pomoPhaseRef.current === 'focus') return;
      if (chatBusyRef.current || talkRef.current?.playing) return;
      if (typeof document !== 'undefined' && document.hidden) return;
    }

    chatterBusyRef.current = true;
    setChatterBusy(true);
    try {
      let chosen: ChatterLine | null = null;
      if (idleChatterRef.current.mode === 'ai-live') {
        try {
          const r = await fetch(`/__persona/${model}/idle-chatter`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
            body: JSON.stringify({ recentLines: recentChatterTextsRef.current.slice(-4) }),
          });
          if (r.ok) {
            const d = (await r.json()) as { line?: ChatterLine };
            if (d.line?.text) chosen = d.line;
          }
        } catch {
          // Gracefully fall back to local/custom bank when AI is unreachable
        }
      }
      if (!chosen) {
        const pool = customChatterBankRef.current.length > 0
          ? customChatterBankRef.current
          : getBuiltInIdleLines(model, langRef.current);
        chosen = pickNextChatterLine(pool, getCurrentTimeSlot(), recentChatterTextsRef.current);
      }
      if (chosen) {
        await performCompanionLine(chosen, { silent: idleChatterRef.current.silent, stageKind: 'chatter' });
      }
    } finally {
      chatterBusyRef.current = false;
      setChatterBusy(false);
    }
  }, [model, performCompanionLine]);

  const generatePersonaChatterBank = useCallback(async () => {
    if (generatingChatterBank) return;
    setGeneratingChatterBank(true);
    setChatterStatus(langRef.current === 'en' ? 'Generating chatter lines from persona…' : langRef.current === 'ja' ? '人格設定からセリフを生成中…' : '正在根据当前人设 AI 生成专属碎碎念台词库…');
    try {
      const r = await fetch(`/__persona/${model}/generate-chatter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify({}),
      });
      const d = (await r.json()) as { ok?: boolean; lines?: unknown; error?: string };
      if (!r.ok || !d.ok) throw new Error(d.error || `HTTP ${r.status}`);
      const next = normalizeChatterBank(d.lines);
      setCustomChatterBank(next);
      setChatterStatus(
        langRef.current === 'en'
          ? `Generated ${next.length} persona chatter lines!`
          : langRef.current === 'ja'
            ? `人格専用セリフを ${next.length} 件生成しました！`
            : `已根据当前人设生成 ${next.length} 条专属碎碎念台词！`,
      );
      if (next[0]) {
        void performCompanionLine(next[0], { silent: idleChatterRef.current.silent });
      }
    } catch (err) {
      setChatterStatus(
        (langRef.current === 'en' ? 'Generation failed: ' : langRef.current === 'ja' ? '生成失敗: ' : '生成失败：') +
        ((err as Error).message || '未知错误'),
      );
    } finally {
      setGeneratingChatterBank(false);
    }
  }, [generatingChatterBank, model, performCompanionLine]);

  const resetChatterBank = useCallback(async () => {
    try {
      await fetch(`/__persona/${model}/chatter-bank`, {
        method: 'DELETE',
        headers: { 'X-LAS-Chat': '1' },
      });
      setCustomChatterBank([]);
      setChatterStatus(langRef.current === 'en' ? 'Restored built-in chatter bank.' : langRef.current === 'ja' ? 'デフォルトセリフに戻しました。' : '已恢复默认内置台词库');
      window.setTimeout(() => setChatterStatus(''), 2400);
    } catch { /* ignore */ }
  }, [model]);

  // Track user activity to reset idle chatter timer naturally
  useEffect(() => {
    const bump = () => { lastActivityAtRef.current = Date.now(); };
    window.addEventListener('pointerdown', bump, { passive: true });
    window.addEventListener('keydown', bump, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', bump);
      window.removeEventListener('keydown', bump);
    };
  }, []);

  // Randomized heartbeat scheduler for Idle Chatter (inspired by DesktopFriends / Charivo anti-collision)
  useEffect(() => {
    if (!SHOW_UI || !idleChatter.enabled || pomoPhase === 'focus') return;
    let cancelled = false;
    let timerId: number | null = null;

    const scheduleNext = () => {
      if (cancelled) return;
      const delayMs = computeNextIdleDelayMs(idleChatterRef.current.intervalMin);
      timerId = window.setTimeout(async () => {
        if (cancelled) return;
        const idleForMs = Date.now() - lastActivityAtRef.current;
        const minQuietMs = Math.max(20_000, idleChatterRef.current.intervalMin * 60_000 * 0.5);
        if (idleForMs >= minQuietMs && !chatBusyRef.current && !talkRef.current?.playing && !document.hidden && pomoPhaseRef.current !== 'focus') {
          await triggerIdleChatter(false);
          lastActivityAtRef.current = Date.now();
        }
        scheduleNext();
      }, delayMs);
    };

    scheduleNext();
    return () => {
      cancelled = true;
      if (timerId !== null) clearTimeout(timerId);
    };
  }, [idleChatter.enabled, idleChatter.intervalMin, idleChatter.mode, pomoPhase, model, triggerIdleChatter]);

  // Pomodoro lifecycle helpers
  const playPomoSound = useCallback((event: PomodoroChimeEvent, presetOverride?: PomodoroChimePreset, force = false) => {
    const cfg = pomoSettingsRef.current;
    if ((!cfg.chimeEnabled && !force) || mutedRef.current) return false;
    const effectiveVol = Math.max(0.05, cfg.chimeVolume * Math.max(0.25, volumeRef.current));
    playPomodoroChime(event, effectiveVol, presetOverride ?? cfg.chimePreset);
    return true;
  }, []);

  const speakPomodoroEvent = useCallback((event: PomodoroDialogueEvent, delayMs = 0) => {
    if (!pomoSettingsRef.current.voiceEnabled) {
      const silentFallback: Record<PomodoroDialogueEvent, string> = {
        'focus-start': '番茄钟专注开始了',
        'focus-complete': '刚刚完成了一轮番茄钟专注，进入休息时间',
        'break-complete': '番茄钟休息结束了，准备继续加油',
        'focus-abandon': '提前结束了本轮番茄钟专注',
      };
      pushStageEvent('pomodoro', silentFallback[event]);
      return;
    }
    if (pomoVoiceTimerRef.current !== null) {
      window.clearTimeout(pomoVoiceTimerRef.current);
      pomoVoiceTimerRef.current = null;
    }
    const trigger = () => {
      pomoVoiceTimerRef.current = null;
      const line = pickPomodoroLine(model, event, langRef.current, recentChatterTextsRef.current);
      void performCompanionLine(line, { silent: false, stageKind: 'pomodoro' });
    };
    if (delayMs > 0) {
      pomoVoiceTimerRef.current = window.setTimeout(trigger, delayMs);
    } else {
      trigger();
    }
  }, [model, performCompanionLine, pushStageEvent]);

  const previewPomodoroChime = useCallback((preset?: PomodoroChimePreset) => {
    playPomoSound('start', preset, true);
  }, [playPomoSound]);

  const startPomodoroFocus = useCallback(() => {
    const dur = phaseDurationSeconds('focus', pomoSettingsRef.current);
    setPomoPhase('focus');
    setPomoTotalSec(dur);
    setPomoRemainingSec(dur);
    setPomoRunning(true);
    setPomoImmersivePeek(false);
    pomoEndAtRef.current = Date.now() + dur * 1000;
    const chimed = playPomoSound('start');
    speakPomodoroEvent('focus-start', chimed ? 620 : 0);
  }, [playPomoSound, speakPomodoroEvent]);

  const togglePomodoroPause = useCallback(() => {
    if (pomoPhaseRef.current === 'idle') return;
    setPomoRunning(prev => {
      const next = !prev;
      if (next) {
        pomoEndAtRef.current = Date.now() + pomoRemainingSec * 1000;
        playPomoSound('resume');
      } else {
        pomoEndAtRef.current = null;
        playPomoSound('pause');
      }
      return next;
    });
  }, [playPomoSound, pomoRemainingSec]);

  const completeCurrentPomodoroPhase = useCallback((skipped = false) => {
    const curPhase = pomoPhaseRef.current;
    const cfg = pomoSettingsRef.current;
    if (curPhase === 'focus') {
      const base = normalizeDailyStats(pomoStatsRef.current);
      const nextStats: PomodoroDailyStats = skipped
        ? base
        : {
            date: base.date,
            completedCount: base.completedCount + 1,
            totalFocusMinutes: base.totalFocusMinutes + cfg.focusMinutes,
          };
      if (!skipped) setPomoStats(nextStats);
      const breakPhase = nextBreakPhase(nextStats.completedCount, cfg);
      const breakDur = phaseDurationSeconds(breakPhase, cfg);
      setPomoPhase(breakPhase);
      setPomoTotalSec(breakDur);
      setPomoRemainingSec(breakDur);
      setPomoRunning(true);
      pomoEndAtRef.current = Date.now() + breakDur * 1000;
      if (!skipped) {
        const chimed = playPomoSound('focus-done');
        speakPomodoroEvent('focus-complete', chimed ? 680 : 0);
      }
    } else if (curPhase === 'short-break' || curPhase === 'long-break') {
      if (!skipped) {
        const chimed = playPomoSound('break-done');
        speakPomodoroEvent('break-complete', chimed ? 640 : 0);
      }
      if (cfg.autoCycle) {
        const focusDur = phaseDurationSeconds('focus', cfg);
        setPomoPhase('focus');
        setPomoTotalSec(focusDur);
        setPomoRemainingSec(focusDur);
        setPomoRunning(true);
        setPomoImmersivePeek(false);
        pomoEndAtRef.current = Date.now() + focusDur * 1000;
      } else {
        const focusDur = phaseDurationSeconds('focus', cfg);
        setPomoPhase('idle');
        setPomoRunning(false);
        pomoEndAtRef.current = null;
        setPomoTotalSec(focusDur);
        setPomoRemainingSec(focusDur);
      }
    }
  }, [playPomoSound, speakPomodoroEvent]);

  const abandonPomodoro = useCallback(() => {
    const wasFocus = pomoPhaseRef.current === 'focus';
    const focusDur = phaseDurationSeconds('focus', pomoSettingsRef.current);
    setPomoPhase('idle');
    setPomoRunning(false);
    setPomoImmersivePeek(false);
    pomoEndAtRef.current = null;
    setPomoTotalSec(focusDur);
    setPomoRemainingSec(focusDur);
    if (wasFocus) {
      const chimed = playPomoSound('abandon');
      speakPomodoroEvent('focus-abandon', chimed ? 560 : 0);
    }
  }, [playPomoSound, speakPomodoroEvent]);

  const updatePomodoroSettings = useCallback((patch: Partial<PomodoroSettings>) => {
    if (patch.immersiveMode === true) {
      setPomoImmersivePeek(false);
    }
    setPomoSettings(prev => {
      const next = clampPomodoroSettings({ ...prev, ...patch });
      if (pomoPhaseRef.current === 'idle') {
        const secs = next.focusMinutes * 60;
        setPomoTotalSec(secs);
        setPomoRemainingSec(secs);
      }
      return next;
    });
  }, []);

  const updateIdleChatterSettings = useCallback((patch: Partial<IdleChatterSettings>) => {
    setIdleChatter(prev => ({
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : prev.enabled,
      mode: patch.mode === 'ai-live' ? 'ai-live' : patch.mode === 'preset' ? 'preset' : prev.mode,
      intervalMin: typeof patch.intervalMin === 'number' && Number.isFinite(patch.intervalMin)
        ? Math.min(60, Math.max(1, Math.round(patch.intervalMin)))
        : prev.intervalMin,
      silent: typeof patch.silent === 'boolean' ? patch.silent : prev.silent,
    }));
  }, []);

  // Wall-clock Pomodoro ticker (accurate even if browser tab is throttled)
  useEffect(() => {
    if (!pomoRunning || pomoPhase === 'idle') return;
    if (pomoEndAtRef.current === null) {
      pomoEndAtRef.current = Date.now() + pomoRemainingSec * 1000;
    }
    const id = window.setInterval(() => {
      const endAt = pomoEndAtRef.current;
      if (endAt === null) return;
      const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      setPomoRemainingSec(left);
      if (left <= 0) {
        pomoEndAtRef.current = null;
        completeCurrentPomodoroPhase(false);
      }
    }, 500);
    return () => clearInterval(id);
  }, [pomoRunning, pomoPhase, completeCurrentPomodoroPhase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ambient focus soundscape sync + auto-ducking while character speaks
  const pomoAmbientActive = pomoPhase === 'focus' && pomoRunning && !muted && pomoSettings.ambientKind !== 'off';
  useEffect(() => {
    pomodoroAmbient.setState({
      active: pomoPhase === 'focus' && pomoRunning && !muted,
      kind: pomoSettings.ambientKind,
      volume: pomoSettings.ambientVolume * Math.max(0.2, volume),
      ducked: Boolean(talk?.playing),
    });
  }, [pomoPhase, pomoRunning, muted, pomoSettings.ambientKind, pomoSettings.ambientVolume, volume, talk?.playing]);

  useEffect(() => () => {
    pomodoroAmbient.stop();
    if (pomoVoiceTimerRef.current !== null) {
      window.clearTimeout(pomoVoiceTimerRef.current);
      pomoVoiceTimerRef.current = null;
    }
  }, []);

  // Light Semi-Immersive Focus Mode: hide side panel & top toolbar during active focus, keep bottom chat bar
  const pomoImmersiveActive = SHOW_UI && !overlayMode && pomoPhase === 'focus' && pomoRunning && pomoSettings.immersiveMode && !pomoImmersivePeek;
  useEffect(() => {
    if (pomoImmersiveActive) {
      if (pomoPrevMenuOpenRef.current === null) {
        pomoPrevMenuOpenRef.current = menuOpenRef.current;
      }
      if (menuOpenRef.current) setMenuOpen(false);
      setMobileQuickOpen(false);
    } else if (pomoPrevMenuOpenRef.current !== null) {
      const shouldRestore = pomoPrevMenuOpenRef.current;
      pomoPrevMenuOpenRef.current = null;
      if (shouldRestore) setMenuOpen(true);
    }
  }, [pomoImmersiveActive]);

  // Browser tab title live countdown during active Pomodoro sessions
  const baseDocTitleRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (baseDocTitleRef.current === null) {
      baseDocTitleRef.current = document.title || 'Layered Avatar Studio';
    }
    if (pomoPhase === 'idle') {
      document.title = baseDocTitleRef.current;
      return;
    }
    const icon = pomoPhase === 'focus' ? '🍅' : '☕';
    const phaseText = pomoPhase === 'focus'
      ? (lang === 'en' ? 'Focus' : lang === 'ja' ? '集中中' : '专注中')
      : (lang === 'en' ? 'Break' : lang === 'ja' ? '休憩' : '休息中');
    document.title = `${icon} ${formatCountdown(pomoRemainingSec)} · ${phaseText} — ${baseDocTitleRef.current}`;
  }, [pomoPhase, pomoRemainingSec, lang]);

  useEffect(() => () => {
    if (typeof document !== 'undefined' && baseDocTitleRef.current) {
      document.title = baseDocTitleRef.current;
    }
  }, []);

  const startTour = useCallback(() => {
    tourPrevMenuOpenRef.current = menuOpenRef.current;
    setTourOpen(true);
  }, []);

  // Auto-open onboarding tour once on first launch after model & settings load (never in ?ui=0 OBS mode)
  useEffect(() => {
    if (!SHOW_UI || !settingsLoaded || !loaded || onboardingSeen || tourAutoTriggeredRef.current) return;
    if (importOpen || personaOpen || harnessOpen || historyOpen) return;
    tourAutoTriggeredRef.current = true;
    const timer = window.setTimeout(() => {
      startTour();
    }, 380);
    return () => window.clearTimeout(timer);
  }, [settingsLoaded, loaded, onboardingSeen, importOpen, personaOpen, harnessOpen, historyOpen, startTour]);

  const tourSteps = useMemo<TourStep[]>(() => {
    if (isMobileLayout) {
      const mobileList: TourStep[] = [
        {
          id: 'stage',
          title: t.tourStageTitle,
          description: lang === 'en'
            ? 'Tap your companion to trigger expressions and reactions, drag with one finger to pan, or pinch with two fingers to zoom.'
            : lang === 'ja'
              ? 'キャラをタップして表情や反応を楽しんだり、1本指で移動・2本指で拡大縮小できます。'
              : '轻触角色可以触发可爱的表情与互动反应；单指拖动平移视角，双指捏合缩放画面。',
          placement: 'center',
        },
        {
          id: 'mobile-quick',
          selector: '[data-tour="mobile-quick"]',
          title: lang === 'en' ? 'Expressions & Motions' : lang === 'ja' ? '表情・モーション' : '表情与动作',
          description: lang === 'en'
            ? 'Tap here to open the quick strip for expressions and live motions anytime.'
            : lang === 'ja'
              ? 'ここから表情やモーションのクイックバーを開閉できます。'
              : '点击右上角 ✨ 可随时展开快捷条，一键切换表情与动作。',
          placement: 'bottom',
          padding: 6,
        },
        {
          id: 'mobile-overlay',
          selector: '[data-tour="mobile-overlay"]',
          title: lang === 'en' ? 'Overlay, Voice & Link' : lang === 'ja' ? 'フローティング・音声・連携' : '悬浮窗与语音',
          description: lang === 'en'
            ? 'Configure Edge-TTS / custom TTS, launch the floating pet overlay, or connect to your desktop server.'
            : lang === 'ja'
              ? 'Edge-TTS / カスタム音声、デスクトップ常駐ウィンドウ、PC 連携を設定できます。'
              : '点击 🪟 可配置 Edge-TTS 语音引擎、开启手机桌面悬浮窗，或切换局域网电脑联机。',
          placement: 'bottom',
          padding: 6,
        },
        {
          id: 'mobile-menu',
          selector: '[data-tour="mobile-menu"]',
          title: lang === 'en' ? 'Control Center' : lang === 'ja' ? 'コントロールセンター' : '控制中心',
          description: lang === 'en'
            ? 'Open the menu to configure AI API, Persona Studio, Memory & History, models, volume, and advanced visuals.'
            : lang === 'ja'
              ? 'ここから AI API、人設工房、会話履歴と記憶、モデル切替、音量、詳細設定を開けます。'
              : '点击 ☰ 打开控制中心，管理 AI 引擎与 API、人设工坊、记忆与记录、模型切换及音量设置。',
          placement: 'bottom',
          padding: 6,
        },
      ];
      if (SHOW_CHAT) {
        mobileList.push({
          id: 'chat',
          selector: '[data-tour="chat"]',
          title: t.tourChatTitle,
          description: t.tourChatDesc,
          placement: 'top',
          padding: 8,
        });
      }
      return mobileList;
    }
    const list: TourStep[] = [
      {
        id: 'stage',
        title: t.tourStageTitle,
        description: t.tourStageDesc(canHop),
        placement: 'center',
      },
      {
        id: 'harness',
        selector: '[data-tour="harness"]',
        title: t.tourHarnessTitle,
        description: t.tourHarnessDesc,
        placement: 'bottom',
        padding: 6,
      },
    ];
    if (SHOW_CHAT) {
      list.push({
        id: 'chat',
        selector: '[data-tour="chat"]',
        title: t.tourChatTitle,
        description: t.tourChatDesc,
        placement: 'top',
        padding: 8,
      });
    }
    list.push(
      {
        id: 'persona',
        selector: '[data-tour="persona"]',
        title: t.tourPersonaTitle,
        description: t.tourPersonaDesc,
        placement: 'bottom',
        padding: 6,
      },
      {
        id: 'history',
        selector: '[data-tour="history"]',
        title: t.tourHistoryTitle,
        description: t.tourHistoryDesc,
        placement: 'bottom',
        padding: 6,
      },
      {
        id: 'panel',
        selector: '#menu',
        title: t.tourPanelTitle,
        description: t.tourPanelDesc,
        placement: 'left',
        padding: 0,
      },
    );
    return list;
  }, [t, canHop, isMobileLayout, lang]);

  const handleTourStepChange = useCallback((step: TourStep) => {
    if (isMobileLayout) return;
    if (step.id === 'panel') {
      setPanelTab('companion');
      setMenuOpen(true);
    } else if (tourPrevMenuOpenRef.current !== null) {
      setMenuOpen(tourPrevMenuOpenRef.current);
    }
  }, [isMobileLayout]);

  const handleTourClose = useCallback((reason: 'done' | 'skip' | 'open-harness') => {
    setTourOpen(false);
    if (tourPrevMenuOpenRef.current !== null) {
      setMenuOpen(tourPrevMenuOpenRef.current);
      tourPrevMenuOpenRef.current = null;
    }
    setOnboardingSeen(true);
    try { localStorage.setItem(ONBOARDING_SEEN_KEY, '1'); } catch { /* ignore */ }
    void fetch('/__settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
      body: JSON.stringify({ onboardingSeen: true }),
    }).catch(() => {});
    if (reason === 'open-harness') {
      setHarnessOpen(true);
    }
  }, []);
  // the stored pictures, then the one shown last; after the effect above, which picks the background without a picture
  const [stored, setStored] = useState(false);
  useEffect(() => {
    if (!SHOW_UI) return;
    storedPictures().then(all => setImported(now => {
      const old = all.filter(p => !now.some(i => i.id === p.id)).map(p => ({ id: p.id, name: p.name, url: URL.createObjectURL(p.blob) }));
      return [...old, ...now];
    })).catch(() => { /* no store (private window): the pictures last as long as the page */ }).finally(() => setStored(true));
  }, []);
  useEffect(() => {
    const last = stored && loaded ? lastBgImage() : null;
    const image = last && [...BG_PRESETS, ...imported].find(i => (i.id ?? i.url) === last.key);
    if (image) { setBgFit(last.fit); void showBgImage(image); }
  }, [stored, loaded !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  const wasShown = useRef(false); // only a picture taken away here is forgotten, not one that never came up (?bg=)
  useEffect(() => {
    if (!imageShown && !wasShown.current) return;
    wasShown.current = imageShown;
    const key = bgImage && (bgImage.id ?? (BG_PRESETS.includes(bgImage) ? bgImage.url : null));
    try {
      if (imageShown && key !== null) localStorage.setItem(BG_SHOWN, JSON.stringify({ key, fit: bgFit }));
      else localStorage.removeItem(BG_SHOWN);
    } catch { /* private window: just not remembered */ }
  }, [imageShown, bgImage, bgFit]);
  useEffect(() => { document.documentElement.classList.toggle('bg-none', bgChoice === 'none'); }, [bgChoice]);
  const pngRef = useRef<((area: 'canvas' | 'view') => Promise<{ blob: Blob; width: number; height: number }>) | null>(null);
  const [pngStatus, setPngStatus] = useState('');
  const savePng = async (area: 'canvas' | 'view') => {
    try {
      const r = await pngRef.current!(area);
      const filename = `${model}-${area === 'canvas' ? 'full' : 'view'}-${new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}.png`;
      const savedPath = await saveBlobAsFile(r.blob, filename, 'image/png');
      setPngStatus(savedPath ? `已保存到：${savedPath} (${r.width}×${r.height})` : t.pngExported(filename, r.width, r.height));
    } catch (e) { setPngStatus(t.exportFailed((e as Error).message)); }
  };

  const syncDriverFromRig = (rig: LayeredRig) => {
    driver.applyRigConfig(rig);
    const ps = rig.physics?.settings;
    const nextIntensity = ps ? ps.intensity : 1;
    const nextWind = ps ? ps.wind : 0;
    const nextGhost = rig.ghosts?.[0]?.opacity ?? 0;
    const nextOpt = mergeAutoRigOptions(rig.autoRigOptions);
    autoRigOptRef.current = nextOpt;
    optsRef.current = {
      ...optsRef.current,
      browGhost: nextGhost,
      physIntensity: nextIntensity,
      physWind: nextWind,
    };
    setPhysIntensity(nextIntensity);
    setPhysWind(nextWind);
    setBrowGhost(nextGhost);
    setAutoRigOpt(nextOpt);
  };

  useEffect(() => {
    const forceAuto = new URLSearchParams(location.search).get('rig') === 'auto';
    loadModel(model, undefined, (d, tot) => setProgress(tRef.current.loadingParts(d, tot)), { forceAuto })
      .then(m => {
        syncDriverFromRig(m.rig);
        setLoaded(m);
        setProgress('');
        setRigStatus(null);
      })
      .catch(e => setError(String(e)));
  }, [model]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    driver.onMotionChange = id => setActiveMotion(id);
    return () => { driver.onMotionChange = null; };
  }, [driver]);

  // fit bust-up once the stage size is known, and keep the active preset fitted on window / panel resize
  const fitted = useRef(false);
  const activePresetRef = useRef<'full' | 'upper' | 'face' | null>('upper');
  const prevStageRef = useRef<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (!loaded || stageSize.h < 50 || stageSize.w < 50) return;
    if (!fitted.current) {
      fitted.current = true;
      prevStageRef.current = stageSize;
      preset('upper');
      return;
    }
    const prev = prevStageRef.current;
    prevStageRef.current = stageSize;
    if (!prev || (prev.w === stageSize.w && prev.h === stageSize.h)) return;
    if (activePresetRef.current) {
      preset(activePresetRef.current);
    } else {
      const oldMin = Math.min(prev.w, prev.h);
      const newMin = Math.min(stageSize.w, stageSize.h);
      if (oldMin > 0 && newMin > 0) {
        setView(cur => ({ ...cur, s: Math.min(8, Math.max(0.15, cur.s * (oldMin / newMin))) }));
      }
    }
  }, [loaded, stageSize.w, stageSize.h]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { driver.toggles = { ...toggles }; }, [toggles, driver]);
  useEffect(() => { driver.overrides = { ...overrides }; }, [overrides, driver]);
  useEffect(() => { driver.expression = expr; }, [expr, driver]);
  useEffect(() => { driver.sweat = wet.big ? (wet.small ? 'both' : 'big') : wet.small ? 'small' : null; }, [wet, driver]);
  useEffect(() => { driver.physics.settings.intensity = physIntensity; }, [physIntensity, driver]);
  useEffect(() => { driver.physics.settings.wind = physWind; }, [physWind, driver]);
  useEffect(() => {
    if (!showMesh && meshCanvasRef.current) clearMeshOverlay(meshCanvasRef.current);
  }, [showMesh]);

  const sortedParts = useMemo(
    () => (loaded ? [...loaded.rig.parts].sort((a, b) => b.zIndex - a.zIndex) : []),
    [loaded],
  );
  const deformerChains = useMemo(() => {
    if (!loaded) return new Map<string, string[]>();
    const map = new Map<string, string[]>();
    for (const p of loaded.rig.parts) {
      map.set(p.id, deformerChainOf(loaded.rig, p.deformer));
    }
    return map;
  }, [loaded]);
  const selectedPartObj = useMemo(
    () => (loaded && selectedPart ? loaded.rig.parts.find(p => p.id === selectedPart) ?? null : null),
    [loaded, selectedPart],
  );
  const rigExpressions = useMemo(
    () => loaded?.rig.expressions ?? EXPRESSIONS,
    [loaded],
  );
  const rigMotions = useMemo(
    () => loaded?.rig.motions ?? ALL_MOTIONS,
    [loaded],
  );
  const primaryMotions = useMemo(
    () => Object.values(offeredMotions(model, rigMotions)).filter(m => !m.idle),
    [rigMotions, model],
  );
  const idleMotions = useMemo(
    () => Object.values(rigMotions).filter(m => Boolean(m.idle)),
    [rigMotions],
  );

  const buildCurrentPortableRig = (): LayeredRig => {
    const cur = loadedRef.current;
    if (!cur) throw new Error(tRef.current.modelNotLoaded);
    const o = optsRef.current;
    const bangZ = Math.max(...cur.rig.parts.filter(p => p.id.startsWith('bangs_')).map(p => p.zIndex), 154);
    const ghosts = o.browGhost > 0
      ? (cur.rig.ghosts?.length
        ? cur.rig.ghosts.map(g => ({ ...g, opacity: o.browGhost }))
        : ['brow_L', 'brow_R'].filter(id => cur.images.has(id)).map(id => ({ id, zIndex: bangZ + 1, opacity: o.browGhost })))
      : [];
    const nextAutoOpt = mergeAutoRigOptions({ ...autoRigOptRef.current, browGhost: o.browGhost });
    return createPortableRig(cur.rig, {
      ghosts,
      autoRigOptions: nextAutoOpt,
      parameters: cur.rig.parameters ?? PARAMS,
      physics: {
        chains: driver.chains,
        settings: { intensity: driver.physics.settings.intensity, wind: driver.physics.settings.wind },
      },
      expressions: driver.expressions,
      motions: driver.motions,
    });
  };

  const handleExportRigDownload = () => {
    void (async () => {
      try {
        const portable = buildCurrentPortableRig();
        const json = serializeRig(portable);
        const sum = summarizeRig(portable);
        const blob = new Blob([json], { type: 'application/json' });
        const savedPath = await saveBlobAsFile(blob, 'rig.layered.json', 'application/json');
        setRigStatus(
          savedPath
            ? `已保存到：${savedPath} (${(blob.size / 1024).toFixed(1)} KB)`
            : t.rigExportDone((blob.size / 1024).toFixed(1), sum.parts, sum.deformers),
        );
      } catch (e) {
        setRigStatus(t.exportFailed((e as Error).message));
      }
    })();
  };

  const applyImportedRig = (input: string | LayeredRig, label = 'rig.layered.json') => {
    const cur = loadedRef.current;
    if (!cur) throw new Error(tRef.current.modelNotLoaded);
    const parsed = parseRig(input);
    const missing = parsed.parts.filter(p => !cur.images.has(p.id)).map(p => p.id);
    if (missing.length > 0) {
      throw new Error(tRef.current.rigMissingParts(missing.slice(0, 5).join(', ')));
    }
    syncDriverFromRig(parsed);
    const nextLoaded: LoadedModel = { ...cur, rig: parsed, rigSource: 'imported', staleReport: undefined };
    loadedRef.current = nextLoaded;
    setLoaded(nextLoaded);
    const sum = summarizeRig(parsed);
    setRigStatus(tRef.current.rigImportDone(label, sum.parts, sum.deformers, sum.physicsChains));
    return sum;
  };

  const applyAutoRigPatch = (patch: Partial<AutoRigOptions>) => {
    const cur = loadedRef.current;
    if (!cur) return;
    const nextOpt = mergeAutoRigOptions({ ...autoRigOptRef.current, ...patch });
    autoRigOptRef.current = nextOpt;
    setAutoRigOpt(nextOpt);
    if (patch.browGhost !== undefined) {
      optsRef.current = { ...optsRef.current, browGhost: patch.browGhost };
      setBrowGhost(patch.browGhost);
    }
    const rebuilt = createPortableRig(buildAutoRig(cur.spec, cur.manifest, nextOpt), {
      parameters: cur.rig.parameters ?? PARAMS,
      physics: {
        chains: driver.chains,
        settings: { intensity: driver.physics.settings.intensity, wind: driver.physics.settings.wind },
      },
      expressions: driver.expressions,
      motions: driver.motions,
    });
    const nextLoaded: LoadedModel = { ...cur, rig: rebuilt, rigSource: 'tuned', staleReport: undefined };
    loadedRef.current = nextLoaded;
    setLoaded(nextLoaded);
    setRigStatus(tRef.current.rigTunedApplied);
  };

  const handleResetToAutoRig = () => {
    const cur = loadedRef.current;
    if (!cur) return;
    const auto = buildAutoRig(cur.spec, cur.manifest, DEFAULT_AUTORIG);
    const fresh = createPortableRig(auto, {
      // swap models (flandre) bring their own chains, expressions and motions; tenshi keeps the shared ones
      physics: auto.physics ?? { chains: TENSHI_CHAINS, settings: { intensity: 1, wind: 0 } },
      expressions: auto.expressions ?? EXPRESSIONS,
      motions: auto.motions ?? ALL_MOTIONS,
      parameters: PARAMS,
    });
    syncDriverFromRig(fresh);
    const nextLoaded: LoadedModel = { ...cur, rig: fresh, rigSource: 'auto', staleReport: undefined };
    loadedRef.current = nextLoaded;
    setLoaded(nextLoaded);
    setRigStatus(tRef.current.rigResetAutoDone);
  };

  /** Picks a WAV and / or its .vowels.json; both can be chosen at once. */
  const handleVoiceFiles = async (files: File[]) => {
    try {
      let next = voice;
      for (const f of files) {
        if (/\.json$/i.test(f.name)) next = { ...next, timeline: parseVowelTimeline(await f.text()), name: f.name };
        else {
          if (next.url) URL.revokeObjectURL(next.url);
          next = { ...next, url: URL.createObjectURL(f), name: next.name || f.name };
        }
      }
      driver.stopSpeaking();
      setVoice(next);
      setVoiceStatus(next.timeline && next.url ? t.voiceReady(next.name) : next.timeline ? t.voiceNeedAudio : t.voiceNeedVowels);
    } catch (e) { setVoiceStatus(t.readFailed((e as Error).message)); }
  };
  const startVoice = () => {
    const a = voiceAudio.current;
    if (!a || !voice.timeline) return;
    driver.speak(new LipTrack(voice.timeline, { vowels: voiceVowels }), { clock: () => a.currentTime });
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    file.text()
      .then(text => applyImportedRig(text, file.name))
      .catch(err => setRigStatus(t.readFailed((err as Error).message)));
  };

  function preset(kind: 'full' | 'upper' | 'face') {
    const m = loadedRef.current;
    if (!m) return;
    activePresetRef.current = kind;
    const H = m.manifest.canvas.height, W = m.manifest.canvas.width;
    const head = m.spec.anchorPoints.head_center ?? [W / 2, H * 0.15];
    const sh = stageSizeRef.current.h || 900, sw = stageSizeRef.current.w || 800;
    // Framing scales with the head size (head centre → neck base), so models drawn at other scales
    // (flandre: 3:2 bust-up canvas) frame like tenshi. tenshi: u = 190 → 1200 / 480 px windows.
    const neckA = m.spec.anchorPoints.neck_base ?? [head[0], head[1] + 190];
    const u = Math.max(60, neckA[1] - head[1]);
    const fitAll = Math.max((H * 1.02) / sh, (W * 1.02) / sw);
    if (kind === 'full') setView({ cx: W / 2, cy: H / 2, s: fitAll });
    if (kind === 'upper') {
      const win = 6.3 * u;
      // a canvas that is already a bust-up (window ≥ 85 % of its height) is shown whole without clipping either axis
      if (win >= H * 0.85) setView({ cx: W / 2, cy: H / 2, s: fitAll });
      else setView({ cx: head[0], cy: head[1] + 2 * u, s: Math.max(win / sh, (W * 0.72) / sw) });
    }
    if (kind === 'face') setView({ cx: head[0], cy: head[1] + 0.05 * u, s: Math.max((2.5 * u) / sh, (2.2 * u) / sw) });
  }

  useEffect(() => {
    if (!loaded || !canvasRef.current) return;
    const renderer = new LayeredRenderer(canvasRef.current);
    for (const p of loaded.rig.parts) renderer.addPart(p, loaded.images.get(p.id)!);
    const evaluator = new RigEvaluator(loaded.rig);
    let raf = 0, last = performance.now(), lastUi = 0;
    let fpsN = 0, fpsT = last;
    let held = false; // capture scripts step the driver themselves (api.hold)
    const buildGhosts = (browOp: number) => (browOp > 0
      ? (loaded.rig.ghosts?.length ? loaded.rig.ghosts : ['brow_L', 'brow_R'].map(id => ({ id, zIndex: 155, opacity: 1 })))
        .map(g => ({ ...g, opacity: browOp }))
      : []);

    /**
     * The pose of this moment as PNG with alpha, never with a background: the whole canvas in its own size, or what the
     * stage shows (also one image pixel per canvas pixel). Draws in the visible canvas and puts it back in the same task.
     */
    const exportPng = async (area: 'canvas' | 'view', p?: Params) => {
      const o = optsRef.current, v = viewRef.current, c = canvasRef.current!, { width, height } = loaded.manifest.canvas;
      const vw = c.clientWidth * v.s, vh = c.clientHeight * v.s;
      const stage: [number, number, number, number] = [v.cx - vw / 2, v.cy - vh / 2, vw, vh];
      const rect: [number, number, number, number] = area === 'canvas' ? [0, 0, width, height] : stage;
      const k = Math.min(1, MAX_EXPORT / Math.max(rect[2], rect[3])), size: [number, number] = [Math.round(rect[2] * k), Math.round(rect[3] * k)];
      const hide = new Set([...o.hidden, ...loaded.spec.parts.filter(q => q.role === 'background').map(q => q.id)]);
      const frames = evaluator.evaluate(p ?? driver.out), ghosts = buildGhosts(o.browGhost);
      renderer.draw(frames, { view: rect, background: null, hidden: hide, ghosts, size, brightness: o.brightness });
      const got = new Promise<Blob | null>(done => c.toBlob(done, 'image/png')); // copies the pixels now, encodes later
      renderer.draw(frames, { view: stage, background: BG[o.bg], hidden: o.hidden, ghosts, brightness: o.brightness, unlit: o.unlit });
      const blob = await got;
      if (!blob) throw new Error(tRef.current.cannotGenerateImage);
      return { blob, width: size[0], height: size[1] };
    };
    pngRef.current = exportPng;

    const api = {
      exportPng,
      /** Same as the buttons of the background row ('art' = with the painted background), without remembering it. */
      chooseBg: (c: BgChoice) => chooseBg(c),
      params: driver.out,
      driver,
      rig: loaded.rig,
      anchors: loaded.spec.anchorPoints,
      rigSource: loaded.rigSource,
      rigStale: loaded.staleReport ?? null,
      fps: 0,
      evaluate: (p: Params) => evaluator.evaluate(p),
      exportRig: () => buildCurrentPortableRig(),
      exportRigJson: () => serializeRig(buildCurrentPortableRig()),
      importRig: (input: string | LayeredRig, label?: string) => applyImportedRig(input, label),
      getAutoRigOptions: () => ({ ...autoRigOptRef.current }),
      setAutoRigOptions: (patch: Partial<AutoRigOptions>) => applyAutoRigPatch(patch),
      resetToAutoRig: () => handleResetToAutoRig(),
      setView: (cx: number, cy: number, s: number) => setView({ cx, cy, s }),
      preset: (kind: 'full' | 'upper' | 'face') => preset(kind),
      resetView: () => preset('upper'),
      setOverrides: (o: Params) => setOverrides(o),
      setHidden: (ids: string[]) => setHidden(new Set(ids)),
      setBg: (b: Bg) => setBg(b),
      setToggles: (t: Partial<MotionToggles>) => setToggles(cur => ({ ...cur, ...t })),
      setExpression: (id: string | null) => setExpr(id),
      playMotion: (id: string | null) => {
        if (id === null) driver.stopMotion();
        else driver.playMotion(id);
      },
      stopMotion: () => driver.stopMotion(),
      triggerHop: () => driver.triggerHop(),
      /** Lip sync on the driver's own clock (frame-by-frame capture); `at` = time of the sound before the first step. */
      speak: (timeline: unknown, opt: { vowels?: boolean; at?: number; cues?: unknown } = {}) => driver.speak(new LipTrack(parseVowelTimeline(timeline), { vowels: opt.vowels }), { at: opt.at, ...(opt.cues ? parseCues(opt.cues, driver.expressions, offeredMotions(model, driver.motions)) : {}) }),
      stopSpeaking: () => driver.stopSpeaking(),
      setPointer: (nx: number, ny: number, dragging = false) => driver.setPointer(nx, ny, dragging),
      clearPointer: () => driver.clearPointer(),
      setHeadpat: (intensity: number, rubX: number, press = 0.45) => driver.setHeadpat(intensity, rubX, press),
      clearHeadpat: () => driver.clearHeadpat(),
      triggerHeadpatPulse: (rubX = 0) => driver.triggerHeadpatPulse(rubX),
      setShowMesh: (on: boolean) => setShowMesh(on),
      setSelectedPart: (id: string | null) => setSelectedPart(id),
      setPhysicsSettings: (s: Partial<PhysicsSettings>) => {
        if (s.intensity !== undefined) { driver.physics.settings.intensity = s.intensity; setPhysIntensity(s.intensity); }
        if (s.wind !== undefined) { driver.physics.settings.wind = s.wind; setPhysWind(s.wind); }
      },
      /** Stops the live loop from stepping / drawing, so a frame-by-frame capture is the only clock. */
      hold: (on: boolean) => { held = on; },
      renderNow: (p?: Params, bgOverride?: Bg) => {
        const o = optsRef.current, v = viewRef.current, c = canvasRef.current!;
        const vw = c.clientWidth * v.s, vh = c.clientHeight * v.s;
        const viewRect: [number, number, number, number] = [v.cx - vw / 2, v.cy - vh / 2, vw, vh];
        const frames = evaluator.evaluate(p ?? driver.out);
        renderer.draw(frames, {
          view: viewRect,
          background: BG[bgOverride ?? o.bg],
          hidden: o.hidden,
          ghosts: buildGhosts(o.browGhost),
          brightness: o.brightness, unlit: o.unlit,
        });
        if (meshCanvasRef.current) {
          if (o.showMesh) {
            drawMeshOverlay(meshCanvasRef.current, frames, {
              view: viewRect, hidden: o.hidden, selectedId: o.selectedPart,
            });
          } else {
            clearMeshOverlay(meshCanvasRef.current);
          }
        }
      },
      /** ms per evaluate + draw (+ mesh overlay when enabled + gl.finish), independent of rAF throttling. */
      bench: (n = 30) => {
        const o = optsRef.current, c = canvasRef.current!, v = viewRef.current;
        const vw = c.clientWidth * v.s, vh = c.clientHeight * v.s;
        const viewRect: [number, number, number, number] = [v.cx - vw / 2, v.cy - vh / 2, vw, vh];
        const t0 = performance.now();
        for (let i = 0; i < n; i++) {
          const frames = evaluator.evaluate(driver.out);
          renderer.draw(frames, { view: viewRect, background: BG.gray, hidden: o.hidden });
          if (o.showMesh && meshCanvasRef.current) {
            drawMeshOverlay(meshCanvasRef.current, frames, {
              view: viewRect, hidden: o.hidden, selectedId: o.selectedPart,
            });
          }
        }
        renderer.gl.finish();
        return (performance.now() - t0) / n;
      },
    };
    (window as unknown as { __las: typeof api }).__las = api;
    let bgPaused = false;
    let disposed = false;
    const scheduleNext = () => {
      if (disposed || bgPaused) return;
      raf = requestAnimationFrame(frame);
    };
    const setBackgroundPaused = (next: boolean) => {
      if (overlayMode || bgPaused === next) return;
      bgPaused = next;
      if (next) {
        cancelAnimationFrame(raf);
        raf = 0;
      } else {
        last = performance.now();
        scheduleNext();
      }
    };
    const onVis = () => setBackgroundPaused(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVis);
    let removeAppState: (() => void) | null = null;
    if (isNativeAndroid() && !overlayMode) {
      void import('@capacitor/app')
        .then(({ App }) => {
          void App.addListener('appStateChange', ({ isActive }) => {
            setBackgroundPaused(!isActive);
          }).then(h => {
            removeAppState = () => { void h.remove(); };
          });
        })
        .catch(() => {});
    }
    const frame = (now: number) => {
      if (disposed || bgPaused) return;
      if (held) { last = now; scheduleNext(); return; }
      const o = optsRef.current;
      const dt = o.paused ? 0 : (now - last) / 1000;
      last = now;
      const params = driver.step(dt);
      const frames = evaluator.evaluate(params);
      const v = viewRef.current, c = canvasRef.current!;
      const vw = c.clientWidth * v.s, vh = c.clientHeight * v.s;
      const viewRect: [number, number, number, number] = [v.cx - vw / 2, v.cy - vh / 2, vw, vh];
      renderer.draw(frames, {
        view: viewRect,
        background: BG[o.bg],
        hidden: o.hidden,
        ghosts: buildGhosts(o.browGhost),
        brightness: o.brightness, unlit: o.unlit,
      });
      if (o.showMesh && meshCanvasRef.current) {
        drawMeshOverlay(meshCanvasRef.current, frames, {
          view: viewRect, hidden: o.hidden, selectedId: o.selectedPart,
        });
      }
      fpsN++;
      if (now - fpsT > 1000) { api.fps = Math.round((fpsN * 1000) / (now - fpsT)); fpsN = 0; fpsT = now; }
      if (now - lastUi > 120) { lastUi = now; setLive({ ...params, ...driver.physicsOut, __fps: api.fps }); }
      scheduleNext();
    };
    scheduleNext();
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVis);
      removeAppState?.();
      cancelAnimationFrame(raf);
      renderer.dispose();
      pngRef.current = null;
    };
  }, [loaded, driver]);

  // Stage pointer interaction (E5):
  // - Hover: gaze follows pointer (with subtle head turn)
  // - Left-drag: head + gaze follow pointer via springs
  // - Left-click: trigger hop ('ぴょん'), unless the model has none (NO_HOP): then only the look towards the pointer
  // - Right-drag / Middle-drag / Shift+Left-drag: pan camera view
  // - Wheel: zoom around cursor
  const ptrAction = useRef<
    | { mode: 'pan'; x: number; y: number; v: View; pointerId: number }
    | { mode: 'follow'; x: number; y: number; t: number; moved: boolean; pointerId: number }
    | { mode: 'pet'; x: number; y: number; lastX: number; lastY: number; t: number; moved: boolean; dist: number; pointerId: number }
    | null
  >(null);
  const hoverPatRef = useRef<{
    active: boolean;
    lastX: number;
    lastY: number;
    lastTime: number;
    travel: number;
    clearTimer: number | null;
  }>({ active: false, lastX: 0, lastY: 0, lastTime: 0, travel: 0, clearTimer: null });

  const stopHoverHeadpat = useCallback(() => {
    const hp = hoverPatRef.current;
    if (hp.clearTimer !== null) {
      window.clearTimeout(hp.clearTimer);
      hp.clearTimer = null;
    }
    if (hp.active) {
      hp.active = false;
      driver.clearHeadpat();
    }
    hp.travel = 0;
  }, [driver]);

  useEffect(() => () => stopHoverHeadpat(), [stopHoverHeadpat]);

  const hitHeadpat = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const vNow = viewRef.current;
    const m = loadedRef.current;
    const W = m?.manifest.canvas.width ?? 2210;
    const H = m?.manifest.canvas.height ?? 3315;
    const canvasX = vNow.cx + (e.clientX - r.left - r.width / 2) * vNow.s;
    const canvasY = vNow.cy + (e.clientY - r.top - r.height / 2) * vNow.s;
    const zone = computeHeadpatZone(m?.spec as HeadpatSpecLike | undefined, W, H);
    return hitTestHeadpatZone(zone, canvasX, canvasY);
  };

  const normalizedPointer = (e: React.PointerEvent<HTMLDivElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    const v = viewRef.current;
    const m = loadedRef.current;
    const W = m?.manifest.canvas.width ?? 2210;
    const H = m?.manifest.canvas.height ?? 3315;
    const head = m?.spec.anchorPoints.head_center ?? [W / 2, H * 0.15];
    const faceSx = r.width / 2 + (head[0] - v.cx) / v.s;
    const faceSy = r.height / 2 + (head[1] - v.cy) / v.s;
    const scale = Math.max(160, Math.min(r.width, r.height) * 0.42);
    const nx = Math.max(-1, Math.min(1, (e.clientX - r.left - faceSx) / scale));
    const ny = Math.max(-1, Math.min(1, -(e.clientY - r.top - faceSy) / scale));
    return [nx, ny];
  };

  const triggerTouchZoneReaction = (clientX: number, clientY: number, stageRect: DOMRect) => {
    const now = performance.now();
    if (now - lastTouchReactRef.current < 900) return;
    lastTouchReactRef.current = now;

    const vNow = viewRef.current;
    const m = loadedRef.current;
    const W = m?.manifest.canvas.width ?? 2210;
    const H = m?.manifest.canvas.height ?? 3315;
    const head = m?.spec.anchorPoints.head_center ?? [W / 2, H * 0.22];
    const canvasY = vNow.cy + (clientY - stageRect.top - stageRect.height / 2) * vNow.s;

    let zone: 'head' | 'face' | 'body' = 'body';
    let icon = '✨';
    if (canvasY < head[1] - H * 0.02) {
      zone = 'head';
      icon = '♡';
    } else if (canvasY < head[1] + H * 0.14) {
      zone = 'face';
      icon = '💕';
    }

    if (zone !== 'head') {
      const rid = Date.now() + Math.floor(Math.random() * 1000);
      setTouchRipples(prev => [...prev.slice(-4), { id: rid, x: clientX, y: clientY, icon }]);
      window.setTimeout(() => setTouchRipples(prev => prev.filter(r => r.id !== rid)), 950);
    }

    if (isNativeAndroid()) {
      void import('@capacitor/haptics')
        .then(({ Haptics, ImpactStyle }) => Haptics.impact({ style: ImpactStyle.Light }))
        .catch(() => {});
    }

    const pool = getTouchReactions(model, model === 'flandre' ? '芙兰朵露' : model)[zone];
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (zone === 'head') {
      pushStageEvent('headpat', pick.text || '用户轻轻摸了摸我的头');
    }
    const firstCue = pick.cues[0] as { t: number; expression?: string; motion?: string; sweat?: 'small' | 'big' | 'both' | 'off' } | undefined;
    if (firstCue?.expression) {
      setExpr(firstCue.expression);
      driver.expression = firstCue.expression;
    }
    if (firstCue?.motion) driver.playMotion(firstCue.motion);

    if (!overlayMode && isMobileStandaloneMode() && !talkRef.current?.playing && !chatBusyRef.current) {
      void fetch(`/__persona/${model}/preview-voice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify({
          text: pick.text,
          expression: firstCue?.expression ?? 'smile',
          motion: firstCue?.motion ?? 'flutter',
          cues: pick.cues,
        }),
      }).catch(() => {});
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchesRef.current.size === 2) {
        const pts = Array.from(activeTouchesRef.current.values());
        pinchStateRef.current = {
          dist: Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)),
          cx: (pts[0].x + pts[1].x) / 2,
          cy: (pts[0].y + pts[1].y) / 2,
          v: viewRef.current,
        };
        ptrAction.current = null;
        return;
      }
    }
    const isPan = e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey);
    if (isPan) {
      stopHoverHeadpat();
      setHeadpatCursor('none');
      ptrAction.current = { mode: 'pan', x: e.clientX, y: e.clientY, v: viewRef.current, pointerId: e.pointerId };
      setPanning(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    } else if (e.button === 0) {
      const hit = hitHeadpat(e);
      if (driver.toggles.pointer !== false && hit.inZone) {
        stopHoverHeadpat();
        ptrAction.current = {
          mode: 'pet',
          x: e.clientX,
          y: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
          t: performance.now(),
          moved: false,
          dist: 0,
          pointerId: e.pointerId,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        setHeadpatCursor('active');
        const press = Math.min(0.85, Math.max(0.25, 0.35 + (hit.localY + 1) * 0.2));
        driver.setHeadpat(0.45, hit.localX * 0.6, press);
        const [nx, ny] = normalizedPointer(e);
        driver.setPointer(nx * 0.45, Math.max(0.2, ny * 0.5), false);
      } else {
        stopHoverHeadpat();
        ptrAction.current = { mode: 'follow', x: e.clientX, y: e.clientY, t: performance.now(), moved: false, pointerId: e.pointerId };
        e.currentTarget.setPointerCapture(e.pointerId);
        const [nx, ny] = normalizedPointer(e);
        driver.setPointer(nx, ny, true);
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' && activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchesRef.current.size === 2 && pinchStateRef.current) {
        const pts = Array.from(activeTouchesRef.current.values());
        const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const ps = pinchStateRef.current;
        const r = e.currentTarget.getBoundingClientRect();
        const startMx = ps.cx - r.left - r.width / 2;
        const startMy = ps.cy - r.top - r.height / 2;
        const curMx = midX - r.left - r.width / 2;
        const curMy = midY - r.top - r.height / 2;
        const anchorX = ps.v.cx + startMx * ps.v.s;
        const anchorY = ps.v.cy + startMy * ps.v.s;
        const nextS = Math.min(8, Math.max(0.15, ps.v.s * (ps.dist / dist)));
        activePresetRef.current = null;
        setView({
          cx: anchorX - curMx * nextS,
          cy: anchorY - curMy * nextS,
          s: nextS,
        });
        return;
      }
    }
    const act = ptrAction.current;
    if (act?.mode === 'pan') {
      activePresetRef.current = null;
      setView({ ...act.v, cx: act.v.cx - (e.clientX - act.x) * act.v.s, cy: act.v.cy - (e.clientY - act.y) * act.v.s });
      return;
    }
    const [nx, ny] = normalizedPointer(e);
    if (act?.mode === 'pet') {
      const dx = e.clientX - act.lastX;
      const dy = e.clientY - act.lastY;
      const stepDist = Math.hypot(dx, dy);
      act.lastX = e.clientX;
      act.lastY = e.clientY;
      act.dist += stepDist;
      if (!act.moved && act.dist >= 6) act.moved = true;

      const hit = hitHeadpat(e);
      const velX = Math.max(-1, Math.min(1, dx / 22));
      const rubX = Math.max(-1, Math.min(1, hit.localX * 0.55 + velX * 0.65));
      const press = Math.max(0.25, Math.min(1, 0.42 + (hit.localY + 1) * 0.22 + Math.max(0, dy / 30) * 0.2));
      const intensity = Math.max(0.55, Math.min(1, 0.55 + Math.min(0.45, stepDist / 18)));
      driver.setHeadpat(intensity, rubX, press);
      driver.setPointer(nx * 0.45, Math.max(0.2, ny * 0.5), false);
      return;
    }
    if (act?.mode === 'follow') {
      if (!act.moved && Math.hypot(e.clientX - act.x, e.clientY - act.y) >= 8) act.moved = true;
      driver.setPointer(nx, ny, true);
    } else if (e.pointerType !== 'touch') {
      const hit = hitHeadpat(e);
      if (driver.toggles.pointer !== false && hit.inZone) {
        const now = performance.now();
        const hp = hoverPatRef.current;
        const dtMs = now - hp.lastTime;
        const dx = dtMs < 450 ? e.clientX - hp.lastX : 0;
        const dy = dtMs < 450 ? e.clientY - hp.lastY : 0;
        const stepDist = Math.hypot(dx, dy);
        hp.lastX = e.clientX;
        hp.lastY = e.clientY;
        hp.lastTime = now;
        hp.travel = dtMs < 450 ? Math.min(240, hp.travel + stepDist) : 0;

        if (hp.travel >= 45 || hp.active) {
          if (!hp.active) {
            pushStageEvent('headpat', '用户轻轻抚摸了我的头');
          }
          hp.active = true;
          setHeadpatCursor('active');
          const velX = Math.max(-1, Math.min(1, dx / 22));
          const rubX = Math.max(-1, Math.min(1, hit.localX * 0.5 + velX * 0.65));
          const press = Math.max(0.2, Math.min(0.65, 0.32 + (hit.localY + 1) * 0.16));
          const intensity = Math.max(0.5, Math.min(0.95, 0.5 + Math.min(0.45, stepDist / 20)));
          driver.setHeadpat(intensity, rubX, press);
          driver.setPointer(nx * 0.45, Math.max(0.2, ny * 0.5), false);
          if (hp.clearTimer !== null) window.clearTimeout(hp.clearTimer);
          hp.clearTimer = window.setTimeout(() => {
            hp.clearTimer = null;
            hp.active = false;
            hp.travel = 0;
            driver.clearHeadpat();
            setHeadpatCursor(cur => (cur === 'active' ? 'hover' : cur));
          }, 380);
        } else {
          setHeadpatCursor('hover');
          driver.setPointer(nx, ny, false);
        }
      } else {
        stopHoverHeadpat();
        setHeadpatCursor(cur => (cur === 'none' ? cur : 'none'));
        driver.setPointer(nx, ny, false);
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      activeTouchesRef.current.delete(e.pointerId);
      if (activeTouchesRef.current.size < 2) pinchStateRef.current = null;
    }
    const act = ptrAction.current;
    if (!act || act.pointerId !== e.pointerId) return;
    ptrAction.current = null;
    if (act.mode === 'pan') {
      setPanning(false);
    } else if (act.mode === 'pet') {
      const elapsed = performance.now() - act.t;
      const dist = Math.hypot(e.clientX - act.x, e.clientY - act.y);
      const isClick = !act.moved && dist < 8 && elapsed < 360;
      const hit = hitHeadpat(e);
      driver.clearHeadpat();
      if (isClick && talkRef.current?.caption && !talkRef.current.playing) {
        dismissCaption();
      } else if (isClick) {
        driver.triggerHeadpatPulse(hit.localX * 0.7);
        pushStageEvent('headpat', '用户轻轻摸了摸我的头');
        if (e.pointerType === 'touch' || isMobileStandaloneMode()) {
          triggerTouchZoneReaction(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
        }
      } else if (act.moved && act.dist >= 12) {
        pushStageEvent('headpat', '用户轻轻抚摸了我的头');
      }
      if (e.pointerType === 'touch') {
        setHeadpatCursor('none');
        driver.clearPointer();
      } else {
        setHeadpatCursor(hit.inZone ? 'hover' : 'none');
        const [nx, ny] = normalizedPointer(e);
        driver.setPointer(nx, ny, false);
      }
    } else {
      const elapsed = performance.now() - act.t;
      const dist = Math.hypot(e.clientX - act.x, e.clientY - act.y);
      const isClick = !act.moved && dist < 8 && elapsed < 360;
      if (isClick && talkRef.current?.caption && !talkRef.current.playing) {
        dismissCaption();
      } else if (isClick && (e.pointerType === 'touch' || isMobileStandaloneMode())) {
        triggerTouchZoneReaction(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
      } else if (canHop && isClick) {
        driver.triggerHop();
      }
      if (e.pointerType === 'touch') {
        driver.clearPointer();
      } else {
        const [nx, ny] = normalizedPointer(e);
        driver.setPointer(nx, ny, false);
      }
    }
  };

  const onPointerLeave = () => {
    stopHoverHeadpat();
    if (!ptrAction.current) {
      setHeadpatCursor('none');
      driver.clearPointer();
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    activePresetRef.current = null;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const mx = e.clientX - r.left - r.width / 2, my = e.clientY - r.top - r.height / 2;
    const f = Math.exp(e.deltaY * 0.0012);
    setView(v => {
      const px = v.cx + mx * v.s, py = v.cy + my * v.s, s = Math.min(8, Math.max(0.15, v.s * f));
      return { cx: px - mx * s, cy: py - my * s, s };
    });
  };

  const setOverride = (id: string, v: number | null) => setOverrides(o => {
    const n = { ...o };
    if (v === null) delete n[id]; else n[id] = v;
    return n;
  });

  const v = view;
  const W = loaded?.manifest.canvas.width ?? 0, H = loaded?.manifest.canvas.height ?? 0;
  const imgStyle: React.CSSProperties = {
    left: stageSize.w / 2 + (0 - v.cx) / v.s,
    top: stageSize.h / 2 + (0 - v.cy) / v.s,
    width: W / v.s, height: H / v.s,
    mixBlendMode: compare === 'diff' ? 'difference' : 'normal',
    opacity: compare === 'base' ? 1 : 1,
  };
  const isStreaming = streamingCaption !== null && !talk?.playing;
  const activeCaption = talk?.playing ? talk.caption : (streamingCaption ?? talk?.caption ?? null);
  const hasCharCaption = Boolean(activeCaption && (activeCaption.text || isStreaming));
  const activeUserText = (activeCaption?.userText?.trim() || lastUserMessage?.trim() || '') || null;
  const showDialogueStack = SHOW_CAPTION && (hasCharCaption || Boolean(activeUserText));

  // Android hardware / gesture back button & Escape key: close topmost open panel/modal/sheet cleanly
  const openUiStateRef = useRef({
    mobileSettingsOpen: false,
    harnessOpen: false,
    personaOpen: false,
    historyOpen: false,
    importOpen: false,
    tourOpen: false,
    pomoOpen: false,
    mobileMenuOpen: false,
    menuOpen: false,
    mobileQuickOpen: false,
  });
  openUiStateRef.current = {
    mobileSettingsOpen,
    harnessOpen,
    personaOpen,
    historyOpen,
    importOpen,
    tourOpen,
    pomoOpen,
    mobileMenuOpen,
    menuOpen,
    mobileQuickOpen,
  };

  const closeTopmostOverlay = useCallback((): boolean => {
    const s = openUiStateRef.current;
    if (s.mobileSettingsOpen) { setMobileSettingsOpen(false); return true; }
    if (s.harnessOpen) { setHarnessOpen(false); return true; }
    if (s.personaOpen) { setPersonaOpen(false); return true; }
    if (s.historyOpen) { setHistoryOpen(false); return true; }
    if (s.importOpen) { setImportOpen(false); return true; }
    if (s.tourOpen) { setTourOpen(false); return true; }
    if (s.pomoOpen) { setPomoOpen(false); return true; }
    if (s.mobileMenuOpen) { setMobileMenuOpen(false); return true; }
    if (s.menuOpen) { setMenuOpen(false); return true; }
    if (s.mobileQuickOpen) { setMobileQuickOpen(false); return true; }
    return false;
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closeTopmostOverlay()) {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    let removeBackListener: (() => void) | null = null;
    if (isNativeAndroid()) {
      void import('@capacitor/app')
        .then(({ App }) => App.addListener('backButton', () => {
          if (!closeTopmostOverlay()) {
            void App.minimizeApp().catch(() => {});
          }
        }))
        .then(handle => { removeBackListener = () => { void handle.remove(); }; })
        .catch(() => {});
    }
    return () => {
      window.removeEventListener('keydown', onKey);
      removeBackListener?.();
    };
  }, [closeTopmostOverlay]);

  return (
    <div className={`app${menuOpen ? '' : ' menu-closed'}${overlayMode ? ' is-overlay-mode' : ''}${pomoImmersiveActive ? ' is-pomo-immersive' : ''}`} {...dropBgImage}>
      <div
        ref={stageRef}
        className={`stage bg-${overlayMode ? 'none' : drawnBg}${panning ? ' panning' : ''}${headpatCursor === 'hover' ? ' headpat-hover' : headpatCursor === 'active' ? ' headpat-active' : ''}`}
        onWheel={onWheel}
        onContextMenu={e => e.preventDefault()}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={onPointerLeave}
      >
        {!overlayMode && imageShown && <img className="bg-image" src={bgImage.url} style={{ objectFit: bgFit }} alt="" draggable={false} />}
        <canvas ref={canvasRef} className="gl" />
        <canvas ref={meshCanvasRef} className="mesh-overlay" />
        {loaded && compare !== 'none' && <img className="compare" src={loaded.baseUrl} style={imgStyle} alt="" draggable={false} />}
        {touchRipples.map(r => (
          <span key={r.id} className="touch-ripple" style={{ left: r.x, top: r.y }}>{r.icon}</span>
        ))}
        {SHOW_UI && !overlayMode && (
          <div className="mobile-topbar" onPointerDown={e => e.stopPropagation()}>
            <div className="mobile-brand-pill" onClick={() => setMobileMenuOpen(true)}>
              <span className={`mobile-status-dot${remoteModeActive ? ' remote' : ''}`} />
              <span>{model === 'flandre' ? '芙兰朵露' : model}</span>
            </div>
            <div className="mobile-top-actions">
              <PomodoroTriggerPill
                lang={lang}
                phase={pomoPhase}
                running={pomoRunning}
                remainingSec={pomoRemainingSec}
                totalSec={pomoTotalSec}
                open={pomoOpen}
                variant="mobile"
                ambientActive={pomoAmbientActive}
                onToggleOpen={() => setPomoOpen(v => !v)}
              />
              <button
                type="button"
                data-tour="mobile-quick"
                className={`mobile-icon-btn${mobileQuickOpen ? ' active' : ''}`}
                aria-label="表情动作"
                onClick={() => setMobileQuickOpen(v => !v)}
              >
                ✨
              </button>
              <button
                type="button"
                data-tour="mobile-overlay"
                className="mobile-icon-btn"
                aria-label="桌面悬浮窗与语音"
                onClick={() => setMobileSettingsOpen(true)}
              >
                🪟
              </button>
              <button
                type="button"
                data-tour="mobile-menu"
                className="mobile-icon-btn"
                aria-label="菜单"
                onClick={() => setMobileMenuOpen(true)}
              >
                ☰
              </button>
            </div>
          </div>
        )}
        {SHOW_UI && !overlayMode && mobileQuickOpen && (
          <div className="mobile-quick-tray" onPointerDown={e => e.stopPropagation()}>
            <div className="mobile-quick-row">
              {(['smile', 'shy', 'smug', 'smirk', 'surprise', 'pout', 'angry', 'teary', 'dark', 'neutral'] as const).map(id => (
                <button
                  key={id}
                  type="button"
                  className={expr === id ? 'on' : ''}
                  onClick={() => setExpr(id)}
                >
                  {localizeExpressionLabel(id, EXPRESSIONS[id]?.label ?? id, lang)}
                </button>
              ))}
            </div>
            <div className="mobile-quick-row">
              {(['flutter', 'tilt', 'tiltL', 'nod', 'shake', 'lean', 'yura', 'sigh'] as const).map(id => (
                <button
                  key={id}
                  type="button"
                  className={activeMotion === id ? 'on' : ''}
                  onClick={() => driver.playMotion(id)}
                >
                  {localizeMotionLabel(id, MOTIONS[id]?.label ?? id, lang)}
                </button>
              ))}
            </div>
          </div>
        )}
        {SHOW_UI && (
          <div className="stage-toolbar" onPointerDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
            <button type="button" className="toolbar-btn primary" onClick={() => setImportOpen(true)} title={t.importModel}>
              {t.importModel}
            </button>
            <button type="button" data-tour="persona" className="toolbar-btn" onClick={() => setPersonaOpen(true)} title={t.personaStudio}>
              {t.personaStudio}
            </button>
            <button type="button" data-tour="history" className="toolbar-btn" onClick={() => setHistoryOpen(true)} title={t.chatHistory}>
              {t.chatHistory}
            </button>
            <button type="button" data-tour="harness" className="toolbar-btn" onClick={() => setHarnessOpen(true)} title={t.openHarnessSettings}>
              ⚡ {harnessKind === 'openai-compatible' ? 'API' : harnessKind}
            </button>
            <div className="lang-switch" role="group" aria-label="Language">
              {UI_LANGUAGES.map(l => (
                <button
                  key={l.code}
                  type="button"
                  className={lang === l.code ? 'on' : ''}
                  onClick={() => changeLanguage(l.code)}
                  title={l.label}
                >
                  {l.short}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="toolbar-btn icon-help"
              onClick={startTour}
              title={t.tourTriggerTitle}
              aria-label={t.tourTriggerTitle}
            >
              ?
            </button>
            {!overlayMode && (
              <PomodoroTriggerPill
                lang={lang}
                phase={pomoPhase}
                running={pomoRunning}
                remainingSec={pomoRemainingSec}
                totalSec={pomoTotalSec}
                open={pomoOpen}
                variant="desktop"
                ambientActive={pomoAmbientActive}
                onToggleOpen={() => setPomoOpen(v => !v)}
              />
            )}
          </div>
        )}
        {pomoImmersiveActive && (
          <PomodoroFocusHud
            lang={lang}
            phase={pomoPhase}
            running={pomoRunning}
            remainingSec={pomoRemainingSec}
            totalSec={pomoTotalSec}
            ambientKind={pomoSettings.ambientKind}
            open={pomoOpen}
            onPauseToggle={togglePomodoroPause}
            onSkipPhase={() => completeCurrentPomodoroPhase(true)}
            onToggleOpen={() => setPomoOpen(v => !v)}
            onPeekToolbar={() => setPomoImmersivePeek(true)}
          />
        )}
        {SHOW_UI && !overlayMode && (
          <PomodoroPanel
            lang={lang}
            open={pomoOpen}
            phase={pomoPhase}
            running={pomoRunning}
            remainingSec={pomoRemainingSec}
            totalSec={pomoTotalSec}
            settings={pomoSettings}
            stats={pomoStats}
            immersiveActive={pomoImmersiveActive}
            onClose={() => setPomoOpen(false)}
            onStartFocus={startPomodoroFocus}
            onPauseToggle={togglePomodoroPause}
            onSkipPhase={() => completeCurrentPomodoroPhase(true)}
            onAbandon={abandonPomodoro}
            onUpdateSettings={updatePomodoroSettings}
            onPreviewChime={previewPomodoroChime}
          />
        )}
        {talk?.blocked && <div className="status">{t.clickEnableAudio}</div>}
        {(progress || error) && <div className="status">{error ?? progress}</div>}
        {showDialogueStack && (
          <div className={`dialogue-stack${SHOW_CHAT ? ' above-chat' : ''}`}>
            {activeUserText && (
              <div
                className={`dialogue-user-bubble${chatBusy && !hasCharCaption ? ' waiting-reply' : ''}`}
                onPointerDown={e => e.stopPropagation()}
                onClick={e => e.stopPropagation()}
              >
                <span className="dialogue-user-label">{t.you}</span>
                <div className="dialogue-user-text">{activeUserText}</div>
              </div>
            )}
            {hasCharCaption && activeCaption && (
              <div
                className={`dialogue-box${talk?.playing ? ' speaking' : isStreaming ? ' is-streaming' : ' waiting-click'}`}
                role="status"
                aria-live="polite"
                title={talk?.playing ? t.doubleClickSkipHint : isStreaming ? t.chatStreaming : t.clickCloseCaption}
                onPointerDown={e => e.stopPropagation()}
                onClick={e => {
                  e.stopPropagation();
                  if (!talk?.playing && !isStreaming) dismissCaption();
                }}
                onDoubleClick={e => {
                  e.stopPropagation();
                  if (talk?.playing) skipSpeech();
                }}
              >
                {activeCaption.speaker && <div className="dialogue-speaker">{activeCaption.speaker}</div>}
                <div className="dialogue-body">
                  {activeCaption.text ? (
                    parseDialogueSegments(activeCaption.text).map((seg, i) =>
                      seg.kind === 'narration'
                        ? <span key={i} className="dialogue-narration">{seg.text}</span>
                        : <span key={i} className="dialogue-speech">{seg.text}</span>
                    )
                  ) : (
                    <span className="dialogue-narration">{t.chatStreaming}</span>
                  )}
                  {isStreaming && <span className="dialogue-streaming-cursor" aria-hidden="true" />}
                </div>
                <div className="dialogue-footer">
                  {Boolean(activeCaption.textOnly) && (
                    <span className="dialogue-text-only-hint">{t.textOnlyCaptionHint}</span>
                  )}
                  {!chatBusy && !isStreaming && !isMobileStandaloneMode() && (
                    <button
                      type="button"
                      className="mini dialogue-regen-btn"
                      title="删除最后一条回复并重新生成"
                      onClick={e => {
                        e.stopPropagation();
                        void sendChat(undefined, { regenerate: true });
                      }}
                    >
                      ↻ 重新生成
                    </button>
                  )}
                  {talk?.playing ? (
                    <button
                      type="button"
                      className="mini dialogue-skip-btn"
                      onClick={e => { e.stopPropagation(); skipSpeech(); }}
                    >
                      ⏭ {t.skipSpeech}
                    </button>
                  ) : isStreaming ? (
                    <span className="dialogue-streaming-hint">{t.chatStreaming}</span>
                  ) : (
                    <span className="dialogue-continue">{t.clickContinue}</span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
        {SHOW_CHAT && (
          <form
            data-tour="chat"
            className={`chat-bar${chatDragOver ? ' drag-over' : ''}${attachments.length > 0 ? ' has-meta' : ''}`}
            onPointerDown={e => e.stopPropagation()}
            onWheel={e => e.stopPropagation()}
            onDragOver={e => {
              if (e.dataTransfer.types.includes('Files')) {
                e.preventDefault();
                e.stopPropagation();
                if (!chatDragOver) setChatDragOver(true);
              }
            }}
            onDragLeave={e => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setChatDragOver(false);
              }
            }}
            onDrop={e => {
              if (e.dataTransfer.types.includes('Files')) {
                e.preventDefault();
                e.stopPropagation();
                setChatDragOver(false);
                void uploadChatFiles(Array.from(e.dataTransfer.files));
              }
            }}
            onSubmit={e => { e.preventDefault(); void sendChat(); }}
          >
            {attachments.length > 0 && (
              <div className="chat-chips-row">
                {attachments.map(att => (
                  <span key={att.id} className={`chat-chip att-chip${att.uploading ? ' uploading' : ''}`} title={`${att.name} (${formatShortSize(att.size)})`}>
                    {att.previewUrl ? (
                      <img src={att.previewUrl} alt="" className="chat-chip-thumb" />
                    ) : (
                      <span className="chat-chip-icon">📎</span>
                    )}
                    <span className="chat-chip-name">{att.name}</span>
                    <span className="chat-chip-size">{att.uploading ? '上传中…' : formatShortSize(att.size)}</span>
                    <button
                      type="button"
                      className="chat-chip-remove"
                      aria-label={`移除 ${att.name}`}
                      onClick={() => removeAttachment(att.id)}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
            {chatBusy && harnessKind !== 'openai-compatible' && (
              <div className="chat-progress-bar" role="status" aria-live="polite">
                <span className="chat-progress-dot" aria-hidden="true" />
                <span className="chat-progress-text">{t.chatThinking}</span>
                <span className="chat-progress-elapsed">{busyElapsedSec}s</span>
              </div>
            )}
            <div className="chat-bar-row">
              <input
                ref={chatFileInputRef}
                type="file"
                multiple
                style={{ display: 'none' }}
                onChange={e => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  void uploadChatFiles(files);
                }}
              />
              <button
                type="button"
                className="chat-tool-btn"
                disabled={chatBusy}
                title="上传文件或图片（也支持拖拽或 Ctrl+V 粘贴截图）"
                aria-label="上传附件"
                onClick={() => chatFileInputRef.current?.click()}
              >
                +
              </button>
              {speechSupported && (
                <button
                  type="button"
                  className={`chat-mic${micListening ? ' recording' : ''}`}
                  disabled={chatBusy}
                  aria-pressed={micListening}
                  aria-label={micListening ? t.micStopTitle : t.micStartTitle}
                  title={micListening ? t.micStopTitle : t.micStartTitle}
                  onPointerDown={isNativeAndroid() ? undefined : onMicPointerDown}
                  onPointerUp={isNativeAndroid() ? undefined : onMicPointerUp}
                  onPointerCancel={isNativeAndroid() ? undefined : onMicPointerUp}
                  onClick={e => {
                    if (isNativeAndroid()) {
                      if (!micListening) startVoiceInput();
                      return;
                    }
                    // Keyboard activation fallback (Enter/Space) when pointer events don't fire
                    if (e.detail === 0) {
                      if (micListening) stopVoiceInput();
                      else startVoiceInput();
                    }
                  }}
                >
                  {micListening ? '🎙️' : '🎤'}
                </button>
              )}
              <input
                ref={chatInputRef}
                type="text"
                className="chat-input"
                value={chatInput}
                disabled={chatBusy}
                placeholder={micListening ? t.micListening : chatBusy ? t.chatThinking : (isMobileStandaloneMode() ? '和芙兰聊点什么…' : t.chatPlaceholder)}
                onPaste={handleChatPaste}
                onChange={e => setChatInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'ArrowUp' && !chatInput && lastSentMsgRef.current) {
                    e.preventDefault();
                    setChatInput(lastSentMsgRef.current);
                  }
                }}
              />
              {chatBusy ? (
                <button type="button" className="chat-stop" onClick={abortChat}>
                  ■ {t.stopWaiting}
                </button>
              ) : (
                <button
                  type="submit"
                  className="chat-send"
                  disabled={(!chatInput.trim() && attachments.length === 0) || attachments.some(a => a.uploading)}
                >
                  {t.send}
                </button>
              )}
              <div className="chat-vol" title={t.volumeLabel}>
                <button
                  type="button"
                  className="chat-mute"
                  title={muted ? t.unmuteAudio : t.muteAudio}
                  aria-label={muted ? t.unmuteAudio : t.muteAudio}
                  onClick={() => setMuted(m => !m)}
                >
                  {muted || volume <= 0 ? '🔇' : '🔊'}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  aria-label={t.volumeLabel}
                  onChange={e => {
                    const v = Number(e.target.value);
                    setVolume(v);
                    if (v > 0 && muted) setMuted(false);
                  }}
                />
              </div>
              <button type="button" className="chat-reset" title={t.chatHistory} onClick={() => setHistoryOpen(true)}>
                💬
              </button>
              <button type="button" className="chat-reset" disabled={chatBusy} title={t.newChat} onClick={() => void resetChat()}>
                {t.newChat}
              </button>
            </div>
            {chatError && (
              <div className="chat-error">
                <span className="chat-error-text">{chatError}</span>
                <div className="chat-error-actions">
                  {lastFailedMsgRef.current && (
                    <button
                      type="button"
                      className="mini"
                      disabled={chatBusy}
                      onClick={() => void sendChat(lastFailedMsgRef.current!)}
                    >
                      {t.retrySend}
                    </button>
                  )}
                  <button
                    type="button"
                    className="mini"
                    onClick={() => setHarnessOpen(true)}
                  >
                    {t.openHarnessSettings}
                  </button>
                </div>
              </div>
            )}
          </form>
        )}
        {SHOW_UI && bgChoice !== 'none' && <div className="hud">
          {activeMotion ? `${localizeMotionLabel(activeMotion, rigMotions[activeMotion]?.label ?? MOTIONS[activeMotion]?.label ?? IDLE_MOTIONS[activeMotion]?.label ?? activeMotion, lang)} · ` : ''}
          {live.__fps ? `${live.__fps} fps` : ''}
        </div>}
      </div>

      {/* beside the stage, not in it: a click here must not reach the figure. The closed menu stays mounted (sound, scroll, open sections). */}
      {SHOW_UI && (
        <button className="menu-toggle" aria-expanded={menuOpen} aria-controls="menu" onClick={() => setMenuOpen(o => !o)}>
          {menuOpen ? t.closeMenu : t.openMenu}
        </button>
      )}
      {SHOW_UI && <aside id="menu" className="panel" hidden={!menuOpen}>
        <div className="panel-mobile-head">
          <button type="button" className="panel-mobile-back" onClick={() => setMenuOpen(false)}>
            ← 返回舞台
          </button>
          <span className="panel-mobile-title">画面与高级参数</span>
          <button type="button" className="panel-mobile-close" onClick={() => setMenuOpen(false)} aria-label={t.closeMenu}>
            ✕
          </button>
        </div>
        <h1>Layered Avatar Studio <small>{t.stageLabel} · {loaded ? rigSourceLabels[loaded.rigSource] : t.loading}</small></h1>
        <div className="panel-tabs" role="tablist" aria-label="Panel Mode">
          <button
            type="button"
            role="tab"
            aria-selected={panelTab === 'companion'}
            className={panelTab === 'companion' ? 'on' : ''}
            onClick={() => setPanelTab('companion')}
          >
            {t.panelTabCompanion}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={panelTab === 'debug'}
            className={panelTab === 'debug' ? 'on' : ''}
            onClick={() => setPanelTab('debug')}
          >
            {t.panelTabDebug}
          </button>
        </div>

        {panelTab === 'companion' ? (
          <>
            <div className="row" data-model>
              <span className="lbl">{t.modelLabel}</span>
              <select value={model} title={t.modelSelectTitle} onChange={e => openModel(e.target.value)}>
                {models.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
              <button className="mini" onClick={() => setImportOpen(true)} title={t.importModel}>{t.importShort}</button>
            </div>
            {loaded?.staleReport && (
              <p className="rig-stale-warning" role="alert" data-rig-stale="true">
                {t.rigStaleWarningPrefix}{loaded.staleReport.reasons.join(' / ')}{t.rigStaleWarningMid}<code>npm run export-rig -- models/{model}</code>{t.rigStaleWarningSuffix}
              </p>
            )}

            <section>
              <h2>{t.displaySettings}</h2>
              <div className="row wrap">
                <button onClick={() => preset('upper')}>{t.presetUpper}</button>
                <button onClick={() => preset('full')}>{t.presetFull}</button>
                <button onClick={() => preset('face')}>{t.presetFace}</button>
                <button onClick={() => preset('upper')} title={t.resetViewTitle}>{t.resetView}</button>
              </div>
              <div className="row wrap">
                <span className="lbl">{t.bgLabel}</span>
                {bgLabels.filter(([k]) => k !== 'art' || artIds.length > 0).map(([k, label, title]) => (
                  <button key={k} data-bg={k} className={bgChoice === k ? 'on' : ''} title={title} onClick={() => pickBg(k)}>{label}</button>
                ))}
              </div>
              <div className="row wrap" data-bg-image>
                <span className="lbl">{t.bgImageLabel}</span>
                <button onClick={() => bgInput.current?.click()} title={t.bgImageImportTitle}>{t.bgImageImport}</button>
                <input ref={bgInput} type="file" accept="image/*" style={{ display: 'none' }}
                  onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void loadBgImage(f); }} />
                {bgImage && (
                  <button className={imageShown ? 'on' : ''} title={t.bgImageToggleTitle(bgImageDisplayName(bgImage))} onClick={() => setBgImageOn(on => !on)}>{imageShown ? t.bgImageOn : t.bgImageOff}</button>
                )}
              </div>
              <ul className="bg-list" data-bg-list>
                {[...BG_PRESETS, ...imported].map(p => {
                  const displayName = bgImageDisplayName(p);
                  return (
                    <li key={p.url}>
                      <button className={imageShown && bgImage === p ? 'on' : ''} title={t.bgSetImageTitle(displayName)} onClick={() => void showBgImage(p)}>
                        <img src={p.url} alt="" draggable={false} /><span>{displayName}</span>
                      </button>
                      {!BG_PRESETS.includes(p) && (
                        <button className="mini" aria-label={t.bgDeleteAria(displayName)} title={t.bgDeleteTitle} onClick={() => deleteBgImage(p)}>{t.bgDelete}</button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {imported.length > 0 && <p className="hint">{t.bgImportedHint}</p>}
              <div className="row" data-bg-fit>
                <span className="lbl">{t.bgFitLabel}</span>
                {bgFits.map(([k, label, title]) => (
                  <button key={k} className={bgFit === k ? 'on' : ''} disabled={!bgImage} title={bgImage ? title : t.bgFitDisabledTitle} onClick={() => setBgFit(k)}>{label}</button>
                ))}
              </div>
              {bgStatus && <p className="rig-status">{bgStatus}</p>}
              <div className="row" data-brightness>
                <span className="lbl">{t.brightnessLabel}</span>
                <input type="range" min={0.7} max={1.3} step={0.01} value={brightness} title={t.brightnessTitle} onChange={e => setBrightness(+e.target.value)} />
                <span className="val">{brightness.toFixed(2)}</span>
                <button className="mini" disabled={brightness === 1} onClick={() => setBrightness(1)} title={t.brightnessResetTitle}>{t.resetBtn}</button>
              </div>
              <p className="hint">{t.stageHint(canHop)}</p>
            </section>

            <section>
              <h2>{t.expressions}</h2>
              <div className="row wrap">
                <button className={expr === null ? 'on' : ''} onClick={() => setExpr(null)}>{t.exprNone}</button>
                {Object.entries(rigExpressions).map(([k, e]) => (
                  <button key={k} className={expr === k ? 'on' : ''} onClick={() => setExpr(k)}>{localizeExpressionLabel(k, e.label, lang)}</button>
                ))}
              </div>
              {loaded?.rig.parts.some(p => p.id === 'sweat_big') && (
                <div className="row wrap" data-sweat>
                  <span className="lbl">{t.sweatLabel}</span>
                  {(['big', 'small'] as const).map(k => (
                    <button key={k} className={wet[k] ? 'on' : ''} onClick={() => setWet(w => ({ ...w, [k]: !w[k] }))}>{k === 'big' ? t.sweatBig : t.sweatSmall}</button>
                  ))}
                </div>
              )}
            </section>

            <section>
              <h2>
                {t.quickActionsSection}
                {activeMotion && <button className="mini" onClick={() => driver.stopMotion()}>{t.stopBtn}</button>}
              </h2>
              <div className="row wrap">
                <button onClick={() => driver.blink()}>{t.blinkBtn}</button>
                {primaryMotions.map(m => (
                  <button
                    key={m.id}
                    className={activeMotion === m.id ? 'on' : ''}
                    onClick={() => driver.playMotion(m.id)}
                  >{localizeMotionLabel(m.id, m.label, lang)}</button>
                ))}
              </div>
            </section>

            <section>
              <h2>{t.aiPersonaMemory}</h2>
              <div className="row wrap">
                <button onClick={() => setHarnessOpen(true)}>{t.openHarnessSettings}</button>
                <button onClick={() => setPersonaOpen(true)}>{t.openPersonaStudio}</button>
                <button onClick={() => setHistoryOpen(true)}>{t.openHistory}</button>
              </div>
              {speechSupported && (
                <div className="row wrap">
                  <label className="chk">
                    <input
                      type="checkbox"
                      checked={voiceAutoSend}
                      onChange={e => setVoiceAutoSend(e.target.checked)}
                    />{' '}
                    {t.micAutoSendLabel}
                  </label>
                </div>
              )}
              {availableModels.length > 0 && harnessKind === 'antigravity' && (
                <>
                  <label className="row">
                    <span className="lbl">{t.chatModelLabel}</span>
                    <select
                      value={chatModel}
                      title={t.chatModelTitle}
                      onChange={e => void saveModelConfig({ chatModel: e.target.value })}
                    >
                      <option value="">{t.followCliDefault}</option>
                      {availableModels.map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </label>
                  <label className="row">
                    <span className="lbl">{t.summaryModelLabel}</span>
                    <select
                      value={summaryModel}
                      title={t.summaryModelTitle}
                      onChange={e => void saveModelConfig({ summaryModel: e.target.value })}
                    >
                      <option value="">{t.reuseMainModel}</option>
                      {availableModels.map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </label>
                </>
              )}
              <div className="row wrap">
                <span className="hint" style={{ margin: 0, flex: 1 }}>
                  {t.engineStatusLine(harnessKind, chatTurns, memoryUpdating)}
                </span>
                <button className="mini" onClick={() => void triggerConsolidateMemory()}>{t.consolidateMemory}</button>
              </div>
              {modelSaveStatus && <p className="rig-status">{modelSaveStatus}</p>}
            </section>

            <section>
              <h2>
                {lang === 'en' ? 'Idle Chatter & Persona Bank' : lang === 'ja' ? '閑置ひとりごと・人格セリフ' : '闲置碎碎念与人设台词'}
                <button
                  type="button"
                  className="mini"
                  disabled={chatterBusy}
                  onClick={() => void triggerIdleChatter(true)}
                >
                  {lang === 'en' ? 'Say Now' : lang === 'ja' ? '今すぐ話す' : '立刻说一句'}
                </button>
              </h2>
              <div className="row wrap">
                <label className="chk">
                  <input
                    type="checkbox"
                    checked={idleChatter.enabled}
                    onChange={e => updateIdleChatterSettings({ enabled: e.target.checked })}
                  />{' '}
                  {lang === 'en' ? 'Enable idle chatter' : lang === 'ja' ? '閑置ひとりごとを有効化' : '开启闲置碎碎念'}
                </label>
                <label className="chk">
                  <input
                    type="checkbox"
                    checked={idleChatter.silent}
                    onChange={e => updateIdleChatterSettings({ silent: e.target.checked })}
                  />{' '}
                  {lang === 'en' ? 'Subtitle only (silent)' : lang === 'ja' ? '字幕のみ（無音）' : '仅字幕与表情（不朗读）'}
                </label>
              </div>
              <div className="row wrap">
                <span className="lbl">{lang === 'en' ? 'Source' : lang === 'ja' ? '生成方式' : '内容来源'}</span>
                {([
                  ['preset', lang === 'en' ? 'Persona Bank (Offline)' : lang === 'ja' ? '台詞バンク（オフライン）' : '人设台词库（离线零消耗）'],
                  ['ai-live', lang === 'en' ? 'AI Live' : lang === 'ja' ? 'AI リアルタイム' : 'AI 实时现编'],
                ] as [IdleChatterMode, string][]).map(([modeKey, label]) => (
                  <button
                    key={modeKey}
                    type="button"
                    className={idleChatter.mode === modeKey ? 'on' : ''}
                    onClick={() => updateIdleChatterSettings({ mode: modeKey })}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="row">
                <span className="lbl">{lang === 'en' ? 'Interval' : lang === 'ja' ? '間隔(分)' : '触发间隔'}</span>
                <input
                  type="range"
                  min={1}
                  max={30}
                  step={1}
                  value={idleChatter.intervalMin}
                  onChange={e => updateIdleChatterSettings({ intervalMin: +e.target.value })}
                />
                <span className="val">{idleChatter.intervalMin}m</span>
              </div>
              <div className="row wrap">
                <button
                  type="button"
                  className="on"
                  disabled={generatingChatterBank}
                  onClick={() => void generatePersonaChatterBank()}
                >
                  ✨ {generatingChatterBank
                    ? (lang === 'en' ? 'Generating…' : lang === 'ja' ? '生成中…' : 'AI 正在按人设生成…')
                    : (lang === 'en' ? 'AI Generate from Current Persona' : lang === 'ja' ? '現在の人格から AI 生成' : '根据现有人设 AI 生成台词库')}
                </button>
                {customChatterBank.length > 0 && (
                  <>
                    <button type="button" className="mini" onClick={() => setChatterPreviewOpen(v => !v)}>
                      {chatterPreviewOpen
                        ? (lang === 'en' ? 'Hide Bank' : lang === 'ja' ? '閉じる' : '收起台词')
                        : (lang === 'en' ? `View (${customChatterBank.length})` : lang === 'ja' ? `確認 (${customChatterBank.length})` : `查看已生成 (${customChatterBank.length}条)`)}
                    </button>
                    <button type="button" className="mini" onClick={() => void resetChatterBank()}>
                      {lang === 'en' ? 'Reset Default' : lang === 'ja' ? '初期値に戻す' : '恢复默认'}
                    </button>
                  </>
                )}
              </div>
              {chatterStatus && <p className="rig-status">{chatterStatus}</p>}
              {chatterPreviewOpen && customChatterBank.length > 0 && (
                <ul className="chatter-bank-preview">
                  {customChatterBank.map((line, idx) => (
                    <li key={idx}>
                      <button
                        type="button"
                        className="chatter-preview-item"
                        onClick={() => void performCompanionLine(line, { silent: idleChatter.silent })}
                        title={lang === 'en' ? 'Click to preview' : lang === 'ja' ? 'クリックで試聴' : '点击试听演绎'}
                      >
                        <span className="chatter-slot">{line.timeSlot ?? 'any'}</span>
                        <span className="chatter-text">{line.text}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="hint">
                {lang === 'en'
                  ? 'Automatically pauses during chat, speech, hidden tab, or Pomodoro Focus.'
                  : lang === 'ja'
                    ? '会話中・発話中・非表示・ポモドーロ集中中は自動で一時停止します。'
                    : '对话中、说话中、页面后台或番茄钟专注期间会自动暂停，绝不打扰。'}
              </p>
            </section>

            <section>
              <h2>{t.localSettingsSection}</h2>
              <div className="row wrap">
                {UI_LANGUAGES.map(l => (
                  <button key={l.code} className={lang === l.code ? 'on' : ''} onClick={() => changeLanguage(l.code)}>
                    {l.label}
                  </button>
                ))}
              </div>
              <div className="row wrap">
                <button className="mini" onClick={startTour}>{t.tourReplayBtn}</button>
                <button className="mini" onClick={() => void resetLocalSettings()}>{t.resetLocalSettings}</button>
              </div>
              {settingsStatus && <p className="rig-status">{settingsStatus}</p>}
              <p className="hint">{t.localSettingsHint}</p>
            </section>
          </>
        ) : (
          <>
            {loaded && (
              <p className="meta">
                {t.metaParts(loaded.rig.parts.length, loaded.rig.deformers.length)}
                {loaded.manifest.missing.length > 0 && <>{t.metaMissing(loaded.manifest.missing.length)}<span className="dim">{loaded.manifest.missing.join(', ')}</span></>}
              </p>
            )}

            <section>
              <h2>{t.debugDisplayExport}</h2>
              <div className="row wrap">
                <span className="lbl">{t.meshLabel}</span>
                <button className={showMesh ? 'on' : ''} onClick={() => setShowMesh(s => !s)}>
                  {showMesh ? t.onLabel : t.offLabel}
                </button>
                {selectedPart && (
                  <button className="mini" onClick={() => setSelectedPart(null)} title={t.deselectPartTitle}>
                    {t.selectedPartChip(selectedPart)}
                  </button>
                )}
              </div>
              <div className="row">
                <span className="lbl">{t.compareLabel}</span>
                {(['none', 'base', 'diff'] as Compare[]).map(c => (
                  <button key={c} className={compare === c ? 'on' : ''} onClick={() => setCompare(c)}>
                    {({ none: t.compareNone, base: t.compareBase, diff: t.compareDiff })[c]}
                  </button>
                ))}
              </div>
              <div className="row wrap">
                <span className="lbl">{t.pngLabel}</span>
                <button data-png="canvas" disabled={!loaded} onClick={() => void savePng('canvas')} title={t.pngCanvasTitle}>{t.pngCanvas}</button>
                <button data-png="view" disabled={!loaded} onClick={() => void savePng('view')} title={t.pngViewTitle}>{t.pngView}</button>
              </div>
              {pngStatus && <p className="rig-status">{pngStatus}</p>}
              <div className="row">
                <span className="lbl">{t.browGhostLabel}</span>
                <input type="range" min={0} max={1} step={0.05} value={browGhost} onChange={e => setBrowGhost(+e.target.value)} />
                <span className="val">{browGhost.toFixed(2)}</span>
              </div>
              <p className="hint">{t.expressionsHint}</p>
            </section>

            <section>
              <h2>{t.motionControl}</h2>
              <div className="row wrap">
                {TOGGLE_KEYS.map(k => (
                  <label key={k} className="chk">
                    <input
                      type="checkbox"
                      checked={Boolean(toggles[k])}
                      onChange={e => setToggles(cur => ({ ...cur, [k]: e.target.checked }))}
                    /> {toggleLabels[k]}
                  </label>
                ))}
              </div>
              <div className="row wrap">
                <button onClick={() => driver.blink()}>{t.blinkBtn}</button>
                <button onClick={() => {
                  setToggles({ breath: false, head: false, blink: false, gaze: false, physics: false, pointer: false, autoIdle: false });
                  setOverrides({});
                  setExpr(null);
                  setWet({ big: false, small: false });
                  driver.stopMotion();
                  driver.clearPointer();
                }}>{t.stopAllMotionBtn}</button>
                <button onClick={() => setToggles({ breath: true, head: true, blink: true, gaze: true, physics: true, pointer: true, autoIdle: false })}>{t.enableAllMotionBtn}</button>
                <button className={paused ? 'on' : ''} onClick={() => setPaused(p => !p)}>{paused ? t.resumeBtn : t.pauseBtn}</button>
              </div>
              <div className="row">
                <span className="lbl">{t.physIntensityLabel}</span>
                <input type="range" min={0} max={2} step={0.05} value={physIntensity} onChange={e => setPhysIntensity(+e.target.value)} />
                <span className="val">{physIntensity.toFixed(2)}</span>
              </div>
              <div className="row">
                <span className="lbl">{t.physWindLabel}</span>
                <input type="range" min={0} max={1} step={0.05} value={physWind} onChange={e => setPhysWind(+e.target.value)} />
                <span className="val">{physWind.toFixed(2)}</span>
              </div>
              <div className="row wrap">
                <span className="lbl">{t.idleMotionsLabel}</span>
                {idleMotions.map(m => (
                  <button
                    key={m.id}
                    className={`mini${activeMotion === m.id ? ' on' : ''}`}
                    onClick={() => driver.playMotion(m.id)}
                  >{localizeMotionLabel(m.id, m.label, lang)}</button>
                ))}
              </div>
            </section>

            <section>
              <h2>{t.lipSync}</h2>
              {!canTalk && <p className="hint">{t.noVowelLipSyncHint}</p>}
              <div className="row wrap">
                <button onClick={() => voiceInput.current?.click()}>{t.selectVoiceFiles}</button>
                {canTalk && (
                  <label className="chk">
                    <input type="checkbox" checked={voiceVowels} onChange={e => { voiceAudio.current?.pause(); setVoiceVowels(e.target.checked); }} /> {t.voiceVowelsLabel}
                  </label>
                )}
                <input ref={voiceInput} data-voice-files type="file" multiple accept=".wav,.mp3,.m4a,.ogg,.json,audio/*,application/json" style={{ display: 'none' }}
                  onChange={e => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void handleVoiceFiles(files); }} />
              </div>
              {voice.timeline && voice.url && (
                <audio ref={voiceAudio} src={voice.url} controls style={{ width: '100%' }} onPlay={startVoice} onPause={() => driver.stopSpeaking()} onEnded={() => driver.stopSpeaking()} />
              )}
              {voiceStatus && <p className="hint">{voiceStatus}</p>}
              {TALK && (
                <p className="hint" data-talk>
                  {t.autoTalkPrefix}{talk?.playing ? t.autoTalkPlaying(talk.playing) : talk?.offline ? t.autoTalkOffline : t.autoTalkStandby}
                  {talk?.playing && <button type="button" className="mini" style={{ marginLeft: 8 }} onClick={skipSpeech}>{t.skipSpeech}</button>}
                </p>
              )}
            </section>

            {loaded && (
              <section>
                <h2>{t.rigExport}</h2>
                <div className="row wrap">
                  <button onClick={handleExportRigDownload}>{t.exportRigBtn}</button>
                  <button onClick={() => fileInputRef.current?.click()}>{t.importRigBtn}</button>
                  <button className="mini" onClick={handleResetToAutoRig}>{t.restoreDefaultsBtn}</button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    style={{ display: 'none' }}
                    onChange={handleImportFileChange}
                  />
                </div>
                {rigStatus && <p className="rig-status">{rigStatus}</p>}
                <p className="hint">
                  {t.rigExportHintPrefix}<code>npm run export-rig -- models/{model}</code>{t.rigExportHintSuffix}
                </p>
                <details>
                  <summary>{t.manualTuningSummary}</summary>
                  {TUNING_SLIDERS.map(s => {
                    const val = autoRigOpt[s.key] ?? DEFAULT_AUTORIG[s.key] ?? 0;
                    return (
                      <div key={s.key} className="param">
                        <span className="pl" title={s.key}>{TUNING_SLIDER_LABELS[lang][s.key] ?? s.key}</span>
                        <input
                          type="range"
                          min={s.min}
                          max={s.max}
                          step={s.step}
                          value={val}
                          onChange={e => applyAutoRigPatch({ [s.key]: +e.target.value })}
                        />
                        <span className="val">{Number(val).toFixed(2)}</span>
                      </div>
                    );
                  })}
                </details>
              </section>
            )}

            {loaded && (
              <section>
                <h2>
                  {t.partsLayers} ({sortedParts.length})
                  {[...hidden].some(id => !artIds.includes(id)) && <button className="mini" onClick={() => setHidden(h => new Set([...h].filter(id => artIds.includes(id))))}>{t.showAllParts}</button>}
                  {selectedPart && <button className="mini" onClick={() => setSelectedPart(null)}>{t.deselectPart}</button>}
                </h2>
                {selectedPartObj && (
                  <div className="part-detail">
                    <div><strong>{selectedPartObj.id}</strong> (z={selectedPartObj.zIndex}, {t.partMeshLabel(selectedPartObj.mesh.cols, selectedPartObj.mesh.rows)})</div>
                    <div className="dim">
                      {t.partParentLabel}{(deformerChains.get(selectedPartObj.id) ?? []).join(' → ') || t.noneLabel}
                      {selectedPartObj.clipTo ? `${t.partClipToLabel}${selectedPartObj.clipTo}` : ''}
                    </div>
                  </div>
                )}
                <details open>
                  <summary>{t.partsListSummary}</summary>
                  <div className="parts">
                    {sortedParts.map(p => {
                      const isSel = selectedPart === p.id;
                      const chain = deformerChains.get(p.id) ?? [];
                      return (
                        <div
                          key={p.id}
                          className={`part-row${isSel ? ' selected' : ''}${hidden.has(p.id) ? ' is-hidden' : ''}`}
                          onClick={() => setSelectedPart(cur => (cur === p.id ? null : p.id))}
                          title={`deformer: ${chain.join(' → ') || 'none'}${p.clipTo ? ` | clipTo: ${p.clipTo}` : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={!hidden.has(p.id)}
                            onClick={e => e.stopPropagation()}
                            onChange={e => setHidden(h => {
                              const n = new Set(h);
                              if (e.target.checked) n.delete(p.id); else n.add(p.id);
                              return n;
                            })}
                          />
                          <span className="z">{p.zIndex}</span>
                          <span className="pname">{p.id}</span>
                          <span className="pgrid">{p.mesh.cols}×{p.mesh.rows}</span>
                          <span className="pdef">{p.deformer ?? '—'}</span>
                        </div>
                      );
                    })}
                  </div>
                </details>
                <details>
                  <summary>{t.autoRigNotesSummary}</summary>
                  <ul className="notes">{loaded.rig.notes?.map(n => <li key={n}>{n}</li>)}</ul>
                </details>
              </section>
            )}

            <section>
              <h2>{t.paramControls} <button className="mini" onClick={() => setOverrides({})}>{t.clearManualOverrides}</button></h2>
              <p className="hint">{t.paramControlsHint}</p>
              {GROUPS.map(g => {
                const list = PARAMS.filter(p => p.group === g);
                const primary = list.filter(p => !p.id.includes('#'));
                const segments = list.filter(p => p.id.includes('#'));
                const renderParam = (p: (typeof PARAMS)[number]) => {
                  const manual = p.id in overrides;
                  const lim = loaded?.rig.paramLimits?.[p.id];
                  const shown = (v: number) => (lim ? softLimit(v, ...lim) : v);
                  const min = shown(p.min), max = shown(p.max);
                  const val = manual ? shown(overrides[p.id]) : live[p.id] ?? p.def;
                  return (
                    <div key={p.id} className={`param ${manual ? 'manual' : ''}`} onDoubleClick={() => setOverride(p.id, null)}>
                      <span className="pl" title={p.id}>{localizeParamLabel(p.id, p.label, lang)}</span>
                      <input type="range" min={min} max={max} step={lim ? 'any' : (p.max - p.min) / 200} value={val}
                        onChange={e => setOverride(p.id, lim ? Math.min(p.max, Math.max(p.min, softLimitInput(+e.target.value, ...lim))) : +e.target.value)} />
                      <span className="val">{val.toFixed(2)}</span>
                    </div>
                  );
                };
                return (
                  <details key={g} open={['头部', '身体', '眼睛', '眉毛'].includes(g)}>
                    <summary>{localizeParamGroup(g, lang)}</summary>
                    {primary.map(renderParam)}
                    {segments.length > 0 && (
                      <details>
                        <summary>{t.segmentPhysicsSummary(segments.length)}</summary>
                        {segments.map(renderParam)}
                      </details>
                    )}
                  </details>
                );
              })}
            </section>
          </>
        )}
      </aside>}

      <ModelImportModal
        open={importOpen}
        lang={lang}
        currentModel={model}
        installedModels={models}
        onClose={() => setImportOpen(false)}
        onModelImported={(modelId, nextModels) => {
          setModels(nextModels);
          setImportOpen(false);
          // Default newly imported model to its built-in background artwork (bg=art)
          try {
            localStorage.setItem(`las.bg.${modelId}`, 'art');
          } catch { /* ignore */ }
          if (modelId !== model) openModel(modelId);
          else location.reload();
        }}
      />
      <PersonaStudioModal
        open={personaOpen}
        model={model}
        lang={lang}
        onClose={() => setPersonaOpen(false)}
        onSaved={() => void refreshChatStatus()}
      />
      <HarnessSettingsModal
        open={harnessOpen}
        lang={lang}
        onClose={() => setHarnessOpen(false)}
        onSaved={cfg => {
          setHarnessKind(cfg.kind);
          void refreshChatStatus();
        }}
      />
      <ChatHistoryModal
        open={historyOpen}
        model={model}
        lang={lang}
        onClose={() => setHistoryOpen(false)}
        onConsolidate={() => void triggerConsolidateMemory()}
      />
      <OnboardingTour
        open={tourOpen}
        steps={tourSteps}
        lang={lang}
        hideKeyboardHint={isMobileLayout}
        onStepChange={handleTourStepChange}
        onClose={handleTourClose}
      />
      <MobileSettingsModal
        open={mobileSettingsOpen}
        model={model}
        onClose={() => setMobileSettingsOpen(false)}
        onConnectionChanged={() => {
          setRemoteModeActive(getConnectionConfigSync().mode === 'remote');
          void refreshChatStatus();
        }}
      />
      {mobileMenuOpen && (
        <div className="mobile-sheet-backdrop" onClick={() => setMobileMenuOpen(false)} onPointerDown={e => e.stopPropagation()}>
          <div className="mobile-sheet" onClick={e => e.stopPropagation()}>
            <div className="mobile-sheet-handle" />
            <div className="mobile-sheet-title">
              <h3>✨ {model === 'flandre' ? '芙兰朵露 · 控制中心' : `${model} · 控制中心`}</h3>
              <button type="button" className="mini" onClick={() => setMobileMenuOpen(false)}>关闭</button>
            </div>
            <div className="mobile-sheet-grid">
              <button
                type="button"
                className="mobile-sheet-card accent"
                onClick={() => { setMobileMenuOpen(false); setHarnessOpen(true); }}
              >
                <span className="mobile-sheet-card-icon">⚡</span>
                <span className="mobile-sheet-card-label">AI 引擎与 API</span>
                <span className="mobile-sheet-card-sub">DeepSeek / OpenAI / Gemini</span>
              </button>
              <button
                type="button"
                className="mobile-sheet-card accent"
                onClick={() => { setMobileMenuOpen(false); setMobileSettingsOpen(true); }}
              >
                <span className="mobile-sheet-card-icon">🪟</span>
                <span className="mobile-sheet-card-label">悬浮窗 · 语音 · 联机</span>
                <span className="mobile-sheet-card-sub">桌宠悬浮窗 / Edge-TTS / 电脑端</span>
              </button>
              <button
                type="button"
                className="mobile-sheet-card"
                onClick={() => { setMobileMenuOpen(false); setPersonaOpen(true); }}
              >
                <span className="mobile-sheet-card-icon">🎭</span>
                <span className="mobile-sheet-card-label">人设工坊</span>
                <span className="mobile-sheet-card-sub">角色性格 / 声线 / 预设模板</span>
              </button>
              <button
                type="button"
                className="mobile-sheet-card"
                onClick={() => { setMobileMenuOpen(false); setHistoryOpen(true); }}
              >
                <span className="mobile-sheet-card-icon">💬</span>
                <span className="mobile-sheet-card-label">聊天记录与记忆</span>
                <span className="mobile-sheet-card-sub">三层长期记忆 / 历史回放</span>
              </button>
              <button
                type="button"
                className="mobile-sheet-card"
                onClick={() => { setMobileMenuOpen(false); setImportOpen(true); }}
              >
                <span className="mobile-sheet-card-icon">📦</span>
                <span className="mobile-sheet-card-label">模型管理 / 导入</span>
                <span className="mobile-sheet-card-sub">导入 .zip 模型包</span>
              </button>
              <button
                type="button"
                className="mobile-sheet-card"
                onClick={() => { setMobileMenuOpen(false); setMenuOpen(true); }}
              >
                <span className="mobile-sheet-card-icon">🎛️</span>
                <span className="mobile-sheet-card-label">画面与高级参数</span>
                <span className="mobile-sheet-card-sub">背景 / 亮度 / 物理摇晃</span>
              </button>
            </div>
            {models.length > 1 && (
              <div className="mobile-sheet-section">
                <div className="mobile-sheet-section-label">切换模型</div>
                <div className="mobile-pill-row">
                  {models.map(m => (
                    <button
                      key={m}
                      type="button"
                      className={m === model ? 'on' : ''}
                      onClick={() => {
                        setMobileMenuOpen(false);
                        if (m !== model) openModel(m);
                      }}
                    >
                      {m === 'flandre' ? '芙兰朵露' : m}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="mobile-sheet-section">
              <div className="mobile-sheet-section-label">音量调节 ({muted || volume <= 0 ? '已静音' : `${Math.round(volume * 100)}%`})</div>
              <div className="mobile-volume-row">
                <button
                  type="button"
                  className="mini"
                  onClick={() => setMuted(m => !m)}
                  aria-label={muted ? t.unmuteAudio : t.muteAudio}
                >
                  {muted || volume <= 0 ? '🔇' : '🔊'}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={e => {
                    const v = Number(e.target.value);
                    setVolume(v);
                    if (v <= 0) setMuted(true);
                    else if (muted) setMuted(false);
                  }}
                />
              </div>
            </div>
            <div className="mobile-sheet-section">
              <div className="mobile-sheet-section-label">🔄 重置视角</div>
              <div className="mobile-pill-row">
                <button type="button" onClick={() => { preset('full'); setMobileMenuOpen(false); }}>全身</button>
                <button type="button" onClick={() => { preset('upper'); setMobileMenuOpen(false); }}>半身</button>
                <button type="button" onClick={() => { preset('face'); setMobileMenuOpen(false); }}>特写</button>
              </div>
            </div>
            <div className="mobile-sheet-section">
              <div className="mobile-sheet-section-label">快捷操作</div>
              <div className="mobile-pill-row">
                <button type="button" onClick={() => { setMuted(m => !m); }}>
                  {muted ? '🔇 已静音（点击取消）' : '🔊 声音已开启'}
                </button>
                <button type="button" onClick={() => { setMobileMenuOpen(false); void resetChat(); }}>
                  🔄 开启新对话
                </button>
                {BG_PRESETS.length > 0 && (
                  <button
                    type="button"
                    className={bgImageOn && bgImage?.presetKey === 'flandre-room' ? 'on' : ''}
                    onClick={() => {
                      if (bgImageOn && bgImage?.presetKey === 'flandre-room') {
                        setBgImageOn(false);
                      } else {
                        setBgImage(BG_PRESETS[0]);
                        setBgImageOn(true);
                      }
                      setMobileMenuOpen(false);
                    }}
                  >
                    {bgImageOn && bgImage?.presetKey === 'flandre-room' ? '🏰 红魔馆背景：开' : '🏰 红魔馆背景：关'}
                  </button>
                )}
                {UI_LANGUAGES.map(l => (
                  <button
                    key={l.code}
                    type="button"
                    className={lang === l.code ? 'on' : ''}
                    onClick={() => changeLanguage(l.code)}
                  >
                    {l.short}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
