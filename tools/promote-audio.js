#!/usr/bin/env node
/**
 * 审定签核后的音频转正（docs/audio-pack.md §6 / docs/reading-review.md §4）。
 *
 *   node tools/promote-audio.js
 *
 * 前置：tools/data/review.json 已填写 signoff.signedBy / signedAt / decision（且不是 rejected），
 *       并已重跑 node tools/review-readings.js（readings.json.review.status === "signed-off"）。
 * 做了什么：把 audio-index.json 的 status 从 `draft-tts` 改为 `tts-signed`、version 升为
 *       `0.4.0-signed-tts`、写入 signoff 记录与说明；同步到 tools/out/data 与 android assets。
 * 注意：本项目按现有 Tingting TTS 定稿（非真人录音），所以状态用 `tts-signed` 而不是 `recorded`，
 *       不冒充真人录音；若以后替换为真人录音，再按 audio-pack.md §6 改为 `recorded`。
 *       任何音频重建脚本（build_by_pinyin / build_extra / rebuild_syllables）都会把 status 重置回
 *       `draft-tts`——重建后需重新复核签核再跑一次本脚本。
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const OUT_DATA = path.join(ROOT, "tools", "out", "data");
const ASSET_DATA = path.join(ROOT, "android", "app", "src", "main", "assets", "data");

function main() {
  const reg = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "data", "review.json"), "utf8"));
  const so = reg.signoff || {};
  const signed = !!(String(so.signedBy || "").trim() && so.signedAt && so.decision);
  if (!signed) {
    console.error("未签核：请先在 tools/data/review.json 填写 signoff.signedBy / signedAt / decision");
    process.exit(1);
  }
  if (so.decision === "rejected") {
    console.error("签核结论为 rejected，不转正");
    process.exit(1);
  }
  const readingsPath = path.join(OUT_DATA, "readings.json");
  const readings = JSON.parse(fs.readFileSync(readingsPath, "utf8"));
  if ((readings.review || {}).status !== "signed-off") {
    console.error("readings.json.review.status 不是 signed-off，请先运行 node tools/review-readings.js");
    process.exit(1);
  }

  const idxPath = path.join(OUT_DATA, "audio-index.json");
  const idx = JSON.parse(fs.readFileSync(idxPath, "utf8"));
  const before = `${idx.version} / ${idx.status}`;
  idx.version = "0.4.0-signed-tts";
  idx.status = "tts-signed";
  idx.note =
    `Tingting TTS 合成音（经审定人签核 ${so.signedAt}，非真人录音）；单字按拼音聚合共用文件（py:{拼音}），` +
    "差异集/多音词条用整词或同音字串合成；签核结论见 readings.json.review。";
  idx.signoff = {
    signedBy: so.signedBy,
    signedAt: so.signedAt,
    decision: so.decision,
    comment: so.comment || "",
    review: "docs/reading-review.md",
  };
  const text = JSON.stringify(idx);
  fs.writeFileSync(idxPath, text);
  fs.copyFileSync(idxPath, path.join(ASSET_DATA, "audio-index.json"));
  console.log(`音频转正：${before} → ${idx.version} / ${idx.status}`);
  console.log(`  审定人：${so.signedBy}（${so.signedAt}，${so.decision}）`);
  console.log("  已同步 tools/out/data 与 android assets；设置页「发音包」将显示「正式」");
}

main();
