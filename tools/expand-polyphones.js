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
  // j/q/x 后的 u 实为 ü（jue→jüe、juan→jüan、jun→jün），否则查不到韵母会得到空注音
  if ((initial === "ㄐ" || initial === "ㄑ" || initial === "ㄒ") && /^u/.test(plain)) {
    plain = "v" + plain.slice(1);
  }
  let final = FINALS[plain];
  if (final === undefined) return null;
  if ((initial === "ㄐ" || initial === "ㄑ" || initial === "ㄒ") && plain.startsWith("v")) {
    final = FINALS[plain.replace(/^v/, "ü")] || final;
  }
  const body = initial + (final || "");
  return tone === 5 ? "˙" + body : body + TONE_SIGN[tone];
}

/**
 * 变调归一：词典/词库给出的是语流变调（一 yí/yì、不 bú），但字库与字典条目按本调标注，
 * 读音也按本调合成。这里统一回本调，避免出现“标注 bú、音频 bù”的不一致。
 */
function normalizeSandhi(cs, syl) {
  return syl.map((s, i) => {
    if (cs[i] === "一" && (s === "yí" || s === "yì")) return "yī";
    if (cs[i] === "不" && s === "bú") return "bù";
    return s;
  });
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

  // 人工补充读音（pinyin-pro 单字多音表未覆盖的词内读音）
  const extraPath = path.join(ROOT, "tools", "data", "poly-extra.json");
  const extraPoly = fs.existsSync(extraPath)
    ? JSON.parse(fs.readFileSync(extraPath, "utf8")).chars || {}
    : {};

  // ---- 1. 多音字表回填 ----
  let polyChars = 0, polyReadings = 0, addedChars = 0;
  for (const [c, info] of Object.entries(lex)) {
    const existing = [
      ...((info.poly || []).map((r) => r.p)),
      ...((srcPoly[c]?.readings || []).map((r) => r.p)),
    ].filter(Boolean);
    const extra = (extraPoly[c] || []).map((x) => x[0]).filter(Boolean);
    let readingsList;
    if (gb.has(c)) {
      const gen = cleanedReadings(c, info.p || "");
      readingsList = [...new Set([...existing, ...gen, ...extra])];
    } else {
      // GB2312 之外只保留已有来源（佛道专用多音字），不用通用词典乱扩
      readingsList = [...new Set([...existing, ...extra])];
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
    // 注音兜底：主音注音为空串（j/q/x + üe 曾被误算成 null）时补算
    if (info.p && !info.z) {
      const z = pinyinToZhuyin(info.p);
      if (z) info.z = z;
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

  // ---- 0. 基础词条与 readings.source.json 同步（old/modern/src/tts 以源文件为准）----
  const srcFile = JSON.parse(
    fs.readFileSync(path.join(ROOT, "tools", "data", "readings.source.json"), "utf8")
  );
  const srcIndex = new Map(
    (srcFile.words || []).map(([w, oldP, modernP, ttsOld, ttsModern, source]) => [
      w, { old: oldP, modern: modernP, ttsOld: ttsOld || w, ttsModern: ttsModern || w, src: source, diff: oldP !== modernP },
    ])
  );
  for (const w of readings.words || []) {
    const s = srcIndex.get(w.w);
    if (!s) continue;
    w.old = s.old; w.modern = s.modern; w.src = s.src; w.diff = s.diff;
    w.ttsOld = s.ttsOld; w.ttsModern = s.ttsModern;
    if (!w.kind) w.kind = s.diff ? "diff" : "poly";
  }

  // ---- 3. 合并现代多音词条 + 标 kind ----
  const polyWordsPath = path.join(ROOT, "tools", "data", "poly-words.json");
  let polyWordsAdded = 0;
  // 先移除上次自动合并的词条，保证重跑生成脚本后能同步删改
  readings.words = (readings.words || []).filter(
    (w) => !String(w.src || "").startsWith("现代多音词条（") &&
      !String(w.src || "").startsWith("古文名篇词条（") &&
      !String(w.src || "").startsWith("四字词条（") &&
      !String(w.src || "").startsWith("古文成语词条（")
  );
  if (fs.existsSync(polyWordsPath)) {
    const srcWords = JSON.parse(fs.readFileSync(polyWordsPath, "utf8")).words || [];
    const have = new Set((readings.words || []).map((w) => w.w));
    for (const [w, py, tag] of srcWords) {
      if (!w || !py || have.has(w)) continue;
      const cs = [...w];
      let syl = py.trim().split(/\s+/);
      if (cs.length !== syl.length) continue;
      syl = normalizeSandhi(cs, syl);
      const npy = syl.join(" ");
      readings.words.push({
        w, old: npy, modern: npy,
        src: "现代多音词条（" + (tag || "pinyin-pro") + "）",
        kind: "poly", diff: false,
      });
      have.add(w);
      polyWordsAdded++;
    }
  }

  // ---- 3b. 古文名篇词条（只收读音经字库多音表校验、且确实多音/异读的语境）----
  const classicPath = path.join(ROOT, "tools", "data", "classic-words.json");
  let classicAdded = 0, classicSkipped = 0, classicInvalid = 0;
  if (fs.existsSync(classicPath)) {
    const classic = JSON.parse(fs.readFileSync(classicPath, "utf8"));
    const have = new Set((readings.words || []).map((w) => w.w));
    const knownOf = (c) => {
      const info = lex[c];
      if (!info) return null;
      return [info.p, ...((info.poly || []).map((r) => r.p))].filter(Boolean);
    };
    for (const t of classic.texts || []) {
      for (const [w, py] of t.words || []) {
        if (!w || !py || have.has(w)) { classicSkipped++; continue; }
        const cs = [...w];
        const syl0 = py.trim().split(/\s+/);
        // 长句不做词条（控制匹配开销与误命中；已收的词条足够覆盖语境）
        if (cs.length > 6) { classicSkipped++; continue; }
        if (cs.length !== syl0.length) {
          classicInvalid++;
          console.warn(`跳过（音节数不符）${t.title}「${w}」${py}`);
          continue;
        }
        const syl = normalizeSandhi(cs, syl0);
        let valid = true, dis = false, hasPoly = false;
        for (let i = 0; i < cs.length; i++) {
          const known = knownOf(cs[i]);
          const info = lex[cs[i]];
          if (!known || !known.includes(syl[i])) { valid = false; break; }
          if (info.poly && info.poly.length > 1) {
            hasPoly = true;
            if (syl[i] !== info.p) dis = true;
          }
        }
        if (!valid) {
          classicInvalid++;
          console.warn(`跳过（读音不在字库多音表）${t.title}「${w}」${py}`);
          continue;
        }
        // 无读音差异的长句没有判定价值，跳过；短词保留用于「此处读」标注
        if (!dis && !(hasPoly && cs.length <= 4)) { classicSkipped++; continue; }
        readings.words.push({
          w, old: syl.join(" "), modern: syl.join(" "),
          src: `古文名篇词条（${t.title}）`,
          kind: "poly", diff: false,
        });
        have.add(w);
        classicAdded++;
      }
    }
  }
  // ---- 3c. 古文成语词条（补足古文词条到 500；由 build-classic-idioms.js 生成）----
  const idiomPath = path.join(ROOT, "tools", "data", "classic-idioms.json");
  let idiomAdded = 0;
  if (fs.existsSync(idiomPath)) {
    const srcIdioms = JSON.parse(fs.readFileSync(idiomPath, "utf8")).words || [];
    const have = new Set((readings.words || []).map((w) => w.w));
    for (const [w, py] of srcIdioms) {
      if (!w || !py || have.has(w)) continue;
      const cs = [...w];
      const syl = normalizeSandhi(cs, py.trim().split(/\s+/));
      if (cs.length !== syl.length) continue;
      const ok = cs.every((c, i) => {
        const info = lex[c];
        if (!info) return false;
        const known = [info.p, ...((info.poly || []).map((r) => r.p))].filter(Boolean);
        return known.includes(syl[i]);
      });
      if (!ok) continue;
      readings.words.push({
        w, old: syl.join(" "), modern: syl.join(" "),
        src: "四字词条（成语/固定短语）",
        kind: "poly", diff: false,
      });
      have.add(w);
      idiomAdded++;
    }
  }
  readings.words.sort((a, b) => b.w.length - a.w.length || (a.w < b.w ? -1 : a.w > b.w ? 1 : 0));

  let diffWords = 0, contextWords = 0;
  for (const w of readings.words || []) {
    if (!w.kind) w.kind = w.diff ? "diff" : "poly";
    if (w.kind === "diff") diffWords++; else contextWords++;
  }

  console.log(`多音字：${polyChars} 字 / ${polyReadings} 个读音（本次新增 ${addedChars} 字）`);
  console.log(`音频索引 py:*：新增 ${pyAdded} 条，总条目 ${Object.keys(items).length}；覆盖拼音 ${primaryPinyin.size} 个`);
  console.log(`词条 kind：diff ${diffWords} / poly ${contextWords}（现代 ${polyWordsAdded} 条，古文名篇 ${classicAdded} 条，四字词条 ${idiomAdded} 条；跳过 ${classicSkipped}，校验未过 ${classicInvalid}）`);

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
