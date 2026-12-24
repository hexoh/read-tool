#!/usr/bin/env node
/**
 * 从 pinyin-pro（MIT）的词库提取字频代理分数，供音频代表字挑选使用：
 * 多音字的代表字如果读音有歧义，优先选高频、常用、无歧义的字，避免 TTS 按另一读音朗读。
 *   node tools/build-char-freq.js
 * 产物：tools/data/char-freq.json（字 → 出现于词库词条的次数）
 */
const fs = require("fs");
const path = require("path");
const base = path.join(__dirname, "node_modules", "pinyin-pro", "dist", "esm", "data");
const freq = new Map();
(async () => {
  for (const f of ["dict2", "dict3", "dict4", "dict5"]) {
    const mod = await import("file://" + path.join(base, f + ".mjs"));
    const d = mod.default || mod;
    for (const k of Object.keys(d)) {
      for (const c of k) if (/[\u4e00-\u9fff]/.test(c)) freq.set(c, (freq.get(c) || 0) + 1);
    }
  }
  const out = Object.fromEntries([...freq].sort((a, b) => b[1] - a[1]));
  fs.writeFileSync(path.join(__dirname, "data", "char-freq.json"), JSON.stringify(out));
  console.log("char freq entries", Object.keys(out).length);
})();
