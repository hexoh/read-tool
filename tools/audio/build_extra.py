#!/usr/bin/env python3
"""用现有 macOS Tingting TTS 补齐 / 重录词条音频（P4，不引入真人录音）。

    python3 tools/audio/build_extra.py [--dry] [--workers 4]

做两件事：
  1. 同步重录：readings.source.json 的 ttsOld/ttsModern 与 audio-plan.json 的合成文本不一致时，
     按新同音字串重录 w:{词}:{old|modern|any}（本次修了 4 条差异集词条）。
  2. 词条补音：readings.json 中某些词条的某个字，词内读音在按拼音聚合的单字音频里没有对应文件
     （轻声、多音但无主音代表字，如 专横 hèng、着急 zháo、便宜 yi），点击会错误回落到默认主音。
     这类词条生成整词音频 w:{词}:modern（TTS 在词内读对），播放时优先命中原词整词音。

产物：tools/out/audio/w/*.m4a、tools/out/data/audio-index.json、tools/out/data/audio-plan.json，
并同步到 android/app/src/main/assets/{audio/w,data/audio-index.json}。
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_audio import RATE_SR, VOICE, trim_normalize  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA = os.path.join(ROOT, "tools", "out", "data")
OUT_AUDIO = os.path.join(ROOT, "tools", "out", "audio")
ASSET_AUDIO = os.path.join(ROOT, "android", "app", "src", "main", "assets", "audio")
ASSET_DATA = os.path.join(ROOT, "android", "app", "src", "main", "assets", "data")
VERSION = "0.3.0-draft-tts"
NOTE = (
    "TTS 草稿音频（macOS Tingting）：单字按拼音聚合共用文件（py:{拼音}），差异集词条/多音词条用整词或同音字串合成；"
    "已做机械复核，未经审定人签核，不得作为发版读音。"
)
WORD_RATE = 130


def synth(text, key, tmp_root):
    digest = hashlib.sha1(key.encode()).hexdigest()[:12]
    out = os.path.join(OUT_AUDIO, "w", digest + ".m4a")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    tmpdir = tempfile.mkdtemp(dir=tmp_root)
    try:
        raw = os.path.join(tmpdir, "r.wav")
        norm = os.path.join(tmpdir, "n.wav")
        subprocess.run(
            ["say", "-v", VOICE, "-r", str(WORD_RATE), "-o", raw,
             "--data-format", f"LEI16@{RATE_SR}", "--", text],
            check=True, capture_output=True, timeout=30,
        )
        ms = trim_normalize(raw, norm)
        if ms < 80:
            return None, "silent"
        subprocess.run(
            ["afconvert", "-f", "m4af", "-d", "aac", "-b", "32000", "-c", "1", norm, out],
            check=True, capture_output=True, timeout=30,
        )
        return {"f": f"w/{digest}.m4a", "ms": ms, "b": os.path.getsize(out)}, None
    except subprocess.CalledProcessError as e:
        return None, (e.stderr or b"").decode()[:120]
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def main():
    dry = "--dry" in sys.argv
    workers = 4
    if "--workers" in sys.argv:
        workers = int(sys.argv[sys.argv.index("--workers") + 1])

    readings = json.load(open(os.path.join(DATA, "readings.json"), encoding="utf-8"))
    lex = json.load(open(os.path.join(DATA, "lexicon.json"), encoding="utf-8"))["chars"]
    index = json.load(open(os.path.join(DATA, "audio-index.json"), encoding="utf-8"))
    items = index["items"]
    plan = json.load(open(os.path.join(DATA, "audio-plan.json"), encoding="utf-8"))
    plan_by_id = {it["id"]: it for it in plan["items"]}
    src = json.load(open(os.path.join(ROOT, "tools", "data", "readings.source.json"), encoding="utf-8"))

    tasks = {}  # id -> (text, reason)

    # ---- 1. 源词条 tts 字串变动 → 重录已有 w: 音频 ----
    for w, oldP, modernP, oldT, modernT, _src in src.get("words", []):
        if oldP != modernP:
            want = [(f"w:{w}:old", oldT or w), (f"w:{w}:modern", modernT or w)]
        else:
            want = [(f"w:{w}:any", oldT or w)]
        for key, text in want:
            cur_text = (plan_by_id.get(key) or {}).get("text")
            if key in items and cur_text == text:
                continue
            if key in items or cur_text is not None:
                tasks[key] = (text, "tts 同音字串已修正，重录")
            else:
                tasks[key] = (text, "差异集缺少词条音频，补录")

    # ---- 2. 词条内音节缺单字音频且读音≠默认主音 → 整词音频 ----
    missing_words = 0
    for w in readings.get("words", []):
        word = w["w"]
        cs = list(word)
        syl = w["modern"].strip().split()
        if len(cs) != len(syl):
            print(f"警告：音节数不符，跳过 {word} {w['modern']}")
            continue
        bad = []
        for c, s in zip(cs, syl):
            info = lex.get(c)
            if not info:
                continue
            if f"py:{s}" not in items and info.get("p") != s:
                bad.append(f"{c}={s}")
        if not bad:
            continue
        missing_words += 1
        key = f"w:{word}:modern"
        if key in items or f"w:{word}:any" in items:
            continue
        tasks[key] = (word, "缺单字音频(" + ",".join(bad) + ")")

    print(f"待重录/补录词条音频 {len(tasks)} 条（涉及缺音词条 {missing_words} 个）")
    for key, (text, reason) in list(tasks.items())[:12]:
        print(f"  {key}  ← {text}  [{reason}]")
    if dry:
        print("[dry] 未合成、未写文件")
        return

    failed = []
    with tempfile.TemporaryDirectory() as tmp_root:
        def work(kv):
            key, (text, _reason) = kv
            data, err = synth(text, key, tmp_root)
            return key, text, data, err

        with ThreadPoolExecutor(max_workers=workers) as pool:
            for i, (key, text, data, err) in enumerate(pool.map(work, tasks.items()), 1):
                if data:
                    items[key] = data
                    plan_by_id[key] = {"id": key, "text": text, "rate": WORD_RATE}
                else:
                    failed.append({"id": key, "reason": err})
                    print(f"  合成失败 {key}: {err}")
                if i % 20 == 0 or i == len(tasks):
                    print(f"  {i}/{len(tasks)} 已完成", flush=True)

    # 计划按原顺序保留旧条目（文本已更新），新条目追加
    plan["items"] = [plan_by_id[it["id"]] for it in plan["items"]] + [
        it for k, it in plan_by_id.items()
        if not any(old["id"] == k for old in plan["items"])
    ]

    index["version"] = VERSION
    index["status"] = "draft-tts"
    index["note"] = NOTE
    index["items"] = items
    index["missing"] = failed

    for name, obj in (("audio-index.json", index), ("audio-plan.json", plan)):
        with open(os.path.join(DATA, name), "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False)

    # 同步到 Android assets：audio-index + 本次新生成/重录的 w 文件
    shutil.copyfile(os.path.join(DATA, "audio-index.json"), os.path.join(ASSET_DATA, "audio-index.json"))
    os.makedirs(os.path.join(ASSET_AUDIO, "w"), exist_ok=True)
    synced = 0
    for key, (text, _r) in tasks.items():
        it = items.get(key)
        if not it:
            continue
        s = os.path.join(OUT_AUDIO, it["f"])
        d = os.path.join(ASSET_AUDIO, it["f"])
        if os.path.exists(s):
            shutil.copyfile(s, d)
            synced += 1
    total = sum(v["b"] for k, v in items.items() if k.startswith("w:"))
    print(f"完成：处理 {len(tasks)} 条，失败 {len(failed)} 条，同步 w 文件 {synced} 个；"
          f"index 共 {len(items)} 条，词条音频 {total / 1024 / 1024:.2f} MB")


if __name__ == "__main__":
    main()
