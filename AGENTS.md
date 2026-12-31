# Layered Companion Studio — Agent 开发约定

Claude Code、Antigravity（AGY）、Codex 等所有在本仓库作业的 Agent 均须遵守本约定。

---

## 1. 双端协同与防冲突铁律（必读）

完整规范见 [`docs/DUAL_PLATFORM_GUIDELINES.md`](./docs/DUAL_PLATFORM_GUIDELINES.md)，跨端协议真源见 [`docs/specs/`](./docs/specs/README.md)。

- **双主线定位**：本仓库负责 **桌面端主线（Electron / Vite + Node）**，同时托管跨端协议真源 `docs/specs/`；手机端主线位于独立仓库 `../layered-avatar-android`（原生 Kotlin + OpenGL ES 3.0）。
- **单端默认**：除非用户明确要求“双端同步”，否则本仓任务**严禁顺手修改 `../layered-avatar-android/`**。
- **跨端协议变更三步法**：凡涉及模型包格式（`manifest.json`/`parts.json`/`rig.json`）、Rig 参数 ID、`<las-cues>` Cue 协议、Memory v2 Schema、Persona 导出格式的改动，必须：
  1. 保持**向后兼容**（新增可选字段 + 默认值 + 忽略未知字段；破坏性改动必须升主版本号）。
  2. 同步更新 [`docs/specs/`](./docs/specs/README.md) 中对应协议文档与 Golden Fixtures。
  3. 更新 [`docs/specs/SYNC_MATRIX.md`](./docs/specs/SYNC_MATRIX.md)，把原生手机端标为 `⏳ 待同步` 并写明同步要点。
- **遗留 Capacitor 端已解耦冻结**：
  - `src/mobile/**` 与 `android/**` 处于退场冻结态，**新功能禁止同步到 `src/mobile/`**。
  - `src/mobile/` 之外的任何文件**禁止直接 import `../mobile/*` 或 `./mobile/*`**，必须通过 `@platform-mobile` 别名（桌面默认映射至 `src/platform/mobile-stub.tsx`）。
- **交付验证门禁**：改动代码后必须通过：
  ```powershell
  npm run typecheck
  npm run test
  npm run build
  ```

---

## 2. 上游模型与资产规范（继承自 Layered Avatar Studio）

### 正となる文書（模型规范真源）
- 模型拆分与绑定规范见 `models/<name>/spec/SPEC.md`。
- `parts.json` **不要手改**，先改 `spec/gen-parts.mjs` 再执行重建：
  `node models/<name>/spec/gen-parts.mjs models/<name>/spec/parts.json`
- 从 `mesh-avatar-studio` 移植的记录遵循 `docs/porting-plan.md`。

### 只读外部目录
- `../mesh-avatar-studio` 与 `../still-motion-studio` 仅作只读参考，禁止写入。
- 移植代码须在文件头部标注来源：
  `// Ported from mesh-avatar-studio (MIT, Copyright (c) 2026 Yuki Shindo): <原路径> @ <commit>. Modified: <变更点>.`

### 图片与私有资产
- 角色原画与拆分图片放在 `models/<name>/` 内，**禁止提交至公开 Git 仓库**（已在 `.gitignore` 中排除）。
- 仅在 SPEC 明确指定的提取阶段才可向外部服务发送图像；生成图片须肉眼核验并如实汇报残留问题。

### 实现前提
- 运行环境：Node.js >= 22.17、Vite + React + TypeScript；工具链 Python >= 3.10 + uv（参见 `toolkit/README.md`）。
- Rig 参数 ID 严格遵循 SPEC §6（与 `mesh-avatar-studio` v1 及原生安卓端 `Params.kt` 保持一致，不得擅自重命名）。
