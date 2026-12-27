// Visual Persona Studio backend: reads/writes cross-harness character configs & persona.md,
// serves built-in persona templates, runs AI persona generation via the active harness,
// and triggers live TTS voice + expression preview via say.py.
import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readCharacterConfig, readCharacterPersona, type CharacterConfig } from './chat-bridge';
import { invokeSayPy, runHarnessTurn } from './harness';
import { readMemoryFiles } from './memory-store';
import { normalizeStudioPaths, type StudioPaths } from './paths';
import {
  buildGenerateChatterBankPrompt,
  buildLiveIdleChatterPrompt,
  normalizeChatterBank,
  normalizeChatterLine,
  type ChatterLine,
} from '../editor/companion-chatter';

export interface VoiceOption {
  id: string;
  label: string;
  lang: string;
  style: string;
}

export const VOICE_CATALOG: VoiceOption[] = [
  { id: 'zh-CN-XiaoyiNeural', label: '晓伊 (少女甜美·推荐)', lang: '中文', style: '活泼/萝莉/少女' },
  { id: 'zh-CN-XiaoxiaoNeural', label: '晓晓 (清亮自然)', lang: '中文', style: '日常/傲娇/搭档' },
  { id: 'zh-CN-XiaohanNeural', label: '晓涵 (温柔知性)', lang: '中文', style: '温柔大姐姐/治愈' },
  { id: 'zh-CN-XiaoshuangNeural', label: '晓双 (元气幼态)', lang: '中文', style: '元气/可爱/小妹妹' },
  { id: 'zh-CN-XiaomengNeural', label: '晓梦 (俏皮轻快)', lang: '中文', style: '轻松/调皮' },
  { id: 'zh-CN-XiaoruiNeural', label: '晓睿 (沉稳成熟)', lang: '中文', style: '御姐/冷静' },
  { id: 'zh-CN-YunxiNeural', label: '云希 (少年阳光)', lang: '中文', style: '少年/男声' },
  { id: 'zh-CN-YunjianNeural', label: '云健 (磁性沉稳)', lang: '中文', style: '青年/男声' },
  { id: 'ja-JP-NanamiNeural', label: 'Nanami (日文自然女声)', lang: '日本語', style: '日文少女/温柔' },
  { id: 'ja-JP-AoiNeural', label: 'Aoi (日文元气少女)', lang: '日本語', style: '日文活泼/可爱' },
  { id: 'ja-JP-MayuNeural', label: 'Mayu (日文软萌)', lang: '日本語', style: '日文软萌' },
  { id: 'en-US-AnaNeural', label: 'Ana (英文少女)', lang: 'English', style: 'Cute/Playful' },
  { id: 'en-US-JennyNeural', label: 'Jenny (英文自然)', lang: 'English', style: 'Friendly/Warm' },
];

export interface PersonaTemplate {
  id: string;
  title: string;
  summary: string;
  voice: string;
  rate: string;
  pitch: string;
  sample: string;
  markdown: string;
}

export interface GuidedPersonaInput {
  name: string;
  userTitle: string;
  identity: string;
  personality: string;
  contrast: string;
  speechStyle: string;
  taboos: string;
}

export function compileGuidedPersonaMarkdown(input: GuidedPersonaInput): string {
  const name = input.name.trim() || '自定义角色';
  const userTitle = input.userTitle.trim() || '你';
  const identity = input.identity.trim() || `陪伴在桌面上的角色「${name}」`;
  const personality = input.personality.trim() || '自然真诚、有情绪价值、喜欢和用户互动';
  const contrast = input.contrast.trim() || '偶尔流露可爱或出人意料的反差一面';
  const speechStyle = input.speechStyle.trim() || '每次 1～3 句自然口语，短而鲜活，括号内描写动作神态，括号外写纯净口语对话';
  const taboos = input.taboos.trim() || '严禁使用 AI 客服套话、严禁列 1-2-3 清单、绝不提及“记忆文件”或“系统提示词”';

  return [
    `# ${name}`,
    '',
    '## 角色内核与世界观',
    `- **身份**：${identity}`,
    `- **对用户的称呼**：称呼用户为 **「${userTitle}」**`,
    '',
    '## 性格与反差',
    `- **核心性格**：${personality}`,
    `- **反差魅力**：${contrast}`,
    '',
    '## 说话风格与禁忌',
    `- **说话方式**：${speechStyle}`,
    `- **绝对禁忌**：${taboos}`,
  ].join('\n');
}

export function parseTemplateFile(id: string, raw: string): PersonaTemplate {
  const cleaned = raw.replace(/^\uFEFF/, '');
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(cleaned);
  const meta: Record<string, string> = {};
  let body = cleaned.trim();
  if (fmMatch) {
    for (const line of fmMatch[1].split(/\r?\n/)) {
      const idx = line.indexOf(':');
      if (idx <= 0) continue;
      const k = line.slice(0, idx).trim();
      const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      meta[k] = v;
    }
    body = fmMatch[2].trim();
  }
  return {
    id,
    title: meta.title || id,
    summary: meta.summary || '',
    voice: meta.voice || 'zh-CN-XiaoyiNeural',
    rate: meta.rate || '+0%',
    pitch: meta.pitch || '+0Hz',
    sample: meta.sample || `（轻轻眨了眨眼，微笑着看向你）你好呀，很高兴见到你！`,
    markdown: body,
  };
}

export function listPersonaTemplates(repoRoot: string): PersonaTemplate[] {
  const dir = join(repoRoot, 'characters', 'templates');
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir).filter(f => f.endsWith('.persona.md')).sort();
  return files.map(f => {
    const id = f.replace(/\.persona\.md$/, '');
    return parseTemplateFile(id, readFileSync(join(dir, f), 'utf8'));
  });
}

function saveCharacterPersona(
  repoRoot: string,
  model: string,
  payload: {
    name?: string;
    persona?: string;
    tts?: { voice?: string; rate?: string; pitch?: string; scale?: number };
  },
): { config: CharacterConfig; persona: string } {
  const cfg = readCharacterConfig(repoRoot, model);
  const charId = cfg.id || model;
  cfg.id = charId;
  cfg.model = cfg.model || model;
  if (typeof payload.name === 'string' && payload.name.trim()) {
    cfg.name = payload.name.trim();
  } else if (!cfg.name) {
    cfg.name = charId;
  }
  if (payload.tts) {
    cfg.tts = {
      voice: payload.tts.voice?.trim() || cfg.tts?.voice || 'zh-CN-XiaoyiNeural',
      rate: payload.tts.rate?.trim() || cfg.tts?.rate || '+0%',
      pitch: payload.tts.pitch?.trim() || cfg.tts?.pitch || '+0Hz',
      scale: typeof payload.tts.scale === 'number' && Number.isFinite(payload.tts.scale)
        ? payload.tts.scale
        : (cfg.tts?.scale ?? 1.25),
    };
  }
  const cfgPath = join(repoRoot, 'characters', `${charId}.json`);
  const personaPath = join(repoRoot, 'characters', `${charId}.persona.md`);
  mkdirSync(dirname(cfgPath), { recursive: true });
  writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');

  const nextPersona = typeof payload.persona === 'string' && payload.persona.trim()
    ? payload.persona.trim()
    : readCharacterPersona(repoRoot, charId, cfg.name);
  writeFileSync(personaPath, nextPersona + '\n', 'utf8');
  return { config: cfg, persona: nextPersona };
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 200_000) throw new Error('请求内容过长');
  }
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

export function createPersonaMiddleware(
  rootOrPaths: string | StudioPaths,
): (req: IncomingMessage, res: ServerResponse, next: () => void) => void {
  const paths = normalizeStudioPaths(rootOrPaths);
  const root = paths.dataRoot;
  const templatesRoot = paths.resourcesRoot;
  return (req, res, next) => {
    const pathname = (req.url ?? '').split('?')[0];

    const json = (code: number, payload: unknown) => {
      res.statusCode = code;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'GET' && pathname === '/__persona/templates') {
      return json(200, {
        templates: listPersonaTemplates(templatesRoot),
        voices: VOICE_CATALOG,
      });
    }

        const m = /^\/__persona\/([\w-]+)(?:\/(generate|recommend-voice|preview-voice|chatter-bank|generate-chatter|idle-chatter))?$/.exec(pathname);
        if (!m) return next();

        const [, model, action] = m;

        if (action === 'chatter-bank') {
          const cfg = readCharacterConfig(root, model);
          const charId = cfg.id || model;
          const bankPath = join(root, 'characters', `${charId}.chatter.json`);

          if (req.method === 'GET') {
            if (!existsSync(bankPath)) {
              return json(200, { custom: false, lines: [], updatedAt: null });
            }
            try {
              const raw = JSON.parse(readFileSync(bankPath, 'utf8').replace(/^\uFEFF/, '')) as {
                lines?: unknown;
                updatedAt?: string;
              };
              const lines = normalizeChatterBank(raw.lines);
              return json(200, { custom: lines.length > 0, lines, updatedAt: raw.updatedAt ?? null });
            } catch {
              return json(200, { custom: false, lines: [], updatedAt: null });
            }
          }

          if (!req.headers['x-las-chat']) {
            return json(405, { error: '仅限前端页面调用' });
          }

          if (req.method === 'DELETE') {
            try {
              if (existsSync(bankPath)) unlinkSync(bankPath);
            } catch { /* ignore */ }
            return json(200, { ok: true, custom: false, lines: [] });
          }

          if (req.method === 'POST') {
            void (async () => {
              const body = await readJsonBody(req);
              const lines = normalizeChatterBank(body.lines);
              if (lines.length === 0) return json(400, { error: '台词列表不能为空' });
              const updatedAt = new Date().toISOString();
              mkdirSync(dirname(bankPath), { recursive: true });
              writeFileSync(bankPath, JSON.stringify({ updatedAt, lines }, null, 2) + '\n', 'utf8');
              json(200, { ok: true, custom: true, lines, updatedAt });
            })().catch(err => {
              if (!res.headersSent) json(400, { error: (err as Error).message });
            });
            return;
          }

          return json(405, { error: '不支持的方法' });
        }

        if (req.method === 'GET' && !action) {
          const cfg = readCharacterConfig(root, model);
          const charId = cfg.id || model;
          const charName = cfg.name || model;
          const personaPath = join(root, 'characters', `${charId}.persona.md`);
          return json(200, {
            id: charId,
            name: charName,
            hasPersona: existsSync(personaPath),
            persona: readCharacterPersona(root, charId, charName),
            tts: {
              voice: cfg.tts?.voice || 'zh-CN-XiaoyiNeural',
              rate: cfg.tts?.rate || '+0%',
              pitch: cfg.tts?.pitch || '+0Hz',
              scale: cfg.tts?.scale ?? 1.25,
            },
            voices: VOICE_CATALOG,
          });
        }

        if (req.method !== 'POST' || !req.headers['x-las-chat']) {
          return json(405, { error: '仅限前端页面调用' });
        }

        if (!action) {
          void (async () => {
            const body = await readJsonBody(req);
            const saved = saveCharacterPersona(root, model, {
              name: typeof body.name === 'string' ? body.name : undefined,
              persona: typeof body.persona === 'string' ? body.persona : undefined,
              tts: body.tts && typeof body.tts === 'object' ? (body.tts as CharacterConfig['tts']) : undefined,
            });
            json(200, { ok: true, ...saved });
          })().catch(err => {
            if (!res.headersSent) json(400, { error: (err as Error).message });
          });
          return;
        }

        if (action === 'generate') {
          void (async () => {
            const body = await readJsonBody(req);
            const idea = typeof body.idea === 'string' ? body.idea.trim() : '';
            if (!idea) return json(400, { error: '请先输入 1～2 句角色灵感描述' });
            const voiceIds = VOICE_CATALOG.map(v => `${v.id}(${v.label})`).join(', ');
            const prompt = [
              '你是一位顶级二次元桌宠角色编剧。不要调用任何工具，不要解释，只输出一个合法 JSON 对象。',
              `用户灵感：「${idea}」`,
              '',
              '请根据灵感生成一套鲜活、去 AI 味、适合桌面 Live2D 语音陪聊的角色人设，返回 JSON 字段：',
              '- name: 简短角色显示名（2~8字）',
              '- persona: 完整的 Markdown 人设文档（包含「角色内核与世界观」「性格与反差」「说话风格与禁忌」，300~650字，强调 1~3 句自然口语、括号内动作描写+括号外纯净口语、拒绝客服腔）',
              `- voice: 从以下音色 ID 中挑选最贴合的一个：${voiceIds}`,
              '- rate: 语速调节字符串（例如 "+5%" / "+0%" / "-4%"）',
              '- pitch: 音调调节字符串（例如 "+6Hz" / "+0Hz" / "-4Hz"）',
              '- sample: 一句试听开场白，格式必须是「（动作与神态描写）纯口语台词」',
              '- expression: 试听开场白对应的表情 ID（smile / shy / smug / smirk / pout / surprise 之一）',
              '- motion: 试听开场白对应的动作 ID（flutter / tilt / nod / lean / yura 之一）',
              '',
              '严格只输出 JSON 对象。',
            ].join('\n');

            const resTurn = await runHarnessTurn({
              repoRoot: root,
              userPrompt: prompt,
              modeOverride: 'companion',
              temperature: 0.85,
              timeoutMs: 90_000,
            });
            const parsed = extractJsonObject(resTurn.text);
            if (!parsed || typeof parsed.persona !== 'string') {
              throw new Error('模型未能返回合法的人设 JSON，请重试或换一个模型。');
            }
            json(200, {
              ok: true,
              name: typeof parsed.name === 'string' ? parsed.name.trim() : model,
              persona: parsed.persona.trim(),
              voice: typeof parsed.voice === 'string' && VOICE_CATALOG.some(v => v.id === parsed.voice)
                ? parsed.voice
                : 'zh-CN-XiaoyiNeural',
              rate: typeof parsed.rate === 'string' ? parsed.rate.trim() : '+0%',
              pitch: typeof parsed.pitch === 'string' ? parsed.pitch.trim() : '+0Hz',
              scale: typeof parsed.scale === 'number' && Number.isFinite(parsed.scale) ? parsed.scale : 1.25,
              sample: typeof parsed.sample === 'string' ? parsed.sample.trim() : '',
              expression: typeof parsed.expression === 'string' ? parsed.expression.trim() : 'smile',
              motion: typeof parsed.motion === 'string' ? parsed.motion.trim() : 'tilt',
            });
          })().catch(err => {
            if (!res.headersSent) json(500, { error: (err as Error).message });
          });
          return;
        }

        if (action === 'recommend-voice') {
          void (async () => {
            const body = await readJsonBody(req);
            const charName = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : model;
            const personaText = typeof body.persona === 'string' ? body.persona.trim() : '';
            const styleHint = typeof body.hint === 'string' ? body.hint.trim() : '';
            const voiceList = VOICE_CATALOG.map(v => `- ${v.id}: [${v.lang}] ${v.label} (${v.style})`).join('\n');

            const prompt = [
              '你是一位专业的配音导演（CV 选角与语音调音专家）。不要调用任何工具，不要解释，只输出一个合法 JSON 对象。',
              `角色名称：${charName}`,
              styleHint ? `用户的额外声线偏好：${styleHint}` : '',
              personaText ? `角色人设摘要：\n${personaText.slice(0, 1200)}` : '',
              '',
              '请从以下可用的 edge-tts 音色列表中挑选最贴合该角色的一个，并给出微调参数：',
              voiceList,
              '',
              '输出 JSON 字段：',
              '- voice: 必须严格等于上述列表中的某一个 ID',
              '- rate: 语速调节，范围 "-20%" 到 "+25%"（例如 "+6%"、"+0%"、"-5%"）',
              '- pitch: 音调调节，范围 "-12Hz" 到 "+15Hz"（例如 "+8Hz"、"+0Hz"、"-4Hz"）',
              '- scale: 元音口型共振峰缩放倍率，数字 1.0 到 1.4（少女/高音 1.25~1.35，自然/御姐 1.1~1.2，男声 1.0）',
              '- reason: 一句话说明为什么这样搭配（不超过 40 字）',
              '- sample: 一句贴合该角色人设与所选语言的试听台词，格式为「（动作描写）纯口语台词」',
              '- expression: 试听表情（smile / shy / smug / smirk / pout / surprise 之一）',
              '- motion: 试听动作（flutter / tilt / nod / lean / yura 之一）',
              '',
              '严格只输出 JSON 对象。',
            ].filter(Boolean).join('\n');

            const resTurn = await runHarnessTurn({
              repoRoot: root,
              userPrompt: prompt,
              modeOverride: 'companion',
              temperature: 0.7,
              timeoutMs: 60_000,
            });
            const parsed = extractJsonObject(resTurn.text);
            if (!parsed || typeof parsed.voice !== 'string') {
              throw new Error('AI 未能返回合法的声线推荐 JSON，请重试或检查 AI 引擎连接。');
            }
            const pickedVoice = VOICE_CATALOG.some(v => v.id === parsed.voice)
              ? parsed.voice
              : 'zh-CN-XiaoyiNeural';
            const rawScale = Number(parsed.scale);
            const scale = Number.isFinite(rawScale) ? Math.min(1.5, Math.max(0.8, rawScale)) : 1.25;
            json(200, {
              ok: true,
              voice: pickedVoice,
              rate: typeof parsed.rate === 'string' && /^[+-]?\d+%$/.test(parsed.rate.trim()) ? parsed.rate.trim() : '+0%',
              pitch: typeof parsed.pitch === 'string' && /^[+-]?\d+Hz$/i.test(parsed.pitch.trim()) ? parsed.pitch.trim() : '+0Hz',
              scale,
              reason: typeof parsed.reason === 'string' ? parsed.reason.trim() : '',
              sample: typeof parsed.sample === 'string' ? parsed.sample.trim() : '',
              expression: typeof parsed.expression === 'string' ? parsed.expression.trim() : 'smile',
              motion: typeof parsed.motion === 'string' ? parsed.motion.trim() : 'tilt',
            });
          })().catch(err => {
            if (!res.headersSent) json(500, { error: (err as Error).message });
          });
          return;
        }

        if (action === 'preview-voice') {
          void (async () => {
            const body = await readJsonBody(req);
            const text = typeof body.text === 'string' ? body.text.trim() : '';
            if (!text) return json(400, { error: '请输入试听台词' });
            const cfg = readCharacterConfig(root, model);
            const expression = typeof body.expression === 'string' && body.expression ? body.expression : 'smile';
            const motion = typeof body.motion === 'string' && body.motion ? body.motion : 'tilt';
            const out = await invokeSayPy(root, {
              text,
              characterId: cfg.id || model,
              model,
              speaker: typeof body.speaker === 'string' && body.speaker.trim() ? body.speaker : (cfg.name || model),
              userText: typeof body.userText === 'string' && body.userText.trim() ? body.userText.trim() : undefined,
              voice: typeof body.voice === 'string' && body.voice.trim() ? body.voice : cfg.tts?.voice,
              rate: typeof body.rate === 'string' && body.rate.trim() ? body.rate : cfg.tts?.rate,
              pitch: typeof body.pitch === 'string' && body.pitch.trim() ? body.pitch : cfg.tts?.pitch,
              scale: typeof body.scale === 'number' ? body.scale : cfg.tts?.scale,
              cues: [{ t: 0, expression, motion }],
            });
            json(200, { ok: true, detail: out });
          })().catch(err => {
            if (!res.headersSent) json(500, { error: (err as Error).message });
          });
          return;
        }

        if (action === 'generate-chatter') {
          void (async () => {
            const body = await readJsonBody(req);
            const cfg = readCharacterConfig(root, model);
            const charId = cfg.id || model;
            const charName = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : (cfg.name || model);
            const persona = typeof body.persona === 'string' && body.persona.trim()
              ? body.persona.trim()
              : readCharacterPersona(root, charId, charName);
            const prompt = buildGenerateChatterBankPrompt(charName, persona);
            const resTurn = await runHarnessTurn({
              repoRoot: root,
              userPrompt: prompt,
              modeOverride: 'companion',
              temperature: 0.88,
              timeoutMs: 90_000,
            });
            const parsed = extractJsonObject(resTurn.text);
            const lines: ChatterLine[] = normalizeChatterBank(parsed?.lines);
            if (lines.length === 0) {
              throw new Error('AI 未能返回合法的碎碎念台词列表，请重试或检查 AI 引擎配置。');
            }
            const updatedAt = new Date().toISOString();
            const bankPath = join(root, 'characters', `${charId}.chatter.json`);
            mkdirSync(dirname(bankPath), { recursive: true });
            writeFileSync(bankPath, JSON.stringify({ updatedAt, lines }, null, 2) + '\n', 'utf8');
            json(200, { ok: true, custom: true, lines, updatedAt });
          })().catch(err => {
            if (!res.headersSent) json(500, { error: (err as Error).message });
          });
          return;
        }

        if (action === 'idle-chatter') {
          void (async () => {
            const body = await readJsonBody(req);
            const cfg = readCharacterConfig(root, model);
            const charId = cfg.id || model;
            const charName = cfg.name || model;
            const persona = readCharacterPersona(root, charId, charName);
            const recentLines = Array.isArray(body.recentLines)
              ? body.recentLines.filter((x): x is string => typeof x === 'string').slice(-4)
              : [];
            let memorySnippet = '';
            try {
              const mem = readMemoryFiles(root, charId, charName);
              memorySnippet = [mem.userProfile.slice(0, 350), mem.charMemory.slice(0, 450)].filter(Boolean).join('\n');
            } catch { /* optional */ }
            const prompt = buildLiveIdleChatterPrompt(charName, persona, {
              memorySnippet,
              recentLines,
            });
            const resTurn = await runHarnessTurn({
              repoRoot: root,
              userPrompt: prompt,
              modeOverride: 'companion',
              temperature: 0.9,
              timeoutMs: 45_000,
            });
            const parsed = extractJsonObject(resTurn.text);
            const line = normalizeChatterLine(parsed) ?? (resTurn.text.trim()
              ? { text: resTurn.text.trim().slice(0, 140), expression: 'smile', motion: 'tilt' }
              : null);
            if (!line) throw new Error('AI 未返回有效的碎碎念内容');
            json(200, { ok: true, line });
          })().catch(err => {
            if (!res.headersSent) json(500, { error: (err as Error).message });
          });
        }
  };
}

export function personaPlugin(root: string): Plugin {
  return {
    name: 'las-persona-studio',
    configureServer(server) {
      server.middlewares.use(createPersonaMiddleware(root));
    },
  };
}
