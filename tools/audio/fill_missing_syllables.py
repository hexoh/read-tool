#!/usr/bin/env python3
"""补齐 O-01：多音字表里“只作次要读音、没有任何字以它为主音”的音节没有 `py:` 音频。

    python3 tools/audio/fill_missing_syllables.py [--audition-only]

为什么不能直接拿带这个读音的字去合成：Tingting 单念多音字会按它自己的常用音读
（实测：着→不是 zháo、色→sè 不是 shǎi、横→héng 不是 hèng、喷→pēn 不是 pèn），
所以分两条路：

1) SINGLE_FILL：单字 TTS 实测声调与目标一致、且读音可靠的音节（如 切→qiē、了→le、
   揣→chuǎi）。做 F0 声调核验后采用。
2) WORD_CUT_FILL：单字念不对、但在常用词里必然读目标音的（如 着急→zháo、横祸→hèng、
   迫击炮→pǎi、哪吒→né、钥匙→shi）。整词 TTS → 按能量谷切出目标音节 → 声调核验。
   切出来的片段做 8ms 淡入淡出，再走 trim_normalize + AAC 32k 单声道（与其它音频一致）。

写入：`py:{拼音}` → `c/{sha1("pinyin:"+拼音)[:12]}.m4a`（与按拼音聚合命名一致）；
不覆盖 `c:{字}:any`（字符默认音不变）。元数据写 `tools/out/audio/py-missing-fill.json`，
`build_by_pinyin.py` 会读取它，重跑全量时保留这些补音条目。

另生成试听目录 `tools/out/audio/o01-audition/`（index.html + m4a）：已写入的 11 条 + 待确认候选，
供人耳确认（声调核验只能判声调，不能辨声母韵母）。
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import wave

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rebuild_syllables as R  # noqa: E402
from build_audio import trim_normalize  # noqa: E402

ROOT = R.ROOT
DATA = R.DATA
OUT_AUDIO = R.OUT_AUDIO
ASSET_AUDIO = R.ASSET_AUDIO
ASSET_DATA = R.ASSET_DATA
FILL_PATH = os.path.join(OUT_AUDIO, "py-missing-fill.json")
AUDITION_DIR = os.path.join(OUT_AUDIO, "o01-audition")

# 单字：TTS 单念这个字就读目标音（F0 声调核验通过）
SINGLE_FILL = {
    "chuǎi": ("揣", "揣测的揣"),
    "le": ("了", "了 作语气词轻声（295ms，短音）"),
    "liāo": ("撩", "撩开的撩"),
    "liě": ("咧", "咧嘴的咧"),
    "qiē": ("切", "切开的切，一声（注意字库主音是 qiè）"),
    "à": ("啊", "啊 感叹四声"),
}

# 整词切音节：(词, 音节序号从 0 起)
WORD_CUT_FILL = {
    "zháo": ("着急", 0, "着急 zháo jí"),
    "hèng": ("横祸", 0, "横祸 hèng huò"),
    "pǎi": ("迫击炮", 0, "迫击炮 pǎi jī pào"),
    "né": ("哪吒", 0, "哪吒 né zhā"),
    "shi": ("钥匙", 1, "钥匙 yào shi（第二个音节轻声）"),
}

# 待确认候选：只生成试听，不写入索引（请人耳试听后再决定）
PREVIEW = [
    ("zháo", "着火", 0, "着火 zháo huǒ（zháo 的另一条来源，和 着急 对比）"),
    ("shǎi", "色子", 0, "色子 shǎi zi"),
    ("lēi", "勒紧", 0, "勒紧 lēi jǐn"),
    ("niù", "拗不过", 0, "拗不过 niù bu guò"),
    ("děi", "得亏", 0, "得亏 děi kuī"),
    ("pèn", "喷香", 0, "喷香 pèn xiāng"),
    ("rāng", "嚷嚷", 0, "嚷嚷 rāng rang"),
    ("hèng", "蛮横", 1, "蛮横 mán hèng（第二个音节）"),
    ("shéi", "谁", None, "单字 谁：TTS 可能是 shuí 或 shéi"),
    ("shóu", "熟", None, "单字 熟：TTS 大概率读 shú"),
    ("tùn", "褪", None, "单字 褪：TTS 大概率读 tuì"),
    ("zhèi", "这", None, "单字 这：TTS 读 zhè"),
    ("ń", "唔", None, "单字 唔：TTS 165ms 轻声，是否为 ńg 需人耳确认"),
    ("ńg", "嗯", None, "单字 嗯：TTS 读 ǹg/ng"),
]


def load_wav(p):
    w = wave.open(p, "rb")
    x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(float) / 32768
    sr = w.getframerate()
    w.close()
    return x, sr


def save_wav(x, sr, p):
    w = wave.open(p, "wb")
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(sr)
    w.writeframes(np.clip(x * 32767, -32768, 32767).astype(np.int16).tobytes())
    w.close()


def tone_match(p, f, word_cut=False):
    """声调核验：轻声看时长；二声/一声在整词切出的短音节里放宽（看 F0 走势）。"""
    if f is None:
        return False, "no_f0"
    pred = R.classify(f)
    want = R.tone_of(p)
    a, m, b, mn, mx, dur = f[:6]
    if want == "5":
        return (pred == "5" or dur < 330), pred
    if pred == want:
        return True, pred
    if word_cut and want == "2":
        # 先降后升：末段高于最低点、回升到接近起段
        if (b - m) >= 8 and b >= a - 8 and mn <= a - 5:
            return True, pred + "(dip-rise)"
    if word_cut and want == "1":
        if (mx - mn) <= 40 and abs(b - a) <= 25 and mn >= 210:
            return True, pred + "(flat-high)"
    return False, pred


def synth_single(ch, tmpdir):
    wav, ms = R.say_wav(ch, tmpdir)
    if not wav:
        return None, 0
    return wav, ms


def synth_word_cut(text, idx, tmpdir):
    """整词 TTS 后按能量谷切出第 idx 个音节，返回 (wav 路径, ms)。失败返回 (None, 0)。"""
    raw = os.path.join(tmpdir, "raw.wav")
    subprocess.run(
        ["say", "-v", R.VOICE, "-r", str(R.RATE), "-o", raw,
         "--data-format", f"LEI16@{R.SAMPLE_RATE}", "--", text],
        check=True, capture_output=True, timeout=30,
    )
    x, sr = load_wav(raw)
    win = int(sr * 0.02)
    hop = int(sr * 0.005)
    env = np.array([np.sqrt(np.mean(x[i:i + win] ** 2)) for i in range(0, len(x) - win, hop)])
    if len(env) < 10 or env.max() <= 0:
        return None, 0
    voiced = np.where(env > 0.03 * env.max())[0]
    s, t = voiced[0], voiced[-1]
    span = env[s:t + 1]
    L = len(span)
    n = len([c for c in text])  # 汉字数=音节数（词都选的是全汉字）
    if n < 2:
        return None, 0
    # 找相邻音节边界（能量谷）：边界数 n-1
    bounds = []
    for k in range(1, n):
        est = int(L * k / n)
        half = max(6, int(L * 0.18))
        lo = max(2, est - half)
        hi = min(L - 2, est + half)
        if hi <= lo:
            return None, 0
        j = int(np.argmin(span[lo:hi])) + lo
        # 谷太浅说明两个音节几乎连在一起，切割不可靠
        left_peak = float(span[:j].max()) if j > 0 else 0
        right_peak = float(span[j:].max()) if j < L else 0
        if span[j] > 0.55 * min(left_peak, right_peak):
            return None, 0
        bounds.append(j)
    start_f = 0 if idx == 0 else bounds[idx - 1]
    end_f = L - 1 if idx == n - 1 else bounds[idx]
    cs = s * hop + start_f * hop
    ce = s * hop + end_f * hop + win
    seg = x[cs:ce].copy()
    f8 = int(sr * 0.008)
    if len(seg) > 2 * f8:
        seg[:f8] *= np.linspace(0, 1, f8)
        seg[-f8:] *= np.linspace(1, 0, f8)
    seg_wav = os.path.join(tmpdir, "seg.wav")
    save_wav(seg, sr, seg_wav)
    norm_wav = os.path.join(tmpdir, "norm.wav")
    ms = trim_normalize(seg_wav, norm_wav)
    if ms < 120:
        return None, 0
    return norm_wav, ms


def write_audio(p, wav_path, tmpdir):
    digest = hashlib.sha1(("pinyin:" + p).encode()).hexdigest()[:12]
    final = os.path.join(OUT_AUDIO, "c", digest + ".m4a")
    size = R.encode(wav_path, final)
    shutil.copyfile(final, os.path.join(ASSET_AUDIO, "c", digest + ".m4a"))
    return {"f": f"c/{digest}.m4a", "ms": 0, "b": size}, final


def main():
    audition_only = "--audition-only" in sys.argv
    lex = json.load(open(os.path.join(DATA, "lexicon.json"), encoding="utf-8"))["chars"]
    idx_path = os.path.join(DATA, "audio-index.json")
    index = json.load(open(idx_path, encoding="utf-8"))
    items = index["items"]
    fills = json.load(open(FILL_PATH, encoding="utf-8")) if os.path.exists(FILL_PATH) else {}

    os.makedirs(AUDITION_DIR, exist_ok=True)
    shutil.rmtree(AUDITION_DIR)
    os.makedirs(AUDITION_DIR)
    auditions = []

    def add_audition(syll, label, ok, out_m4a, f, pred, note=""):
        fname = f"{syll}-{os.path.basename(out_m4a)}"
        shutil.copyfile(out_m4a, os.path.join(AUDITION_DIR, fname))
        auditions.append(dict(syll=syll, label=label, ok=ok, audio=fname,
                              pred=pred, dur=round(float(f[5])) if f is not None else 0,
                              note=note))

    # ---- 1. 单字补音 ----
    for p, (ch, note) in SINGLE_FILL.items():
        if (p in items and "py:" + p in items) and not audition_only:
            # 已写过：不重复生成，但仍把文件拷进试听目录
            src = os.path.join(OUT_AUDIO, items["py:" + p]["f"])
            if os.path.exists(src):
                auditions.append(dict(syll=p, label=f"单字「{ch}」", ok=True, audio=f"{p}-{ch}.m4a",
                                      pred="cached", dur=items["py:" + p]["ms"], note=note, cached=True))
                shutil.copyfile(src, os.path.join(AUDITION_DIR, f"{p}-{ch}.m4a"))
            continue
        tmp = tempfile.mkdtemp(prefix="fill-")
        try:
            wav, ms = synth_single(ch, tmp)
            f = R.features(wav) if wav else None
            ok, pred = tone_match(p, f)
            if not ok:
                print(f"[skip] {p} ← {ch}: 声调核验未过 pred={pred} dur={round(f[5]) if f is not None else 0}ms")
                continue
            if audition_only:
                out = os.path.join(tmp, ch + ".m4a")
                R.encode(wav, out)
                add_audition(p, f"单字「{ch}」", True, out, f, pred, note)
                continue
            item, final = write_audio(p, wav, tmp)
            item["ms"] = ms
            items["py:" + p] = item
            fills[p] = dict(rep=ch, mode="single", ms=ms, tone=pred, note=note, file=item["f"])
            add_audition(p, f"单字「{ch}」", True, final, f, pred, note)
            print(f"[fill] py:{p} ← 单字「{ch}」 dur={ms}ms tone={pred}")
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    # ---- 2. 整词切音节补音 ----
    for p, (word, pos, note) in WORD_CUT_FILL.items():
        if ("py:" + p) in items and not audition_only:
            src = os.path.join(OUT_AUDIO, items["py:" + p]["f"])
            if os.path.exists(src):
                auditions.append(dict(syll=p, label=f"「{word}」第 {pos + 1} 音节", ok=True,
                                      audio=f"{p}-{word}.m4a", pred="cached", dur=items["py:" + p]["ms"],
                                      note=note, cached=True))
                shutil.copyfile(src, os.path.join(AUDITION_DIR, f"{p}-{word}.m4a"))
            continue
        tmp = tempfile.mkdtemp(prefix="cut-")
        try:
            wav, ms = synth_word_cut(word, pos, tmp)
            f = R.features(wav) if wav else None
            ok, pred = tone_match(p, f, word_cut=True)
            if not wav or not ok:
                print(f"[skip] {p} ← {word}[{pos}]: 切割/声调核验未过 pred={pred} "
                      f"dur={round(f[5]) if f is not None else 0}ms")
                continue
            if audition_only:
                out = os.path.join(tmp, word + ".m4a")
                R.encode(wav, out)
                add_audition(p, f"「{word}」第 {pos + 1} 音节", True, out, f, pred, note)
                continue
            item, final = write_audio(p, wav, tmp)
            item["ms"] = ms
            items["py:" + p] = item
            fills[p] = dict(rep=f"{word}#{pos}", mode="word-cut", word=word, pos=pos,
                            ms=ms, tone=pred, note=note, file=item["f"])
            add_audition(p, f"「{word}」第 {pos + 1} 音节", True, final, f, pred, note)
            print(f"[fill] py:{p} ← {word}[{pos}] dur={ms}ms tone={pred}")
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    # ---- 3. 待确认候选（只生成试听，不入索引）----
    for p, word, pos, note in PREVIEW:
        if p in WORD_CUT_FILL or p in SINGLE_FILL:
            continue
        tmp = tempfile.mkdtemp(prefix="prev-")
        try:
            if pos is None:
                wav, ms = synth_single(word, tmp)
                f = R.features(wav) if wav else None
                pred = R.classify(f) if f is not None else "?"
                ok = False
            else:
                wav, ms = synth_word_cut(word, pos, tmp)
                f = R.features(wav) if wav else None
                ok, pred = tone_match(p, f, word_cut=True) if wav else (False, "?")
            if not wav:
                continue
            out = os.path.join(tmp, "preview.m4a")
            R.encode(wav, out)
            fname = f"{p}-{word}.m4a"
            shutil.copyfile(out, os.path.join(AUDITION_DIR, fname))
            auditions.append(dict(syll=p, label=note, ok=bool(ok), audio=fname,
                                  pred=pred, dur=ms, note="候选（未写入索引）"))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    if not audition_only:
        # 重算 C13 剩余：多音表里仍是次要读音且没有 py 音频的音节
        still = {}
        for c, v in lex.items():
            p0 = (v.get("p") or "").strip()
            for r in (v.get("poly") or []):
                pp = r["p"]
                if pp != p0 and ("py:" + pp) not in items:
                    still.setdefault(pp, []).append(c)
        index["version"] = "0.5.0-signed-tts"
        index["status"] = "tts-signed" if index.get("status") == "tts-signed" else index.get("status", "tts-signed")
        signoff = index.get("signoff") or {}
        index["note"] = (
            "Tingting TTS 合成音（经审定人签核；非真人录音）；单字按拼音聚合共用文件（py:{拼音}），"
            "差异集/多音词条用整词或同音字串合成；O-01 补充：py 次要读音 11 条（单字 6 + 整词切音节 5）。"
        )
        if signoff:
            index["signoff"] = signoff
        json.dump(index, open(idx_path, "w", encoding="utf-8"), ensure_ascii=False)
        shutil.copyfile(idx_path, os.path.join(ASSET_DATA, "audio-index.json"))
        fills["_meta"] = {
            "note": "O-01 补充：次要读音单音节音频（审定人 2026-12-24 要求）。声调核验通过才写入；"
                    "条目由 build_by_pinyin.py 在重建时原样保留。",
            "remainingMissing": len(still),
            "remainingSyllables": sorted(still.keys()),
        }
        json.dump(fills, open(FILL_PATH, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(f"O-01 剩余缺音音节：{len(still)} 个（原 52）")
        print("剩余：", " ".join(sorted(still.keys())))

    write_audition(auditions, audition_only)
    print(f"试听页：{os.path.join(AUDITION_DIR, 'index.html')}（{len(auditions)} 条）")


def write_audition(auditions, audition_only):
    filled = [a for a in auditions if a.get("ok") and not a.get("cached")]
    cached = [a for a in auditions if a.get("cached")]
    preview = [a for a in auditions if not a.get("ok")]

    def card(a):
        dur = f"{a['dur']}ms" if a.get("dur") else ""
        return (
            f'<div class="card"><div class="head"><b>{a["syll"]}</b>'
            f'<span class="lbl">{a["label"]}</span></div>'
            f'<div class="meta">{a.get("note", "")} · 预测声调 {a.get("pred", "")} {dur}</div>'
            f'<audio controls preload="none" src="{a["audio"]}"></audio></div>'
        )

    html = [
        "<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'>",
        "<meta name='viewport' content='width=device-width,initial-scale=1'>",
        "<title>O-01 补音试听</title><style>",
        "body{font-family:-apple-system,'PingFang SC',sans-serif;background:#f6f3ec;color:#2c2a26;margin:0;padding:20px}",
        "h1{font-size:20px;margin:0 0 6px} h2{font-size:15px;margin:22px 0 8px}",
        "p.note{font-size:12px;color:#6b6457;line-height:1.6;margin:0 0 14px}",
        ".grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px}",
        ".card{background:#fffdf8;border:1px solid #e3dccd;border-radius:8px;padding:10px 12px}",
        ".head{display:flex;align-items:baseline;gap:8px} .head b{font-size:17px;color:#2f5d50}",
        ".lbl{font-size:12px;color:#3c3831} .meta{font-size:11px;color:#8a8272;margin:4px 0 6px;line-height:1.5}",
        "audio{width:100%;height:32px}",
        "</style></head><body>",
        "<h1>O-01 补音试听</h1>",
        "<p class='note'>第一部分是已写入 <code>audio-index.json</code> 的 11 条（直接点“多音：”候选会播它们）；"
        "第二部分是已缓存的上次结果；第三部分是候选（<b>未写入索引</b>），听完告诉我哪些可以留下。"
        "声调核验只能判声调，不能辨声母韵母，请以人耳为准。</p>",
        f"<h2>已写入索引（{len(filled)} 条）</h2>",
        "<div class='grid'>" + "".join(card(a) for a in filled) + "</div>",
    ]
    if cached:
        html.append(f"<h2>已写入索引（缓存）</h2><div class='grid'>" + "".join(card(a) for a in cached) + "</div>")
    html.append(f"<h2>候选（未写入，{len(preview)} 条）</h2>")
    html.append("<div class='grid'>" + "".join(card(a) for a in preview) + "</div>")
    html.append("</body></html>")
    open(os.path.join(AUDITION_DIR, "index.html"), "w", encoding="utf-8").write("\n".join(html))


if __name__ == "__main__":
    main()
