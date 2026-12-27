#!/usr/bin/env node
/**
 * Gracefully stops the background Layered Avatar Studio Vite/Node server (`npm run stop [character|port]`).
 *  1. Sends POST http://127.0.0.1:<port>/__server/shutdown with `X-LAS-Stop: 1`
 *  2. Waits up to 3s for the port to close cleanly
 *  3. Falls back to terminating the listening PID on that port if still running
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const IS_WIN = process.platform === 'win32';
const REPO_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const arg = process.argv[2] && !process.argv[2].startsWith('-') ? process.argv[2] : '';

function resolvePort(input) {
  if (!input) return 5183;
  if (/^\d+$/.test(input)) return Number(input);
  const cfgPath = join(REPO_ROOT, 'characters', `${input}.json`);
  if (existsSync(cfgPath)) {
    try {
      const cfg = JSON.parse(readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''));
      if (cfg.port) return Number(cfg.port);
    } catch {
      // ignore
    }
  }
  return 5183;
}

async function isServerUp(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/models/index.json`, { signal: AbortSignal.timeout(1000) });
    return res.ok;
  } catch {
    return false;
  }
}

function findListeningPids(port) {
  const pids = new Set();
  try {
    if (IS_WIN) {
      const out = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8', windowsHide: true });
      for (const line of out.split(/\r?\n/)) {
        if (!line.includes(`:${port} `) && !line.includes(`:${port}\t`)) continue;
        if (!/LISTENING/i.test(line)) continue;
        const parts = line.trim().split(/\s+/);
        const pid = Number(parts[parts.length - 1]);
        if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) pids.add(pid);
      }
    } else {
      const out = execFileSync('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
      for (const line of out.split(/\r?\n/)) {
        const pid = Number(line.trim());
        if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) pids.add(pid);
      }
    }
  } catch {
    // ignore if netstat/lsof finds nothing
  }
  return [...pids];
}

function forceKillPid(pid) {
  try {
    if (IS_WIN) {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else {
      process.kill(pid, 'SIGTERM');
    }
    return true;
  } catch {
    return false;
  }
}

const port = resolvePort(arg);

if (!(await isServerUp(port))) {
  const strayPids = findListeningPids(port);
  if (strayPids.length === 0) {
    console.log(`[停止服务] 端口 ${port} 当前没有运行中的 Layered Avatar Studio 服务。`);
    process.exit(0);
  }
}

console.log(`[1/2] 正在向本地服务 (http://127.0.0.1:${port}) 发送优雅关闭指令...`);
let gracefulSent = false;
try {
  const res = await fetch(`http://127.0.0.1:${port}/__server/shutdown`, {
    method: 'POST',
    headers: { 'X-LAS-Stop': '1' },
    signal: AbortSignal.timeout(2000),
  });
  gracefulSent = res.ok;
} catch {
  gracefulSent = false;
}

if (gracefulSent) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 250));
    if (!(await isServerUp(port))) {
      console.log(`[2/2] 本地服务已优雅关闭（端口 ${port} 已释放）。`);
      process.exit(0);
    }
  }
}

const pids = findListeningPids(port);
if (pids.length === 0) {
  console.log(`[2/2] 端口 ${port} 已释放。`);
  process.exit(0);
}

console.log(`[2/2] 正在结束残留进程 (PID: ${pids.join(', ')})...`);
let killed = 0;
for (const pid of pids) {
  if (forceKillPid(pid)) killed++;
}

await new Promise(r => setTimeout(r, 400));
if (!(await isServerUp(port))) {
  console.log(`[完成] 已停止 ${killed} 个后台服务进程，端口 ${port} 已释放。`);
} else {
  console.warn(`[警告] 端口 ${port} 似乎仍在监听，请手动检查任务管理器中的 Node.js 进程。`);
  process.exit(1);
}
