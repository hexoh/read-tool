#!/usr/bin/env python3
"""把被换成生僻/异体代表字的音节还原回常用代表字（仅当常用字 TTS 声调本就正确）。

rebuild_syllables.py 为了避开多音字歧义，对「没有常用单音字」的音节会退到生僻字/繁体字
（例：dà 大→汏、chē 车→莗、lè 乐→仂、shuō 说→說）。这些常用字其实 TTS 读音正确，
换成生僻字反而可能出现怪音。本脚本对这些音节重新合成原代表字并做声调核验：
声调与目标一致就还原（覆盖音频、更新索引与 py-rep-selection.json），否则保留新代表字。
"""
import hashlib
import json
import os
import shutil
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rebuild_syllables as R


def main():
    lex = json.load(open(os.path.join(R.DATA, "lexicon.json"), encoding="utf-8"))["chars"]
    index = json.load(open(os.path.join(R.DATA, "audio-index.json"), encoding="utf-8"))
    sel = json.load(open(R.SEL_PATH, encoding="utf-8"))
    freq = json.load(open(R.FREQ_PATH, encoding="utf-8"))
    _, lvl1 = R.gb_order()

    groups = {}
    for ch, v in lex.items():
        p = (v.get("p") or "").strip()
        if p:
            groups.setdefault(p, []).append(ch)

    def rare(c):
        return c not in lvl1 and (freq.get(c, 0) or 0) < 3

    todo = []
    for p, v in sel.items():
        if v["rep"] == v["old"]:
            continue
        if v["old"] in groups.get(p, []) and v["old"] in lvl1 and rare(v["rep"]):
            todo.append(p)
    print(f"待还原 {len(todo)} 个音节", flush=True)

    reverted, kept = [], []
    for i, p in enumerate(todo, 1):
        v = sel[p]
        t = R.tone_of(p)
        d = tempfile.mkdtemp(prefix="rev-")
        try:
            wav, ms = R.say_wav(v["old"], d)
            pred = "5" if t == "5" else (R.classify(R.features(wav)) if wav else "?")
            ok = bool(wav) and (pred == t or t == "5")
            if ok:
                digest = hashlib.sha1(("pinyin:" + p).encode()).hexdigest()[:12]
                final = os.path.join(R.OUT_AUDIO, "c", digest + ".m4a")
                size = R.encode(wav, final)
                shutil.copyfile(final, os.path.join(R.ASSET_AUDIO, "c", digest + ".m4a"))
                item = {"f": f"c/{digest}.m4a", "ms": ms, "b": size}
                index["items"]["py:" + p] = item
                for ch in groups[p]:
                    index["items"]["c:%s:any" % ch] = item
                v["rep"] = v["old"]
                v["note"] = "reverted_to_common_rep"
                v["pred"] = pred
                v["ms"] = ms
                reverted.append(f"{p}:{v['old']}({pred})")
            else:
                kept.append(f"{p}:{v['old']}→{v['rep']}(old={pred},want={t})")
        finally:
            shutil.rmtree(d, ignore_errors=True)
        if i % 20 == 0 or i == len(todo):
            print(f"  {i}/{len(todo)}", flush=True)

    json.dump(index, open(os.path.join(R.DATA, "audio-index.json"), "w", encoding="utf-8"), ensure_ascii=False)
    shutil.copyfile(os.path.join(R.DATA, "audio-index.json"), os.path.join(R.ASSET_DATA, "audio-index.json"))
    json.dump(sel, open(R.SEL_PATH, "w", encoding="utf-8"), ensure_ascii=False)
    print(f"还原 {len(reverted)} 个，保留新代表字 {len(kept)} 个")
    print("还原样例:", " ".join(reverted[:60]))
    print("保留样例:", " ".join(kept[:60]))


if __name__ == "__main__":
    main()
