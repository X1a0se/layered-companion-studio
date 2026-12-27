// Companion idle chatter & Pomodoro voice-line library + pure scheduling helpers.
// Zero Node.js dependencies so it runs identically on Desktop (Web/Electron) and Android.
import { EXPRESSIONS, MOTIONS } from '../engine/motion';
import type { UiLanguage } from './i18n';

export type TimeSlot = 'morning' | 'afternoon' | 'evening' | 'night' | 'any';
export type IdleChatterMode = 'preset' | 'ai-live';
export type PomodoroDialogueEvent = 'focus-start' | 'focus-complete' | 'break-complete' | 'focus-abandon';

export interface ChatterLine {
  text: string;
  expression: string;
  motion: string;
  sweat?: 'small' | 'big' | 'both' | 'off';
  timeSlot?: TimeSlot;
}

export interface IdleChatterSettings {
  enabled: boolean;
  mode: IdleChatterMode;
  /** Base interval in minutes; actual delay adds ±25% random jitter. */
  intervalMin: number;
  /** When true, show subtitle + expression/motion without TTS voice. */
  silent: boolean;
}

export const DEFAULT_IDLE_CHATTER_SETTINGS: IdleChatterSettings = {
  enabled: true,
  mode: 'preset',
  intervalMin: 4,
  silent: false,
};

const VALID_EXPRS = new Set(Object.keys(EXPRESSIONS));
const VALID_MOTIONS = new Set(Object.keys(MOTIONS));
const VALID_SLOTS = new Set<TimeSlot>(['morning', 'afternoon', 'evening', 'night', 'any']);

export function sanitizeChatterExpression(expr: unknown, fallback = 'smile'): string {
  return typeof expr === 'string' && VALID_EXPRS.has(expr) ? expr : fallback;
}

export function sanitizeChatterMotion(motion: unknown, fallback = 'tilt'): string {
  return typeof motion === 'string' && VALID_MOTIONS.has(motion) ? motion : fallback;
}

export function normalizeChatterLine(raw: unknown): ChatterLine | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const text = typeof r.text === 'string' ? r.text.trim() : '';
  if (!text || text.length < 2) return null;
  const timeSlot = typeof r.timeSlot === 'string' && VALID_SLOTS.has(r.timeSlot as TimeSlot)
    ? (r.timeSlot as TimeSlot)
    : 'any';
  const sweat = r.sweat === 'small' || r.sweat === 'big' || r.sweat === 'both' || r.sweat === 'off'
    ? r.sweat
    : undefined;
  return {
    text,
    expression: sanitizeChatterExpression(r.expression, 'smile'),
    motion: sanitizeChatterMotion(r.motion, 'tilt'),
    timeSlot,
    ...(sweat ? { sweat } : {}),
  };
}

export function normalizeChatterBank(raw: unknown): ChatterLine[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ChatterLine[] = [];
  for (const item of raw) {
    const line = normalizeChatterLine(item);
    if (!line || seen.has(line.text)) continue;
    seen.add(line.text);
    out.push(line);
  }
  return out;
}

export function getCurrentTimeSlot(now = new Date()): Exclude<TimeSlot, 'any'> {
  const h = now.getHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 18) return 'afternoon';
  if (h >= 18 && h < 23) return 'evening';
  return 'night';
}

export function describeTimeSlotZh(slot: Exclude<TimeSlot, 'any'>): string {
  switch (slot) {
    case 'morning': return '清晨/上午';
    case 'afternoon': return '午后/下午';
    case 'evening': return '傍晚/晚上';
    case 'night': return '深夜/凌晨';
  }
}

/** Computes next idle chatter delay in ms with ±25% random jitter (min 30s). */
export function computeNextIdleDelayMs(intervalMin: number, rng = Math.random): number {
  const clampedMin = Math.min(60, Math.max(1, Number.isFinite(intervalMin) ? intervalMin : 4));
  const baseMs = clampedMin * 60_000;
  const factor = 0.75 + rng() * 0.5; // [0.75, 1.25]
  return Math.max(30_000, Math.round(baseMs * factor));
}

/** Curated Flandre Scarlet idle chatter bank (time-aware + persona-authentic). */
export const FLANDRE_IDLE_LINES: ChatterLine[] = [
  // Morning
  {
    timeSlot: 'morning',
    expression: 'smile',
    motion: 'flutter',
    text: '（七彩水晶翅膀在晨光里轻轻扑扇，红瞳亮晶晶地看着你）哥哥早上好呀，今天也要记得多看看芙兰哦！',
  },
  {
    timeSlot: 'morning',
    expression: 'sleepy',
    motion: 'sway',
    text: '（揉了揉惺忪的眼睛，抱着小帽檐轻轻晃着身子）唔……红魔馆的早晨还是这么安静呢，哥哥有没有好好吃早饭呀？',
  },
  {
    timeSlot: 'morning',
    expression: 'smirk',
    motion: 'lean',
    text: '（俏皮地凑近屏幕，红瞳里闪着期待的光）新的一天开始啦，哥哥今天打算先陪芙兰玩，还是先忙正事呢？',
  },
  // Afternoon
  {
    timeSlot: 'afternoon',
    expression: 'pout',
    motion: 'tilt',
    text: '（轻轻晃着水晶翅膀，鼓起腮帮子歪头盯着你）哥哥忙了好久都没理我了，咲夜泡的红茶都快凉掉啦。',
  },
  {
    timeSlot: 'afternoon',
    expression: 'smile',
    motion: 'yura',
    text: '（悠闲地晃着身子，指尖轻轻点着空气里的光斑）下午好适合一起偷懒吃血红果酱点心呀，哥哥要不要歇五分钟？',
  },
  {
    timeSlot: 'afternoon',
    expression: 'jito',
    motion: 'lookAround',
    text: '（半眯着眼睛左右张望了一圈，又把视线落回哥哥身上）呼啊……美铃肯定又在门口打瞌睡了，哥哥可不许偷懒哦。',
  },
  // Evening
  {
    timeSlot: 'evening',
    expression: 'smile',
    motion: 'tiltL',
    text: '（晚霞把水晶翅膀映得一闪一闪的，软乎乎地歪过头）傍晚啦，哥哥今天辛苦咯，过来让芙兰给你充充电嘛！',
  },
  {
    timeSlot: 'evening',
    expression: 'shy',
    motion: 'lean',
    text: '（脸颊微微泛红，悄悄拉住衣角凑近一点）天黑之后才是吸血鬼最精神的时候哦，哥哥晚上要留点时间陪我玩，好不好嘛？',
  },
  {
    timeSlot: 'evening',
    expression: 'smug',
    motion: 'flutter',
    text: '（得意地扬起下巴，身后的水晶叮叮当当泛着微光）姐姐大人说晚上不许乱跑，所以我就乖乖待在这里守着哥哥啦！',
  },
  // Night
  {
    timeSlot: 'night',
    expression: 'worried',
    motion: 'leanL',
    text: '（微微皱起眉头，眼神却软乎乎地凑近看着你）这么晚了哥哥还没睡呀？再偷偷熬夜的话，芙兰真的要生气咯。',
  },
  {
    timeSlot: 'night',
    expression: 'dark',
    motion: 'lean',
    text: '（眼底高光暗了一瞬，又很快笑眯眯地软了下来）深夜的地下室只有我们两个人呢……哥哥要是困了，就靠过来闭上眼睛吧。',
  },
  {
    timeSlot: 'night',
    expression: 'sleepy',
    motion: 'sigh',
    text: '（轻轻打了个小哈欠，水晶翅膀散发着柔和的微光）夜深啦，别把眼睛累坏了，早点休息明天继续陪芙兰玩好不好？',
  },
  // Any time
  {
    timeSlot: 'any',
    expression: 'pout',
    motion: 'shake',
    text: '（委屈巴巴地轻轻摇了摇头，水晶翅膀蔫蔫地垂下来一点）喂，哥哥，你已经好一会儿没看芙兰了，摸一下我的头又不会少块肉嘛！',
  },
  {
    timeSlot: 'any',
    expression: 'smirk',
    motion: 'tilt',
    text: '（坏笑着歪了歪脑袋，红瞳一眨不眨地盯着屏幕）哼哼，哥哥刚才在想什么呢？别想瞒着芙兰哦，我可是一直在看着你呢。',
  },
  {
    timeSlot: 'any',
    expression: 'shy',
    motion: 'yura',
    sweat: 'small',
    text: '（轻轻晃着身子，小声嘀咕着把视线往旁边飘了飘）其实……就算什么都不说，只要哥哥待在屏幕前面，芙兰就很开心了啦。',
  },
  {
    timeSlot: 'any',
    expression: 'surprise',
    motion: 'flutter',
    text: '（忽然精神一振，七彩水晶翅膀欢快地扑扇了两下）啊！刚才有颗水晶闪了一下，是不是哥哥心里偷偷想到芙兰啦？',
  },
];

const GENERIC_IDLE_LINES: Record<UiLanguage, ChatterLine[]> = {
  zh: [
    { timeSlot: 'morning', expression: 'smile', motion: 'nod', text: '（轻轻挥了挥手，露出元气满满的微笑）早上好呀，今天也一起加油吧！' },
    { timeSlot: 'afternoon', expression: 'tilt', motion: 'sway', text: '（歪了歪头，安静地看着屏幕）忙了这么久，记得喝口水、活动一下肩膀哦。' },
    { timeSlot: 'evening', expression: 'smile', motion: 'tiltL', text: '（柔和地笑了起来）傍晚啦，今天过得还顺利吗？有空随时和我聊聊呀。' },
    { timeSlot: 'night', expression: 'worried', motion: 'sigh', text: '（关切地眨了眨眼）时间不早了呢，忙完手头的事就早点休息吧。' },
    { timeSlot: 'any', expression: 'smile', motion: 'lookAround', text: '（轻轻晃了晃身子，好奇地看向你）我一直都在这里陪着你哦，随时叫我就好。' },
    { timeSlot: 'any', expression: 'shy', motion: 'tilt', text: '（悄悄凑近了一点）发会儿呆也没关系，偶尔放空一下大脑会更轻松呢。' },
  ],
  en: [
    { timeSlot: 'morning', expression: 'smile', motion: 'nod', text: '(Gives a bright little wave) Good morning! Wishing you a smooth and happy day.' },
    { timeSlot: 'afternoon', expression: 'smile', motion: 'sway', text: '(Tilts head gently) You have been busy for a while. Remember to drink some water and stretch!' },
    { timeSlot: 'evening', expression: 'smile', motion: 'tiltL', text: '(Smiles warmly) Evening already. How did your day go? I am right here if you want to chat.' },
    { timeSlot: 'night', expression: 'worried', motion: 'sigh', text: '(Blinks softly with concern) It is getting late. Please wrap up soon and get some good rest.' },
    { timeSlot: 'any', expression: 'smile', motion: 'lookAround', text: '(Sways gently while watching you) Just checking in quietly. Call me anytime you need company.' },
  ],
  ja: [
    { timeSlot: 'morning', expression: 'smile', motion: 'nod', text: '（にっこり手を振って）おはよう！今日もいい一日にしようね。' },
    { timeSlot: 'afternoon', expression: 'smile', motion: 'sway', text: '（首をかしげて優しく見つめる）ずっとお疲れさま。たまには水を飲んで背伸びしてね。' },
    { timeSlot: 'evening', expression: 'smile', motion: 'tiltL', text: '（ふわりと微笑む）もう夕方だね。今日は順調だった？いつでも話しかけてね。' },
    { timeSlot: 'night', expression: 'worried', motion: 'sigh', text: '（少し心配そうに瞬きをする）もう遅い時間だよ。無理しすぎないで、早めに休んでね。' },
    { timeSlot: 'any', expression: 'smile', motion: 'lookAround', text: '（ゆらゆら揺れながらこちらを見る）ずっとそばにいるからね。いつでも呼んで。' },
  ],
};

/** Pomodoro lifecycle voice lines for Flandre and generic companions. */
const FLANDRE_POMODORO_LINES: Record<PomodoroDialogueEvent, ChatterLine[]> = {
  'focus-start': [
    {
      expression: 'smile',
      motion: 'nod',
      text: '（认真地点了点头，把七彩水晶翅膀悄悄收拢安静下来）好呀，专注时间开始！芙兰会乖乖在旁边守着哥哥，绝对不吵你，加油哦！',
    },
    {
      expression: 'smug',
      motion: 'flutter',
      text: '（自信地翘起嘴角，轻轻扑扇了一下翅膀）交给我监督吧！这轮番茄钟不许偷偷摸鱼，等哥哥完成了芙兰就好好奖励你！',
    },
    {
      expression: 'smile',
      motion: 'lean',
      text: '（温柔地凑近笑了一下，随即乖巧退回原位）开始专注啦，芙兰先保持安静，就在这里陪着最厉害的哥哥哦。',
    },
  ],
  'focus-complete': [
    {
      expression: 'surprise',
      motion: 'flutter',
      text: '（七彩水晶翅膀欢快地扑扇起来，红瞳亮晶晶地看着你）叮咚！专注完成啦，哥哥超级棒的！快伸个懒腰，休息时间要全用来陪芙兰哦！',
    },
    {
      expression: 'smile',
      motion: 'yura',
      text: '（开心地摇晃着身子，满脸崇拜地凑近屏幕）哇，一个番茄钟顺利拿下！辛苦啦好哥哥，喝口水歇一会儿，顺便摸摸芙兰的头嘛！',
    },
    {
      expression: 'shy',
      motion: 'lean',
      text: '（脸颊微红地凑近，声音软软的）哥哥刚才认真的样子好帅呀……休息时间到咯，现在可以光明正大地和芙兰贴贴啦！',
    },
  ],
  'break-complete': [
    {
      expression: 'smile',
      motion: 'tilt',
      text: '（轻轻歪了歪头，水晶翅膀温柔地闪了一下）休息时间结束咯，哥哥充满电了吗？准备好的话，我们继续下一轮专注吧！',
    },
    {
      expression: 'smirk',
      motion: 'nodSmall',
      text: '（俏皮地眨了眨眼，轻快地点点头）好啦好啦，偷懒时间到头咯！哥哥打起精神，芙兰继续在旁边给你当专属应援官！',
    },
  ],
  'focus-abandon': [
    {
      expression: 'pout',
      motion: 'shake',
      text: '（鼓起腮帮子轻轻摇了摇头，眼神里带着小幽怨）诶？怎么半途放弃啦，笨蛋哥哥是不是走神了？下次一定要坚持完哦！',
    },
    {
      expression: 'teary_worried',
      motion: 'tiltL',
      text: '（委屈巴巴地垂下眼角，又很快软乎乎地安慰你）唔，这轮中断了呀……是不是太累了？先深呼吸歇一歇，调整好状态我们再来！',
    },
  ],
};

const GENERIC_POMODORO_LINES: Record<UiLanguage, Record<PomodoroDialogueEvent, ChatterLine[]>> = {
  zh: {
    'focus-start': [
      { expression: 'smile', motion: 'nod', text: '（认真地点点头）专注时间开始啦，我会在旁边安静陪着你，加油！' },
      { expression: 'smug', motion: 'tilt', text: '（露出鼓励的微笑）进入专注状态吧，这轮结束我再来叫你休息！' },
    ],
    'focus-complete': [
      { expression: 'smile', motion: 'flutter', text: '（开心地拍了拍手）太棒了，专注完成！快站起来活动一下，好好休息几分钟吧！' },
      { expression: 'surprise', motion: 'yura', text: '（眼睛一亮）时间到啦，辛苦了！喝口水放松一下眼睛吧。' },
    ],
    'break-complete': [
      { expression: 'smile', motion: 'tilt', text: '（轻声提醒）休息结束啦，准备好开启下一轮专注了吗？' },
    ],
    'focus-abandon': [
      { expression: 'worried', motion: 'shake', text: '（关切地看着你）这轮提前结束了呢，没关系，调整一下状态随时重新开始。' },
    ],
  },
  en: {
    'focus-start': [
      { expression: 'smile', motion: 'nod', text: '(Nods warmly) Focus session started! I will stay quiet right beside you. You got this!' },
    ],
    'focus-complete': [
      { expression: 'smile', motion: 'flutter', text: '(Cheers happily) Awesome job, focus session complete! Take a breather and stretch a bit.' },
    ],
    'break-complete': [
      { expression: 'smile', motion: 'tilt', text: '(Gives a gentle nudge) Break time is over! Ready for the next focus round?' },
    ],
    'focus-abandon': [
      { expression: 'worried', motion: 'shake', text: '(Looks over gently) Stopped early this time—no worries, take a breath and try again when ready.' },
    ],
  },
  ja: {
    'focus-start': [
      { expression: 'smile', motion: 'nod', text: '（こくりとうなずく）集中タイム開始だよ！そばで静かに見守ってるから、頑張ってね。' },
    ],
    'focus-complete': [
      { expression: 'smile', motion: 'flutter', text: '（うれしそうに微笑む）お疲れさま、集中クリアだよ！少し肩を回してゆっくり休んでね。' },
    ],
    'break-complete': [
      { expression: 'smile', motion: 'tilt', text: '（やさしく声をかける）休憩おしまいだよ。次の集中も一緒にいこうね！' },
    ],
    'focus-abandon': [
      { expression: 'worried', motion: 'shake', text: '（少し心配そうに）途中で止めちゃったね。大丈夫、一息ついたらまた始めよう。' },
    ],
  },
};

export function getBuiltInIdleLines(model: string, lang: UiLanguage): ChatterLine[] {
  if (model === 'flandre' && lang === 'zh') return FLANDRE_IDLE_LINES;
  return GENERIC_IDLE_LINES[lang] ?? GENERIC_IDLE_LINES.zh;
}

export function pickNextChatterLine(
  pool: ChatterLine[],
  timeSlot: Exclude<TimeSlot, 'any'>,
  recentTexts: string[],
  rng = Math.random,
): ChatterLine | null {
  if (pool.length === 0) return null;
  const matching = pool.filter(l => !l.timeSlot || l.timeSlot === 'any' || l.timeSlot === timeSlot);
  const candidates = matching.length > 0 ? matching : pool;
  const recentSet = new Set(recentTexts.slice(-Math.min(4, Math.max(1, candidates.length - 1))));
  const fresh = candidates.filter(l => !recentSet.has(l.text));
  const pickFrom = fresh.length > 0 ? fresh : candidates;
  return pickFrom[Math.floor(rng() * pickFrom.length)] ?? pickFrom[0];
}

export function pickPomodoroLine(
  model: string,
  event: PomodoroDialogueEvent,
  lang: UiLanguage,
  recentTexts: string[],
  rng = Math.random,
): ChatterLine {
  const bank = model === 'flandre' && lang === 'zh'
    ? FLANDRE_POMODORO_LINES[event]
    : (GENERIC_POMODORO_LINES[lang] ?? GENERIC_POMODORO_LINES.zh)[event];
  const recentSet = new Set(recentTexts.slice(-2));
  const fresh = bank.filter(l => !recentSet.has(l.text));
  const pickFrom = fresh.length > 0 ? fresh : bank;
  return pickFrom[Math.floor(rng() * pickFrom.length)] ?? bank[0];
}

/** Shared prompt builder for AI-generating a full idle chatter bank from a character's existing persona. */
export function buildGenerateChatterBankPrompt(charName: string, persona: string): string {
  return [
    '你是一位顶级二次元桌宠角色编剧。不要调用任何工具，不要解释，只输出一个合法 JSON 对象。',
    `角色名称：${charName}`,
    '',
    '【现有人设设定】',
    persona.slice(0, 2600),
    '',
    '请严格贴合以上人设的称呼、口癖、性格与世界观，为该角色编写 12 条「桌面闲置碎碎念」台词，返回 JSON 格式：',
    '{"lines":[{"timeSlot":"morning|afternoon|evening|night|any","expression":"...","motion":"...","text":"（简短动作神态描写）纯口语碎碎念"}]}',
    '',
    '要求：',
    '1. 12 条台词尽量均匀覆盖：morning（2条）、afternoon（2条）、evening（2条）、night（2条）、any（4条）。',
    '2. 每条 text 必须采用「（10~25字动作与神态描写）15~40字纯净自然口语」格式，去 AI 味、绝不说客服套话、不使用星号或 emoji。',
    '3. expression 只能从以下 ID 中选：smile, shy, smug, smirk, surprise, pout, flat, angry, jito, worried, teary, teary_worried, sad, void, dark, sleepy, neutral。',
    '4. motion 只能从以下 ID 中选：flutter, tilt, tiltL, nod, nodSmall, shake, lean, leanL, yura, sway, breeze, lookAround, sigh。',
    '5. 严格只输出合法 JSON 对象，不要附加 Markdown 解释。',
  ].join('\n');
}

/** Shared prompt builder for generating a single live AI idle chatter line. */
export function buildLiveIdleChatterPrompt(
  charName: string,
  persona: string,
  opts: { now?: Date; memorySnippet?: string; recentLines?: string[] } = {},
): string {
  const now = opts.now ?? new Date();
  const slot = getCurrentTimeSlot(now);
  const timeStr = now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  const recentBlock = opts.recentLines && opts.recentLines.length > 0
    ? `\n最近刚说过的碎碎念（请换个话题与角度，不要重复）：\n${opts.recentLines.slice(-4).map(s => `- ${s}`).join('\n')}`
    : '';
  const memoryBlock = opts.memorySnippet?.trim()
    ? `\n【近期记忆参考（自然融入即可，绝不提“记忆文件”）】\n${opts.memorySnippet.slice(0, 800)}`
    : '';

  return [
    '不要调用任何工具，不要解释，只输出一个合法 JSON 对象。',
    `你现在化身桌面角色「${charName}」，用户有一小会儿没理你了，请自然地说一句贴合当下时间的闲置碎碎念。`,
    `当前时间：${timeStr}（${describeTimeSlotZh(slot)}）`,
    '',
    '【角色人设】',
    persona.slice(0, 2200),
    memoryBlock,
    recentBlock,
    '',
    '严格返回以下 JSON：',
    '{"text":"（10~25字动作与神态描写）15~45字纯净自然口语","expression":"smile","motion":"tilt"}',
    '可选 expression：smile, shy, smug, smirk, surprise, pout, flat, angry, jito, worried, teary, teary_worried, sad, void, dark, sleepy, neutral。',
    '可选 motion：flutter, tilt, tiltL, nod, nodSmall, shake, lean, leanL, yura, sway, breeze, lookAround, sigh。',
  ].filter(Boolean).join('\n');
}
