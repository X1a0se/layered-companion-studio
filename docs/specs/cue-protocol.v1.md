# Stage Cue Protocol v1 (`<las-cues>`)

- **Version**: `v1`
- **Status**: Active（桌面端与原生安卓端共同遵循）
- **Implementations**:
  - Desktop (TS): `layered-avatar-studio/src/server/harness/cue-parser.ts`
  - Mobile Native (Kotlin): `layered-avatar-android/app/src/main/java/com/layeredavatar/studio/network/CueParser.kt`

---

## 1. 协议目标

规范 LLM 回复中「动作/神态描写」「口语朗读文本」与「表情/动作时间轴 `<las-cues>`」的格式和容错解析规则，确保同一份 Prompt 输出在桌面端与原生手机端产生一致的舞台演出效果。

---

## 2. 输出格式约定

模型回复由三部分组成：

1. **动作/神态描写（可选）**：全角括号 `（...）` 或半角括号 `(...)` 包裹，用于对话框斜体展示，**不送入 TTS 朗读**。
2. **纯净口语正文**：括号外文本，用于对话框展示并直接送入 TTS 朗读。
3. **演出时间轴标签（可选，位于末尾）**：
   ```xml
   <las-cues>[{"t":0,"expression":"shy","motion":"tilt","sweat":"small"},{"t":2.2,"expression":"smile","motion":"flutter","sweat":"off"}]</las-cues>
   ```

### Cue 对象字段定义

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `t` | `number` | 是 | 相对开播时间的秒数（`>= 0`），非法或缺失时回退为 `0` |
| `expression` | `string` | 否 | 合法表情 ID；不在模型支持列表内时忽略或回退默认表情 |
| `motion` | `string` | 否 | 合法动作 ID；不在模型支持列表内时忽略或回退默认动作 |
| `sweat` | `"small" \| "big" \| "both" \| "off"` | 否 | 汗滴特效状态 |

### 兼容与容错铁律

- **向后/向前兼容**：解析器必须忽略 `<las-cues>` JSON 对象中的未知字段（以便未来平滑扩展新特效字段，不破坏旧端）。
- **缺失或损坏兜底**：若 `<las-cues>` 缺失或 JSON 解析失败，必须安全剥离残缺标签，不向用户暴露原始 XML，并返回至少一条默认 fallback cue（如 `t: 0`）。
- **展示文本净化**：最终用于展示的 `replyText` 必须剥离 `<las-cues>...</las-cues>` 标签及首尾多余空白。

---

## 3. Golden Fixtures（双端契约测试样例）

双端单测应对以下样例保持语义一致：

### Case 1：标准多段 Cue + 括号描写
- **Input**:
  ```text
  （微微歪头露出笑容）哥哥回来啦！今天也辛苦了哦。
  <las-cues>[{"t":0,"expression":"shy","motion":"tilt","sweat":"small"},{"t":2.0,"expression":"smile","motion":"flutter","sweat":"off"}]</las-cues>
  ```
- **Expected**:
  - `replyText`: `（微微歪头露出笑容）哥哥回来啦！今天也辛苦了哦。`
  - `cues.length`: `2`
  - `cues[0]`: `{ t: 0, expression: "shy", motion: "tilt", sweat: "small" }`
  - `cues[1]`: `{ t: 2.0, expression: "smile", motion: "flutter", sweat: "off" }`

### Case 2：含未知扩展字段（向前兼容）
- **Input**:
  ```text
  哼哼，这次要试试新特效哦！
  <las-cues>[{"t":0,"expression":"smug","motion":"yura","sparkleIntensity":0.8}]</las-cues>
  ```
- **Expected**:
  - 解析不报错，忽略未知字段 `sparkleIntensity`
  - `replyText`: `哼哼，这次要试试新特效哦！`
  - `cues[0].expression`: `"smug"`, `cues[0].motion`: `"yura"`

### Case 3：无 `<las-cues>` 标签（纯文本兜底）
- **Input**:
  ```text
  早安，今天想先做什么呢？
  ```
- **Expected**:
  - `replyText`: `早安，今天想先做什么呢？`
  - `cues.length >= 1`（自动生成默认回退 cue，不崩溃）
