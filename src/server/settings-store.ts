// Local studio preferences store: persists UI language, stage visuals, motion toggles,
// and physics sliders to `config/studio-settings.local.json` (gitignored).
import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { normalizeStudioPaths, type StudioPaths } from './paths';

export type UiLanguage = 'zh' | 'en' | 'ja';

export interface StudioLocalSettings {
  language: UiLanguage;
  menuOpen?: boolean;
  bgChoice?: string;
  bgFit?: 'cover' | 'contain' | 'none';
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
  toggles?: {
    breath?: boolean;
    head?: boolean;
    blink?: boolean;
    gaze?: boolean;
    physics?: boolean;
    pointer?: boolean;
    autoIdle?: boolean;
  };
  idleChatter?: {
    enabled?: boolean;
    mode?: 'preset' | 'ai-live';
    intervalMin?: number;
    silent?: boolean;
  };
  pomodoro?: {
    focusMinutes?: number;
    shortBreakMinutes?: number;
    longBreakMinutes?: number;
    longBreakEvery?: number;
    autoCycle?: boolean;
    chimeEnabled?: boolean;
    chimePreset?: 'music-box' | 'marimba' | 'singing-bowl' | 'minimal';
    chimeVolume?: number;
    ambientKind?: 'off' | 'rain' | 'fireplace' | 'tick';
    ambientVolume?: number;
    immersiveMode?: boolean;
    voiceEnabled?: boolean;
  };
  pomodoroStats?: {
    date?: string;
    completedCount?: number;
    totalFocusMinutes?: number;
  };
}

const VALID_LANGS: UiLanguage[] = ['zh', 'en', 'ja'];

export function defaultStudioSettings(): StudioLocalSettings {
  return {
    language: 'zh',
  };
}

export function studioSettingsPath(repoRoot: string): string {
  return join(repoRoot, 'config', 'studio-settings.local.json');
}

export function readStudioSettings(repoRoot: string): StudioLocalSettings {
  const path = studioSettingsPath(repoRoot);
  if (!existsSync(path)) return defaultStudioSettings();
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) as Partial<StudioLocalSettings>;
    const language: UiLanguage = VALID_LANGS.includes(raw.language as UiLanguage)
      ? (raw.language as UiLanguage)
      : 'zh';
    return {
      ...raw,
      language,
    };
  } catch {
    return defaultStudioSettings();
  }
}

export function writeStudioSettings(
  repoRoot: string,
  patch: Partial<StudioLocalSettings>,
): StudioLocalSettings {
  const cur = readStudioSettings(repoRoot);
  const next: StudioLocalSettings = {
    ...cur,
    ...patch,
    language: VALID_LANGS.includes(patch.language as UiLanguage)
      ? (patch.language as UiLanguage)
      : cur.language,
    toggles: patch.toggles ? { ...(cur.toggles ?? {}), ...patch.toggles } : cur.toggles,
    idleChatter: patch.idleChatter ? { ...(cur.idleChatter ?? {}), ...patch.idleChatter } : cur.idleChatter,
    pomodoro: patch.pomodoro ? { ...(cur.pomodoro ?? {}), ...patch.pomodoro } : cur.pomodoro,
    pomodoroStats: patch.pomodoroStats ? { ...(cur.pomodoroStats ?? {}), ...patch.pomodoroStats } : cur.pomodoroStats,
  };
  const path = studioSettingsPath(repoRoot);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return next;
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) throw new Error('请求内容过长');
  }
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

export function createStudioSettingsMiddleware(
  rootOrPaths: string | StudioPaths,
  onShutdown?: () => void,
): (req: IncomingMessage, res: ServerResponse, next: () => void) => void {
  const { dataRoot } = normalizeStudioPaths(rootOrPaths);
  return (req, res, next) => {
    const pathname = (req.url ?? '').split('?')[0];

    // Local-only graceful shutdown endpoint for `npm run stop` / `stop.bat`
    if (pathname === '/__server/shutdown') {
      const remote = req.socket.remoteAddress ?? '';
      const isLoopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
      if (req.method !== 'POST' || !req.headers['x-las-stop'] || !isLoopback) {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: '仅限本机停止脚本调用' }));
        return;
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ ok: true, pid: process.pid }));
      if (onShutdown) {
        setTimeout(() => onShutdown(), 120);
      }
      return;
    }

    if (pathname !== '/__settings') return next();

    const json = (code: number, payload: unknown) => {
      res.statusCode = code;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'GET') {
      return json(200, { settings: readStudioSettings(dataRoot) });
    }

    if (req.method === 'POST') {
      if (!req.headers['x-las-chat']) return json(405, { error: '仅限前端页面调用' });
      void (async () => {
        const body = (await readJsonBody(req)) as Partial<StudioLocalSettings>;
        const saved = writeStudioSettings(dataRoot, body);
        json(200, { ok: true, settings: saved });
      })().catch(err => {
        if (!res.headersSent) json(400, { error: (err as Error).message });
      });
      return;
    }

    if (req.method === 'DELETE') {
      if (!req.headers['x-las-chat']) return json(405, { error: '仅限前端页面调用' });
      const reset = defaultStudioSettings();
      const path = studioSettingsPath(dataRoot);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, JSON.stringify(reset, null, 2) + '\n', 'utf8');
      return json(200, { ok: true, settings: reset });
    }

    return next();
  };
}

export function studioSettingsPlugin(root: string): Plugin {
  return {
    name: 'las-studio-settings',
    configureServer(server) {
      server.middlewares.use(
        createStudioSettingsMiddleware(root, () => {
          void server.close().finally(() => process.exit(0));
        }),
      );
    },
  };
}
