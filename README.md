<p align="center">
  <strong>中文</strong> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a>
</p>

# Layered Companion Studio · AI 桌宠与多 Harness 语音陪聊平台

基于 [ushifuton/layered-avatar-studio](https://github.com/ushifuton/layered-avatar-studio)（MIT，派生自 [shinshin86/mesh-avatar-studio](https://github.com/shinshin86/mesh-avatar-studio)）深度增强的**本地多图层 Live2D 桌宠与 AI 语音互动工作室**（无需 Cubism Editor）。

在保留 WebGL2 多层变形渲染、自动绑定、物理晃动、连续元音口型同步与 OBS 透明输出的基础上，新增了**多 Harness 统一适配层**、**纯粹桌宠 / 电脑助手双模式**、**可视化模型导入引导**、**应用内人设工坊**与**跨角色长期记忆系统**。

---

## 核心特性

- **多 Harness 开箱即用**：
  - **主流 CLI Agent（自动探测）**：Antigravity (`agy`)、Claude Code (`claude`)、OpenAI Codex (`codex`)、Gemini CLI (`gemini`)
  - **直连 OpenAI 兼容 API**：内置 DeepSeek、OpenAI、OpenRouter、硅基流动、Moonshot、Ollama（完全本地离线）、LM Studio 一键预设
  - **自定义 CLI 命令适配器**：支持 OpenCode、Aider 或任意自研命令行工具
- **双模式自由切换**：
  - **🌸 纯粹桌宠陪聊模式（默认）**：模型输出自然台词与 `<las-cues>` 演出指令，由本地服务端统一驱动 `edge-tts` 语音、口型与表情动作，全 Harness 通用且无需开放电脑操作权限。
  - **💻 电脑助手 / Agent 模式（CLI 专属）**：允许 CLI Agent 使用本机工具协助写代码、查资料或执行命令，同时以角色身份播报结果与演绎表情。
- **醒目的模型导入与首次启动引导**：
  - 首次启动无模型时自动展示欢迎引导页，告别报错白屏。
  - 支持 **拖拽 `.zip` 模型包自动解压校验**、**带协议确认的一键下载官方芙兰示例模型**，以及内置 **「从单张立绘制作新模型」分步指南与提示词**。
- **可视化「人设工坊」（Persona Studio）**：
  - 跨 Harness 通用的 `characters/<id>.persona.md` 规范。
  - 内置 **5 套预设人设模板**、**结构化引导表单**、**当前 AI 引擎一键生成/扩写人设**、**Markdown 原文精修**，并支持**现场试听语音与预览表情**。
- **三层长期记忆与跨角色互相记忆**：
  - 自动维护共享用户画像（`memory/shared/user-profile.md`）、跨角色公共见闻（`memory/shared/world-events.md`）与角色专属私密记忆（`memory/characters/<id>/memory.md`），由当前启用的 Harness 后台静默整理。

---

## 3 步快速开始

### 环境要求

- **Node.js 22.17+**（必需）
- **Python 3.10+**（用于本地免费语音合成 `edge-tts` 与元音口型分析）

### 安装与启动

```bash
# 1. 克隆仓库并安装前端依赖
git clone https://github.com/X1a0se/layered-companion-studio.git
cd layered-companion-studio
npm install

# 2. 一键初始化本地语音环境 (.venv-voice) 与目录结构
npm run setup

# 3. 一键启动桌宠窗口
# Windows：双击 launch.bat（或运行 npm run launch）
# macOS / Linux：./launch.sh（或运行 npm run launch）
```

> 也可以直接运行 `npm run dev` 后在浏览器打开 `http://127.0.0.1:5183/`。

---

## 首次使用引导

1. **导入模型**：
   - 若尚未放入模型，页面会自动显示欢迎引导页（之后也可随时点击舞台左上角 **「📦 导入模型」**）。
   - 推荐先在 **「一键下载示例模型（芙兰）」** 中阅读并同意 `MODEL_LICENSE.md` 后一键拉取体验，或直接将 `.zip` 模型包拖入上传区。
2. **配置 AI 引擎（Harness）**：
   - 点击左上角 **「⚡ AI 引擎」**，选择本机已自动探测到的 CLI Agent，或切到 **「直连 OpenAI 兼容 API」** 填入 DeepSeek / OpenAI / Ollama 配置，点击 **「🧪 测试连接」** 即可。
   - 按需在顶部切换 **「纯粹桌宠陪聊模式」** 或 **「电脑助手 / Agent 模式」**。
3. **定制角色人设与声线**：
   - 点击左上角 **「🎭 人设工坊」**，可一键套用模板、填写引导表单，或输入一句话灵感让 AI 自动生成完整人设，点击 **「🔊 试听语音 & 预览表情」** 实时试听。

---

## 多 Harness 支持矩阵

| Harness | 接入方式 | 纯粹桌宠模式 | 电脑助手 / Agent 模式 | 备注 |
| --- | --- | :---: | :---: | --- |
| **Antigravity (`agy`)** | 本机 CLI 自动探测 | ✅ | ✅ | 支持会话续接与多模型切换 |
| **Claude Code (`claude`)** | 本机 CLI 自动探测 | ✅ | ✅ | 桌宠模式自动禁用工具保证安全 |
| **Codex CLI (`codex`)** | 本机 CLI 自动探测 | ✅ | ✅ | 桌宠模式自动使用只读沙盒 |
| **Gemini CLI (`gemini`)** | 本机 CLI 自动探测 | ✅ | ✅ | 支持多模型切换 |
| **OpenAI 兼容 API** | HTTP 直连 | ✅ | — | 支持 DeepSeek / OpenAI / OpenRouter / 硅基流动 / Ollama / LM Studio |
| **自定义 CLI** | 命令模板 | ✅ | ✅ | 支持 `stdin`、`{{prompt}}`、`{{model}}` |

> **隐私与安全**：API Key 仅保存在本机 `config/harness.local.json`（已加入 `.gitignore`），个人对话记忆仅保存在本机 `memory/`（已加入 `.gitignore`），绝不上传至 Git。

---

## OBS 透明输出参数

```text
http://127.0.0.1:5183/?model=flandre&bg=none&ui=0
```

| 参数 | 说明 |
| --- | --- |
| `model` | 指定角色模型 ID（对应 `models/<id>/`） |
| `bg` | `none`（OBS 透明底）/ `art`（模型自带背景）/ `checker` / `gray` / `green` |
| `ui=0` | 隐藏所有操作面板与快捷工具栏（仅保留画面与可选字幕） |
| `caption=0` | 隐藏底部对话框字幕 |
| `chat=0` | 隐藏底部聊天输入框 |

---

## 常用开发命令

```bash
npm run dev                            # 启动本地开发服务 (http://127.0.0.1:5183)
npm run setup                          # 跨平台初始化 Python 语音环境 (.venv-voice)
npm run launch                         # 跨平台一键启动独立桌宠窗口
npm run pack-model -- models/<name>    # 手动打包模型部件 PNG
npm run export-rig -- models/<name>    # 导出 rig.layered.json
npm run typecheck                      # TypeScript 类型检查
npm test                               # 运行 Vitest 单元测试
npm run build                          # 生产构建检查
```

---

## 开源许可与致谢

- 代码部分遵循 **MIT License**（详见 [LICENSE](LICENSE)）。
- 本项目基于 [ushifuton/layered-avatar-studio](https://github.com/ushifuton/layered-avatar-studio) 派生构建，基础引擎来自 [shinshin86/mesh-avatar-studio](https://github.com/shinshin86/mesh-avatar-studio)，元音口型解析移植自 [rotejin/Keshin2D](https://github.com/rotejin/Keshin2D)。完整第三方声明详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- **示例模型（芙兰朵露）未内置于本仓库或发行包中**：其部件图片、原画等资产适用独立条款 [MODEL_LICENSE.md](models/flandre/MODEL_LICENSE.md)（**禁止二次分发，含修改版**）。请通过应用内引导或前往[原作者官方 Releases](https://github.com/ushifuton/layered-avatar-studio/releases/latest) 自行下载 `flandre-model.zip` 后导入。
  - 原作：东方 Project（上海アリス幻樂団） / 模型制作：Tenshi Hinanawi
  - 仅限非商业个人使用、学习与个人非商用直播/视频；禁止商用、禁止二次分发、禁止用于 AI / 机器学习训练。
