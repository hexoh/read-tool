# Changelog

**Format**: based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), with sections Added / Changed / Fixed / Removed / Security.
**Versioning**: git tags (`vX.Y.Z`) are the single source of truth. CI derives `versionName` and `versionCode` from the tag
(`v1.2.0 → 10200`).
**How to update**: put unreleased work under `[Unreleased]`; at release time turn that block into
`## [x.y.z] - YYYY-MM-DD` and tag per `docs/release.md`.

---

## [Unreleased]

---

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
