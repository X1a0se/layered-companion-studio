// Parameter table: SPEC §6 as code. Ids and ranges shared with mesh-avatar-studio v1 are kept
// identical so the ported tracking code can drive this runtime unchanged (docs/porting-plan.md).

export interface ParamDef {
  id: string;
  label: string;
  min: number;
  max: number;
  def: number;
  group: string;
}

const LR = ['L', 'R'] as const;

function segParams(id: string, label: string, count: number): ParamDef[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${id}#${i + 1}`, label: `${label} #${i + 1}`, min: -1, max: 1, def: 0, group: '物理',
  }));
}

export const PARAMS: readonly ParamDef[] = [
  { id: 'angleX', label: '头部 左右', min: -30, max: 30, def: 0, group: '头部' },
  { id: 'angleY', label: '头部 上下', min: -30, max: 30, def: 0, group: '头部' },
  { id: 'angleZ', label: '头部 倾斜', min: -30, max: 30, def: 0, group: '头部' },
  { id: 'bodyAngleX', label: '身体 左右', min: -10, max: 10, def: 0, group: '身体' },
  { id: 'bodyAngleY', label: '身体 前后', min: -10, max: 10, def: 0, group: '身体' },
  { id: 'bodyAngleZ', label: '身体 倾斜', min: -10, max: 10, def: 0, group: '身体' },
  { id: 'bodyY', label: '身体 上下', min: -120, max: 120, def: 0, group: '身体' },
  { id: 'breath', label: '呼吸', min: 0, max: 1, def: 0, group: '身体' },
  { id: 'weightShift', label: '重心偏移', min: -1, max: 1, def: 0, group: '身体' },
  // The half-lidded eye of the base drawing is eyeOpen = 1 (SPEC v0.6); 1.25 = wide.
  { id: 'eyeLOpen', label: '左眼 睁开', min: 0, max: 1.25, def: 1, group: '眼睛' },
  { id: 'eyeROpen', label: '右眼 睁开', min: 0, max: 1.25, def: 1, group: '眼睛' },
  { id: 'eyeSmile', label: '笑眼', min: 0, max: 1, def: 0, group: '眼睛' },
  { id: 'eyeLSmile', label: '左 笑眼', min: 0, max: 1, def: 0, group: '眼睛' },
  { id: 'eyeRSmile', label: '右 笑眼', min: 0, max: 1, def: 0, group: '眼睛' },
  { id: 'gazeX', label: '视线 左右', min: -1, max: 1, def: 0, group: '眼睛' },
  { id: 'gazeY', label: '视线 上下', min: -1, max: 1, def: 0, group: '眼睛' },
  { id: 'browY', label: '眉毛 上下', min: -1, max: 1, def: 0, group: '眉毛' },
  { id: 'browAngle', label: '眉毛 角度', min: -1, max: 1, def: 0, group: '眉毛' },
  { id: 'browLY', label: '左眉 上下', min: -1, max: 1, def: 0, group: '眉毛' },
  { id: 'browRY', label: '右眉 上下', min: -1, max: 1, def: 0, group: '眉毛' },
  { id: 'browForm', label: '眉形 愤怒↔困扰', min: -1, max: 1, def: 0, group: '眉毛' },
  { id: 'mouthOpen', label: '嘴部 张开', min: 0, max: 1, def: 0, group: '嘴部' },
  { id: 'mouthForm', label: '嘴型', min: -1, max: 1, def: 0, group: '嘴部' },
  { id: 'mouthWide', label: '嘴部 嘟嘴↔拉宽', min: -1, max: 1, def: 0, group: '嘴部' },
  { id: 'mouthRound', label: '嘴部 圆润度', min: 0, max: 1, def: 0, group: '嘴部' },
  { id: 'blush', label: '脸红', min: 0, max: 1, def: 0, group: '嘴部' },
  ...LR.flatMap(s => [
    { id: `armSwing${s}`, label: `手臂 摆动 ${s}`, min: -1, max: 1, def: 0, group: '手臂' },
    { id: `elbowBend${s}`, label: `手肘 ${s}`, min: 0, max: 1, def: 0, group: '手臂' },
    { id: `armLift${s}`, label: `手臂 抬起 ${s}`, min: 0, max: 1, def: 0, group: '手臂' },
    { id: `handPose${s}`, label: `手势 ${s}`, min: 0, max: 3, def: 0, group: '手臂' },
  ]),
  { id: 'hairFront', label: '刘海', min: -1, max: 1, def: 0, group: '物理' },
  { id: 'hairSideL', label: '侧发 L', min: -1, max: 1, def: 0, group: '物理' },
  { id: 'hairSideR', label: '侧发 R', min: -1, max: 1, def: 0, group: '物理' },
  { id: 'hairBack', label: '后发', min: -1, max: 1, def: 0, group: '物理' },
  { id: 'skirtSway', label: '裙摆', min: -1, max: 1, def: 0, group: '物理' },
  { id: 'apronSway', label: '围裙', min: -1, max: 1, def: 0, group: '物理' },
  { id: 'bowSway', label: '蝴蝶结', min: -1, max: 1, def: 0, group: '物理' },
  { id: 'chest', label: '胸部 晃动', min: -1, max: 1, def: 0, group: '物理' },
  { id: 'hatSway', label: '帽子', min: -1, max: 1, def: 0, group: '物理' },
  { id: 'peachSway', label: '桃子挂饰', min: -1, max: 1, def: 0, group: '物理' },
  // flandre (swap models): crystal wings and the mob cap get their own physics chains
  { id: 'wingL', label: '翅膀 L', min: -1, max: 1, def: 0, group: '物理' },
  { id: 'wingR', label: '翅膀 R', min: -1, max: 1, def: 0, group: '物理' },
  ...segParams('wingL', '翅膀 L', 2),
  ...segParams('wingR', '翅膀 R', 2),
  ...segParams('hatSway', '帽子', 1),
  ...segParams('hairFront', '刘海', 2),
  ...segParams('hairSideL', '侧发 L', 4),
  ...segParams('hairSideR', '侧发 R', 4),
  ...segParams('hairBack', '后发', 5),
  ...segParams('skirtSway', '裙摆', 3),
  ...segParams('apronSway', '围裙', 2),
  ...segParams('bowSway', '蝴蝶结', 2),
  ...segParams('chest', '胸部 晃动', 1),
  ...['smug', 'pout', 'shy', 'surprise', 'sad'].map(e => (
    { id: `exp:${e}`, label: e, min: 0, max: 1, def: 0, group: '表情' })),
  // flandre: image swaps (brows_worried, eyes_jito)
  { id: 'exp:worried', label: '八字眉', min: 0, max: 1, def: 0, group: '表情' },
  { id: 'exp:jito', label: '半眯眼', min: 0, max: 1, def: 0, group: '表情' },
  // trio (12/23)
  { id: 'exp:angry', label: '怒眉', min: 0, max: 1, def: 0, group: '表情' },
  { id: 'exp:flat', label: '撇嘴', min: 0, max: 1, def: 0, group: '表情' },
  { id: 'exp:smirk', label: '坏笑（虎牙）', min: 0, max: 1, def: 0, group: '表情' },
  { id: 'exp:void', label: '空洞眼（消除高光）', min: 0, max: 1, def: 0, group: '表情' },
  { id: 'exp:gloom', label: '面部阴影', min: 0, max: 1, def: 0, group: '表情' },
  // tear-sweat (12/23)
  { id: 'exp:teary', label: '泪眼', min: 0, max: 1, def: 0, group: '表情' },
  { id: 'sweatBig', label: '汗滴·大', min: 0, max: 1, def: 0, group: '特效' },
  { id: 'sweatSmall', label: '汗滴·小', min: 0, max: 1, def: 0, group: '特效' },
  { id: 'voice', label: '音量强度', min: 0, max: 1, def: 0, group: '特效' },
  { id: 'wingGlow', label: '翅膀发光', min: 0, max: 2, def: 1, group: '特效' },
  // flutter (12/23): both wings up (+) / down (−), on top of breath and physics; nothing else listens to it
  { id: 'wingFlap', label: '翅膀扇动', min: -1, max: 1, def: 0, group: '特效' },
  { id: 'eyeShine', label: '瞳孔高光晃动', min: -1, max: 1, def: 0, group: '物理' },
  ...segParams('eyeShine', '瞳孔高光晃动', 1),
];

export const PARAM_BY_ID: ReadonlyMap<string, ParamDef> = new Map(PARAMS.map(p => [p.id, p]));

export type Params = Record<string, number>;

export function defaultParams(): Params {
  return Object.fromEntries(PARAMS.map(p => [p.id, p.def]));
}

export function clampParam(id: string, v: number): number {
  const d = PARAM_BY_ID.get(id);
  return d ? Math.min(d.max, Math.max(d.min, v)) : v;
}
