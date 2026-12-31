# Cross-Platform Specs (Single Source of Truth)

本目录是 **桌面端（`layered-avatar-studio`）** 与 **原生安卓端（`layered-avatar-android`）** 的唯一跨端协议真源。

## 目录内容

| 文件 | 用途 |
| :--- | :--- |
| [`../DUAL_PLATFORM_GUIDELINES.md`](../DUAL_PLATFORM_GUIDELINES.md) | 双端开发总准则（边界、防冲突铁律、同步 SOP、门禁） |
| [`SYNC_MATRIX.md`](./SYNC_MATRIX.md) | 双端功能对齐矩阵与待同步队列 |
| [`cue-protocol.v1.md`](./cue-protocol.v1.md) | 舞台演出 Cue 协议（`<las-cues>` 与口语/动作切分规范 + Golden 样例） |

## 新增 Spec 规范

1. 文件命名采用 `<domain>.v<major>.md`（例如 `memory-schema.v2.md`、`model-manifest.v1.md`）。
2. 每份 Spec 必须包含：
   - **版本与兼容策略**（明确哪些字段可选、未知字段如何处理）
   - **字段/语法定义**
   - **Golden Fixtures**（至少 2~3 组标准输入/输出样例，供 TS `vitest` 与 Kotlin `JUnit` 共同验证）
3. 每次更新 Spec 后，必须同步更新 [`SYNC_MATRIX.md`](./SYNC_MATRIX.md) 中的状态。
