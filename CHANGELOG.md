# Changelog

**Format**: based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), with sections Added / Changed / Fixed / Removed / Security.
**Versioning**: git tags (`vX.Y.Z`) are the single source of truth. CI derives `versionName` and `versionCode` from the tag
(`v1.2.0 → 10200`).
**How to update**: put unreleased work under `[Unreleased]`; at release time turn that block into
`## [x.y.z] - YYYY-MM-DD` and tag per `docs/release.md`.

---

## [1.1.0] - 2026-12-24

### O-01 fills
- New `tools/audio/fill_missing_syllables.py`: fills 10 of the 52 polyphone secondary syllables that had no
  standalone clip — single-char tone-verified: 揣 chuǎi, 了 le, 撩 liāo, 咧 liě, 切 qiē, 啊 à; word-cut with
  energy-valley segmentation + F0 check: 着急→zháo, 横祸→hèng, 迫击炮→pǎi, 哪吒→né (钥匙→shi failed check, skipped)
- Writes `py:{syllable}` entries only (never overrides `c:{char}:any`), metadata in
  `tools/out/audio/py-missing-fill.json`; `build_by_pinyin.py` preserves fills on full rebuild
- `audio-index.json` → `0.5.0-signed-tts`, py entries 1280 → 1290, files 1544 → 1554 (9.72 MB)
- Audition page `tools/out/audio/o01-audition/index.html` (10 filled + candidates); O-01 52 → 42;
  review.json F-10 recorded, report regenerated (C13 = 42 non-blocking)

### Signed off / audio promoted
- Reading review signed off in `tools/data/review.json`: Allen He / 人工智能语音技术专家, 2026-12-23,
  `approved-with-changes` ("已逐条核对"); `readings.json.review` is now `signed-off`
- New `tools/promote-audio.js`: after sign-off, promotes `audio-index.json` from `draft-tts` to
  `tts-signed` (`v0.4.0-signed-tts`, Tingting TTS final, not human recordings) and syncs to assets
- `tools/review-readings.js`: report title/sections follow sign-off state; new non-blocking check C16
  (signed off but audio still draft); report regenerated as signed-off
- Settings screen shows auditor name/date and a signed-off note; `audioDraft` now treats any `draft*`
  status as draft

### Added

- P4 reading review: `tools/review-readings.js` runs mechanical, dictionary cross-check and audio-lookup
  checks, writes `tools/out/review/{report.md,report.json,signoff*.csv}` and embeds review state in
  `readings.json` (`stage: self-checked`, `status: pending-signoff` until an expert signs
  `tools/data/review.json`). Settings now shows a "读音复核" row
- `tools/audio/build_extra.py` re-records fixed variant-set TTS strings (7 clips) and synthesises
  whole-word clips for 108 entries whose in-word syllable had no `py:` audio and would otherwise fall
  back to the character's default reading (232 `w:` clips total, 9.66 MB)
- `tools/data/poly-extra.json` for manual reading supplements (了 liào, 澄 dēng, 好 hāo)
- `docs/reading-review.md` documents the review workflow, findings and sign-off process

- P4 audio audit fixes: classical entries 序属 xù zhǔ → xù shǔ and 所识 suǒ zhì → suǒ shí
  (both had been mislabelled as "classical exceptions" in the review); dictionary-diff list 125 → 123
- Rebuilt 301 single-syllable clips whose TTS representative was a polyphone read with another
  reading (`mù` via 牟 → móu made 暮 sound "mo"; `wèi` via 为 → wéi; `liǎo` via 了 → le; `liáo` via 撩 → liāo;
  `bèi` via 背 → bēi). New `tools/audio/rebuild_syllables.py` ranks candidates by character frequency,
  prefers single-reading characters and verifies the synthesized F0 tone contour; mapping stored in
  `tools/out/audio/py-rep-selection.json` and honoured by `build_by_pinyin.py`. 67 over-eager rare-char
  replacements reverted by `tools/audio/revert_rare_reps.py`
- `tools/data/char-freq.json` (character frequency proxy from the pinyin-pro dictionary)
- Phrase matching no longer stops at line/column boundaries: `ReadingResolver.matchPhrase` joins all
  lines of the same block in reading order first, so entries like 潦水/序属 still match when wrapped

### Fixed

- Audio priority in `ReadingResolver`: `py:{syllable}` now precedes `c:{char}:{variant}`, fixing 17 word
  positions where a variant-set character (率/应/给/塞) played the wrong reading inside a word
- TTS homophone strings for 释迦牟尼 (牟→谋), 执著 old reading (着→酌), 斗姆 (斗→抖) and 无为 (为→围)
- Zhuyin for j/q/x + üe/üan/ün syllables (jue/que/xue were treated as `u` finals and returned empty);
  fixes 21 polyphone readings and 7 primary readings (决 却 确 学 绝 觉 诀)
- Tone sandhi in 5 modern entries normalised to base tones (一晃, 一觉, 供不应求, 不在乎, 禁不住)
- P4 review findings recorded in `tools/out/review/report.md` (52 polyphone syllables still lack a
  standalone clip; 7 interjection readings have no zhuyin; expert sign-off still pending)

## [1.0.1] - 2026-12-23

### Fixed

- Fix #1 bug
- Adjusted button display and width, and addressed an issue where some pages would scroll
- Release notes now come from this file: `tools/extract-release-notes.sh` copies the matching
  `## [x.y.z]` section into the GitHub Release body, replacing `generate_release_notes` (which only
  listed commit titles — the first release ended up with nothing but a `Full Changelog` link).
  A missing section fails the build instead of publishing an empty release page
- Release notes no longer need hand-editing on every release: without a `## [x.y.z]` section,
  `tools/extract-release-notes.sh` now groups commits since the previous tag by Conventional Commit
  prefix (`feat` → Added, `fix` → Fixed, docs/ci/refactor/… → Changed). Hand-written sections
  still take precedence

---

## [1.0.0] - 2026-11-30

首次公开发布。Android 端首发包，arm64-v8a，minSdk 26。

### Added

- **Photo-based reading**: system camera or gallery import → on-device OCR → results page, verified end to end on an
  emulator (arm64 / API 33)
- **On-device OCR**: PP-OCRv6 small (det 9.4MB + rec 20MB) ONNX inference, vertical-text recognition, character-level boxes,
  photo underlay with box overlay for calibration
- **Tap-to-pronounce**: nearest box-center hit testing, tap-to-interrupt, SoundPool playback with TTS fallback
- **Character card**: glyph / pinyin / zhuyin / radical and stroke count / Unicode / missing-audio hint
- **Three-tier reading resolution**: entry → single-character variant set → modern reading, never empty; polyphones stack
  old and current readings
- **Block-level context judging**: weighted evidence with conservative thresholds, using neighboring characters
- **Look-alike correction**: word list plus look-alike table constraints, with per-character confidence hints
- **Simplified / traditional / variant three-way view**: the original glyph is never lost, no silent substitution
- **Read-aloud**: sequential playback, follow-along highlight, 0.5–1.5x speed, toast when audio is missing
- **Local memory**: correction memory, character notebook, capture history, single-character lookup
- **In-app updates**: GitHub Releases check on cold start (6h throttle), download, sha256 and signature verification,
  hand-off to the system installer
- **Version handling**: SemVer parsing and comparison (`domain/version/SemVer.kt`)
- **Data assets**: 15,444-character lexicon, 20,167 general readings, 1,436 m4a clips (8.9 MB), 105 reading-variant entries
  plus 16 variant characters
- **Brand assets**: app icon, adaptive icon, splash screen, and `design/preview.html`
- **Tooling**: GitHub Actions builds, signs and publishes a release on tag push; `tools/doctor.sh` for new-machine checks
- **Docs**: six specs under `docs/` (requirements and red lines, UI, brand, audio pack, releases, auto-update)

### Changed

- The former `README.md` was renamed to `README.zh-CN.md`; the English README is now the default `README.md`

### Community

- Community files: `.github/SECURITY.md`, `.github/CONTRIBUTING.md`, `.github/CODE_OF_CONDUCT.md`, `CHANGELOG.md`,
  `.github/CODEOWNERS`
- Issue forms: bug report, feature request, reading / glyph data correction, plus a picker (`config.yml`) with private
  vulnerability reporting and documentation links
- Pull request template with product red-line and data-sync checks
- Bilingual README: `README.zh-CN.md` (Chinese, authoritative) and `README.md` (English mirror), with centered title and
  language switcher

### Known limitations

- Most of the 15,444 readings are fallbacks and unaudited; old readings for rare and Buddhist-scripture characters are
  under-covered
- Audio is synthesized Tingting draft audio (`draft-tts`): homophones are identical and there is no LUFS loudness
  normalization
- Occasional look-alike misreads (`般→股`, `觀→覲`); word-list correction only applies to runs of 4+ characters
- Recognition takes roughly 2–3 seconds, slightly above the early ≤2s target
- The character card has no word-level definitions (spec question Q-2 is open; treated as out of scope)

---

[Unreleased]: https://github.com/hexoh/read-tool/compare/v1.0.1...HEAD
[1.0.1]: https://github.com/hexoh/read-tool/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/hexoh/read-tool/releases/tag/v1.0.0
