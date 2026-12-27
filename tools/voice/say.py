#!/usr/bin/env python3
"""中文语音合成 + 口型分析 + 对话框字幕 + 表情动作投递一体化脚本（基于 edge-tts）。

特性：
  - 支持直接传入带括号描写的台词，如：
      "（七彩水晶翅膀扑扇着，歪头看向哥哥）哥哥，我好想你呀！"
    脚本会自动剥离中英文括号 `（...）` / `(...)` 中的描写，仅将括号外的对话正文送给 edge-tts 朗读，
    同时把完整文本传给前端对话框（括号内显示为斜体描写，括号外显示为对话正文）。
  - 支持 `--character <id>` 自动读取 `characters/<id>.json` 的模型、角色名牌与声线参数，方便多角色扩展。

用法示例:
  .venv-voice/Scripts/python.exe tools/voice/say.py "（害羞地歪着头）哥哥，你终于来陪芙兰玩啦！" --expr shy --motion tilt
  .venv-voice/Scripts/python.exe tools/voice/say.py "（扑扇着水晶翅膀）最喜欢哥哥了！" --character flandre --cue 0:shy:tilt --cue 1.8:smile:flutter
"""

from __future__ import annotations

import argparse
import asyncio
import json
import random
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import edge_tts
import soundfile as sf

REPO_ROOT = Path(__file__).resolve().parents[2]
WORKSPACE_ROOT = REPO_ROOT.parent
CHARACTERS_DIR = REPO_ROOT / "characters"
LEGACY_CHARACTERS_DIR = WORKSPACE_ROOT / "characters"
ANALYZE_SCRIPT = Path(__file__).resolve().with_name("analyze_vowels.py")

DEFAULT_VOICE = "zh-CN-XiaoyiNeural"
DEFAULT_RATE = "+6%"
DEFAULT_PITCH = "+8Hz"
DEFAULT_SCALE = 1.25

NARRATION_RE = re.compile(r"[（(][^）)]*[）)]")


def strip_narration(text: str) -> str:
    """移除中英文括号内的描写文本，仅保留需要朗读的对话正文。"""
    spoken = NARRATION_RE.sub("", text)
    spoken = re.sub(r"\s+", " ", spoken).strip()
    return spoken


def load_character_config(character_id: str | None) -> dict:
    if not character_id:
        return {}
    for base in (CHARACTERS_DIR, LEGACY_CHARACTERS_DIR):
        cfg_path = base / f"{character_id}.json"
        if cfg_path.exists():
            try:
                return json.loads(cfg_path.read_text(encoding="utf-8-sig"))
            except Exception:
                return {}
    return {}


async def synth_to_mp3(text: str, mp3_path: Path, voice: str, rate: str, pitch: str) -> None:
    communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch=pitch)
    await communicate.save(str(mp3_path))


def convert_to_wav(mp3_path: Path, wav_path: Path) -> float:
    """将 edge-tts 生成的 mp3 转为 16-bit PCM WAV，并返回音频时长（秒）。"""
    data, sr = sf.read(str(mp3_path), dtype="float32", always_2d=False)
    if data.ndim > 1:
        data = data[:, 0]
    sf.write(str(wav_path), data, sr, subtype="PCM_16")
    return len(data) / float(sr)


def generate_vowels(wav_path: Path, vowels_path: Path, scale: float) -> None:
    cmd = [
        sys.executable,
        str(ANALYZE_SCRIPT),
        "--wav",
        str(wav_path),
        "--out",
        str(vowels_path),
        "--scale",
        str(scale),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"analyze_vowels.py 失败: {res.stderr.strip() or res.stdout.strip()}")


def check_server_status(port: int, model: str) -> dict | None:
    url = f"http://127.0.0.1:{port}/__talk/{model}/status"
    try:
        with urllib.request.urlopen(url, timeout=1.5) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None


def main() -> int:
    ap = argparse.ArgumentParser(description="使用 edge-tts 驱动 Layered Avatar Studio 角色开口说话并展示对话框")
    ap.add_argument("text", help="台词文本（括号内为描写、括号外为朗读对话）")
    ap.add_argument("--character", default="flandre", help="角色配置 ID（读取 characters/<id>.json，默认: flandre）")
    ap.add_argument("--model", default=None, help="模型名称（默认从角色配置读取，否则 flandre）")
    ap.add_argument("--speaker", default=None, help="对话框名牌显示的角色名（默认从角色配置读取）")
    ap.add_argument("--user-text", default=None, help="用户上一句话（可选，显示在角色对话框上方形成对话）")
    ap.add_argument("--display", default=None, help="自定义对话框显示文本（默认与 text 相同）")
    ap.add_argument("--no-caption", action="store_true", help="不在前端显示对话框")
    ap.add_argument("--voice", default=None, help=f"edge-tts 音色（默认: {DEFAULT_VOICE}）")
    ap.add_argument("--rate", default=None, help="语速调节（默认: +6%%）")
    ap.add_argument("--pitch", default=None, help=f"音调调节（默认: {DEFAULT_PITCH}）")
    ap.add_argument("--scale", type=float, default=None, help=f"元音共振峰缩放倍率（默认: {DEFAULT_SCALE}）")
    ap.add_argument("--expr", default=None, help="开场表情 ID")
    ap.add_argument("--motion", default=None, help="开场动作 ID")
    ap.add_argument("--sweat", default=None, choices=["big", "small", "both", "off"], help="汗滴特效")
    ap.add_argument("--cue", action="append", default=None, help="简洁时间轴队列（可重复），格式: 秒:表情:动作[:汗滴]，如 0:shy:tilt")
    ap.add_argument("--cues", default=None, help="自定义表情/动作队列 JSON 数组字符串（优先级最高）")
    ap.add_argument("--port", type=int, default=None, help="开发服务器端口（默认: 5183）")
    args = ap.parse_args()

    cfg = load_character_config(args.character)
    tts_cfg = cfg.get("tts", {}) if isinstance(cfg.get("tts"), dict) else {}

    model = args.model or cfg.get("model") or "flandre"
    speaker = args.speaker if args.speaker is not None else cfg.get("name")
    voice = args.voice or tts_cfg.get("voice") or DEFAULT_VOICE
    rate = args.rate or tts_cfg.get("rate") or DEFAULT_RATE
    pitch = args.pitch or tts_cfg.get("pitch") or DEFAULT_PITCH
    scale = args.scale if args.scale is not None else float(tts_cfg.get("scale", DEFAULT_SCALE))
    port = args.port if args.port is not None else int(cfg.get("port", 5183))

    raw_text = args.text.strip()
    display_text = (args.display if args.display is not None else raw_text).strip()
    spoken_text = strip_narration(raw_text)
    if not spoken_text:
        print("错误：剥离括号描写后没有可朗读的对话内容", file=sys.stderr)
        return 1

    inbox_dir = REPO_ROOT / "models" / model / "talk" / "inbox"
    inbox_dir.mkdir(parents=True, exist_ok=True)

    cues_list = None
    if args.cues:
        cues_list = json.loads(args.cues)
    elif args.cue:
        cues_list = []
        for item in args.cue:
            parts = item.split(":")
            entry: dict[str, object] = {"t": float(parts[0])}
            if len(parts) > 1 and parts[1]:
                entry["expression"] = parts[1]
            if len(parts) > 2 and parts[2]:
                entry["motion"] = parts[2]
            if len(parts) > 3 and parts[3]:
                entry["sweat"] = parts[3]
            cues_list.append(entry)
    elif args.expr or args.motion or args.sweat:
        entry = {"t": 0}
        if args.expr:
            entry["expression"] = args.expr
        if args.motion:
            entry["motion"] = args.motion
        if args.sweat:
            entry["sweat"] = args.sweat
        cues_list = [entry]

    meta_payload: object | None = None
    if not args.no_caption and display_text:
        obj: dict[str, object] = {"text": display_text}
        if speaker:
            obj["speaker"] = speaker
        if args.user_text and args.user_text.strip():
            obj["userText"] = args.user_text.strip()
        if cues_list is not None:
            obj["cues"] = cues_list
        meta_payload = obj
    elif cues_list is not None:
        meta_payload = cues_list

    stem = f"say-{int(time.time() * 1000)}-{random.randint(1000, 9999)}"

    with tempfile.TemporaryDirectory(prefix="las-voice-") as tmp:
        tmp_dir = Path(tmp)
        mp3_path = tmp_dir / f"{stem}.mp3"
        wav_path = tmp_dir / f"{stem}.wav"
        vowels_path = tmp_dir / f"{stem}.vowels.json"

        asyncio.run(synth_to_mp3(spoken_text, mp3_path, voice, rate, pitch))
        duration = convert_to_wav(mp3_path, wav_path)
        generate_vowels(wav_path, vowels_path, scale)

        # 按 Speech Inbox 规范顺序投递：先 .vowels.json，再 .json，最后 .wav（触发器）
        shutil.copyfile(vowels_path, inbox_dir / f"{stem}.vowels.json")
        if meta_payload is not None:
            (inbox_dir / f"{stem}.json").write_text(
                json.dumps(meta_payload, ensure_ascii=False),
                encoding="utf-8",
            )
        shutil.copyfile(wav_path, inbox_dir / f"{stem}.wav")

    status = check_server_status(port, model)
    msg = f"[ok] 已投递 {stem} ({duration:.2f}s) -> {inbox_dir}"
    if status is None:
        msg += " | 提示: 未检测到本地开发服务器（请确认 npm run dev 已启动）"
    else:
        pages = status.get("pages", [])
        audible = [p for p in pages if p.get("sound")]
        if not pages:
            msg += f" | 提示: 当前没有打开的模型页面，请在浏览器打开 http://127.0.0.1:{port}/?model={model}"
        elif not audible:
            msg += " | 提示: 页面已打开但声音未解锁，请先点击一下浏览器画面"
        else:
            msg += f" | 状态: 已连接 {len(audible)} 个可发声页面，正在播放"
    print(msg)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
