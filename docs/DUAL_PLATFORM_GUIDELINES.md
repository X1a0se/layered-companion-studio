# Layered Companion Studio 双端开发准则（Desktop + Native Android）

> 本文档是工作区 `layered-avatar-studio`（桌面端主线）与 `layered-avatar-android`（原生手机端主线）的统一工程规范，核心目标是：**双端并行开发不冲突、新功能跨端同步可追踪、契约变更零破坏**。

---

## 1. 端侧定位与生命周期

| 端侧 | 仓库路径 | 技术栈 | 当前定位 | 维护策略 |
| :--- | :--- | :--- | :--- | :--- |
| **桌面端主线** | `layered-avatar-studio` | TypeScript + React + WebGL + Node/Electron | **主线（Mainline A）** | 持续迭代，同时托管跨端协议真源 `docs/specs/` |
| **原生手机端主线** | `layered-avatar-android` | Kotlin + Jetpack Compose + OpenGL ES 3.0 | **主线（Mainline B）** | 持续迭代，按 `docs/specs/` 对齐跨端协议与核心体验 |
| **Capacitor 手机端** | `layered-avatar-studio/src/mobile/` + `android/` | Capacitor WebView + 内存 Fetch 拦截 | **遗留退场（Legacy / Frozen）** | **已从桌面默认编译链解耦**；冻结维护，不再同步新功能，待原生端功能追平后整体移除 |

---

## 2. 单一真源（Single Source of Truth）

由于桌面端（TS）与原生手机端（Kotlin）分属两个独立 Git 仓库且异构语言，**禁止靠口头约定或互相抄代码来维持同步**。一切跨端约定统一收口至：

- **协议真源目录**：`layered-avatar-studio/docs/specs/`
  - 存放跨端数据格式 Schema、协议规范文档（如 Cue 协议、Rig/Model 格式、Memory v2 Schema、Persona 导出格式）以及跨语言共享的 **Golden Fixtures（黄金输入/输出测试样例）**。
- **双端同步台账**：`layered-avatar-studio/docs/specs/SYNC_MATRIX.md`
  - 记录每个核心功能在桌面端与原生端的实现状态、对应 Spec 版本及待同步项。
- **只读对齐原则**：`layered-avatar-android` 将 `layered-avatar-studio/docs/specs/` 视为只读规范真源；若在原生端开发时发现协议缺口，先按 §4 流程更新 Spec 并登记台账，再在各自仓库落地。

---

## 3. 跨端边界：什么必须一致 vs 什么允许自由演化

### 3.1 强契约层（Strict Contract — 必须 100% 兼容）
涉及以下模块的任何格式/语义变更，均属于**跨端契约变更**：
1. **模型与绑定资产**：`manifest.json`、`parts.json`、`rig.json`、`rect` 布局与贴图路径约定。
2. **驱动参数与物理语义**：`ParamId` 命名、取值范围（默认/最小/最大）、表情 ID 与动作 ID 约定（参见 `src/engine/params.ts` 与 `engine/Params.kt`）。
3. **舞台演出协议（Cue Protocol）**：`<las-cues>` JSON 结构、括号动作描写与纯净口语朗读文本的切分规则（`docs/specs/cue-protocol.v1.md`）。
4. **长期记忆与人设数据格式**：Memory v2 结构（短期/长期/世界事件/共享卡片）、对话记录导入导出格式、人设配置字段。
5. **模型打包与离线互动逻辑**：模型 zip 打包目录结构、核心互动触发区语义（头/脸/身体）。

### 3.2 平台适配层（Platform Adapter — 允许各自最优实现）
以下内容属于端侧自由演进区，**不要求代码结构或交互细节强一致**：
- **UI 布局与交互形态**：桌面端悬停/快捷键/多浮窗 vs 手机端手势/BottomSheet/竖屏单手操作。
- **渲染实现细节**：WebGL 着色器优化 vs OpenGL ES 3.0 纹理与帧率调度。
- **本地存储与后台能力**：Node 文件系统 vs Android DataStore/Room/Foreground Service（如后台番茄钟常驻通知）。
- **TTS / STT / 网络通道**：桌面端 Node/CLI Harness + `msedge-tts` vs 手机端原生 HTTP + Edge/OpenAI/Android 系统 TTS + 原生语音识别。
- **打包变体**：桌面端纯净版/私有打包 vs Android `community` / `flandre` Product Flavors。

---

## 4. 防冲突开发铁律（Conflict-Avoidance Rules）

1. **单次任务默认只改一个端（Single-Platform Default）**
   - 除非用户明确指令“双端一起改/双端同步”，否则在桌面端会话中**严禁顺手修改 `layered-avatar-android/`**；在原生端会话中也**严禁顺手修改 `layered-avatar-studio/src/`**（仅允许在必要时按规范补充 `docs/specs/` 与 `SYNC_MATRIX.md`）。
2. **跨端契约变更三步法（Backward-Compatible + Spec-First + Ledger）**
   - **向后兼容**：新增字段必须为可选且具备合理默认值；解析器必须忽略未知字段（Forward-compatible）；禁止直接删除、重命名或改变已有字段类型（如需破坏性升级，必须升主版本号，例如 `v1 -> v2` 并保留旧版本迁移器）。
   - **Spec-First**：代码改动前或同步提交时，先更新 `layered-avatar-studio/docs/specs/` 中对应协议文档与 Golden Fixture。
   - **登记同步台账**：在 `SYNC_MATRIX.md` 中将另一端标记为 `⏳ 待同步`，写明变更点、Spec 链接与验收标准。
3. **桌面端严禁直连 `src/mobile/**`**
   - `layered-avatar-studio` 中除 `src/mobile/` 目录自身外，任何文件（`src/editor/`、`src/engine/`、`src/memory/`、`src/server/`、`src/main.tsx`）**禁止直接 import `../mobile/*` 或 `./mobile/*`**。
   - 所有遗留移动端判断/桥接必须统一走 `@platform-mobile` 路径别名（桌面默认指向 `src/platform/mobile-stub.tsx`，仅 `--mode mobile-legacy` 指向 `src/mobile/mobile-entry.ts`）。
4. **私有资产不入公仓**
   - 角色原画、拆分贴图、个人 API Key、私人聊天与记忆数据严禁提交到公开分支；Android 端严格通过 `community`（无内置私有角色资产）与 `flandre`（私有风味）区分。

---

## 5. 新功能双端同步 SOP

当你要开发一个新功能时，按以下 4 步执行：

1. **步骤 1：功能分类**
   - **单端专属功能**（如 Electron 托盘菜单、Android 前台服务通知）：直接在目标端开发，无需更新 Spec。
   - **跨端功能**（如新表情/动作、新记忆机制、新互动玩法、人设新字段）：进入步骤 2。
2. **步骤 2：主线端落地 + 沉淀契约**
   - 在当前任务对应的端侧完成功能实现与单元测试。
   - 在 `layered-avatar-studio/docs/specs/` 新增或更新协议文档，并补充至少 2~3 组 JSON Golden Fixture（覆盖正常、边界、向后兼容旧数据场景）。
3. **步骤 3：登记同步单**
   - 更新 `layered-avatar-studio/docs/specs/SYNC_MATRIX.md`，将当前端标为 `✅ 已实现`，将另一端标为 `⏳ 待同步`，并在“待同步清单”中留下一句可直接交给下一个 AI 会话的同步提示（包含 Spec 路径与验收点）。
4. **步骤 4：另一端对齐与闭环**
   - 在新会话中切到另一端仓库，阅读对应的 Spec 与 Golden Fixture，用目标平台惯用架构实现（不要机械逐行翻译），编写对应的契约单测验证 Golden Fixture 全部通过。
   - 完成后将 `SYNC_MATRIX.md` 状态更新为 `✅ 已同步`。

---

## 6. 验证与发布门禁（Verification Gates）

每次提交或交付前，目标端必须通过以下检查：

### 桌面端（`layered-avatar-studio`）
```powershell
npm run typecheck   # 仅校验桌面主线（已排除 src/mobile）
npm run test        # Vitest 单元测试与契约测试
npm run build       # 桌面端 Vite 生产构建
```

### 原生手机端（`layered-avatar-android`）
```powershell
.\gradlew.bat testCommunityDebugUnitTest   # Kotlin 引擎与协议单元测试
.\gradlew.bat assembleCommunityDebug       # 社区版 APK 构建验证（或 assembleFlandreDebug）
```

### 遗留 Capacitor 端（仅临时维护旧包时按需执行）
```powershell
npm run typecheck:mobile-legacy
npm run build:android-assets
```

---

## 7. 遗留 Capacitor 端退场清单

- **冻结状态**：`src/mobile/**` 与 `android/**` 自本准则生效起冻结，不承接任何新需求。
- **编译隔离**：`tsconfig.json` 已排除 `src/mobile`，`vite.config.ts` 默认将 `@platform-mobile` 映射至零依赖空壳 `src/platform/mobile-stub.tsx`。
- **最终下线条件**：当 `SYNC_MATRIX.md` 中标注为 P0/P1 的核心功能在 `layered-avatar-android` 全部达到 `✅ 已同步` 后，统一移除 `src/mobile/`、`android/`、`capacitor.config.ts`、`tsconfig.mobile.json` 及 `@capacitor/*` 依赖。
