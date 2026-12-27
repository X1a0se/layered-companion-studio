# 使用 Nano Banana 3 拆分角色立绘并接入 Layered Avatar Studio 实战指南

本文档严格对齐 `layered-avatar-studio` 引擎规范（`schemaVersion: 3`、`models/flandre/spec/SPEC.md`、`toolkit/` 管线）以及本工作区的多角色中文语音启动架构（`characters/*.json` + `say.py` + `启动-*.bat`），用于指导你日后用 **Nano Banana 3** 快速拆分任意新角色立绘并接入本程序。

---

## 一、立绘原画硬性要求（选图 / 生图前必看）

好的原画能让拆分成功率直接从 30% 拉到 95%。选图或生成基础立绘时，请尽量满足以下标准：

### 1. 构图与画布规格
- **推荐画布比例**：**`4:3`**（如 `2496×1872`，芙兰当前规格）或 **`3:2` / `2:3`**（半身/全身）。最大不超过 `4096×3072`。
- **必须留出安全边距（防止动起来被切边）**：
  - 头顶上方（帽子、呆毛、发饰上方）至少预留 **10%～15%** 空白；
  - 左右两侧（侧发、马尾、翅膀、袖口）不贴画布边缘；
  - 若是半身立绘（到大腿/腰部截断），**不要强行开启“蹦跳（hop）”动作**，可在引擎 `NO_HOP` 列表中禁用。
- **姿势要求**：
  - **正面平视镜头**（允许极轻微侧身，但双眼、双眉、嘴巴必须完整朝向镜头）；
  - **双手自然下垂或放在胸腹以下**，严禁手部、武器、道具遮挡脸部、脖子、嘴部或胸前领结；
  - 人物居中放置，头部中心尽量落在画布水平中线附近。

### 2. 初始表情与五官基态
- **眼睛**：自然睁开、平视镜头（不要闭眼、Wink、大幅斜视或被厚重刘海完全遮住一只眼）。
- **嘴巴**：自然闭合或轻微微笑（**绝对不要**初始就大张嘴，否则口型同步 `mouthOpen` 基准会错乱）。
- **眉毛**：自然舒展，尽量完整露出或仅被少量刘海轻遮（引擎支持 `browGhost` 眉毛透出刘海）。

### 3. 画风与渲染避坑
- **推荐画风**：线条清晰、色块分明的日系二次元平涂、赛璐璐或干净的半厚涂。
- **尽量避开**：
  - 压在五官/脖子交界处的复杂光斑、花瓣粒子、烟雾、半透明面纱；
  - 强逆光剪影或极强色散（拆层补全被遮挡皮肤时容易色偏）；
  - 过于细碎且与衣服融为一体的长发丝（尽量有清晰的发束轮廓）。
- **背景**：纯色背景（灰/浅色，且尽量不要与角色发色或白衣服同色）或干净可分离的室内背景。

---

## 二、标准分层清单（先做最小可用版，再按需加料）

本引擎支持 **单张 ROI 局部高精拆分 → 统一还原到同一张画布尺寸（全透明 RGBA PNG）**。所有最终 `parts/<id>.png` 必须尺寸完全一致（如 `2496×1872`），且 `alpha < 16` 的极淡噪点需清零。

### 1. 最小可用版（MVP：14 基础层 + 3 核心差分 = 17 张图即可动起来并开口说话）

| 分区（喂给 🍌3 的输入） | 部件 ID | `zIndex` | `role` | 说明 |
| :--- | :--- | :---: | :--- | :--- |
| **Canvas A（整图）** | `background` | 0 | `background` | 纯背景层（可选，OBS 透明时隐藏） |
| **Canvas A（整图）** | `wing_left` / `wing_right` | 10 / 20 | `accessory` | 身后大配件（翅膀、披风、大尾巴等，没有可略） |
| **Canvas C（躯干 1:1 ROI）** | `torso` | 30 | `torso` | 上半身主体（锁骨、衣领、上衣、手臂） |
| **Canvas C（躯干 1:1 ROI）** | `skirt` | 40 | `cloth_physics` | 裙摆/下装（用于物理晃动） |
| **Canvas C（躯干 1:1 ROI）** | `necktie` | 50 | `accessory` | 领结/领带/胸针等胸前晃动挂饰（没有可略） |
| **Canvas B（头部 1:1 ROI）** | `hair_back` | 60 | `hair_back` | 后发（耳后与脖后披散的头发） |
| **Canvas B（头部 1:1 ROI）** | `face_base` | 70 | `head_base` | **无五官素脸** + 耳朵 + 脖子（五官处补全干净皮肤） |
| **Canvas B（头部 1:1 ROI）** | `hair_side` | 80 | `hair_side` | 脸颊两侧的鬓发 / 侧马尾 |
| **Canvas B（头部 1:1 ROI）** | `eyes` | 90 | `face_detail` | 默认睁开的双眼（左右一体） |
| **Canvas B（头部 1:1 ROI）** | `brows` | 100 | `brow` | 默认双眉（左右一体） |
| **Canvas B（头部 1:1 ROI）** | `mouth` | 110 | `mouth_line` | 默认闭合微笑嘴 |
| **Canvas B（头部 1:1 ROI）** | `bangs` | 120 | `hair_front` | 前刘海（若有帽子，上沿需补全头顶发丝） |
| **Canvas B（头部 1:1 ROI）** | `hat` | 130 | `accessory` | 帽子 / 发箍 / 兽耳 / 头饰（没有可略） |
| **Canvas B（表情差分）** | `eyes_closed` | 92 | `variant` | 闭眼差分（眨眼必备） |
| **Canvas B（表情差分）** | `eyes_half` | 94 | `variant` | 半闭眼差分（眨眼过渡更顺滑） |
| **Canvas B（表情差分）** | `mouth_open` | 112 | `variant` | 大张嘴差分（连续元音口型必备） |

### 2. 完整进阶版（对齐芙兰 59 部件级，按需追加）
- **常用表情差分**：`eyes_smile`（笑眼弧线）、`mouth_smile`（开心笑嘴）、`brows_worried`（八字眉）、`eyes_jito`（半眯眼/死鱼眼）、`eyes_teary`（泪眼）、`brows_angry`（怒眉）、`mouth_flat`（撇嘴）、`mouth_smirk`（坏笑/虎牙）。
- **特效覆盖层（可用代码/PS 快速绘制，不一定要生图）**：`blush_strong`（脸红）、`face_gloom`（面部阴影，`blend: "multiply"`）、`sweat_big` / `sweat_small`（大小汗滴）、`wing_*_glow`（发光层，`blend: "add"`）。
- **左右转头关键帧（可选高阶）**：为头部 8 层各生成左转约 15°（`*_tL`）和右转约 15°（`*_tR`）共 16 层（`role: "turn_key"`）。

> **核心经验**：**不要把整张立绘一次性丢给 Nano Banana 3 拆 15 层**！一定要按 `Canvas A（整图）`、`Canvas B（头部 1:1 正方形特写 ROI，如 2048×2048）`、`Canvas C（躯干 1:1 正方形 ROI）` 分批拆分，五官和发丝的精细度会提升一个量级。

---

## 三、给 Nano Banana 3 的实战提示词模板

> 使用建议：Nano Banana 3 对**英文结构化指令**遵循度最稳，以下每套模板均提供可直接复制的英文 Prompt（`[方括号]` 处按你的新角色替换）及中文说明。所有生图务必开启 **透明背景 / Layer Decomposition** 输出；若某次返回无 Alpha 通道，先重试一次，仍无透明则改用绿/灰纯色背景再走 `toolkit align --key auto`。

### 通用全局约束（建议附在每条提示词末尾）

```text
STRICT CONSTRAINTS:
- Maintain 100% pixel-aligned position, scale, camera angle, lineart weight, color palette, and shading style with the input reference image.
- Do NOT crop, zoom, shift, rotate, or re-render visible pixels outside the target part.
- Output every layer on a clean transparent background (RGBA PNG, no checkerboard pattern, no drop shadow, no background halo).
- Cleanly inpaint areas that were occluded by front layers so there are no gaps when parts move during Live2D animation.
```

---

### 模板 1：Canvas A — 整图大层分解（背景 + 后景大配件 + 人物主体）

**输入图**：整张归一化后的原画（如 `2496×1872`）。

```text
Decompose this anime illustration into separate clean RGBA layers (back-to-front) for 2D Live2D rigging:
1. layer_p01 (background): The background environment only, with the entire character and [wings/back accessories] cleanly removed and inpainted.
2. layer_p02 (back_accessory_left): Only the viewer-left [wing / cape / tail / ribbon] behind the character's shoulder, cleanly separated from the torso.
3. layer_p03 (back_accessory_right): Only the viewer-right [wing / cape / tail / ribbon] behind the character's shoulder.
4. layer_p04 (character_body): The full character foreground without the background and without the back [wings/accessories].

[粘贴上方 STRICT CONSTRAINTS]
```

---

### 模板 2：Canvas B1 — 头部五官与素脸分解（最关键的一步！）

**输入图**：头部 `1:1` 正方形 ROI 裁切图（例如 `2048×2048`，需包含完整头顶到锁骨）。

```text
From this close-up anime portrait, perform Live2D facial layer decomposition into 4 separate transparent RGBA layers (ignore hair/hat occlusion where needed):
1. face_p02 (face_base): Clean skin-only head base including ears and neck down to the collar. Completely remove eyes, eyebrows, mouth, bangs, side hair, and hat, and smoothly inpaint the forehead, eye sockets, cheeks, and neck skin matching the original lighting.
2. face_p03 (eyes): Only the character's open eyes (both left and right eyes together, including eyelashes, sclera, iris, and highlights) on a transparent background. No skin, no eyebrows.
3. face_p04 (brows): Only the eyebrows (both left and right) on a transparent background, neatly reconstructed even where partially covered by bangs.
4. face_p05 (mouth): Only the closed mouth line and lips on a transparent background. No surrounding skin.

[粘贴上方 STRICT CONSTRAINTS]
```

---

### 模板 3：Canvas B2 — 头部毛发与头饰分解

**输入图**：同一张头部 `1:1` 正方形 ROI 裁切图。

```text
From this close-up anime portrait, decompose ONLY the hair and headwear into separate transparent RGBA layers for 2D Live2D physics (do NOT include face skin, eyes, or torso):
1. hair_p02 (hair_back): Only the back hair behind the ears, neck, and shoulders. Smoothly inpaint the hidden hair behind the neck/collar so it stays continuous when the head tilts.
2. hair_p03 (hair_side): Only the left and right side hair locks framing the cheeks [and side ponytail if any].
3. hair_p04 (bangs): Only the front bangs over the forehead. Reconstruct the upper hair crown smoothly underneath the [hat / hairband] so no skin gap appears when the headwear moves.
4. hair_p05 (hat): Only the [hat / headwear / hair ribbon / animal ears] sitting on top of the hair.

[粘贴上方 STRICT CONSTRAINTS]
```

---

### 模板 4：Canvas C — 躯干与服饰物理层分解

**输入图**：躯干 `1:1` 正方形 ROI 裁切图（包含锁骨到下摆）。

```text
From this anime character torso crop, decompose the body and clothing into separate transparent RGBA layers for 2D Live2D breathing and cloth physics:
1. torso_p02 (torso): The upper body unit (neck base, collar, blouse/shirt, vest/jacket, arms). Cleanly remove the [necktie/bow] and [skirt] in front, and remove any [wing tips / back hair] peeking from behind. Inpaint the shirt/blouse cleanly underneath the removed necktie.
2. torso_p03 (skirt): Only the [skirt / lower garment / waist belt] below the waist, cleanly separated from the upper torso.
3. torso_p04 (necktie): Only the [necktie / chest ribbon / brooch] on the chest, on a transparent background.

[粘贴上方 STRICT CONSTRAINTS]
```

---

### 模板 5：核心眨眼与张嘴差分（口型同步必备）

**输入图**：同一张头部 `1:1` 正方形 ROI 裁切图（每次生成一种状态，最稳的做法是**整脸重绘后只抽眼睛/嘴巴层**，这样 `toolkit align` 可以用不变的脸颊和耳朵做像素级锚点对齐！）。

- **5A. 闭眼差分（`eyes_closed`）**：
```text
Edit ONLY the eyes of this character into gently closed sleeping/blinking eyes (natural downward curved eyelashes, relaxed eyelids). Keep the head pose, hair, hat, eyebrows, mouth, lighting, and clothing 100% pixel-identical to the input image. Then extract the closed eyes layer on a transparent RGBA background.
```

- **5B. 半闭眼差分（`eyes_half`）**：
```text
Edit ONLY the eyes of this character into half-closed (50% open) relaxed eyes, keeping the pupils centered and natural. Keep the head pose, hair, hat, eyebrows, mouth, lighting, and clothing 100% pixel-identical to the input image. Then extract the half-closed eyes layer on a transparent RGBA background.
```

- **5C. 大张嘴差分（`mouth_open`）**：
```text
Edit ONLY the mouth of this character into a lively open mouth ("ah" vowel shape, showing clean interior mouth shading, upper teeth edge, and tongue matching the anime style). Keep the chin contour, nose, eyes, eyebrows, hair, hat, and lighting 100% pixel-identical to the input image. Then extract ONLY the open mouth layer on a transparent RGBA background.
```

---

### 模板 6：扩展表情差分（按需挑选生成）

每次只需把 `[EXPRESSION]` 替换成下方对应描述即可：

```text
Edit ONLY the [eyes / eyebrows / mouth] of this character to show [EXPRESSION]. Keep the head angle, face outline, hair, hat, clothing, and lighting 100% pixel-identical to the input image. Extract ONLY the modified facial part on a transparent RGBA background.
```

常用 `[EXPRESSION]` 描述词库：
- **微笑眼（`eyes_smile`）**：`happy curved smiling eyes (closed-arc joyful anime smile eyes)`
- **八字眉（`brows_worried`）**：`worried / troubled slanted-up inner eyebrows (sad/pleading expression)`
- **半眯眼（`eyes_jito`）**：`half-lidded deadpan / unimpressed "jitome" eyes with flat upper eyelids`
- **泪眼（`eyes_teary`）**：`glistening teary eyes with subtle bright tear pools along the lower eyelids`
- **怒眉（`brows_angry`）**：`sharp furrowed angry eyebrows angled downward toward the nose`
- **撇嘴（`mouth_flat`）**：`small downward-curved pouting / flat unhappy mouth`
- **坏笑（`mouth_smirk`）**：`playful mischievous smirking grin with a tiny cute fang`

---

### 模板 7：左右转头关键帧（可选高阶：`turnL` / `turnR`）

**输入图**：头部 `1:1` 正方形 ROI 裁切图。

```text
Rotate ONLY the character's head gently by about 15 degrees to the viewer's [LEFT / RIGHT] (subtle 3/4 turn while still looking toward the viewer). Keep the shoulders, collar, clothing, art style, and lighting unchanged, and keep the neck pivot at the exact same position. Then decompose the turned head into the exact same layers: hair_back, face_base, hair_side, eyes, brows, mouth, bangs, and hat on transparent RGBA backgrounds.
```

---

### 模板 8：单部件穿帮修复 / 局部补全

```text
Keep all visible pixels of this [bangs / torso / hair_back] layer 100% unchanged. ONLY cleanly [remove the stray wing tip on the left edge / fill the missing hair crown above the forehead under the hat / clean the dark fringe artifacts along the collar edge] on a transparent RGBA background. Do not shift or rescale the image.
```

---

## 四、把拆好的图交给 AI 助手一键接入程序的提示词

当你用 Nano Banana 3 把新角色的原始立绘和拆分图准备好、放进文件夹后，直接把下面这段提示词复制给 **Antigravity**（或 Claude Code），AI 就会自动完成对齐、生成配置、打包、配音和一键 `.bat` 启动器：

```markdown
我要给 layered-avatar-studio 新增一个角色模型，请你帮我完成从素材规范化到一键语音陪聊的全流程接入：

1. **角色信息**：
   - 角色英文 ID：`<例如 remilia>`
   - 角色中文名：`<例如 蕾米莉亚>`
   - 原始立绘路径：`<原画路径>`
   - Nano Banana 3 拆好的图层目录：`<拆图文件夹路径>`
   - 角色定位与人设要求：`<例如 威严满满但私下很黏人的红魔馆大小姐，称呼我为……>`
   - 期望中文 edge-tts 声线风格：`<例如 御姐/少女/元气，或指定 voice ID>`

2. **请你按以下流程执行**：
   - 先阅读 `layered-avatar-studio/models/flandre/spec/SPEC.md`、`toolkit/README.md` 和 `src/engine/autorig-swap.ts`，对齐新角色的画布尺寸、图层命名、透明度清理（alpha < 16 清零）和 `parts.json` 锚点配置；
   - 放到 `layered-avatar-studio/models/<角色ID>/` 下并运行 `npm run pack-model -- models/<角色ID>`，确保 `missing: none`；
   - 运行 `npm run typecheck` 并启动/验证浏览器页面 `http://127.0.0.1:5183/?model=<角色ID>`；
   - 参照 `characters/flandre.json` 在 `characters/<角色ID>.json` 注册新角色，复制创建 `启动-<角色中文名>.bat`；
   - 在 `.agents/skills/<角色ID>-live2d-chat/SKILL.md` 编写专属人设与表情/动作映射，并用 `tools/voice/say.py --character <角色ID>` 实测开口说一句带括号描写的中文台词。
```

---

## 五、入库验收清单（QC Checklist）

在最终使用新角色前，建议用浏览器打开 `http://127.0.0.1:5183/?model=<角色ID>` 快速过一遍以下 6 项：

1. **原图对比零错位**：在右侧面板点「与原图对比 → 差值」，静止状态下人物轮廓应几乎全黑，无明显重影偏移（`toolkit align` 要求相关系数 `cc >= 0.90`、缩放误差 `<= 3%`）。
2. **边缘无白边/杂色**：切换背景为「灰色」「绿幕」「透明（棋盘格）」，检查头发与白色衣物边缘无残留原背景杂边，白衣无被抠穿的透明小洞。
3. **眨眼与张嘴不露底**：手动拖动「左眼/右眼睁开」到 `0`、「嘴部张开」到 `1`，确认下方 `face_base` 皮肤干净自然，没有残留原眼眶或原嘴唇残影。
4. **抬头/歪头不断层**：拖动「头部左右/上下/倾斜」，确认刘海上方与帽檐之间不露秃额头，脖子下缘与衣领之间不露透明裂缝。
5. **物理晃动自然**：调高「风力」观察头发、裙摆、翅膀/挂饰，确认锚点（`anchorPoints`）都在发根/腰线/翼根处，没有“整块飘走”的情况。
6. **语音与对话框联动**：跑一次 `say.py "（动作描写）你好呀！" --character <角色ID>`，确认只朗读括号外正文、对话框正常区分斜体描写与对话正文，且口型开合同步。
