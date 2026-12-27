// Multi-harness local chat bridge: connects the browser avatar stage to CLI Agents
// (Antigravity / Claude Code / Codex / Gemini CLI / Custom CLI) or OpenAI-compatible HTTP APIs,
// with dual mode (Companion Mode vs Agent Mode), unified cue parsing -> say.py voice delivery,
// three-tier long-term memory, and automatic session rotation.
import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { normalizeStudioPaths, type StudioPaths } from './paths';
import {
  appendHistoryTurn,
  buildMemoryContext,
  consolidateMemory,
  deleteHistoryEntry,
  ensureMemoryFiles,
  memoryPaths,
  readHistoryRange,
  readMemoryFiles,
  readMemoryState,
  readRecentHistory,
  writeMemoryFiles,
  writeMemoryState,
  type CharacterMemoryState,
} from './memory-store';
import {
  buildAgentStageProtocol,
  buildCompanionStageProtocol,
  detectInstalledClis,
  getActiveApiProfile,
  hasRecentInboxDelivery,
  invokeSayPy,
  listHarnessApiModels,
  mergeGlobalHarnessConfig,
  OPENAI_PRESETS,
  parseAvatarReply,
  readGlobalHarnessConfig,
  runApiChatCompletionStream,
  runHarnessTurn,
  sanitizeHarnessConfig,
  stripStreamingCues,
  testHarnessConnection,
  writeGlobalHarnessConfig,
  type ApiProfile,
  type ChatMessage,
  type HarnessConfigPatch,
} from './harness';

export interface CharacterConfig {
  id?: string;
  name?: string;
  model?: string;
  port?: number;
  urlQuery?: string;
  window?: { width?: number; height?: number };
  profileDir?: string;
  tts?: {
    voice?: string;
    rate?: string;
    pitch?: string;
    scale?: number;
  };
  antigravity?: {
    model?: string;
    skill?: string;
    initialPrompt?: string;
  };
  memory?: {
    consolidateEveryTurns?: number;
    autoRotateTurns?: number;
    autoRotateIdleHours?: number;
    idleConsolidateMinutes?: number;
    summaryModel?: string;
    maxWorldEvents?: number;
  };
}

interface RuntimeSession {
  busy: boolean;
  memoryUpdating: boolean;
  lastError: string | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
}

export function readCharacterConfig(repoRoot: string, model: string): CharacterConfig {
  const cfgPath = join(repoRoot, 'characters', `${model}.json`);
  if (!existsSync(cfgPath)) return {};
  try {
    return JSON.parse(readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, '')) as CharacterConfig;
  } catch {
    return {};
  }
}

export function readCharacterPersona(repoRoot: string, charId: string, charName: string): string {
  const personaPath = join(repoRoot, 'characters', `${charId}.persona.md`);
  if (existsSync(personaPath)) {
    const raw = readFileSync(personaPath, 'utf8').replace(/^\uFEFF/, '').trim();
    if (raw) return raw;
  }
  return [
    `# ${charName}`,
    '',
    `- 你正在桌面舞台上化身「${charName}」与用户自然对话。`,
    '- 回复保持简短鲜活（1～3 句口语），绝不说 AI 客服套话，不列清单。',
    '- 括号内写简短动作与神态描写，括号外写纯净口语对话。',
  ].join('\n');
}

function updateCharacterModelConfig(
  repoRoot: string,
  model: string,
  patch: { chatModel?: string; summaryModel?: string },
): CharacterConfig {
  const cfgPath = join(repoRoot, 'characters', `${model}.json`);
  const cfg = readCharacterConfig(repoRoot, model);
  if (!cfg.id) cfg.id = model;
  if (!cfg.model) cfg.model = model;
  if (patch.chatModel !== undefined) {
    cfg.antigravity = { ...(cfg.antigravity ?? {}) };
    if (patch.chatModel.trim()) cfg.antigravity.model = patch.chatModel.trim();
    else delete cfg.antigravity.model;
  }
  if (patch.summaryModel !== undefined) {
    cfg.memory = { ...(cfg.memory ?? {}) };
    if (patch.summaryModel.trim()) cfg.memory.summaryModel = patch.summaryModel.trim();
    else delete cfg.memory.summaryModel;
  }
  mkdirSync(dirname(cfgPath), { recursive: true });
  writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  return cfg;
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 200_000) throw new Error('请求内容过长');
  }
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

export function createChatBridgeMiddleware(
  rootOrPaths: string | StudioPaths,
): { middleware: (req: IncomingMessage, res: ServerResponse, next: () => void) => void; dispose: () => void } {
  const paths = normalizeStudioPaths(rootOrPaths);
  const repoRoot = paths.dataRoot;
  const modelsDir = join(repoRoot, 'models');
  const runtime = new Map<string, RuntimeSession>();

  const dispose = () => {
    for (const rt of runtime.values()) {
      if (rt.idleTimer) {
        clearTimeout(rt.idleTimer);
        rt.idleTimer = null;
      }
    }
    runtime.clear();
  };

  const getRuntime = (model: string): RuntimeSession => {
    let rt = runtime.get(model);
    if (!rt) {
      rt = { busy: false, memoryUpdating: false, lastError: null, idleTimer: null };
      runtime.set(model, rt);
    }
    return rt;
  };

  const triggerConsolidation = (model: string, cfg: CharacterConfig, rt: RuntimeSession): Promise<boolean> => {
    if (rt.memoryUpdating) return Promise.resolve(false);
    const charId = cfg.id || model;
    const charName = cfg.name || model;
    const globalCfg = readGlobalHarnessConfig(repoRoot);
    const activeApi = getActiveApiProfile(globalCfg);
    const summaryModel =
      (globalCfg.kind === 'openai-compatible'
        ? activeApi.summaryModel || activeApi.model
        : cfg.memory?.summaryModel || globalCfg.summaryModel || globalCfg.cliModel) || undefined;

    rt.memoryUpdating = true;
    return consolidateMemory(
      repoRoot,
      charId,
      charName,
      async (prompt, modelOverride) => {
        const res = await runHarnessTurn({
          repoRoot,
          config: globalCfg,
          userPrompt: prompt,
          modelOverride: modelOverride || summaryModel,
          modeOverride: 'companion',
          temperature: 0.2,
          timeoutMs: 90_000,
        });
        return res.text;
      },
      {
        summaryModel,
        maxWorldEvents: cfg.memory?.maxWorldEvents ?? 20,
      },
    )
      .catch(err => {
        console.warn(`[memory] ${charId} consolidation skipped:`, (err as Error).message);
        return false;
      })
      .finally(() => {
        rt.memoryUpdating = false;
      });
  };

  const scheduleIdleConsolidation = (model: string, cfg: CharacterConfig, rt: RuntimeSession) => {
    if (rt.idleTimer) clearTimeout(rt.idleTimer);
    const mins = cfg.memory?.idleConsolidateMinutes ?? 3;
    if (mins <= 0) return;
    rt.idleTimer = setTimeout(() => {
      rt.idleTimer = null;
      if (!rt.busy) void triggerConsolidation(model, cfg, rt);
    }, mins * 60_000);
  };

  const shouldAutoRotate = (state: CharacterMemoryState, cfg: CharacterConfig, now: Date): boolean => {
    if (!state.conversationId) return false;
    const maxTurns = cfg.memory?.autoRotateTurns ?? 24;
    if (state.turnsInSession >= maxTurns) return true;
    const idleHours = cfg.memory?.autoRotateIdleHours ?? 6;
    if (state.lastActiveAt && idleHours > 0) {
      const prev = new Date(state.lastActiveAt);
      if (!Number.isNaN(prev.getTime()) && (now.getTime() - prev.getTime()) >= idleHours * 3_600_000) {
        return true;
      }
    }
    return false;
  };

  const middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const pathname = (req.url ?? '').split('?')[0];

        const json = (code: number, payload: unknown) => {
          res.statusCode = code;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(payload));
        };

        // Global Harness management endpoints: /__chat/harness/(status|config|test|models)
        const hm = /^\/__chat\/harness\/(status|config|test|models)$/.exec(pathname);
        if (hm) {
          const [, action] = hm;
          if (req.method === 'GET' && action === 'status') {
            const cfg = readGlobalHarnessConfig(repoRoot);
            return json(200, {
              config: sanitizeHarnessConfig(cfg),
              detectedClis: detectInstalledClis(),
              openaiPresets: OPENAI_PRESETS,
            });
          }

          if (req.method !== 'POST' || !req.headers['x-las-chat']) {
            return json(405, { error: '仅限前端页面调用' });
          }

          if (action === 'config') {
            void (async () => {
              const body = (await readJsonBody(req)) as HarnessConfigPatch;
              const updated = writeGlobalHarnessConfig(repoRoot, body);
              json(200, { ok: true, config: sanitizeHarnessConfig(updated) });
            })().catch(err => {
              if (!res.headersSent) json(400, { error: (err as Error).message });
            });
            return;
          }

          if (action === 'test') {
            void (async () => {
              const body = (await readJsonBody(req)) as HarnessConfigPatch;
              const current = readGlobalHarnessConfig(repoRoot);
              const candidate = Object.keys(body).length > 0
                ? mergeGlobalHarnessConfig(current, body)
                : current;
              const result = await testHarnessConnection(repoRoot, candidate);
              json(200, result);
            })().catch(err => {
              if (!res.headersSent) json(500, { ok: false, error: (err as Error).message });
            });
            return;
          }

          if (action === 'models') {
            void (async () => {
              const body = (await readJsonBody(req)) as Partial<ApiProfile>;
              const result = await listHarnessApiModels(repoRoot, body);
              json(200, { ok: true, ...result });
            })().catch(err => {
              if (!res.headersSent) json(400, { ok: false, error: (err as Error).message });
            });
            return;
          }
        }

        // Per-character chat endpoints: /__chat/:model/(status|send|reset|consolidate|config|history|memory)
        const m = /^\/__chat\/([\w-]+)\/(status|send|reset|consolidate|config|history|memory)(?:\/(\d+))?$/.exec(pathname);
        if (!m) return next();

        const [, model, action, subId] = m;
        if (!existsSync(join(modelsDir, model, 'spec', 'parts.json'))) {
          return json(404, { error: '模型不存在' });
        }

        const cfg = readCharacterConfig(repoRoot, model);
        const charId = cfg.id || model;
        const charName = cfg.name || model;
        ensureMemoryFiles(repoRoot, charId, charName);
        const rt = getRuntime(model);
        const memState = readMemoryState(repoRoot, charId);
        const globalCfg = readGlobalHarnessConfig(repoRoot);

        if (req.method === 'GET' && action === 'history') {
          const urlObj = new URL(req.url ?? '/', 'http://127.0.0.1');
          const limit = Math.min(500, Math.max(10, Number(urlObj.searchParams.get('limit') || 200)));
          const { entries, totalLines } = readHistoryRange(repoRoot, charId, 0);
          const start = Math.max(0, entries.length - limit);
          const indexed = entries.slice(start).map((entry, offset) => ({ ...entry, index: start + offset }));
          return json(200, {
            characterId: charId,
            characterName: charName,
            total: totalLines,
            entries: indexed,
            memory: readMemoryFiles(repoRoot, charId, charName),
          });
        }

        if (req.method === 'DELETE' && action === 'history') {
          if (!req.headers['x-las-chat']) return json(405, { error: '仅限前端页面调用' });
          if (subId !== undefined) {
            const idx = Number(subId);
            const resDel = deleteHistoryEntry(repoRoot, charId, idx);
            if (!resDel.deleted) return json(404, { error: '记录不存在' });
            return json(200, { ok: true, total: resDel.totalLines });
          }
          const p = memoryPaths(repoRoot, charId);
          if (existsSync(p.history)) writeFileSync(p.history, '', 'utf8');
          memState.conversationId = null;
          memState.lastConsolidatedLine = 0;
          memState.turnsInSession = 0;
          writeMemoryState(repoRoot, charId, memState);
          return json(200, { ok: true });
        }

        if (req.method === 'GET' && action === 'status') {
          const detectedClis = detectInstalledClis();
          const activeCli = detectedClis.find(c => c.kind === globalCfg.kind);
          return json(200, {
            busy: rt.busy,
            memoryUpdating: rt.memoryUpdating,
            conversationId: memState.conversationId,
            turnsInSession: memState.turnsInSession,
            lastActiveAt: memState.lastActiveAt,
            lastError: rt.lastError,
            harnessKind: globalCfg.kind,
            interactionMode: globalCfg.interactionMode,
            chatModel: cfg.antigravity?.model || globalCfg.cliModel || globalCfg.openai.model || '',
            summaryModel: cfg.memory?.summaryModel || globalCfg.summaryModel || '',
            availableModels: activeCli?.defaultModels ?? [],
            hasPersona: existsSync(join(repoRoot, 'characters', `${charId}.persona.md`)),
          });
        }

        if (req.method !== 'POST' || !req.headers['x-las-chat']) {
          return json(405, { error: '仅限前端页面调用' });
        }

        if (action === 'memory') {
          void (async () => {
            const body = await readJsonBody(req);
            const patch: { charMemory?: string; userProfile?: string; worldEvents?: string } = {};
            if (typeof body.charMemory === 'string') patch.charMemory = body.charMemory;
            if (typeof body.userProfile === 'string') patch.userProfile = body.userProfile;
            if (typeof body.worldEvents === 'string') patch.worldEvents = body.worldEvents;
            if (Object.keys(patch).length === 0) {
              json(400, { error: 'No memory fields provided' });
              return;
            }
            const memory = writeMemoryFiles(repoRoot, charId, charName, patch);
            json(200, { ok: true, memory });
          })().catch(err => {
            if (!res.headersSent) json(400, { error: (err as Error).message });
          });
          return;
        }

        if (action === 'config') {
          void (async () => {
            const body = await readJsonBody(req);
            const patch: { chatModel?: string; summaryModel?: string } = {};
            if (typeof body.chatModel === 'string') patch.chatModel = body.chatModel;
            if (typeof body.summaryModel === 'string') patch.summaryModel = body.summaryModel;
            const updatedCfg = updateCharacterModelConfig(repoRoot, model, patch);
            json(200, {
              ok: true,
              chatModel: updatedCfg.antigravity?.model ?? '',
              summaryModel: updatedCfg.memory?.summaryModel ?? '',
            });
          })().catch(err => {
            if (!res.headersSent) json(400, { error: (err as Error).message });
          });
          return;
        }

        if (action === 'consolidate') {
          void triggerConsolidation(model, cfg, rt);
          return json(200, { ok: true, memoryUpdating: rt.memoryUpdating });
        }

        if (action === 'reset') {
          if (rt.busy) return json(409, { error: '角色正在回应中，请稍候再重置' });
          if (rt.idleTimer) { clearTimeout(rt.idleTimer); rt.idleTimer = null; }
          void triggerConsolidation(model, cfg, rt);
          memState.conversationId = null;
          memState.turnsInSession = 0;
          writeMemoryState(repoRoot, charId, memState);
          rt.lastError = null;
          return json(200, { ok: true });
        }

        // action === 'send'
        void (async () => {
          if (rt.busy) return json(409, { error: '正在回应上一句话，请稍等片刻' });
          const body = await readJsonBody(req);
          const message = typeof body.message === 'string' ? body.message.trim() : '';
          if (!message) return json(400, { error: '消息不能为空' });

          rt.busy = true;
          rt.lastError = null;
          if (rt.idleTimer) { clearTimeout(rt.idleTimer); rt.idleTimer = null; }

          try {
            const now = new Date();
            const turnStartedAt = Date.now();
            const current = readMemoryState(repoRoot, charId);
            if (shouldAutoRotate(current, cfg, now)) {
              await triggerConsolidation(model, cfg, rt);
              current.conversationId = null;
              current.turnsInSession = 0;
              writeMemoryState(repoRoot, charId, current);
            }

            const persona = readCharacterPersona(repoRoot, charId, charName);
            const memoryBlock = buildMemoryContext(repoRoot, charId, charName, current, now);
            const effectiveMode = globalCfg.kind === 'openai-compatible' ? 'companion' : globalCfg.interactionMode;
            const stageProtocol = effectiveMode === 'agent'
              ? buildAgentStageProtocol(charId, charName)
              : buildCompanionStageProtocol(charName);

            const systemPrompt = [persona, '', stageProtocol, '', memoryBlock].join('\n');

            // API profiles receive recent history turns; CLI harnesses reuse sessionId when supported
            let history: ChatMessage[] | undefined;
            let sessionId: string | null = current.conversationId;
            const activeApiProfile = getActiveApiProfile(globalCfg);
            if (globalCfg.kind === 'openai-compatible') {
              sessionId = null;
              const recent = readRecentHistory(repoRoot, charId, activeApiProfile.maxHistoryTurns);
              history = [];
              for (const h of recent) {
                history.push({ role: 'user', content: h.user });
                history.push({ role: 'assistant', content: h.assistant });
              }
            }

            const modelOverride = globalCfg.kind === 'antigravity'
              ? (cfg.antigravity?.model || globalCfg.cliModel || undefined)
              : undefined;

            const wantsStream =
              globalCfg.kind === 'openai-compatible' &&
              (body.stream === true || String(req.headers.accept ?? '').includes('text/event-stream'));

            if (wantsStream) {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
              res.setHeader('Cache-Control', 'no-cache, no-transform');
              res.setHeader('Connection', 'keep-alive');
              res.setHeader('X-Accel-Buffering', 'no');

              const sendSse = (event: string, data: unknown) => {
                if (res.writableEnded) return;
                res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
              };

              const streamAc = new AbortController();
              const onClose = () => { streamAc.abort(); };
              req.on('close', onClose);

              try {
                sendSse('start', { speaker: charName });
                const messages: ChatMessage[] = [];
                if (systemPrompt.trim()) {
                  messages.push({ role: 'system', content: systemPrompt.trim() });
                }
                if (history && history.length > 0) {
                  messages.push(...history);
                }
                messages.push({ role: 'user', content: message });

                let lastCleanPreview = '';
                const fullText = await runApiChatCompletionStream(activeApiProfile, messages, {
                  modelOverride,
                  signal: streamAc.signal,
                  onDelta: (_delta, accumulated) => {
                    const clean = stripStreamingCues(accumulated);
                    if (clean !== lastCleanPreview) {
                      lastCleanPreview = clean;
                      sendSse('delta', { speaker: charName, text: clean });
                    }
                  },
                });

                const parsed = parseAvatarReply(fullText);
                const finalReplyText = parsed.replyText || fullText;
                sendSse('text_done', {
                  speaker: charName,
                  text: finalReplyText,
                  cues: parsed.cues,
                });

                let voiceWarning: string | undefined;
                if (parsed.replyText) {
                  try {
                    await invokeSayPy(repoRoot, {
                      text: parsed.replyText,
                      characterId: charId,
                      model,
                      speaker: charName,
                      userText: message,
                      cues: parsed.cues,
                      voice: cfg.tts?.voice,
                      rate: cfg.tts?.rate,
                      pitch: cfg.tts?.pitch,
                      scale: cfg.tts?.scale,
                      port: cfg.port ?? 5183,
                    });
                  } catch (voiceErr) {
                    voiceWarning = (voiceErr as Error).message;
                    console.warn(`[voice] say.py failed for ${model}:`, voiceWarning);
                  }
                }

                const totalLines = appendHistoryTurn(repoRoot, charId, message, finalReplyText);

                const updated = readMemoryState(repoRoot, charId);
                updated.conversationId = current.conversationId;
                updated.turnsInSession = (current.conversationId ? current.turnsInSession : 0) + 1;
                updated.lastActiveAt = new Date().toISOString();
                writeMemoryState(repoRoot, charId, updated);

                const every = cfg.memory?.consolidateEveryTurns ?? 6;
                if (totalLines - updated.lastConsolidatedLine >= every) {
                  void triggerConsolidation(model, cfg, rt);
                } else {
                  scheduleIdleConsolidation(model, cfg, rt);
                }

                sendSse('done', {
                  ok: true,
                  conversationId: updated.conversationId,
                  turnsInSession: updated.turnsInSession,
                  speaker: charName,
                  response: finalReplyText,
                  cues: parsed.cues,
                  voiceWarning,
                });
                if (!res.writableEnded) res.end();
              } catch (streamErr) {
                const msg = (streamErr as Error).message || '流式对话失败';
                rt.lastError = msg;
                sendSse('error', { error: msg });
                if (!res.writableEnded) res.end();
              } finally {
                req.off('close', onClose);
              }
              return;
            }

            const result = await runHarnessTurn({
              repoRoot,
              config: globalCfg,
              systemPrompt,
              userPrompt: message,
              history,
              sessionId,
              modelOverride,
              modeOverride: effectiveMode,
            });

            const parsed = parseAvatarReply(result.text);
            const spokenAlready = effectiveMode === 'agent' && hasRecentInboxDelivery(repoRoot, model, turnStartedAt);

            let voiceWarning: string | undefined;
            if (!spokenAlready && parsed.replyText) {
              try {
                await invokeSayPy(repoRoot, {
                  text: parsed.replyText,
                  characterId: charId,
                  model,
                  speaker: charName,
                  userText: message,
                  cues: parsed.cues,
                  voice: cfg.tts?.voice,
                  rate: cfg.tts?.rate,
                  pitch: cfg.tts?.pitch,
                  scale: cfg.tts?.scale,
                  port: cfg.port ?? 5183,
                });
              } catch (voiceErr) {
                voiceWarning = (voiceErr as Error).message;
                console.warn(`[voice] say.py failed for ${model}:`, voiceWarning);
              }
            }

            const totalLines = appendHistoryTurn(repoRoot, charId, message, parsed.replyText || result.text);

            const updated = readMemoryState(repoRoot, charId);
            updated.conversationId = result.sessionId || current.conversationId;
            updated.turnsInSession = (current.conversationId ? current.turnsInSession : 0) + 1;
            updated.lastActiveAt = new Date().toISOString();
            writeMemoryState(repoRoot, charId, updated);

            const every = cfg.memory?.consolidateEveryTurns ?? 6;
            if (totalLines - updated.lastConsolidatedLine >= every) {
              void triggerConsolidation(model, cfg, rt);
            } else {
              scheduleIdleConsolidation(model, cfg, rt);
            }

            json(200, {
              ok: true,
              conversationId: updated.conversationId,
              turnsInSession: updated.turnsInSession,
              speaker: charName,
              response: parsed.replyText || result.text,
              cues: parsed.cues,
              voiceWarning,
            });
          } catch (err) {
            const msg = (err as Error).message || '对话失败';
            rt.lastError = msg;
            json(500, { error: msg });
          } finally {
            rt.busy = false;
          }
        })().catch(err => {
          if (!res.headersSent) json(400, { error: (err as Error).message });
        });
  };

  return { middleware, dispose };
}

export function chatBridgePlugin(root: string): Plugin {
  const { middleware, dispose } = createChatBridgeMiddleware(root);
  return {
    name: 'las-chat-bridge',
    configureServer(server) {
      server.middlewares.use(middleware);
      server.httpServer?.once('close', dispose);
    },
  };
}
