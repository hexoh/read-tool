#!/usr/bin/env node
/**
 * P4 读音复核：机械校验 + 词典交叉核对 + 音频可播性检查 → 审定报告 / 签核清单。
 *
 *   node tools/review-readings.js
 *
 * 产物：
 *   tools/out/review/report.json          结构化复核结果（每项检查 pass/fail/样例）
 *   tools/out/review/report.md            人读复核报告（含待人工确认项）
 *   tools/out/review/signoff.csv          1425 条词条逐条签核清单
 *   tools/out/review/signoff-polyphones.csv  1054 个多音字表签核清单
 *   tools/out/review/signoff-variants.csv    637 组异体字签核清单
 *   readings.json（tools/out/data 与 android assets）写入 review 复核状态块
 *
 * 不做什么：不冒充审定人。签核信息只来自 tools/data/review.json 的 signoff 字段；
 * 没有人工签核时 status 恒为 pending-signoff，音频 status 保持 draft-tts（红线 B-01）。
 */
const fs = require("fs");
const path = require("path");
const { pinyin } = require("pinyin-pro");

const ROOT = path.resolve(__dirname, "..");
const OUT_DATA = path.join(ROOT, "tools", "out", "data");
const ASSET_DATA = path.join(ROOT, "android", "app", "src", "main", "assets", "data");
const ASSET_AUDIO = path.join(ROOT, "android", "app", "src", "main", "assets", "audio");
const OUT_AUDIO = path.join(ROOT, "tools", "out", "audio");
const REPORT_DIR = path.join(ROOT, "tools", "out", "review");

const HAS_TONE = /[āáǎàōóǒòēéěèīíǐìūúǔùǖǘǚǜ]/;
const TONELESS = (p) => p.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ü/g, "v");
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));

function normalizeSandhi(cs, syl) {
  return syl.map((s, i) => {
    if (cs[i] === "一" && (s === "yí" || s === "yì")) return "yī";
    if (cs[i] === "不" && s === "bú") return "bù";
    return s;
  });
}

function csvCell(v) {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const csvRow = (arr) => arr.map(csvCell).join(",");

function gbRank(c) {
  try {
    const b = Buffer.from(c, "utf8");
    const hi = b.length === 3 ? b[0] : 0;
    return hi >= 0xb0 && hi <= 0xd7 ? 0 : hi >= 0xd8 && hi <= 0xf7 ? 1 : 2;
  } catch (_) {
    return 3;
  }
}

function main() {
  const readings = read(path.join(OUT_DATA, "readings.json"));
  const lexRoot = read(path.join(OUT_DATA, "lexicon.json"));
  const lex = lexRoot.chars;
  const audio = read(path.join(OUT_DATA, "audio-index.json"));
  const items = audio.items || {};
  const src = read(path.join(ROOT, "tools", "data", "readings.source.json"));
  const reviewReg = read(path.join(ROOT, "tools", "data", "review.json"));
  const variants = read(path.join(ROOT, "tools", "data", "variants.json"));
  const extra = fs.existsSync(path.join(ROOT, "tools", "data", "poly-extra.json"))
    ? read(path.join(ROOT, "tools", "data", "poly-extra.json")).chars || {}
    : {};

  const checks = [];
  const addCheck = (id, name, bad, sample, extraInfo) => {
    checks.push({ id, name, pass: bad.length === 0, badCount: bad.length, sample: bad.slice(0, 12), ...(extraInfo || {}) });
  };

  const srcWords = new Map(src.words.map(([w, oldP, modernP, ttsOld, ttsModern, source]) => [
    w, { old: oldP, modern: modernP, ttsOld: ttsOld || w, ttsModern: ttsModern || w, src: source },
  ]));
  const srcChars = new Map(src.chars.map(([c, oldP, modernP, ttsOld, ttsModern, source]) => [
    c, { old: oldP, modern: modernP, ttsOld: ttsOld || c, ttsModern: ttsModern || c, src: source },
  ]));
  const charDiff = new Map(src.chars.map(([c, oldP, modernP]) => [c, { old: oldP, modern: modernP }]));
  const words = readings.words || [];

  // ---------- 1. 结构 ----------
  const badLen = [], badKind = [], dupWords = [], maxLen = Math.max(...words.map((w) => w.w.length));
  const seen = new Map();
  for (const w of words) {
    const cs = [...w.w];
    const syl = (w.modern || "").trim().split(/\s+/).filter(Boolean);
    if (cs.length !== syl.length || !w.old) badLen.push(`${w.w}|${w.modern}`);
    if ((w.kind === "diff") !== (w.old !== w.modern)) badKind.push(`${w.w}|kind=${w.kind}|old==modern=${w.old === w.modern}`);
    if (seen.has(w.w)) dupWords.push(`${w.w}×${seen.get(w.w) + 1}`); else seen.set(w.w, 1);
    if (!w.kind) badKind.push(`${w.w}|缺 kind`);
  }
  addCheck("C01", "词条音节数 = 字数，old/modern 齐全", badLen, badLen);
  addCheck("C02", "kind 与 old≠modern 一致、无缺 kind", badKind, badKind);
  addCheck("C03", "词条无重复", dupWords, dupWords);
  addCheck("C04", "最长词条 ≤ 10 字（控制匹配开销）", maxLen > 10 ? [`maxLen=${maxLen}`] : [], []);

  // ---------- 2. 字库成员与声调 ----------
  const unknownToned = [], neutralPositions = [], unknownUntoned = [];
  const wordCharSet = new Set();
  for (const w of words) {
    const cs = [...w.w];
    const syl = w.modern.trim().split(/\s+/);
    cs.forEach((c, i) => {
      wordCharSet.add(c);
      const info = lex[c];
      const s = syl[i];
      if (!info) { unknownToned.push(`${w.w}@${c} 不在字库`); return; }
      const known = [info.p, ...((info.poly || []).map((r) => r.p))].filter(Boolean);
      if (!known.includes(s)) {
        if (HAS_TONE.test(s)) unknownToned.push(`${w.w}@${c}:${s}∉${known.slice(0, 6).join("/")}`);
        else if (known.some((k) => TONELESS(k) === s)) neutralPositions.push(`${w.w}@${c}:${s}`);
        else unknownUntoned.push(`${w.w}@${c}:${s}`);
      }
    });
  }
  addCheck("C05", "每个带调音节都在字库主音/多音表内", unknownToned, unknownToned);
  addCheck("C06", "轻声/异读无依据音节仅为词典轻声", unknownUntoned, unknownUntoned, { neutralPositions: neutralPositions.length });

  // ---------- 3. 与源文件一致 ----------
  const srcMissing = [];
  for (const [w, s] of srcWords) {
    const e = seen.has(w) ? words.find((x) => x.w === w) : null;
    if (!e) { srcMissing.push(`${w} 缺失`); continue; }
    for (const k of ["old", "modern", "src"]) if (e[k] !== s[k]) srcMissing.push(`${w}.${k} 不一致`);
    if (e.ttsOld !== s.ttsOld || e.ttsModern !== s.ttsModern) srcMissing.push(`${w}.tts 不一致`);
    if (e.kind !== (s.old !== s.modern ? "diff" : "poly")) srcMissing.push(`${w}.kind 不一致`);
  }
  for (const [c, s] of srcChars) {
    const e = readings.chars?.[c];
    if (!e) { srcMissing.push(`字 ${c} 缺失`); continue; }
    if (e.old?.p !== s.old || e.modern?.p !== s.modern || e.src !== s.src) srcMissing.push(`字 ${c} 与源不一致`);
  }
  const srcPolyList = Array.isArray(src.polyphones)
    ? src.polyphones
    : Object.entries(src.polyphones || {});
  for (const item of srcPolyList) {
    const c = Array.isArray(item) ? item[0] : item.c;
    const want = Array.isArray(item)
      ? (Array.isArray(item[1]) ? item[1] : item[1]?.readings || [])
      : (item.rs || item.readings || []);
    const have = new Set(((readings.polyphones || {})[c]?.readings || []).map((r) => r.p));
    if (!(readings.polyphones || {})[c]) srcMissing.push(`多音源 ${c} 缺失`);
    else if (!want.map((x) => (Array.isArray(x) ? x[0] : x.p || x)).every((p) => have.has(p))) {
      srcMissing.push(`多音源 ${c} 读音缺失`);
    }
  }
  addCheck("C07", "差异集/差异字/多音源与 readings.source.json 同步", srcMissing, srcMissing);

  // ---------- 4. 词典交叉核对 ----------
  const dictModernDiff = [], dictClassicDiff = [], dictBaseDiff = [];
  const toneOnly = { modern: 0, classic: 0, base: 0 };
  function compareDict(w) {
    const cs = [...w.w];
    const ann = normalizeSandhi(cs, w.modern.trim().split(/\s+/));
    const autoRaw = pinyin(w.w, { toneType: "symbol", type: "string" }).trim().split(/\s+/);
    if (autoRaw.length !== cs.length) return null;
    const auto = normalizeSandhi(cs, autoRaw);
    let baseOnly = 0;
    const diffs = [];
    for (let i = 0; i < cs.length; i++) {
      if (ann[i] === auto[i]) continue;
      if (TONELESS(ann[i]) === TONELESS(auto[i])) baseOnly++;
      else diffs.push(`${cs[i]}:` + `${ann[i]}≠${auto[i]}`);
    }
    return { diffs, baseOnly };
  }
  for (const w of words) {
    const r = compareDict(w);
    if (!r) continue;
    const isBase = srcWords.has(w.w);
    const isClassic = String(w.src || "").startsWith("古文名篇词条（");
    if (isBase) {
      if (r.diffs.length) dictBaseDiff.push(`${w.w} [${r.diffs.join(",")}]`);
      else if (r.baseOnly) toneOnly.base++;
    } else if (isClassic) {
      if (r.diffs.length) dictClassicDiff.push(`${w.w} [${r.diffs.join(",")}]`);
      else if (r.baseOnly) toneOnly.classic++;
    } else {
      if (r.diffs.length) dictModernDiff.push(`${w.w} [${r.diffs.join(",")}]`);
      else if (r.baseOnly) toneOnly.modern++;
    }
  }
  addCheck("C08", "现代多音词条与词典词级读音一致（仅作录入错误检查）", dictModernDiff, dictModernDiff);

  // ---------- 5. TTS 同音字串 ----------
  const ttsBad = [];
  for (const [w, s] of srcWords) {
    for (const [py, tts, key] of [[s.old, s.ttsOld, "ttsOld"], [s.modern, s.ttsModern, "ttsModern"]]) {
      const syl = py.trim().split(/\s+/);
      const tc = [...tts];
      if (syl.length !== tc.length) { ttsBad.push(`${w}.${key} 字数≠音节数`); continue; }
      tc.forEach((ch, i) => {
        const tp = pinyin(ch, { toneType: "symbol", type: "string" });
        if (tp !== syl[i]) ttsBad.push(`${w}.${key}[${ch}]读${tp}≠${syl[i]}`);
      });
    }
  }
  for (const [c, s] of srcChars) {
    for (const [py, tts, key] of [[s.old, s.ttsOld, "old"], [s.modern, s.ttsModern, "modern"]]) {
      const tp = pinyin(tts, { toneType: "symbol", type: "string" });
      if (tp !== py) ttsBad.push(`字${c}.${key}[${tts}]读${tp}≠${py}`);
    }
  }
  addCheck("C09", "TTS 同音字串逐字读音 = 标注音节", ttsBad, ttsBad);

  // ---------- 6. 音频可播性 ----------
  const missingFiles = [];
  for (const [k, v] of Object.entries(items)) {
    if (!k.startsWith("w:") && !k.startsWith("c:")) continue;
    if (!fs.existsSync(path.join(OUT_AUDIO, v.f))) missingFiles.push(`out:${k}→${v.f}`);
    if (!fs.existsSync(path.join(ASSET_AUDIO, v.f))) missingFiles.push(`assets:${k}→${v.f}`);
  }
  addCheck("C10", "音频索引引用的文件在 out 与 assets 均存在", missingFiles, missingFiles);

  function audioPronOf(key, wordEntry, pos) {
    const mw = key.match(/^w:(.+):(old|modern|any)$/);
    if (mw) {
      if (!wordEntry || wordEntry.w !== mw[1]) return null;
      const py = mw[2] === "old" ? wordEntry.old : wordEntry.modern;
      return py.trim().split(/\s+/)[pos] || null;
    }
    const mc = key.match(/^c:(.+):(old|modern|any)$/);
    if (mc) {
      const c = mc[1];
      if (mc[2] === "any") return lex[c]?.p || null;
      return charDiff.get(c)?.[mc[2]] || lex[c]?.[mc[2]] || lex[c]?.p || null;
    }
    if (key.startsWith("py:")) return key.slice(3);
    return null;
  }

  // 与客户端 ReadingResolver 的新顺序一致：w:词:变体 → w:词:any → py:音节 → c:字:变体 → c:字:any
  const audioBad = [], audioMatchedBy = { word: 0, py: 0, charDiff: 0, charAny: 0 };
  let positions = 0;
  for (const w of words) {
    const cs = [...w.w];
    const variant = w.kind === "diff" ? "old" : "modern";
    const syl = (variant === "old" ? w.old : w.modern).trim().split(/\s+/);
    for (let i = 0; i < cs.length; i++) {
      positions++;
      const ch = cs[i];
      const target = syl[i];
      const cands = [`w:${w.w}:${variant}`, `w:${w.w}:any`, `py:${target}`, `c:${ch}:${variant}`, `c:${ch}:any`];
      const hit = cands.find((k) => items[k]);
      if (!hit) { audioBad.push(`${w.w}@${ch}:${target} 无可用音频`); continue; }
      const got = audioPronOf(hit, w, i);
      if (got !== target) audioBad.push(`${w.w}@${ch}:${target}→${hit}(${got})`);
      if (hit.startsWith("w:")) audioMatchedBy.word++;
      else if (hit.startsWith("py:")) audioMatchedBy.py++;
      else if (hit.includes(":modern") || hit.includes(":old")) audioMatchedBy.charDiff++;
      else audioMatchedBy.charAny++;
    }
  }
  addCheck("C11", "每个词条位置按客户端顺序命中音频，且音频读音=标注音节", audioBad, audioBad, {
    positions, matchedBy: audioMatchedBy,
  });

  // 多音候选缺 py 音频统计
  const missingPy = new Map();
  let polyChars = 0, polyReadings = 0;
  const polyDup = [], polyZNull = [], polyNoPrimary = [];
  for (const [c, info] of Object.entries(lex)) {
    const poly = info.poly || [];
    if (poly.length > 1) {
      polyChars++;
      polyReadings += poly.length;
      const ps = poly.map((r) => r.p);
      if (new Set(ps).size !== ps.length) polyDup.push(c + ":" + ps.join("/"));
      if (!ps.includes(info.p)) polyNoPrimary.push(`${c}:${info.p}∉${ps.join("/")}`);
      for (const r of poly) {
        if (!r.z) polyZNull.push(`${c}:${r.p}`);
        if (r.p !== info.p && !items["py:" + r.p]) {
          if (!missingPy.has(r.p)) missingPy.set(r.p, []);
          missingPy.get(r.p).push(c);
        }
      }
    }
  }
  addCheck("C12", "多音表读音无重复、主音在内", [...polyDup, ...polyNoPrimary], [...polyDup, ...polyNoPrimary]);
  addCheck("C13", "多音读音缺 py 音频（点击“多音：”候选会提示暂无语音）", [...missingPy.keys()].map((p) => `${p}(${missingPy.get(p).slice(0, 3).join("")})`), [...missingPy.keys()].map((p) => p), {
    blocking: false,
    missingSyllables: [...missingPy.keys()].sort(),
    missingWithExamples: Object.fromEntries([...missingPy].map(([p, cs]) => [p, cs.slice(0, 6)])),
  });
  addCheck("C14", "多音读音注音齐全（叹词/拟声除外为已知缺口）", polyZNull, polyZNull, { blocking: false });

  // ---------- 7. 异体字表 ----------
  const vGroups = variants.groups || [];
  const vBad = [], vSeen = new Map();
  let vSame = 0, vMixed = 0, vMixedWithTS = 0;
  for (const g of vGroups) {
    if (!Array.isArray(g) || g.length < 2) vBad.push(`非法组:${JSON.stringify(g)}`);
    for (const c of g) {
      if (!lex[c]) vBad.push(`不在字库:${c}@${g.join("")}`);
      if (vSeen.has(c)) vBad.push(`跨组重复:${c}@${g.join("")}/${vSeen.get(c)}`);
      vSeen.set(c, g.join(""));
    }
    if (new Set(g).size !== g.length) vBad.push(`组内重复:${g.join("")}`);
    const reads = new Set(g.map((c) => lex[c]?.p).filter(Boolean));
    if (reads.size <= 1) vSame++;
    else {
      vMixed++;
      const hasTS = g.some((a) => (lex[a]?.trad || []).some((b) => g.includes(b)) || g.includes(lex[a]?.simp || ""));
      if (hasTS) vMixedWithTS++;
    }
  }
  addCheck("C15", "异体组成员均在字库、组内/跨组不重复", vBad, vBad, { groups: vGroups.length, chars: vSeen.size, sameRead: vSame, mixedRead: vMixed });

  // C16：签核后音频应已转正（draft-tts → tts-signed / recorded），否则提示跑 promote-audio.js
  const signoffProbe = reviewReg.signoff || {};
  const probeSigned = !!(String(signoffProbe.signedBy || "").trim() && signoffProbe.signedAt && signoffProbe.decision);
  const audioNotPromoted = probeSigned && String(audio.status || "").startsWith("draft") ? [`音频 status 仍为 ${audio.status}，签核后请运行 node tools/promote-audio.js 转正`] : [];
  addCheck("C16", "签核后音频已转正（status 非 draft-*）", audioNotPromoted, audioNotPromoted, { blocking: false, audioStatus: audio.status, audioVersion: audio.version });

  // ---------- 统计 ----------
  const baseCount = words.filter((w) => srcWords.has(w.w)).length;
  const modernCount = words.filter((w) => String(w.src || "").startsWith("现代多音词条（")).length;
  const classicCount = words.filter((w) => String(w.src || "").startsWith("古文名篇词条（")).length;
  const diffCount = words.filter((w) => w.kind === "diff").length;
  const wordAudioCount = Object.keys(items).filter((k) => k.startsWith("w:")).length;
  const pyCount = Object.keys(items).filter((k) => k.startsWith("py:")).length;
  const audioFiles = new Set(Object.values(items).map((v) => v.f));
  let audioBytes = 0;
  for (const f of audioFiles) {
    const p = path.join(OUT_AUDIO, f);
    if (fs.existsSync(p)) audioBytes += fs.statSync(p).size;
  }

  // ---------- 签核状态 ----------
  const so = reviewReg.signoff || {};
  const signed = !!(so.signedBy && String(so.signedBy).trim() && so.signedAt && so.decision);
  const stage = signed ? "signed-off" : (reviewReg.stage || "self-checked");
  const status = signed ? "signed-off" : "pending-signoff";
  const blockingFailed = checks.filter((c) => !c.pass && c.blocking !== false);

  const summary = {
    words: words.length,
    diffWords: diffCount,
    baseWords: baseCount,
    modernWords: modernCount,
    classicWords: classicCount,
    polyWords: words.length - diffCount,
    maxWordLen: maxLen,
    lexiconPolyChars: polyChars,
    lexiconPolyReadings: polyReadings,
    missingPySyllables: missingPy.size,
    variantGroups: vGroups.length,
    variantChars: vSeen.size,
    wordPositions: positions,
    audioIndexItems: Object.keys(items).length,
    wordAudioItems: wordAudioCount,
    pyAudioItems: pyCount,
    audioFiles: audioFiles.size,
    audioBytes,
    audioStatus: audio.status,
    stage,
    status,
  };

  // ---------- 报告文件 ----------
  const now = new Date();
  const stamp = now.toISOString();
  fs.mkdirSync(REPORT_DIR, { recursive: true });

  const report = {
    generatedAt: stamp,
    stage,
    status,
    blockingFailed: blockingFailed.map((c) => c.id),
    summary,
    checks,
    signoff: {
      required: so.required || reviewReg.signoff?.required,
      signedBy: so.signedBy || null,
      signedAt: so.signedAt || null,
      decision: so.decision || null,
      comment: so.comment || "",
    },
    decisions: reviewReg.decisions || [],
    fixes: reviewReg.fixes || [],
    openIssues: reviewReg.openIssues || [],
    todoHuman: {
      classicDiffCount: dictClassicDiff.length,
      classicDiff: dictClassicDiff,
      baseReviewCount: baseCount,
      toneOnly,
      dictBaseDiff,
    },
  };
  fs.writeFileSync(path.join(REPORT_DIR, "report.json"), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(REPORT_DIR, "todo-classic.json"), JSON.stringify({ count: dictClassicDiff.length, items: dictClassicDiff }, null, 2));

  const L = [];
  L.push(signed ? "# 读音数据复核报告（审定人已签核）" : "# 读音数据复核报告（草稿 · 待审定人签核）");
  L.push("");
  L.push(`- 生成时间：${stamp}`);
  L.push(`- 阶段：\`${stage}\` ／ 签核状态：\`${status}\``);
  L.push(`- 审定人：${signed ? `${so.signedBy}（${so.signedAt}，${so.decision}）${so.comment ? " — " + so.comment : ""}` : "**未签核**（`tools/data/review.json` 的 signoff.signedBy 为空）"}`);
  L.push(`- 阻塞项失败：${blockingFailed.length ? blockingFailed.map((c) => c.id).join(", ") : "0"}`);
  L.push("");
  L.push(signed
    ? "> 说明：机械校验 + 编辑交叉核对为自检结果；审定人已在 `tools/data/review.json` 登记签核（见 §7），红线 B-01 的签核门槛已满足。音频转正见 `docs/audio-pack.md §6` / `node tools/promote-audio.js`。"
    : "> 说明：本报告是机械校验 + 编辑交叉核对的“自检”结果，不等于审定人签核。红线 B-01 下，未签核前全部读音与 TTS 音频仍为草稿，不得作为发版读音。");
  L.push("");
  L.push("## 1. 数据总览");
  L.push("");
  L.push("| 项 | 数量 |");
  L.push("| --- | --- |");
  L.push(`| 词条合计 | ${summary.words}（原佛道/差异集 ${summary.baseWords}，其中旧/今读 ${summary.diffWords} ・ 现代多音 ${summary.modernWords} ・ 古文名篇 ${summary.classicWords}） |`);
  L.push(`| 字库多音 | ${summary.lexiconPolyChars} 字 / ${summary.lexiconPolyReadings} 读音 |`);
  L.push(`| 异体字组 | ${summary.variantGroups} 组 / ${summary.variantChars} 字 |`);
  L.push(`| 音频 | ${summary.audioFiles} 个文件 / ${(summary.audioBytes / 1024 / 1024).toFixed(2)} MB；索引 ${summary.audioIndexItems} 条（py ${summary.pyAudioItems} ・ w 词条 ${summary.wordAudioItems}） |`);
  L.push(`| 音频状态 | \`${summary.audioStatus}\`（Tingting TTS 合成音，非真人录音${summary.audioStatus === "draft-tts" ? "；草稿待转正" : "；已转正"}） |`);
  L.push("");
  L.push("## 2. 自动检查");
  L.push("");
  L.push("| 编号 | 检查项 | 结果 | 异常数 |");
  L.push("| --- | --- | --- | --- |");
  for (const c of checks) L.push(`| ${c.id} | ${c.name}${c.blocking === false ? "（非阻塞）" : ""} | ${c.pass ? "通过" : "**未过**"} | ${c.badCount} |`);
  L.push("");
  const failedSamples = checks.filter((c) => !c.pass && c.sample?.length);
  if (failedSamples.length) {
    L.push("### 2.1 未过项样例");
    L.push("");
    for (const c of failedSamples) L.push(`- **${c.id}**：${c.sample.join("；")}`);
    L.push("");
  }
  L.push("## 3. 本次复核已修正");
  L.push("");
  for (const f of reviewReg.fixes || []) L.push(`- **${f.id} ${f.item}**：${f.detail}`);
  L.push("");
  L.push(signed ? "## 4. 审定关注项（签核时已知悉）" : "## 4. 待人工确认（审定人重点）");
  L.push("");
  L.push(`1. **读音差异集 ${baseCount} 条**：逐条核对 old/modern 与 src 出处；当前 ${dictBaseDiff.length} 条与通用词典词级读音不同（属旧读设计，需补文献/辞书依据）。`);
  L.push(`2. **古文名篇 ${summary.classicWords} 条**：其中 ${dictClassicDiff.length} 条读音与通用词典不同（通假/古音/词类活用，属预期文言异读），逐条见 \`tools/out/review/todo-classic.json\` 与 \`signoff.csv\`。`);
  L.push(`3. **现代多音 ${summary.modernWords} 条**：同源词典自动比对一致（${dictModernDiff.length} 条不一致）；仅作抽查。`);
  L.push(`4. **多音字表 ${summary.lexiconPolyChars} 字**：读音来自 pinyin-pro，人工补充 ${Object.values(extra).reduce((a, b) => a + b.length, 0)} 个（poly-extra.json）；建议按常用字抽 10% 复核。`);
  L.push(`5. **异体字 ${summary.variantGroups} 组**：${vSame} 组同音、${vMixed} 组混合读音（其中 ${vMixedWithTS} 组含繁简/繁异关系）；语义异体组建议抽检。`);
  L.push("");
  L.push("## 5. 已知缺口与边界");
  L.push("");
  for (const o of reviewReg.openIssues || []) L.push(`- **${o.id}（${o.severity}）**：${o.detail}`);
  L.push("");
  L.push("## 6. 复核口径（已做的编辑决定）");
  L.push("");
  for (const d of reviewReg.decisions || []) L.push(`- ${d}`);
  L.push("");
  L.push("## 7. 审定签核");
  L.push("");
  if (signed) {
    L.push(`- 审定人：${so.signedBy} ／ ${so.signedAt} ／ 结论：${so.decision}${so.comment ? " ／ " + so.comment : ""}`);
  } else {
    L.push("- 状态：**待签核**。审定人核对后填写 `tools/data/review.json`：");
    L.push("  - `signoff.signedBy`（姓名/资质）、`signoff.signedAt`（YYYY-MM-DD）、`signoff.decision`（`approved` / `approved-with-changes` / `rejected`）、`signoff.comment`；");
    L.push("  - 重跑 `node tools/review-readings.js`，`stage` 自动变为 `signed-off`；");
    L.push("  - 只有签核通过后，才可按 `docs/audio-pack.md §6` 把音频 `status` 从 `draft-tts` 转正。");
  }
  L.push("");
  L.push("## 8. 签核清单文件");
  L.push("");
  L.push("- `tools/out/review/signoff.csv`：1425 条词条（含自动核对结论与必查/抽查标记）");
  L.push("- `tools/out/review/signoff-polyphones.csv`：1054 个多音字");
  L.push("- `tools/out/review/signoff-variants.csv`：637 组异体字");
  fs.writeFileSync(path.join(REPORT_DIR, "report.md"), L.join("\n") + "\n");

  // ---------- 签核 CSV：词条 ----------
  const classicDiffSet = new Set(dictClassicDiff.map((x) => x.split(" ")[0]));
  const baseDiffSet = new Set(dictBaseDiff.map((x) => x.split(" ")[0]));
  const rows = [csvRow(["组别", "条目", "标注读音", "旧读", "来源", "自动核对", "人工复核", "音频", "备注"])];
  for (const w of words.slice().sort((a, b) => a.w.localeCompare(b.w, "zh"))) {
    let group, auto, need, note = "";
    if (srcWords.has(w.w)) {
      group = w.kind === "diff" ? "读音差异集(旧/今读)" : "差异集(佛道/古音义)";
      auto = baseDiffSet.has(w.w) ? "与通用词典不同（旧读设计）" : "与通用词典一致";
      need = "必查（核出处 src）";
      note = `src=${w.src}`;
    } else if (String(w.src).startsWith("古文名篇词条（")) {
      group = "古文名篇";
      auto = classicDiffSet.has(w.w) ? "与通用词典不同（文言异读）" : "与通用词典一致";
      need = classicDiffSet.has(w.w) ? "必查（文言异读）" : "抽查";
      note = w.src.replace(/^古文名篇词条（|）$/g, "");
    } else if (String(w.src).startsWith("现代多音词条（")) {
      group = "现代多音";
      auto = dictModernDiff.some((d) => d.startsWith(w.w + " ")) ? "与词典不同（已归一）" : "与词典一致";
      need = "抽查";
      note = w.src;
    } else {
      group = "其他";
      auto = "—";
      need = "抽查";
      note = w.src || "";
    }
    const syl = w.modern.trim().split(/\s+/);
    const hasPy = syl.every((s) => items["py:" + s]);
    const audio = items[`w:${w.w}:modern`] || items[`w:${w.w}:any`] ? "整词音频" : hasPy ? "拼音音频" : "部分回落";
    if (!hasPy && !items[`w:${w.w}:modern`]) note += "（缺单字音节）";
    rows.push(csvRow([group, w.w, w.modern, w.kind === "diff" ? w.old : "", w.src, auto, need, audio, note]));
  }
  fs.writeFileSync(path.join(REPORT_DIR, "signoff.csv"), "\uFEFF" + rows.join("\n") + "\n");

  // ---------- 签核 CSV：多音字 ----------
  const extraMap = new Map();
  for (const [c, list] of Object.entries(extra)) for (const [p, desc] of list) extraMap.set(c + ":" + p, desc);
  const prow = [csvRow(["字", "主音", "多音读音", "注音齐全", "音频(py)", "来源", "备注"])];
  for (const [c, info] of Object.entries(lex).sort((a, b) => gbRank(a[0]) - gbRank(b[0]) || a[0].localeCompare(b[0], "zh"))) {
    const poly = info.poly || [];
    if (poly.length <= 1) continue;
    const ps = poly.map((r) => r.p);
    const zOk = poly.every((r) => r.z);
    const aud = ps.map((p) => (p === info.p || items["py:" + p] ? "✓" : "缺")).join("");
    const extraDesc = ps.filter((p) => extraMap.has(c + ":" + p)).map((p) => `${p}:${extraMap.get(c + ":" + p)}`).join("；");
    const srcTag = ps.some((p) => extraMap.has(c + ":" + p)) ? "pinyin-pro + 人工补充" : "pinyin-pro(multiple)";
    prow.push(csvRow([c, info.p, ps.join("/"), zOk ? "是" : "否", aud, srcTag, extraDesc || info.polyNote || ""]));
  }
  fs.writeFileSync(path.join(REPORT_DIR, "signoff-polyphones.csv"), "\uFEFF" + prow.join("\n") + "\n");

  // ---------- 签核 CSV：异体字 ----------
  const vrow = [csvRow(["序号", "规范/正体", "同组其余字", "字数", "读音", "说明"])];
  vGroups.forEach((g, i) => {
    const reads = [...new Set(g.map((c) => lex[c]?.p).filter(Boolean))];
    const hasTS = g.some((a) => (lex[a]?.trad || []).some((b) => g.includes(b)));
    const note = reads.length > 1 ? "混合读音（沿用原组，需确认）" : hasTS ? "含繁简/繁异关系" : "异写";
    vrow.push(csvRow([i + 1, g[0], g.slice(1).join(""), g.length, reads.join("/"), note]));
  });
  fs.writeFileSync(path.join(REPORT_DIR, "signoff-variants.csv"), "\uFEFF" + vrow.join("\n") + "\n");

  // ---------- 写回复核状态到 readings.json（out + assets）----------
  readings.review = {
    stage,
    status,
    reviewedAt: reviewReg.reviewedAt || null,
    signedBy: so.signedBy || null,
    signedAt: so.signedAt || null,
    decision: so.decision || null,
    report: "tools/out/review/report.md",
    checksFailed: blockingFailed.length,
    summary: {
      words: summary.words,
      baseWords: summary.baseWords,
      modernWords: summary.modernWords,
      classicWords: summary.classicWords,
      classicDiffPending: dictClassicDiff.length,
      openIssues: (reviewReg.openIssues || []).length,
      missingPySyllables: missingPy.size,
    },
  };
  const text = JSON.stringify(readings);
  for (const dir of [OUT_DATA, ASSET_DATA]) fs.writeFileSync(path.join(dir, "readings.json"), text);

  console.log(`复核完成：${summary.words} 词条 / ${summary.lexiconPolyChars} 多音字 / ${summary.variantGroups} 异体组 / 音频 ${summary.audioFiles} 文件 ${(summary.audioBytes / 1048576).toFixed(2)} MB`);
  for (const c of checks) console.log(`  [${c.pass ? "通过" : "未过"}] ${c.id} ${c.name} — 异常 ${c.badCount}${c.blocking === false ? "（非阻塞）" : ""}`);
  console.log(`  stage=${stage} status=${status} blockingFailed=${blockingFailed.length}`);
  console.log(`  报告：tools/out/review/report.md ／ 清单：signoff*.csv`);
  if (blockingFailed.length) process.exitCode = 1;
}

main();
