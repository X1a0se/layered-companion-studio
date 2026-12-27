import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type {
  DetectedCliInfo,
  GlobalHarnessConfig,
  HarnessTurnResult,
} from './types';

const IS_WIN = process.platform === 'win32';

export type BuiltInCliKind = Exclude<DetectedCliInfo['kind'], never>;

export const CLI_CATALOG: Omit<DetectedCliInfo, 'detected' | 'resolvedPath'>[] = [
  {
    kind: 'antigravity',
    label: 'Antigravity CLI (agy)',
    command: 'agy',
    installHint: '安装 Antigravity 并确保 agy 在 PATH 中',
    supportsResume: true,
    defaultModels: [
      'Gemini Carbon (Low)',
      'Gemini Carbon (Medium)',
      'Gemini Neon (Low)',
      'Gemini Neon (Medium)',
      'Gemini Neon (High)',
      'Gemini Hydrogen (Low)',
      'Gemini Hydrogen (Medium)',
      'Claude Sonnet 5.5 (Low)',
      'Claude Sonnet 5.5 (Medium)',
    ],
  },
  {
    kind: 'deepseek-harness',
    label: 'DeepSeek Harness CLI (dsh)',
    command: 'dsh',
    installHint: '安装 DeepSeek Harness 并确保 dsh 在 PATH 中',
    supportsResume: true,
    defaultModels: [],
  },
  {
    kind: 'claude-code',
    label: 'Claude Code (claude)',
    command: 'claude',
    installHint: 'npm install -g @anthropic-ai/claude-code',
    supportsResume: true,
    defaultModels: ['sonnet', 'haiku', 'opus'],
  },
  {
    kind: 'codex',
    label: 'OpenAI Codex CLI (codex)',
    command: 'codex',
    installHint: 'npm install -g @openai/codex',
    supportsResume: false,
    defaultModels: ['gpt-5.4-mini', 'gpt-5.4', 'o4-mini'],
  },
  {
    kind: 'gemini-cli',
    label: 'Gemini CLI (gemini)',
    command: 'gemini',
    installHint: 'npm install -g @google/gemini-cli',
    supportsResume: false,
    defaultModels: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  },
];

function findExecutable(cmd: string): string | null {
  if (cmd === 'agy' && IS_WIN && process.env.LOCALAPPDATA) {
    const agyCandidate = join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.EXE');
    if (existsSync(agyCandidate)) return agyCandidate;
  }
  if (cmd === 'dsh' && IS_WIN) {
    const dshCandidates = [
      join('D:\\', 'DEEPSEEK HARNESS', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'),
      process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd') : '',
      process.env.ProgramFiles ? join(process.env.ProgramFiles, 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd') : '',
    ].filter(Boolean);
    for (const c of dshCandidates) {
      if (existsSync(c)) return c;
    }
  }

  const probe = IS_WIN ? 'where' : 'which';
  try {
    const res = spawnSync(probe, [cmd], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    if (res.status === 0 && res.stdout) {
      const first = res.stdout.split(/\r?\n/).map(s => s.trim()).find(Boolean);
      if (first) return first;
    }
  } catch {
    // ignore lookup failure
  }

  if (IS_WIN && process.env.APPDATA) {
    const npmCmd = join(process.env.APPDATA, 'npm', `${cmd}.cmd`);
    if (existsSync(npmCmd)) return npmCmd;
  }
  return null;
}

export function detectInstalledClis(): DetectedCliInfo[] {
  return CLI_CATALOG.map(item => {
    const resolvedPath = findExecutable(item.command);
    return {
      ...item,
      detected: Boolean(resolvedPath),
      resolvedPath,
    };
  });
}

function parseLastJsonLine(stdout: string): Record<string, unknown> | null {
  const lines = stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].startsWith('{') && lines[i].endsWith('}')) {
      try {
        return JSON.parse(lines[i]) as Record<string, unknown>;
      } catch {
        // continue scanning upward
      }
    }
  }
  return null;
}

function parseCodexJsonl(stdout: string): { text: string; sessionId: string | null } {
  let lastText = '';
  let sessionId: string | null = null;
  for (const line of stdout.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try {
      const obj = JSON.parse(t) as Record<string, unknown>;
      if (typeof obj.thread_id === 'string') sessionId = obj.thread_id;
      if (typeof obj.session_id === 'string') sessionId = obj.session_id;
      const item = obj.item as Record<string, unknown> | undefined;
      if (item && typeof item.text === 'string' && (item.type === 'agent_message' || item.type === 'message')) {
        lastText = item.text;
      }
      if (typeof obj.message === 'string') lastText = obj.message;
      if (typeof obj.result === 'string') lastText = obj.result;
    } catch {
      // ignore non-JSON line
    }
  }
  return { text: lastText || stdout.trim(), sessionId };
}

function parseDshJsonl(stdout: string): { text: string; sessionId: string | null; error: string | null } {
  let finalText = '';
  let streamedText = '';
  let sessionId: string | null = null;
  let error: string | null = null;

  for (const line of stdout.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try {
      const obj = JSON.parse(t) as Record<string, unknown>;
      if (typeof obj.session_id === 'string') sessionId = obj.session_id;
      if (typeof obj.sessionId === 'string') sessionId = obj.sessionId;
      if (obj.type === 'error' || obj.status === 'error') {
        if (typeof obj.error === 'string') error = obj.error;
        else if (typeof obj.message === 'string') error = obj.message;
      }
      if (typeof obj.delta === 'string') streamedText += obj.delta;
      if (typeof obj.text === 'string' && obj.type !== 'error') finalText = obj.text;
      if (typeof obj.content === 'string' && obj.role === 'assistant') finalText = obj.content;
      if (typeof obj.result === 'string') finalText = obj.result;
      if (typeof obj.response === 'string') finalText = obj.response;
      if (typeof obj.message === 'string' && obj.type !== 'error' && obj.role !== 'user') {
        finalText = obj.message;
      }
      const msg = obj.message as Record<string, unknown> | undefined;
      if (msg && typeof msg === 'object' && typeof msg.content === 'string') {
        finalText = msg.content;
      }
    } catch {
      // ignore non-JSON line
    }
  }

  return { text: (finalText || streamedText || stdout).trim(), sessionId, error };
}

function parseClaudeJsonOutput(stdout: string): { text: string; sessionId: string | null; isError: boolean } {
  let resultText = '';
  let sessionId: string | null = null;
  let isError = false;

  for (const line of stdout.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try {
      const obj = JSON.parse(t) as Record<string, unknown>;
      if (typeof obj.session_id === 'string') sessionId = obj.session_id;
      if (obj.is_error === true) isError = true;
      if (typeof obj.result === 'string') {
        resultText = obj.result;
      }
    } catch {
      // ignore non-JSON line
    }
  }
  return { text: resultText || stdout.trim(), sessionId, isError };
}

/**
 * Builds the exact CLI argument list for a given built-in CLI kind in companion chat mode.
 */
export function buildCliArgs(
  kind: BuiltInCliKind,
  opts: {
    prompt: string;
    sessionId?: string | null;
    model?: string;
  },
): string[] {
  const { prompt, sessionId } = opts;
  const model = (opts.model ?? '').trim();

  if (kind === 'antigravity') {
    const args = ['-p', prompt, '--output-format', 'json'];
    if (sessionId) args.push('-r', sessionId);
    if (model) args.push('--model', model);
    return args;
  }

  if (kind === 'deepseek-harness') {
    const args = ['--profile', 'headless', '--json'];
    if (sessionId) args.push('--session-id', sessionId);
    args.push('--approval-policy', 'never', '-');
    return args;
  }

  if (kind === 'claude-code') {
    const args = ['-p', prompt, '--output-format', 'json', '--tools', ''];
    if (sessionId) args.push('--resume', sessionId);
    if (model) args.push('--model', model);
    return args;
  }

  if (kind === 'codex') {
    const args = ['exec', '--json', '--sandbox', 'read-only'];
    if (model) args.push('--model', model);
    args.push(prompt);
    return args;
  }

  // gemini-cli
  const args = ['-p', prompt, '--output-format', 'json'];
  if (model) args.push('--model', model);
  return args;
}

export function runSpawn(
  exe: string,
  args: string[],
  opts: {
    cwd: string;
    stdinText?: string;
    timeoutMs?: number;
    shell?: boolean;
    signal?: AbortSignal;
    onStdoutLine?: (line: string) => void;
  },
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolvePromise, rejectPromise) => {
    if (opts.signal?.aborted) {
      const err = new Error('已取消 CLI 执行');
      err.name = 'AbortError';
      rejectPromise(err);
      return;
    }

    const useShell = opts.shell ?? (IS_WIN && /\.(cmd|bat)$/i.test(exe));
    const child = spawn(exe, args, {
      cwd: opts.cwd,
      windowsHide: true,
      shell: useShell,
      stdio: [opts.stdinText !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let lineBuffer = '';
    let finished = false;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (finished) return;
      finished = true;
      cleanup();
      try {
        child.kill();
      } catch {
        // ignore kill error if already exited
      }
      const err = new Error('已取消 CLI 执行');
      err.name = 'AbortError';
      rejectPromise(err);
    };

    opts.signal?.addEventListener('abort', onAbort, { once: true });

    const timer = opts.timeoutMs
      ? setTimeout(() => {
          if (!finished) {
            finished = true;
            cleanup();
            try { child.kill(); } catch { /* ignore */ }
            rejectPromise(new Error(`CLI 响应超时（>${Math.round(opts.timeoutMs! / 1000)}s）`));
          }
        }, opts.timeoutMs)
      : null;

    child.stdout?.on('data', chunk => {
      const text = chunk.toString('utf8');
      stdout += text;
      if (opts.onStdoutLine) {
        lineBuffer += text;
        const lines = lineBuffer.split(/\r?\n/);
        lineBuffer = lines.pop() ?? '';
        for (const line of lines) {
          if (line.trim()) opts.onStdoutLine(line);
        }
      }
    });
    child.stderr?.on('data', chunk => { stderr += chunk.toString('utf8'); });
    child.on('error', err => {
      if (!finished) {
        finished = true;
        cleanup();
        rejectPromise(new Error(`无法启动 CLI (${exe}): ${err.message}`));
      }
    });
    child.on('close', code => {
      if (!finished) {
        finished = true;
        cleanup();
        if (opts.onStdoutLine && lineBuffer.trim()) {
          opts.onStdoutLine(lineBuffer);
          lineBuffer = '';
        }
        resolvePromise({ stdout, stderr, code: code ?? 1 });
      }
    });

    if (opts.stdinText !== undefined && child.stdin) {
      child.stdin.write(opts.stdinText, 'utf8');
      child.stdin.end();
    }
  });
}

export async function runCliHarnessTurn(opts: {
  repoRoot: string;
  config: GlobalHarnessConfig;
  prompt: string;
  sessionId: string | null;
  modelOverride?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<HarnessTurnResult> {
  const { repoRoot, config, prompt, sessionId } = opts;
  const model = (opts.modelOverride ?? config.cliModel).trim();
  const timeoutMs = opts.timeoutMs ?? 180_000;

  if (config.kind === 'custom-cli') {
    const template = config.customCli.command.trim();
    if (!template) throw new Error('请先在「AI 引擎设置」中填写自定义 CLI 命令模板');
    const replaced = template
      .replaceAll('{{model}}', model)
      .replaceAll('{{prompt}}', config.customCli.useStdin ? '' : JSON.stringify(prompt));
    const { stdout, stderr, code } = await runSpawn(replaced, [], {
      cwd: repoRoot,
      shell: true,
      stdinText: config.customCli.useStdin ? prompt : undefined,
      timeoutMs: Math.max(10_000, (config.customCli.timeoutSec || 120) * 1000),
      signal: opts.signal,
    });
    if (code !== 0 && !stdout.trim()) {
      throw new Error(stderr.trim() || `自定义 CLI 退出码 ${code}`);
    }
    const parsed = parseLastJsonLine(stdout);
    const text =
      (typeof parsed?.response === 'string' && parsed.response) ||
      (typeof parsed?.result === 'string' && parsed.result) ||
      stdout.trim();
    return { text, sessionId: null };
  }

  const info = CLI_CATALOG.find(c => c.kind === config.kind);
  if (!info) throw new Error(`不支持的 CLI 类型: ${config.kind}`);
  const exe = findExecutable(info.command);
  if (!exe) {
    throw new Error(`未检测到 ${info.label}。请先安装（${info.installHint}），或切换为直连 API / 其他已安装 CLI。`);
  }

  const cliKind = info.kind;
  const args = buildCliArgs(cliKind, {
    prompt,
    sessionId,
    model,
  });

  if (cliKind === 'antigravity') {
    const { stdout, stderr, code } = await runSpawn(exe, args, {
      cwd: repoRoot,
      timeoutMs,
      signal: opts.signal,
    });
    const parsed = parseLastJsonLine(stdout);
    if (parsed?.status === 'ERROR' || code !== 0) {
      throw new Error(String(parsed?.error || stderr.trim() || stdout.trim() || `agy 退出码 ${code}`));
    }
    return {
      text: typeof parsed?.response === 'string' ? parsed.response : stdout.trim(),
      sessionId: typeof parsed?.conversation_id === 'string' ? parsed.conversation_id : sessionId,
    };
  }

  if (cliKind === 'deepseek-harness') {
    const { stdout, stderr, code } = await runSpawn(exe, args, {
      cwd: repoRoot,
      stdinText: prompt,
      timeoutMs,
      signal: opts.signal,
    });
    const parsed = parseDshJsonl(stdout);
    if (parsed.error || (code !== 0 && !parsed.text)) {
      throw new Error(parsed.error || stderr.trim() || stdout.trim() || `dsh 退出码 ${code}`);
    }
    return {
      text: parsed.text,
      sessionId: parsed.sessionId ?? sessionId,
    };
  }

  if (cliKind === 'claude-code') {
    const { stdout, stderr, code } = await runSpawn(exe, args, {
      cwd: repoRoot,
      timeoutMs,
      signal: opts.signal,
    });
    const parsed = parseClaudeJsonOutput(stdout);
    if (parsed.isError || code !== 0) {
      throw new Error(String(parsed.text || stderr.trim() || `claude 退出码 ${code}`));
    }
    return {
      text: parsed.text,
      sessionId: parsed.sessionId ?? sessionId,
    };
  }

  if (cliKind === 'codex') {
    const { stdout, stderr, code } = await runSpawn(exe, args, {
      cwd: repoRoot,
      timeoutMs,
      signal: opts.signal,
    });
    if (code !== 0 && !stdout.trim()) {
      throw new Error(stderr.trim() || `codex 退出码 ${code}`);
    }
    const parsed = parseCodexJsonl(stdout);
    return { text: parsed.text, sessionId: parsed.sessionId };
  }

  // gemini-cli
  const { stdout, stderr, code } = await runSpawn(exe, args, {
    cwd: repoRoot,
    timeoutMs,
    signal: opts.signal,
  });
  const parsed = parseLastJsonLine(stdout);
  if (code !== 0 && !parsed?.response) {
    throw new Error(String(parsed?.error || stderr.trim() || stdout.trim() || `gemini 退出码 ${code}`));
  }
  return {
    text: typeof parsed?.response === 'string' ? parsed.response : stdout.trim(),
    sessionId: typeof parsed?.session_id === 'string' ? parsed.session_id : null,
  };
}
