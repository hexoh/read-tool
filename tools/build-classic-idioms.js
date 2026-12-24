#!/usr/bin/env node
/**
 * 古文成语词条补足：从 pinyin-pro dict4（四字成语/典故，MIT）筛选「含多音字且词内读音≠默认主音」的词，
 * 校验每个音节都是 lexicon 已知读音，补足「古文名篇 + 古文成语」总数到 TARGET（默认 500）。
 *
 *   node tools/build-classic-idioms.js [--dry]
 *
 * 产物：tools/data/classic-idioms.json -> words: [词, 拼音, 来源]
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "tools", "data", "classic-idioms.json");
const DRY = process.argv.includes("--dry");
const TARGET = 500;

function loadDict(file) {
  const src = fs.readFileSync(path.join(ROOT, "tools", "node_modules", "pinyin-pro", "dist", "esm", "data", file), "utf8");
  const m = src.match(/const\s+\w+\s*=\s*(\{[\s\S]*?\});\s*\n\s*(?:const|export|Pattern)/);
  if (!m) throw new Error("无法解析 " + file);
  return new Function("return (" + m[1] + ")")();
}

function main() {
  const lex = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "out", "data", "lexicon.json"), "utf8")).chars;
  const readings = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "out", "data", "readings.json"), "utf8"));
  const words = readings.words || [];
  const have = new Set(words.map((w) => w.w));
  const classicCount = words.filter((w) => String(w.src || "").startsWith("古文名篇词条（")).length;
  const need = Math.max(0, TARGET - classicCount);
  console.log(`已收录古文名篇 ${classicCount} 条，需补成语 ${need} 条至 ${TARGET}`);

  const dict = loadDict("dict4.mjs");
  const cands = [];
  const covered = new Set();
  for (const w of words) {
    if (String(w.src || "").startsWith("古文")) {
      for (const c of w.w) if (lex[c] && lex[c].poly && lex[c].poly.length > 1) covered.add(c);
    }
  }
  for (const [w, py] of Object.entries(dict)) {
    if (!/^[\u4e00-\u9fff]{4}$/.test(w) || have.has(w)) continue;
    // 排除 AABB 叠词（结结巴巴/的的确确）与专名/术语类四字词，只保留成语、典故类词条
    if (w[0] === w[1] && w[2] === w[3]) continue;
    if ([
      "青藏高原", "汉藏语系", "布鲁塞尔", "内分泌腺", "川藏公路", "阿尔卑斯",
      "成吉思汗", "克什米尔", "桑给巴尔", "大马哈鱼", "伽马射线", "孟什维克",
    ].includes(w)) continue;
    const cs = [...w];
    const syl = String(py).trim().split(/\s+/);
    if (syl.length !== 4) continue;
    let ok = true, dis = false;
    const disPcs = [];
    for (let i = 0; i < 4; i++) {
      const info = lex[cs[i]];
      if (!info) { ok = false; break; }
      const known = [info.p, ...((info.poly || []).map((r) => r.p))].filter(Boolean);
      if (!known.includes(syl[i])) { ok = false; break; }
      if (info.poly && info.poly.length > 1 && syl[i] !== info.p) { dis = true; disPcs.push(cs[i]); }
    }
    if (ok && dis) cands.push({ w, py: syl.join(" "), disPcs });
  }

  // 覆盖优先：优先选能带来尚未在古文词条中出现过的多音字的成语，再按原顺序补足
  const selected = [];
  const picked = new Set();
  const add = (x) => {
    if (picked.has(x.w)) return false;
    selected.push(x);
    picked.add(x.w);
    x.disPcs.forEach((c) => covered.add(c));
    return true;
  };
  const fresh = cands.filter((x) => x.disPcs.some((c) => !covered.has(c)));
  const rest = cands.filter((x) => !x.disPcs.some((c) => !covered.has(c)));
  // 每一轮挑一个能带来最多新字的候选
  while (selected.length < need && fresh.length) {
    let best = 0, bestN = 0;
    for (let i = 0; i < fresh.length; i++) {
      const n = fresh[i].disPcs.filter((c) => !covered.has(c)).length;
      if (n > bestN) { bestN = n; best = i; }
    }
    if (bestN === 0) break;
    add(fresh.splice(best, 1)[0]);
  }
  for (const x of fresh.concat(rest)) {
    if (selected.length >= need) break;
    add(x);
  }

  console.log(`候选 ${cands.length} 条，选中 ${selected.length} 条，覆盖多音字 ${covered.size} 个`);
  console.log("样例：" + selected.slice(0, 15).map((x) => `${x.w}:${x.py}`).join("  "));
  if (DRY) return;
  fs.writeFileSync(OUT, JSON.stringify({
    version: "0.1.0-draft",
    note: "四字词条（成语/固定短语，用于把古文词条补足到 500）：pinyin-pro@3.29.5 dict4（MIT）按「含多音字且词内读音≠默认主音」筛出，未审定，仅作语境判定草稿。",
    source: "pinyin-pro@3.29.5 dict4 (MIT)",
    words: selected.map((x) => [x.w, x.py, "pinyin-pro:dict4"]),
  }));
  console.log(`写入 ${path.relative(ROOT, OUT)} ${(fs.statSync(OUT).size / 1024).toFixed(1)}KB`);
}

main();
