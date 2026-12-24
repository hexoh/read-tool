#!/usr/bin/env python3
"""按拼音聚合生成单字音频（同音字共用一条）。

    python3 tools/audio/build_by_pinyin.py [--workers 6]

原理：单字朗读只承载"音"，同拼音的不同字音频完全相同，可共用。
8852 字 → 1223 个读音 → 1223 条音频（原来按字生成要 8852 条）。

产物：tools/out/audio/c/<md5(拼音)>.m4a + tools/out/data/audio-index.json
      index 里每个 c:字:any 都指向其拼音对应的文件。
词条（w:）和多音变体（c:字:old/modern）保持不变，不做重建。
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_audio import RATE_SR, VOICE, trim_normalize  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA = os.path.join(ROOT, "tools", "out", "data")
AUDIO = os.path.join(ROOT, "tools", "out", "audio")
INDEX = os.path.join(DATA, "audio-index.json")
RATE = 105


def lvl1_set():
    """GB2312 一级字：挑选代表字时优先用最常用的，TTS 读音最可靠。"""
    s = set()
    for hi in range(0xB0, 0xD8):
        for lo in range(0xA1, 0xFF):
            try:
                s.add(bytes([hi, lo]).decode("gb2312"))
            except Exception:
                pass
    return s


def gen(char, out_path, tmpdir):
    raw = os.path.join(tmpdir, "r.wav")
    norm = os.path.join(tmpdir, "n.wav")
    subprocess.run(
        ["say", "-v", VOICE, "-r", str(RATE), "-o", raw,
         "--data-format", f"LEI16@{RATE_SR}", "--", char],
        check=True, capture_output=True, timeout=30,
    )
    ms = trim_normalize(raw, norm)
    if ms < 80:
        return None
    subprocess.run(
        ["afconvert", "-f", "m4af", "-d", "aac", "-b", "32000", "-c", "1", norm, out_path],
        check=True, capture_output=True, timeout=30,
    )
    return ms, os.path.getsize(out_path)


def probe_ms(path):
    r = subprocess.run(["afinfo", path], capture_output=True, text=True)
    m = re.search(r"estimated duration:\s*([\d.]+)", r.stdout or "")
    return int(float(m.group(1)) * 1000) if m else 400


def main():
    workers = 6
    if "--workers" in sys.argv:
        workers = int(sys.argv[sys.argv.index("--workers") + 1])

    lex = json.load(open(os.path.join(DATA, "lexicon.json"), encoding="utf-8"))["chars"]
    groups = {}
    for ch, v in lex.items():
        p = (v.get("p") or "").strip()
        if p:
            groups.setdefault(p, []).append(ch)

    lvl1 = lvl1_set()
    # 代表字选择：优先使用 rebuild_syllables.py 经 TTS 声调核验后的映射，
    # 避免多音字代表字被 Tingting 读成另一读音（如 mù 的「牟」读成 móu）。
    sel_path = os.path.join(AUDIO, "py-rep-selection.json")
    sel = {}
    if os.path.exists(sel_path):
        try:
            sel = json.load(open(sel_path, encoding="utf-8"))
        except Exception:
            sel = {}
    reps = {}
    for p, chars in groups.items():
        picked = (sel.get(p) or {}).get("rep")
        if picked and picked in chars:
            reps[p] = picked
        else:
            # 兜底：取 GB2312 一级常用字，避免生僻字 TTS 读音漂移
            reps[p] = next((c for c in chars if c in lvl1), chars[0])
    if sel:
        print(f"代表字映射：采用 py-rep-selection.json（{len(sel)} 个音节）")
    print(f"字库 {len(lex)} 字 → {len(groups)} 个读音 → 生成 {len(groups)} 条音频")

    os.makedirs(os.path.join(AUDIO, "c"), exist_ok=True)
    old_index = json.load(open(INDEX, encoding="utf-8")) if os.path.exists(INDEX) else {}
    items = {k: v for k, v in old_index.get("items", {}).items()
             if k.startswith("w:") or k.endswith(":old") or k.endswith(":modern")}
    print(f"保留词条/多音变体 {len(items)} 条")

    result = {}
    failed = []
    with tempfile.TemporaryDirectory() as tmp:
        def work(p):
            digest = hashlib.sha1(("pinyin:" + p).encode()).hexdigest()[:12]
            out = os.path.join(AUDIO, "c", digest + ".m4a")
            # 断点续跑：已生成过的直接复用，避免重复合成
            if os.path.exists(out) and os.path.getsize(out) > 1000:
                return p, (digest, (probe_ms(out), os.path.getsize(out))), None
            t = tempfile.mkdtemp(dir=tmp)
            try:
                r = gen(reps[p], out, t)
                return p, (digest, r), None
            except Exception as e:
                return p, None, str(e)[:80]
            finally:
                shutil.rmtree(t, ignore_errors=True)

        with ThreadPoolExecutor(max_workers=workers) as pool:
            for i, (p, data, err) in enumerate(pool.map(work, list(groups)), 1):
                if data:
                    digest, (ms, size) = data
                    result[p] = {"f": f"c/{digest}.m4a", "ms": ms, "b": size}
                else:
                    failed.append({"pinyin": p, "reason": err})
                if i % 200 == 0 or i == len(groups):
                    print(f"  {i}/{len(groups)}", flush=True)

    # 把每个字指向其读音文件
    for p, chars in groups.items():
        r = result.get(p)
        if not r:
            continue
        # 每拼音一条：多音字候选点击 py:{拼音} 直接命中按拼音聚合的音频
        items[f"py:{p}"] = r
        for ch in chars:
            items[f"c:{ch}:any"] = r

    # O-01 补音：没有任何字以它为主音的次要读音（fill_missing_syllables.py 生成），重建时保留
    fill_path = os.path.join(AUDIO, "py-missing-fill.json")
    if os.path.exists(fill_path):
        try:
            fills = json.load(open(fill_path, encoding="utf-8"))
            kept_fill = 0
            for fp_syll, meta in fills.items():
                if fp_syll.startswith("_") or not isinstance(meta, dict):
                    continue
                rel = meta.get("file")
                if not rel or ("py:" + fp_syll) in items:
                    continue
                absf = os.path.join(AUDIO, rel)
                if not os.path.exists(absf):
                    continue
                items["py:" + fp_syll] = {"f": rel, "ms": meta.get("ms", 0), "b": os.path.getsize(absf)}
                kept_fill += 1
            if kept_fill:
                print(f"O-01 补音保留 {kept_fill} 条")
        except Exception as e:
            print("读取 py-missing-fill.json 失败:", e)

    index = {
        "version": "0.3.0-draft-tts",
        "voice": VOICE,
        "codec": "aac-lc 32kbps mono 22.05kHz",
        "status": "draft-tts",
        "note": "TTS 草稿音频（macOS Tingting）：单字按拼音聚合共用文件（py:{拼音}），差异集词条/多音词条用整词或同音字串合成；已做机械复核，未经审定人签核，不得作为发版读音。",
        "items": items,
        "missing": failed,
    }
    json.dump(index, open(INDEX, "w", encoding="utf-8"), ensure_ascii=False)

    used = {v["f"] for v in items.values()}
    removed = 0
    for sub in ("c", "w"):
        d = os.path.join(AUDIO, sub)
        for f in os.listdir(d):
            rel = f"{sub}/{f}"
            if rel not in used:
                os.remove(os.path.join(d, f))
                removed += 1
    total = sum(v["b"] for v in items.values() if v["f"].startswith("c/"))
    uniq = {v["f"]: v["b"] for v in items.values() if v["f"].startswith("c/")}
    print(f"完成：index {len(items)} 条，单字音频 {len(uniq)} 个文件，"
          f"{sum(uniq.values())/1048576:.1f} MB，清理孤儿文件 {removed} 个，失败 {len(failed)} 个")


if __name__ == "__main__":
    main()
