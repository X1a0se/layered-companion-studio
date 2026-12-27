<p align="center">
  <a href="README.md">中文</a> · <strong>English</strong> · <a href="README.ja.md">日本語</a>
</p>

# Layered Companion Studio · Multi-Harness AI Desktop Companion

A local, Cubism-free WebGL2 layered Live2D avatar studio and AI voice companion derived from [ushifuton/layered-avatar-studio](https://github.com/ushifuton/layered-avatar-studio) (MIT, originally based on [shinshin86/mesh-avatar-studio](https://github.com/shinshin86/mesh-avatar-studio)).

On top of the WebGL2 multi-part renderer, auto-rigging, physics sway, vowel lip-sync, and OBS transparent output, this project adds a **unified multi-harness AI bridge**, **Companion vs. Agent dual mode**, **visual model import & onboarding**, an **in-app Persona Studio**, and **three-tier long-term memory**.

---

## Highlights

- **Multi-Harness Support Out of the Box**:
  - **CLI Agents (Auto-Detected)**: Antigravity (`agy`), Claude Code (`claude`), OpenAI Codex (`codex`), Gemini CLI (`gemini`)
  - **Direct OpenAI-Compatible APIs**: One-click presets for DeepSeek, OpenAI, OpenRouter, SiliconFlow, Moonshot, Ollama (100% local), LM Studio, or any custom `/v1/chat/completions` endpoint
  - **Custom CLI Adapter**: Plug in OpenCode, Aider, or your own CLI wrapper via command templates
- **Dual Mode (User-Selectable)**:
  - **🌸 Companion Mode (Default)**: The model outputs natural dialogue + `<las-cues>` expression/motion cues; the local server handles `edge-tts` synthesis, vowel lip-sync, and animations safely with zero shell permissions required.
  - **💻 Desktop Assistant / Agent Mode (CLI Agents)**: Allows CLI agents to use their native tools (coding, file editing, commands) while speaking and animating in character.
- **Prominent Model Import & First-Launch Onboarding**:
  - Friendly onboarding screen when no models are installed yet.
  - **Drag-and-drop `.zip` import** with zip-slip validation & auto-packing, **one-click Flandre sample model download** (with `MODEL_LICENSE.md` confirmation), and a built-in **Single-Illustration-to-Model creation guide**.
- **In-App Visual Persona Studio**:
  - Cross-harness `characters/<id>.persona.md` format.
  - Includes **5 starter templates**, a **guided form builder**, **one-click AI persona generation** using your active harness, **raw Markdown editor**, and **live TTS voice + expression preview**.
- **Three-Tier Long-Term & Cross-Character Memory**:
  - Maintains `memory/shared/user-profile.md`, `memory/shared/world-events.md`, and `memory/characters/<id>/memory.md`, consolidated asynchronously using your active harness.

---

## 3-Step Quick Start

### Prerequisites

- **Node.js 22.17+** (required)
- **Python 3.10+** (for free local `edge-tts` speech synthesis & vowel lip-sync)

### Install & Launch

```bash
# 1. Clone and install Node dependencies
git clone https://github.com/X1a0se/layered-companion-studio.git
cd layered-companion-studio
npm install

# 2. Initialize local Python voice environment (.venv-voice)
npm run setup

# 3. Launch the standalone avatar window
# Windows: double-click launch.bat (or run `npm run launch`)
# macOS / Linux: ./launch.sh (or run `npm run launch`)
```

Or run `npm run dev` and open `http://127.0.0.1:5183/` in your browser.

---

## Harness Matrix

| Harness | Connection | Companion Mode | Agent Mode | Notes |
| --- | --- | :---: | :---: | --- |
| **Antigravity (`agy`)** | Local CLI auto-detect | ✅ | ✅ | Session resume & model selector |
| **Claude Code (`claude`)** | Local CLI auto-detect | ✅ | ✅ | Tools disabled in Companion Mode |
| **Codex CLI (`codex`)** | Local CLI auto-detect | ✅ | ✅ | Read-only sandbox in Companion Mode |
| **Gemini CLI (`gemini`)** | Local CLI auto-detect | ✅ | ✅ | Multi-model support |
| **OpenAI-Compatible API** | Direct HTTP | ✅ | — | DeepSeek, OpenAI, OpenRouter, Ollama, LM Studio, custom |
| **Custom CLI** | Command template | ✅ | ✅ | Supports `stdin`, `{{prompt}}`, `{{model}}` |

> **Privacy**: Local API keys live strictly in `config/harness.local.json` (gitignored), and personal chat memories live in `memory/` (gitignored).

---

## OBS Transparent Output

```text
http://127.0.0.1:5183/?model=flandre&bg=none&ui=0
```

- `bg=none` — transparent background for OBS Browser Source
- `ui=0` — hides side panel and top toolbar
- `caption=0` / `chat=0` — hides dialogue captions or chat input bar

---

## License & Credits

- Source code is licensed under the **MIT License** ([LICENSE](LICENSE)).
- Derived from [ushifuton/layered-avatar-studio](https://github.com/ushifuton/layered-avatar-studio), built on [shinshin86/mesh-avatar-studio](https://github.com/shinshin86/mesh-avatar-studio), with vowel lip-sync analysis ported from [rotejin/Keshin2D](https://github.com/rotejin/Keshin2D). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- **Sample model (Flandre Scarlet) is NOT bundled in this repository or release binaries.** Its image assets are governed separately by [MODEL_LICENSE.md](models/flandre/MODEL_LICENSE.md) (**redistribution prohibited, including modified versions**). Download `flandre-model.zip` directly from the [official upstream Releases](https://github.com/ushifuton/layered-avatar-studio/releases/latest) or via the in-app importer.
  - Original work: *Touhou Project* (Team Shanghai Alice) / Model creator: Tenshi Hinanawi
  - Non-commercial personal use, learning, and personal streaming/videos only. No commercial use, no redistribution, and no AI/ML training.
