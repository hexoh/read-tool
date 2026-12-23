#!/usr/bin/env node
/**
 * P1 数据扩充：标准多音字表回填 + 每拼音音频索引
 *
 *   node tools/expand-polyphones.js [--dry]
 *
 * 做什么：
 *  1. 对 GB2312 一、二级字（6763 字，字库内 6763 字）用 pinyin-pro 取全部读音，
 *     清理「同音节轻声变体」后写入 lexicon.poly（含注音），已有读音来源的 polyNote 保留。
 *  2. 给 audio-index.json 增加 `py:{拼音}` 键，指向现有「按拼音聚合」的单字音频，
 *     让多音候选点击可直接命中已有 m4a，不新增任何音频文件。
 *  3. readings.json 的 words 补 `kind` 字段（diff=旧读/今读差异；poly=语境多音词条）。
 *  4. 同步 tools/out/data 与 Android assets/data。
 *
 * 注意：lexicon 的 15,444 字库不由 build-data.js 产出；本脚本在其上增量回填。
 *       重复执行是幂等的（已有 poly 与 note 保留）。
 */
const fs = require("fs");
const crypto = require("crypto");
const path = require("path");
const { pinyin } = require("pinyin-pro");

const ROOT = path.resolve(__dirname, "..");
const OUT_DATA = path.join(ROOT, "tools", "out", "data");
const ASSET_DATA = path.join(ROOT, "android", "app", "src", "main", "assets", "data");
const DRY = process.argv.includes("--dry");

// ---------- 拼音 → 注音（与 build-data.js 同口径，避免依赖旧脚本） ----------
const INITIALS = [
  ["zh", "ㄓ"], ["ch", "ㄔ"], ["sh", "ㄕ"], ["b", "ㄅ"], ["p", "ㄆ"], ["m", "ㄇ"], ["f", "ㄈ"],
  ["d", "ㄉ"], ["t", "ㄊ"], ["n", "ㄋ"], ["l", "ㄌ"], ["g", "ㄍ"], ["k", "ㄎ"], ["h", "ㄏ"],
  ["j", "ㄐ"], ["q", "ㄑ"], ["x", "ㄒ"], ["r", "ㄖ"], ["z", "ㄗ"], ["c", "ㄘ"], ["s", "ㄙ"],
];
const FINALS = {
  a: "ㄚ", o: "ㄛ", e: "ㄜ", "ê": "ㄝ", ai: "ㄞ", ei: "ㄟ", ao: "ㄠ", ou: "ㄡ",
  an: "ㄢ", en: "ㄣ", ang: "ㄤ", eng: "ㄥ", er: "ㄦ", i: "ㄧ", ia: "ㄧㄚ", ie: "ㄧㄝ",
  iao: "ㄧㄠ", iu: "ㄧㄡ", iou: "ㄧㄡ", ian: "ㄧㄢ", in: "ㄧㄣ", iang: "ㄧㄤ", ing: "ㄧㄥ",
  iong: "ㄩㄥ", u: "ㄨ", ua: "ㄨㄚ", uo: "ㄨㄛ", uai: "ㄨㄞ", ui: "ㄨㄟ", uei: "ㄨㄟ",
  uan: "ㄨㄢ", un: "ㄨㄣ", uen: "ㄨㄣ", uang: "ㄨㄤ", ong: "ㄨㄥ", ü: "ㄩ", "üe": "ㄩㄝ",
  "üan": "ㄩㄢ", "ün": "ㄩㄣ", v: "ㄩ", ve: "ㄩㄝ", van: "ㄩㄢ", vn: "ㄩㄣ", io: "ㄧㄛ",
};
const TONE_MARK = {
  ā: ["a", 1], á: ["a", 2], ǎ: ["a", 3], à: ["a", 4],
  ō: ["o", 1], ó: ["o", 2], ǒ: ["o", 3], ò: ["o", 4],
  ē: ["e", 1], é: ["e", 2], ě: ["e", 3], è: ["e", 4],
  ī: ["i", 1], í: ["i", 2], ǐ: ["i", 3], ì: ["i", 4],
  ū: ["u", 1], ú: ["u", 2], ǔ: ["u", 3], ù: ["u", 4],
  ǖ: ["ü", 1], ǘ: ["ü", 2], ǚ: ["ü", 3], ǜ: ["ü", 4],
};
const TONE_SIGN = { 1: "", 2: "ˊ", 3: "ˇ", 4: "ˋ", 5: "˙" };

function pinyinToZhuyin(syllable) {
  let tone = 5, plain = "";
  for (const ch of syllable) {
    if (TONE_MARK[ch]) { plain += TONE_MARK[ch][0]; tone = TONE_MARK[ch][1]; }
    else if (ch >= "0" && ch <= "9") tone = +ch;
    else plain += ch;
  }
  plain = plain.replace(/ü/g, "v");
  const Y = { yi: "i", ya: "ia", yao: "iao", ye: "ie", you: "iou", yan: "ian", yin: "in",
    yang: "iang", ying: "ing", yong: "iong", yu: "v", yue: "ve", yuan: "van", yun: "vn", yo: "io" };
  const W = { wu: "u", wa: "ua", wo: "uo", wai: "uai", wei: "uei", wan: "uan", wen: "uen",
    wang: "uang", weng: "ong" };
  if (Y[plain]) plain = Y[plain];
  else if (W[plain]) plain = W[plain];
  else if (/^yu/.test(plain)) plain = "v" + plain.slice(2);

  let initial = "";
  for (const [k, v] of INITIALS) {
    if (plain.startsWith(k)) {
      initial = v;
      plain = plain.slice(k.length);
      if (plain === "i" && /^(ㄓ|ㄔ|ㄕ|ㄖ|ㄗ|ㄘ|ㄙ)$/.test(v)) plain = "";
      break;
    }
  }
  if (plain === "" && /^(ㄓ|ㄔ|ㄕ|ㄖ|ㄗ|ㄘ|ㄙ)$/.test(initial)) {
    return tone === 5 ? "˙" + initial : initial + TONE_SIGN[tone];
  }
  let final = FINALS[plain];
  if (final === undefined) return null;
  if ((initial === "ㄐ" || initial === "ㄑ" || initial === "ㄒ") && plain.startsWith("v")) {
    final = FINALS[plain.replace(/^v/, "ü")] || final;
  }
  const body = initial + (final || "");
  return tone === 5 ? "˙" + body : body + TONE_SIGN[tone];
}

// ---------- 多音字读音清理 ----------
const HAS_TONE = /[āáǎàōóǒòēéěèīíǐìūúǔùǖǘǚǜ]/;
// 这些字的轻声是高频词素（的/了/得/着/吧/吗…），即使与带调音同音节也保留
const NEUTRAL_KEEP = new Set(
  "的了地得着吧吗呢啊呀哪啦嘛哦咯喽呗么哟喂".split("")
);

function toneless(p) {
  return p.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ü/g, "v");
}

function cleanedReadings(c, primary) {
  let arr = [];
  try {
    arr = pinyin(c, { toneType: "symbol", type: "array", multiple: true }) || [];
  } catch (_) { /* ignore */ }
  arr = [...new Set(arr.map((s) => String(s).trim()).filter(Boolean))];
  const tonedBases = new Set(arr.filter((p) => HAS_TONE.test(p)).map(toneless));
  arr = arr.filter(
    (p) => HAS_TONE.test(p) || p === primary || NEUTRAL_KEEP.has(c) || !tonedBases.has(toneless(p))
  );
  if (primary && !arr.includes(primary)) arr.unshift(primary);
  return arr;
}

// GB2312 一、二级汉字
function gbChars() {
  const out = new Set();
  const dec = new TextDecoder("gb2312");
  for (let hi = 0xB0; hi <= 0xF7; hi++) {
    for (let lo = 0xA1; lo <= 0xFE; lo++) {
      try {
        const c = dec.decode(Uint8Array.from([hi, lo]));
        if (c.length === 1 && /[\u4e00-\u9fff]/.test(c)) out.add(c);
      } catch (_) { /* 未定义码位 */ }
    }
  }
  return out;
}

function main() {
  const lexPath = path.join(OUT_DATA, "lexicon.json");
  const lexRoot = JSON.parse(fs.readFileSync(lexPath, "utf8"));
  const lex = lexRoot.chars;
  const readingsPath = path.join(OUT_DATA, "readings.json");
  const readings = JSON.parse(fs.readFileSync(readingsPath, "utf8"));
  const audioPath = path.join(OUT_DATA, "audio-index.json");
  const audio = JSON.parse(fs.readFileSync(audioPath, "utf8"));

  const srcPoly = readings.polyphones || {};
  const gb = gbChars();

  // ---- 1. 多音字表回填 ----
  let polyChars = 0, polyReadings = 0, addedChars = 0;
  for (const [c, info] of Object.entries(lex)) {
    const existing = [
      ...((info.poly || []).map((r) => r.p)),
      ...((srcPoly[c]?.readings || []).map((r) => r.p)),
    ].filter(Boolean);
    let readingsList;
    if (gb.has(c)) {
      const gen = cleanedReadings(c, info.p || "");
      readingsList = [...new Set([...existing, ...gen])];
    } else {
      // GB2312 之外只保留已有来源（佛道专用多音字），不用通用词典乱扩
      readingsList = [...new Set(existing)];
    }
    const hadPoly = Array.isArray(info.poly) && info.poly.length > 1;
    if (readingsList.length > 1) {
      info.poly = readingsList.map((p) => ({ p, z: pinyinToZhuyin(p) }));
      const note = srcPoly[c]?.note || info.polyNote || null;
      if (note) info.polyNote = note;
      polyChars++;
      polyReadings += readingsList.length;
      if (!hadPoly) addedChars++;
    } else if (gb.has(c) && (!info.poly || info.poly.length <= 1)) {
      // 单音字保持原样（null 或原有单条）
    }
  }

  // ---- 2. 每拼音音频索引 ----
  const items = audio.items || {};
  const firstByPinyin = new Map();
  for (const [k, v] of Object.entries(items)) {
    if (!k.startsWith("c:") || !k.endsWith(":any")) continue;
    const ch = k.slice(2, -4);
    const p = lex[ch]?.p;
    if (p && !firstByPinyin.has(p)) firstByPinyin.set(p, v);
  }
  const primaryPinyin = new Set(Object.values(lex).map((v) => v.p).filter(Boolean));
  let pyAdded = 0;
  for (const p of [...primaryPinyin].sort()) {
    const v = firstByPinyin.get(p);
    if (!v) continue;
    const key = "py:" + p;
    if (!items[key]) {
      items[key] = v;
      pyAdded++;
    }
  }
  audio.items = items;

  // ---- 3. readings.words 标 kind ----
  let diffWords = 0, contextWords = 0;
  for (const w of readings.words || []) {
    if (!w.kind) w.kind = w.diff ? "diff" : "poly";
    if (w.kind === "diff") diffWords++; else contextWords++;
  }

  console.log(`多音字：${polyChars} 字 / ${polyReadings} 个读音（本次新增 ${addedChars} 字）`);
  console.log(`音频索引 py:*：新增 ${pyAdded} 条，总条目 ${Object.keys(items).length}；覆盖拼音 ${primaryPinyin.size} 个`);
  console.log(`词条 kind：diff ${diffWords} / poly ${contextWords}`);

  if (DRY) { console.log("[dry] 未写文件"); return; }

  const sync = (name, obj) => {
    const text = JSON.stringify(obj);
    for (const dir of [OUT_DATA, ASSET_DATA]) {
      fs.writeFileSync(path.join(dir, name), text);
    }
    console.log(`写入 ${name} ${(text.length / 1024).toFixed(1)}KB ×2`);
  };
  sync("lexicon.json", lexRoot);
  sync("readings.json", readings);
  sync("audio-index.json", audio);
}

main();
