# 双端功能对齐与同步台账（Sync Matrix）

> 状态说明：`✅ 已同步` / `🚧 开发中` / `⏳ 待同步` / `➖ 单端专属` / `🧊 遗留冻结`  
> 更新规则：任何涉及跨端契约或核心体验的功能改动，完成后必须在此表更新对应状态。

## 1. 核心功能矩阵

| 功能域 | 协议 / Spec | 桌面端 (`layered-avatar-studio`) | 原生手机端 (`layered-avatar-android`) | 遗留 Capacitor (`src/mobile`) | 同步备注 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **分层渲染与 AutoRig / 物理 / 眨眼** | `models/*/spec/SPEC.md` | ✅ 已同步 (`src/engine/`) | ✅ 已同步 (`engine/*.kt` GLES 3.0) | 🧊 遗留冻结 | 引擎参数 ID 保持一致 |
| **自由缩放平移与固定背景** | — | ✅ 已同步 | ✅ 已同步 (0.2x–8.0x cover-fit) | 🧊 遗留冻结 | 交互适配各自平台手势 |
| **戳一戳 / 摸头互动与物理弹跳** | — | ✅ 已同步 (`headpat.ts` + `touch-reactions.ts`) | ✅ 已同步 (`Headpat.kt` + 涟漪弹簧) | 🧊 遗留冻结 | — |
| **舞台 Cue 协议与口型同步** | [`cue-protocol.v1.md`](./cue-protocol.v1.md) | ✅ 已同步 (`cue-parser.ts` + `lipsync.ts`) | ✅ 已同步 (`CueParser.kt` + `AudioLipSyncPlayer.kt`) | 🧊 遗留冻结 | 需维持 `<las-cues>` 解析一致 |
| **AI 对话（OpenAI 兼容 API）** | — | ✅ 已同步 (`src/server/harness/`) | ✅ 已同步 (`AiChatClient.kt`) | 🧊 遗留冻结 | 桌面端额外支持本地 CLI Harness |
| **语音合成（Edge-TTS / OpenAI TTS）** | — | ✅ 已同步 (`src/server/voice/`) | ✅ 已同步 (`EdgeTtsClient.kt` / `OpenAiTtsClient.kt`) | 🧊 遗留冻结 | 原生端支持离线系统 TTS 兜底 |
| **语音输入（STT）** | — | ✅ 已同步 (Web Speech API) | ✅ 已同步 (`SpeechInputManager.kt`) | 🧊 遗留冻结 | 平台原生适配 |
| **番茄钟陪伴** | — | ✅ 已同步 (`pomodoro.ts` + `PomodoroCapsule.tsx`) | ✅ 已同步 (`PomodoroForegroundService.kt`) | 🧊 遗留冻结 | 手机端额外支持后台前台服务 |
| **长期记忆引擎 v2（Memory Engine v2）** | 待补 `memory-schema.v2.md` | 🚧 开发中 (`src/memory/` + `memory-fs-adapter.ts`) | ⏳ 待同步 | 🧊 遗留冻结 | 桌面端稳定后沉淀 v2 Schema 再同步原生端 |
| **人设工坊（Persona Studio）** | 待补 `persona.v1.md` | ✅ 已同步 (`PersonaStudioModal.tsx`) | ⏳ 待同步 | 🧊 遗留冻结 | P1：原生端需接入人设编辑与切换 |
| **动态模型导入（Zip 导入与校验）** | 待补 `model-manifest.v1.md` | ✅ 已同步 (`model-importer.ts`) | ⏳ 待同步 (当前内置 Flavor assets) | 🧊 遗留冻结 | P1：社区版原生端核心能力 |
| **本地 CLI Agent Harness** | — | ✅ 已实现 (`cli-adapters.ts`) | ➖ 单端专属 | ➖ 单端专属 | 仅桌面端适用 |
| **双 Flavor 打包（community / flandre）** | — | ➖ 单端专属（Electron 打包脚本） | ✅ 已实现 | 🧊 遗留冻结 | 私有资产隔离 |

---

## 2. 待同步队列（Sync Backlog）

> 每次只挑 1 项在目标端开独立会话同步，完成后勾掉并更新上表。

- [ ] **P1 · Memory Engine v2 同步至原生手机端**
  - **前置条件**：桌面端 `src/memory/` 完成提交并补齐 `docs/specs/memory-schema.v2.md` 与 Golden Fixtures。
  - **目标端**：`layered-avatar-android`（建议用 Room/JSON 文件实现 `MemoryStorageAdapter`）。
- [ ] **P1 · 模型 Zip 动态导入同步至原生手机端**
  - **前置条件**：补齐 `docs/specs/model-manifest.v1.md`。
  - **目标端**：`layered-avatar-android`（支持从本地文件选择器导入模型包并校验 `manifest.json`）。
- [ ] **P1 · Persona Studio 人设配置同步至原生手机端**
  - **前置条件**：补齐 `docs/specs/persona.v1.md`。
  - **目标端**：`layered-avatar-android`（支持角色设定、称呼、自定义 Prompt 持久化）。
