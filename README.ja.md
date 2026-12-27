<p align="center">
  <a href="README.md">中文</a> · <a href="README.en.md">English</a> · <strong>日本語</strong>
</p>

# Layered Companion Studio · マルチ Harness 対応 AI デスクトップパートナー

[ushifuton/layered-avatar-studio](https://github.com/ushifuton/layered-avatar-studio)（MIT License、[shinshin86/mesh-avatar-studio](https://github.com/shinshin86/mesh-avatar-studio) 派生）をベースに、**複数 AI Harness 対応**・**デスクトップパートナー／PC アシスタントのデュアルモード**・**わかりやすいモデル導入ガイド**・**アプリ内ペルソナ工房**・**長期記憶システム**を追加したローカル完結型 Live2D アバタースタジオです（Cubism Editor 不要）。

---

## 主な機能

- **マルチ Harness 標準対応**：
  - **主要 CLI Agent 自動検出**：Antigravity (`agy`)、Claude Code (`claude`)、OpenAI Codex (`codex`)、Gemini CLI (`gemini`)
  - **OpenAI 互換 API 直接接続**：DeepSeek / OpenAI / OpenRouter / Ollama（完全ローカル）/ LM Studio などのワンクリックプリセット搭載
  - **カスタム CLI アダプタ**：OpenCode / Aider / 独自 CLI コマンドをテンプレート指定で連携可能
- **選べるデュアルモード**：
  - **🌸 純粋デスクトップパートナーモード（既定）**：AI はセリフと `<las-cues>` 表情・モーション指示のみを出力し、ローカルサーバー側で安全に `edge-tts` 音声合成・口パク・演出を自動再生（シェル権限不要）。
  - **💻 PC アシスタント / Agent モード（CLI 専用）**：CLI Agent のツール機能でコーディングやPC操作を手伝ってもらいつつ、キャラクターとして音声・表情付きで応答。
- **迷わないモデル導入 & 初回オンボーディング**：
  - モデル未導入時はエラー画面ではなく専用ウェルカム画面を表示。
  - **`.zip` モデルパッケージのドラッグ＆ドロップ導入**（安全性チェック＋自動パッキング）、**ライセンス同意付きフランドール公式サンプルモデルのワンクリック取得**、**1枚の立ち絵から自作モデルを作る手順ガイド**を内蔵。
- **アプリ内ビジュアル「ペルソナ工房」（Persona Studio）**：
  - 全 Harness 共通の `characters/<id>.persona.md` 形式。
  - **5 種のテンプレート**、**フォーム形式のガイド作成**、**現在の AI エンジンによるワンクリック人格生成**、**Markdown 直接編集**、**その場での音声試聴＆表情プレビュー**に対応。
- **3 層長期記憶 & キャラクター間共有記憶**：
  - `memory/shared/user-profile.md`・`memory/shared/world-events.md`・`memory/characters/<id>/memory.md` をバックグラウンドで自動整理。

---

## 3 ステップ クイックスタート

### 動作要件

- **Node.js 22.17 以上**（必須）
- **Python 3.10 以上**（`edge-tts` によるローカル音声合成・母音口パク解析用）

### セットアップと起動

```bash
# 1. リポジトリ取得 & 依存パッケージ導入
git clone https://github.com/X1a0se/layered-companion-studio.git
cd layered-companion-studio
npm install

# 2. ローカル音声環境 (.venv-voice) を自動セットアップ
npm run setup

# 3. ワンクリック起動
# Windows: launch.bat をダブルクリック（または npm run launch）
# macOS / Linux: ./launch.sh（または npm run launch）
```

または `npm run dev` を実行し、ブラウザで `http://127.0.0.1:5183/` を開いてください。

---

## 対応 Harness 一覧

| Harness | 接続方式 | パートナーモード | Agent モード | 備考 |
| --- | --- | :---: | :---: | --- |
| **Antigravity (`agy`)** | ローカル CLI 自動検出 | ✅ | ✅ | セッション継続・モデル切替対応 |
| **Claude Code (`claude`)** | ローカル CLI 自動検出 | ✅ | ✅ | パートナーモードではツール無効化 |
| **Codex CLI (`codex`)** | ローカル CLI 自動検出 | ✅ | ✅ | パートナーモードでは read-only |
| **Gemini CLI (`gemini`)** | ローカル CLI 自動検出 | ✅ | ✅ | 複数モデル指定対応 |
| **OpenAI 互換 API** | HTTP 直接接続 | ✅ | — | DeepSeek / OpenAI / OpenRouter / Ollama / LM Studio 等 |
| **カスタム CLI** | コマンドテンプレート | ✅ | ✅ | `stdin`・`{{prompt}}`・`{{model}}` 対応 |

> **プライバシー保護**：API キーはローカルの `config/harness.local.json`（`.gitignore` 対象）、会話記憶は `memory/`（`.gitignore` 対象）にのみ保存され、Git へは一切コミットされません。

---

## OBS 透過出力 URL

```text
http://127.0.0.1:5183/?model=flandre&bg=none&ui=0
```

- `bg=none`：OBS ブラウザソース向けの背景透過
- `ui=0`：パネル・ツールバーを非表示
- `caption=0` / `chat=0`：字幕ボックス／チャット入力欄を非表示

---

## ライセンスと謝辞

- ソースコードは **MIT License** です（[LICENSE](LICENSE)）。
- 本プロジェクトは [ushifuton/layered-avatar-studio](https://github.com/ushifuton/layered-avatar-studio) を基盤に、[shinshin86/mesh-avatar-studio](https://github.com/shinshin86/mesh-avatar-studio) および [rotejin/Keshin2D](https://github.com/rotejin/Keshin2D) を使用しています（詳細は [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）。
- **サンプルモデル（フランドール）は本リポジトリおよび配布ファイル（Windows / Android）に同梱していません。** 画像データは [MODEL_LICENSE.md](models/flandre/MODEL_LICENSE.md) に従い再配布（改変版を含む）が禁止されています。アプリ内のワンクリック取得または[上流公式 Releases](https://github.com/ushifuton/layered-avatar-studio/releases/latest) より `flandre-model.zip` を各自ダウンロードしてご利用ください。
  - 原作：東方Project（上海アリス幻樂団） / モデル制作：Tenshi Hinanawi
  - 非商用の個人利用・学習・個人配信/動画のみ許可。商用利用・無断再配布・AI/機械学習への転用は禁止です。
