#!/usr/bin/env python3
"""重建全部单音节音频的代表字（修复 TTS 把代表字读成别的音）。

问题：`build_by_pinyin.py` 原来按字库顺序取同拼音的第一个 GB2312 一级字作代表字。
多音字常被 Tingting 按另一读音朗读：
  mù 的代表字是「牟」→ 实际读 móu，「暮山紫」的暮也变 mo；
  wèi 的代表字「为」→ 实际读 wéi；
  liǎo 的代表字「了」→ 实际读 le；liáo 的代表字「撩」→ 实际读 liāo。
同一个音节的错音还会被该拼音下所有字共用。

做法：每个拼音按字频（pinyin-pro 词库出现次数）从高到低试候选代表字，
对合成语音做 F0 声调分类，声调与原拼音一致的才采用；轻声（无调号）音节取最高频字。
结果写入 `tools/out/audio/py-rep-selection.json`，并重建该音节的 py:{拼音} 与
c:{字}:any 音频；`build_by_pinyin.py` 之后优先读取该映射。

    python3 tools/audio/rebuild_syllables.py [--workers 12] [--limit N]
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import wave
from concurrent.futures import ThreadPoolExecutor

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_audio import trim_normalize  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA = os.path.join(ROOT, "tools", "out", "data")
OUT_AUDIO = os.path.join(ROOT, "tools", "out", "audio")
ASSET_AUDIO = os.path.join(ROOT, "android", "app", "src", "main", "assets", "audio")
ASSET_DATA = os.path.join(ROOT, "android", "app", "src", "main", "assets", "data")
SEL_PATH = os.path.join(OUT_AUDIO, "py-rep-selection.json")
FREQ_PATH = os.path.join(ROOT, "tools", "data", "char-freq.json")

VOICE = "Tingting"
RATE = 105
SAMPLE_RATE = 22050

TONE_MARKS = {}
for _group in ["āáǎà", "ōóǒò", "ēéěè", "īíǐì", "ūúǔù", "ǖǘǚǜ"]:
    for _ch, _t in zip(_group, "1234"):
        TONE_MARKS[_ch] = _t


def tone_of(pinyin):
    for ch in pinyin:
        if ch in TONE_MARKS:
            return TONE_MARKS[ch]
    return "5"


def say_wav(char, tmpdir):
    """合成单字 + 去静音/峰值归一，返回 (wav 路径, 时长 ms)。"""
    raw = os.path.join(tmpdir, "r.wav")
    norm = os.path.join(tmpdir, "n.wav")
    subprocess.run(
        ["say", "-v", VOICE, "-r", str(RATE), "-o", raw,
         "--data-format", f"LEI16@{SAMPLE_RATE}", "--", char],
        check=True, capture_output=True, timeout=30,
    )
    ms = trim_normalize(raw, norm)
    if ms < 80:
        return None, 0
    return norm, ms


def encode(wav_path, out_path):
    subprocess.run(
        ["afconvert", "-f", "m4af", "-d", "aac", "-b", "32000", "-c", "1", wav_path, out_path],
        check=True, capture_output=True, timeout=30,
    )
    return os.path.getsize(out_path)


def features(wav_path):
    """[起段均值, 中段均值, 末段均值, 最低, 最高, 时长ms]（Hz），直接读 22.05k WAV。"""
    w = wave.open(wav_path, "rb")
    sr = w.getframerate()
    x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(float) / 32768
    w.close()
    dur = len(x) / sr
    win = int(sr * 0.04)
    hop = int(sr * 0.01)
    f0 = []
    lo, hi = int(sr / 350), int(sr / 110)
    for i in range(0, len(x) - win, hop):
        fr = x[i:i + win]
        fr = fr - fr.mean()
        if np.sqrt((fr ** 2).mean()) < 0.025:
            continue
        ac = np.correlate(fr, fr, "full")[win - 1:]
        seg = ac[lo:hi]
        if len(seg) <= 0:
            continue
        j = int(np.argmax(seg)) + lo
        if ac[j] > 0.35 * ac[0]:
            f0.append(sr / j)
    if len(f0) < 4:
        return None
    f = np.array(f0)
    if len(f) >= 3:
        g = f.copy()
        for i in range(1, len(f) - 1):
            g[i] = np.median(f[i - 1:i + 2])
        f = g
    med = np.median(f)
    kept = f[(f > med * 0.6) & (f < med * 1.45)]
    if len(kept) >= 4:
        f = kept
    n = len(f)
    a = f[:max(1, n // 3)].mean()
    m = f[n // 3:2 * n // 3].mean()
    b = f[2 * n // 3:].mean()
    return np.array([a, m, b, f.min(), f.max(), dur * 1000])


def classify(f):
    """按 F0 轮廓粗分四声（Tingting 音高约 100–300Hz，规则见 docs/reading-review.md）。"""
    if f is None:
        return "?"
    a, m, b, mn, mx, dur = f[:6]
    if dur < 310:
        return "5"  # 过短，多为轻声（如「了」被读成 le）
    if mx - mn <= 35 and mn >= 225 and abs(b - a) <= 20:
        return "1"
    if (b - mn) >= 10 and (b - m) >= 8 and m <= a + 12 and dur > 300:
        return "2"
    if (m - b) >= 18 and b <= 215 and (a >= 215 or m >= 190):
        return "4"
    return "3"


def gb_order():
    order, lvl1 = {}, set()
    for hi in range(0xB0, 0xF8):
        for lo in range(0xA1, 0xFF):
            try:
                c = bytes([hi, lo]).decode("gb2312")
            except Exception:
                continue
            if len(c) == 1:
                order[c] = len(order)
                if hi <= 0xD7:
                    lvl1.add(c)
    return order, lvl1


def main():
    workers = 12
    if "--workers" in sys.argv:
        workers = int(sys.argv[sys.argv.index("--workers") + 1])
    limit = int(sys.argv[sys.argv.index("--limit") + 1]) if "--limit" in sys.argv else None

    lex = json.load(open(os.path.join(DATA, "lexicon.json"), encoding="utf-8"))["chars"]
    index = json.load(open(os.path.join(DATA, "audio-index.json"), encoding="utf-8"))
    items = index["items"]
    freq = json.load(open(FREQ_PATH, encoding="utf-8"))
    gb_ord, lvl1 = gb_order()

    groups = {}
    for ch, v in lex.items():
        p = (v.get("p") or "").strip()
        if p:
            groups.setdefault(p, []).append(ch)

    def is_ambiguous(c):
        return len(lex.get(c, {}).get("poly") or []) > 1

    def rank(chars):
        """无歧义（字库多音表只有主音）的字优先，其次才是多音字；同级按字频。"""
        def key(c):
            return (-freq.get(c, 0), 0 if c in lvl1 else 1, gb_ord.get(c, 99999), ord(c))
        unamb = [c for c in chars if not is_ambiguous(c)]
        amb = [c for c in chars if is_ambiguous(c)]
        return sorted(unamb, key=key) + sorted(amb, key=key)

    syls = sorted(groups)
    if limit:
        syls = syls[:limit]

    def work(p):
        chars = groups[p]
        t = tone_of(p)
        cands = rank(chars)
        old = next((c for c in chars if c in lvl1), chars[0])
        if not is_ambiguous(old):
            # 原代表字本来就是单音字，TTS 读音稳定；保留现有音频，不重录
            return p, {"rep": old, "old": old, "pred": "", "ms": 0, "wav": None, "dir": None,
                       "tone": t, "attempts": [], "note": "kept_unambiguous"}
        attempts, dirs = [], []
        first = None
        chosen = None
        try:
            for ch in cands[: (1 if t == "5" else 4)]:
                dd = tempfile.mkdtemp(prefix="syl-")
                dirs.append(dd)
                wav, ms = say_wav(ch, dd)
                if not wav:
                    attempts.append([ch, "silent"])
                    continue
                pred = "5" if t == "5" else classify(features(wav))
                attempts.append([ch, pred])
                if first is None:
                    first = (ch, wav, ms, pred, dd)
                if t == "5" or pred == t:
                    chosen = (ch, wav, ms, pred, dd, "neutral" if t == "5" else "")
                    break
                if dirs and dd != first[4]:
                    shutil.rmtree(dd, ignore_errors=True)
            if chosen is None:
                ch, wav, ms, pred, dd = first
                chosen = (ch, wav, ms, pred, dd, "no_tone_match_fallback")
            ch, wav, ms, pred, dd, note = chosen
            for other in list(dirs):
                if other != dd:
                    shutil.rmtree(other, ignore_errors=True)
            return p, dict(rep=ch, old=old, pred=pred, ms=ms, wav=wav, dir=dd,
                           tone=t, attempts=attempts, note=note)
        except Exception:
            for dd in dirs:
                shutil.rmtree(dd, ignore_errors=True)
            return p, None

    print("开始：按字频 + TTS 声调核验重选代表字…", flush=True)
    results, failed = {}, []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for i, (p, info) in enumerate(pool.map(work, syls), 1):
            if info is None:
                failed.append(p)
            else:
                results[p] = info
            if i % 100 == 0 or i == len(syls):
                print(f"  {i}/{len(syls)}", flush=True)

    changed = 0
    regenerated = 0
    for p, info in results.items():
        if info["note"] == "kept_unambiguous":
            continue
        regenerated += 1
        digest = hashlib.sha1(("pinyin:" + p).encode()).hexdigest()[:12]
        final = os.path.join(OUT_AUDIO, "c", digest + ".m4a")
        size = encode(info["wav"], final)
        shutil.copyfile(final, os.path.join(ASSET_AUDIO, "c", digest + ".m4a"))
        item = {"f": f"c/{digest}.m4a", "ms": info["ms"], "b": size}
        items["py:" + p] = item
        for ch in groups[p]:
            items["c:%s:any" % ch] = item
        if info["rep"] != info["old"]:
            changed += 1
        shutil.rmtree(info["dir"], ignore_errors=True)

    index["version"] = "0.3.1-draft-tts"
    index["items"] = items
    json.dump(index, open(os.path.join(DATA, "audio-index.json"), "w", encoding="utf-8"),
              ensure_ascii=False)
    shutil.copyfile(os.path.join(DATA, "audio-index.json"), os.path.join(ASSET_DATA, "audio-index.json"))

    sel = {p: {"rep": v["rep"], "old": v["old"], "tone": v["tone"], "pred": v["pred"],
               "ms": v["ms"], "note": v["note"], "attempts": v["attempts"]}
           for p, v in results.items()}
    json.dump(sel, open(SEL_PATH, "w", encoding="utf-8"), ensure_ascii=False)

    changed_list = sorted(p for p, v in sel.items() if v["rep"] != v["old"])
    fallback = sorted(p for p, v in sel.items() if v["note"] == "no_tone_match_fallback")
    neutral = sorted(p for p, v in sel.items() if v["note"] == "neutral")
    kept = len(results) - regenerated
    print(f"完成 {len(results)} 个音节：保留单音代表字 {kept} 个，重录 {regenerated} 个（代表字变更 {changed}，"
          f"轻声 {len(neutral)}，无合适声调回退 {len(fallback)}），失败 {len(failed)} 个")
    print("变更示例：", " ".join(f"{p}:{sel[p]['old']}→{sel[p]['rep']}" for p in changed_list[:60]))
    if fallback:
        print("回退：", " ".join(f"{p}({sel[p]['rep']},{sel[p]['pred']})" for p in fallback))
    if failed:
        print("失败：", " ".join(failed))


if __name__ == "__main__":
    main()
