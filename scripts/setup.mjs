#!/usr/bin/env node
/**
 * Cross-platform one-click setup script (`npm run setup`):
 *  1. Checks Node.js version (>= 22.17)
 *  2. Finds Python 3.10+ and creates `.venv-voice`
 *  3. Installs `tools/voice/requirements.txt` (edge-tts, soundfile, numpy)
 *  4. Ensures local `memory/` and `config/` directories exist
 *  5. Probes installed CLI harnesses (`agy`, `claude`, `codex`, `gemini`)
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const IS_WIN = process.platform === 'win32';
const REPO_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const VENV_DIR = join(REPO_ROOT, '.venv-voice');
const REQ_FILE = join(REPO_ROOT, 'tools', 'voice', 'requirements.txt');
const VENV_PYTHON = IS_WIN
  ? join(VENV_DIR, 'Scripts', 'python.exe')
  : join(VENV_DIR, 'bin', 'python');

function log(step, msg) {
  console.log(`[setup ${step}] ${msg}`);
}

function checkNodeVersion() {
  const [maj, min] = process.versions.node.split('.').map(Number);
  if (maj < 22 || (maj === 22 && min < 17)) {
    console.warn(`⚠️  Node.js ${process.versions.node} 低于推荐版本 >= 22.17，部分脚本可能异常。`);
  } else {
    log('1/4', `Node.js ${process.versions.node} OK`);
  }
}

function findPython() {
  const candidates = IS_WIN ? ['py', 'python', 'python3'] : ['python3', 'python'];
  for (const cmd of candidates) {
    const args = cmd === 'py' ? ['-3', '--version'] : ['--version'];
    const res = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true });
    if (res.status === 0) {
      const ver = (res.stdout || res.stderr || '').trim();
      return { cmd, prefixArgs: cmd === 'py' ? ['-3'] : [], ver };
    }
  }
  return null;
}

function setupVoiceVenv() {
  const py = findPython();
  if (!py) {
    console.error('❌ 未检测到 Python 3.10+。语音合成（edge-tts）与口型分析需要 Python，请安装 Python 后重试 `npm run setup`。');
    process.exitCode = 1;
    return;
  }
  log('2/4', `检测到 ${py.ver} (${py.cmd})`);

  if (!existsSync(VENV_PYTHON)) {
    log('2/4', `正在创建语音虚拟环境 ${VENV_DIR} ...`);
    const mk = spawnSync(py.cmd, [...py.prefixArgs, '-m', 'venv', VENV_DIR], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
    });
    if (mk.status !== 0) {
      console.error('❌ 创建 .venv-voice 失败');
      process.exitCode = 1;
      return;
    }
  } else {
    log('2/4', '已检测到 .venv-voice，跳过创建');
  }

  log('3/4', '正在安装语音合成与口型分析依赖 (edge-tts, soundfile, numpy)...');
  const pip = spawnSync(VENV_PYTHON, ['-m', 'pip', 'install', '-r', REQ_FILE], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  if (pip.status !== 0) {
    console.error('❌ 安装 Python 依赖失败，请检查网络连接或手动运行 pip install -r tools/voice/requirements.txt');
    process.exitCode = 1;
    return;
  }
  log('3/4', '语音环境初始化完成 ✅');
}

function ensureLocalDirs() {
  mkdirSync(join(REPO_ROOT, 'config'), { recursive: true });
  mkdirSync(join(REPO_ROOT, 'memory', 'shared'), { recursive: true });
  mkdirSync(join(REPO_ROOT, 'memory', 'characters'), { recursive: true });
}

function probeClis() {
  const probe = IS_WIN ? 'where' : 'which';
  const clis = ['agy', 'claude', 'codex', 'gemini'];
  const found = [];
  for (const c of clis) {
    if (c === 'agy' && IS_WIN && process.env.LOCALAPPDATA && existsSync(join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.EXE'))) {
      found.push(c);
      continue;
    }
    const r = spawnSync(probe, [c], { encoding: 'utf8', windowsHide: true });
    if (r.status === 0 && r.stdout.trim()) found.push(c);
  }
  if (found.length > 0) {
    log('4/4', `已探测到本机 CLI Harness: ${found.join(', ')}（启动后也可随时切换为 DeepSeek / OpenAI / Ollama 等直连 API）`);
  } else {
    log('4/4', '未检测到 CLI Agent，启动后可在界面「⚡ AI 引擎」中直接配置 DeepSeek / OpenAI / Ollama 等直连 API！');
  }
}

checkNodeVersion();
ensureLocalDirs();
setupVoiceVenv();
probeClis();

console.log('\n🎉 初始化完成！运行 `npm run launch`（或双击 launch.bat / 运行 ./launch.sh）即可启动桌宠。');
