#!/usr/bin/env node
/**
 * 把 tools/data/variants.json 的异体字组写入 lexicon.json 的 vari 字段
 *
 *   node tools/build-variants.js [--dry]
 *
 * 说明：
 *  - variants.json 的每组第一项为常用正体；对组内每个字 c，lexicon[c].vari = 组内其余字（正体在前）；
 *  - 组外字一律清空 vari，保证与 variants.json 为唯一真源；
 *  - 同时写 tools/out/data/lexicon.json 与 Android assets/data/lexicon.json。
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const OUT_DATA = path.join(ROOT, "tools", "out", "data");
const ASSET_DATA = path.join(ROOT, "android", "app", "src", "main", "assets", "data");
const DRY = process.argv.includes("--dry");

function main() {
  const lexRoot = JSON.parse(fs.readFileSync(path.join(OUT_DATA, "lexicon.json"), "utf8"));
  const lex = lexRoot.chars;
  const file = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "data", "variants.json"), "utf8"));
  const groups = file.groups || [];

  const memberGroups = new Map(); // char -> ordered members
  let validGroups = 0;
  let missingTotal = 0;
  for (const raw of groups) {
    const g = [...new Set((raw || []).filter((c) => typeof c === "string" && c.length === 1))];
    const inLex = g.filter((c) => lex[c]);
    missingTotal += g.length - inLex.length;
    if (inLex.length < 2) continue;
    validGroups++;
    for (const c of inLex) {
      memberGroups.set(c, inLex); // 后出现的组覆盖前面的（正常数据无重叠）
    }
  }

  let touched = 0, variEntries = 0, cleared = 0;
  for (const [c, info] of Object.entries(lex)) {
    const g = memberGroups.get(c);
    if (g && g.length > 1) {
      const others = g.filter((x) => x !== c);
      if (!info.vari || info.vari.join("") !== others.join("")) touched++;
      info.vari = others;
      variEntries += others.length;
    } else if (info.vari && info.vari.length) {
      info.vari = null;
      cleared++;
    }
  }

  console.log(
    `异体组 ${groups.length}（有效 ${validGroups}，组内不在字库的字 ${missingTotal}）｜覆盖字 ${memberGroups.size}｜vari 映射 ${variEntries} 条｜本次更新 ${touched} 字｜清空 ${cleared} 字`
  );
  if (DRY) { console.log("[dry] 未写文件"); return; }

  const text = JSON.stringify(lexRoot);
  for (const dir of [OUT_DATA, ASSET_DATA]) {
    fs.writeFileSync(path.join(dir, "lexicon.json"), text);
  }
  console.log(`写入 lexicon.json ${(text.length / 1024).toFixed(1)}KB ×2`);
}

main();
