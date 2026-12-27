#!/usr/bin/env node
/**
 * Cross-platform one-click launcher (`npm run launch [character]`):
 *  1. Starts `npm run dev` in the background if port 5183 is not listening
 *  2. Waits until `/models/index.json` responds
 *  3. Opens a standalone Edge/Chrome --app window (with audio autoplay enabled) or default browser
 */
import { spawn } from 'node:child_process';
import { existsSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const REPO_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const MAX_LOG_BYTES = 1024 * 1024; // 1 MB

const cliArgs = process.argv.slice(2);
const argChar = cliArgs.find(a => !a.startsWith('-')) || '';
const forceMenuOpen = cliArgs.includes('--menu') || cliArgs.includes('--menu=1');
const forceMenuClosed = cliArgs.includes('--clean') || cliArgs.includes('--menu=0');

function readStudioSettings() {
  const p = join(REPO_ROOT, 'config', 'studio-settings.local.json');
  if (!existsSync(p)) return {};
  try {
    return JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }
}

function truncateLogIfOversized(logPath) {
  try {
    if (existsSync(logPath) && statSync(logPath).size > MAX_LOG_BYTES) {
      writeFileSync(logPath, `[log truncated at ${new Date().toISOString()} (>1MB)]\n`, 'utf8');
      console.log(`[日志] server-autostart.log 超过 1MB，已自动截断清理`);
    }
  } catch {
    // ignore log truncation failure
  }
}

function readCharConfig(id) {
  if (!id) return {};
  const p = join(REPO_ROOT, 'characters', `${id}.json`);
  if (!existsSync(p)) return {};
  try {
    return JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }
}

async function isServerUp(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/models/index.json`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureServer(port) {
  if (await isServerUp(port)) {
    console.log(`[1/2] 本地服务已在运行 (http://127.0.0.1:${port})`);
    return true;
  }
  console.log(`[1/2] 正在后台启动 Layered Avatar Studio 服务 (端口 ${port})...`);
  const logPath = join(REPO_ROOT, 'server-autostart.log');
  truncateLogIfOversized(logPath);
  const logFd = openSync(logPath, 'a');
  const cmd = IS_WIN ? 'cmd.exe' : 'npm';
  const args = IS_WIN
    ? ['/c', 'npm', 'run', 'dev', '--', '--port', String(port)]
    : ['run', 'dev', '--', '--port', String(port)];
  const child = spawn(cmd, args, {
    cwd: REPO_ROOT,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', logFd, logFd],
  });
  child.unref();

  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 400));
    if (await isServerUp(port)) {
      console.log(`[1/2] 本地服务启动成功！`);
      return true;
    }
  }
  console.warn('[警告] 等待本地服务启动超时，请检查 server-autostart.log');
  return false;
}

function findBrowserExe() {
  if (IS_WIN) {
    const pf86 = process.env['ProgramFiles(x86)'] || '';
    const pf = process.env.ProgramFiles || '';
    const candidates = [
      join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ];
    return candidates.find(p => p && existsSync(p)) || null;
  }
  if (IS_MAC) {
    const candidates = [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ];
    return candidates.find(p => existsSync(p)) || null;
  }
  return null;
}

function openBrowserWindow(url, winW, winH, profileDir) {
  const exe = findBrowserExe();
  if (exe) {
    const dataRoot = IS_WIN
      ? (process.env.LOCALAPPDATA || REPO_ROOT)
      : join(process.env.HOME || REPO_ROOT, '.cache');
    const userData = join(dataRoot, profileDir);
    const child = spawn(exe, [
      `--app=${url}`,
      '--autoplay-policy=no-user-gesture-required',
      `--user-data-dir=${userData}`,
      `--window-size=${winW},${winH}`,
      '--no-first-run',
    ], { detached: true, stdio: 'ignore' });
    child.unref();
    return;
  }

  // Fallback to OS default browser
  const opener = IS_WIN ? 'cmd.exe' : IS_MAC ? 'open' : 'xdg-open';
  const args = IS_WIN ? ['/c', 'start', '', url] : [url];
  const child = spawn(opener, args, { detached: true, stdio: 'ignore' });
  child.unref();
}

const cfg = readCharConfig(argChar);
const localSettings = readStudioSettings();
const port = Number(cfg.port || 5183);
const model = cfg.model || argChar;
const extra = cfg.urlQuery || '';
const queryParams = new URLSearchParams(extra.replace(/^[?&]+/, ''));
if (model) queryParams.set('model', model);
if (forceMenuOpen) {
  queryParams.set('menu', '1');
} else if (forceMenuClosed) {
  queryParams.set('menu', '0');
} else if (typeof localSettings.menuOpen !== 'boolean' && !queryParams.has('menu')) {
  // 首次未保存 menuOpen 偏好时默认以简洁桌宠视图启动（前端也会默认折叠菜单，这里无需写死 menu=0 以便用户保存偏好后下次生效）
  console.log('[提示] 首次启动将默认使用简洁桌宠视图，点击右上角「展开菜单」即可打开控制面板。');
}
const qs = queryParams.toString();
const url = `http://127.0.0.1:${port}/${qs ? `?${qs}` : ''}`;
const winW = cfg.window?.width || 980;
const winH = cfg.window?.height || 860;
const profileDir = cfg.profileDir || `las-avatar-${model || 'studio'}`;

await ensureServer(port);
console.log(`[2/2] 正在打开桌宠窗口: ${url}`);
openBrowserWindow(url, winW, winH, profileDir);
