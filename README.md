<div align="center">

# 识字 / Read-Tool

Snap a page, tap any character to hear it read aloud — or look up a single character.
**This app ships no scripture text of any kind.** It does exactly one thing: characters and how they sound. Think of it as a literacy tool for Traditional Chinese and classical texts.

It is an **Android native app** (Kotlin + Compose + CameraX + ONNX Runtime).
The whole chain — on-device OCR, camera capture, pronunciation — has been verified end to end on an emulator (arm64 / API 33).

[English](README.md) · [简体中文](README.zh-CN.md)

</div>

---

## Why this app exists

My mother likes to read scriptures and other books in her spare time, but now and then she hits a character she doesn't know — and she can't look it up on a phone. Many of those characters are Traditional Chinese, too. So I built this app: it covers common Simplified and Traditional characters and doubles as a general literacy tool. Pronunciation is synthesized with TTS, so it sounds a little stiff.

Who it's for: elderly readers and primary-school kids.

## 1. Quick start

Requirements: **JDK 21**, Android SDK (compileSdk 35 / build-tools 35.0.0), Gradle Wrapper 8.9.

Two machine-specific settings must be changed when you switch machines:

- `android/gradle.properties` → `org.gradle.java.home` pointing at the local JDK 21
- `android/local.properties` → `sdk.dir` pointing at the local Android SDK (not tracked in git, create it locally)

```bash
cd android
./gradlew :domain:test          # domain logic unit tests (19 cases)
./gradlew assembleDebug         # outputs app/build/outputs/apk/debug/app-debug.apk
```

Dependencies come from Aliyun mirrors (`android/settings.gradle.kts`), no proxy needed.
`debug` bundles arm64-v8a + x86_64 (so it runs on emulators); `release` is arm64-v8a only (smaller).

---

## 2. Repository layout

```
android/                        ← the app itself, the only shipping artifact
  app/src/main/java/.../app/
    MainActivity.kt             entry point: system camera / gallery intents, OCR orchestration, screen state
    ui/                         Compose UI: splash / home / camera / results / lookup / character card / theme
    ocr/OcrEngine.kt            on-device OCR: detection + recognition + vertical-text handling + look-alike correction
    audio/SoundPlayer.kt        pronunciation playback (SoundPool, TTS as fallback)
    render/PageRenderer.kt      lays text out as a tappable page (vertical / horizontal)
    data/AppData.kt  Store.kt   reads assets / local persistence (correction memory, character notebook, history)
    update/                     in-app update: GitHub Releases check, download, sha256 + signature check, PackageInstaller
    ui/update/                  update card and update screen (intro → permission → progress)
  app/src/main/assets/
    models/                     PP-OCRv6 small: det 9.4MB + rec 20MB + keys.txt
    audio/{c,w}/                1,436 m4a clips (loaded at runtime)
    data/                       7 JSON data files (loaded at runtime)
  app/src/main/res/             theme, adaptive icon (mipmap-anydpi-v26), strings, FileProvider paths
  domain/src/main/kotlin/       pure-Kotlin domain layer (zero Android dependencies)
    ReadingResolver / ContextJudge / HitTest / Forms / Readings / Model
    version/SemVer.kt           version parsing and comparison (used by update checks)
  domain/src/test/              JUnit tests (19 cases)
  build.gradle.kts  settings.gradle.kts  gradle/  gradlew

tools/                          ← the "production line" for data and audio (skip unless you change data)
  data/                         the single hand-maintained source of truth
    readings.source.json        reading-variant set (old / current reading + source + TTS homophone string)
    variants.json               variant character groups
    demo.json                   sample page text (character grid + notes, no scripture)
  out/                          staging area for build output (see §5)
    data/                       the 7 JSON files, kept in sync with the app's assets/data
    audio/{c,w}/                1,436 m4a clips
  build-data.js                 generates baseline data → tools/out/data (⚠️ see §5)
  audio/build_by_pinyin.py      aggregates audio by pinyin (current main path)
  audio/build_audio.py          per-character audio generation (early version, kept for reference)
  ocr/verify_ocr.py             OCR pipeline regression check (Python + onnxruntime)
  make-keystore.sh              generates the release signing key and prints CI secrets
  doctor.sh                     checks local JDK / SDK / signing setup (run first on a new machine)
  package.json  package-lock.json

.github/workflows/
  android-release.yml           builds, signs and publishes a Release on tag push (see docs/release.md)

docs/                           ← specs and design notes (written in Chinese)
  feature.md                    requirements: FR-101~505, product red lines B-01~B-08
  ui-design.md                  UI spec (the palette is referenced by Theme.kt)
  brand.md                      icon and splash: mark geometry, color, usage, assets and export
  audio-pack.md                 audio index contract and promotion path
  release.md                    packaging and shipping: signing, secrets, local builds, new-machine checks
  update-and-versioning.md      auto-update plan: versioning rules, GitHub Releases check, download and install

design/                         ← brand assets (only when changing the icon; not part of daily work)
  logo/                         primary mark / foreground / monochrome / horizontal and vertical lockups (SVG masters)
  preview.html                  everything on one page: size ladder, desktop mask, splash screen, rejected drafts
  render-icons.sh               SVG → res/mipmap-*, store 512 icon, preview images
  store/ play-icon-512.png      store listing icon
  out/                          images for docs and previews (1024 mark, lockups)
```

> The specs under `docs/` are the 2026-11-16/17 planning versions; implementation diverged in places (e.g. the default reading policy).
> **When the docs and the code disagree, the code and this README win.**

> The web prototype (the old `app/` directory) and its tests have been removed; the repo holds only the Android app.

---

## 3. Feature overview

| Capability | Where it lives |
| --- | --- |
| Camera / gallery import → on-device OCR → results page, end to end | `ocr/OcrEngine.kt` + `MainActivity.kt` |
| Vertical / horizontal recognition, character-level boxes, photo underlay with box overlay for calibration | `OcrEngine.kt` + `ui/ResultScreen.kt` + `render/PageRenderer.kt` |
| Tap a character to hear it: nearest box-center hit test, tap-to-interrupt, TTS fallback | `domain/HitTest.kt` + `audio/SoundPlayer.kt` |
| Character card: glyph / pinyin / zhuyin / radical and stroke count / Unicode / missing-audio hint | `ui/CharCard.kt` |
| Polyphonic characters, stacked old/current readings, entry linkage | `domain/ReadingResolver.kt` |
| Read-aloud: sequential playback, follow-along highlight, 0.5–1.5x speed, toast when audio is missing | `ui/ResultScreen.kt` + `SoundPlayer.kt` |
| Three-tier reading resolution: entry → single-character variant set → modern reading (never empty) | `domain/ReadingResolver.kt` + `Readings.kt` |
| Block-level context judging (weighted evidence + conservative thresholds) | `domain/ContextJudge.kt` |
| Look-alike correction (word list + look-alike table constraints), per-character confidence hints | `OcrEngine.correctText()` + `confusables.json` |
| Simplified / traditional / variant three-way view | `domain/Forms.kt` |
| Local correction memory, character notebook, history, lookup | `data/Store.kt` + `ui/LookupScreen.kt` |

---

## 4. Data assets

| Item | Scale | Notes |
| --- | --- | --- |
| Lexicon `lexicon.json` | 15,444 characters | GB2312 level 1 + 2, plus BIG5 Traditional |
| General readings `pinyin.json` | 20,167 characters | fallback readings, unaudited |
| Audio pack | 1,436 m4a clips (8.9 MB) | 1,312 single characters (aggregated over 1,280 pinyin syllables) + 124 entries |
| Reading variants `readings.source.json` | 105 entries + 16 variant characters | the only manual entry point for old / current readings |
| Context term list `context-terms.json` | ritual 139 + formulas | chant phrases + correction evidence |
| Look-alike table `confusables.json` | 27 groups / 77 characters | **Android only**, hand-maintained, not script-generated |
| OCR models | det 9.4MB + rec 20MB | PP-OCRv6 small ONNX, Apache-2.0 |

> **Data status**: readings for the expanded lexicon and all audio are `draft-tts` (Tingting synthesis drafts),
> and the readings have not been reviewed by an auditing consultant. Promote them per `docs/audio-pack.md §6` before release.

---

## 5. Data and audio builds (read this before touching data)

Data flow:

```
tools/data/*.json  →  build scripts  →  tools/out/{data,audio}  →  manual copy  →  android/.../assets/
```

### 5.1 ⚠️ `build-data.js` only rebuilds the 686-character baseline

The current 15,444-character lexicon is the product of a later expansion and is **not** produced by `build-data.js`. Re-running it would overwrite the lexicon with the 686-character baseline. The script has a built-in guard that aborts on regression:

```
[已中止] 现有 lexicon 15444 字，本脚本将生成 686 字。
```

Only add `--force` if you genuinely intend to roll back to the baseline. **For day-to-day reading or word-list changes, edit the JSON under `tools/out/data/` directly.**

### 5.2 Audio

```bash
python3 tools/audio/build_by_pinyin.py --workers 6   # reads the lexicon, aggregates by pinyin, resumable
```

> `build_audio.py` is the early per-character version; it reads `tools/out/data/audio-plan.json` (826-entry baseline only).
> **Do not pass `--force`**: it would rebuild `audio-index.json` from that baseline list and knock the 15,600-entry index back to 826.

### 5.3 Syncing build output into the app

Build scripts write to `tools/out/`; the app reads `android/.../assets/`. Sync them by hand:

```bash
cp -R tools/out/data/.  android/app/src/main/assets/data/
cp -R tools/out/audio/. android/app/src/main/assets/audio/
# audio-plan.json is only for the old script; the app doesn't need it, so you can skip it
```

After changing OCR models or parameters, run `python3 tools/ocr/verify_ocr.py` for horizontal / vertical regression.

---

## 6. Tests

```bash
cd android && ./gradlew :domain:test     # 19 cases: reading resolution / reading order / context / glyph forms / hit testing
```

---

## 7. Packaging and releases

Pushing a `vX.Y.Z` tag builds, signs and publishes a Release automatically:

```bash
git tag v1.2.0 && git push origin v1.2.0
```

`versionName` comes from the tag, and `versionCode` is derived from it (`v1.2.0 → 10200`), with CI guaranteeing it is higher than the latest published one — hand-editing the version in `build.gradle` is unnecessary and CI won't honour it.
Each Release ships both `readtool-<version>.apk` and `.apk.sha256`, the latter used for in-app update verification.

The app can update itself too: on cold start it checks GitHub Releases once (throttled to 6h), shows a card on the home screen when a new version exists, then downloads → verifies the signature → hands off to the system installer. Design rationale in
**[docs/update-and-versioning.md](docs/update-and-versioning.md)**.

Signing-key setup (three ways to wire it in), GitHub Secrets, manual local builds, environment recovery after switching machines, and the `tools/doctor.sh` self-check are all documented in
**[docs/release.md](docs/release.md)**.

## 8. Known limitations

- **Reading review**: most of the 15,444 readings are fallbacks and have not been audited character by character; old readings for rare and Buddhist-scripture characters are under-covered.
- **Pronunciation**: draft TTS audio aggregated by pinyin — homophones sound identical; not human recordings, and no LUFS loudness normalization.
- **OCR look-alikes**: occasional confusion such as `般→股`, `罣→罢`, `觀→覲`, `自→目` — a limit of the tiny model. The word list plus look-alike table catch most cases but not all.
- **Word-list correction**: only applies to runs of 4+ characters with look-alike candidates; 3-character terms are skipped, so a low-probability miscorrection remains possible.
- **Photo history**: relies on temporary images in `cacheDir`; if the system clears them, reopening the camera screen falls back to manual entry.
- **Recognition latency**: roughly 2–3 seconds, slightly above the early ≤2s target.
- **Word-level definitions**: the character card has no definition section (spec question Q-2 is still open, treated as out of scope).

---

## 9. License and compliance

- On-device OCR: PaddleOCR PP-OCRv6 (Apache-2.0, free for commercial use) + ONNX Runtime (Apache-2.0).
- Audio is draft synthesis from the macOS built-in Tingting voice; licensing must be confirmed before swapping in human recordings.
- The app ships no scripture text and has no scripture library or search, to reduce risk around China's Internet Religious Information Service Permit.
- Detailed requirement boundaries and product red lines: `docs/feature.md §4`.

---

## 10. Contributing

| I want to… | Go to |
| --- | --- |
| Report a bug (crash / misrecognition / tapping a character does nothing) | [Bug report form](.github/ISSUE_TEMPLATE/bug_report.yml) |
| Correct a reading, glyph or audio clip | [Data correction form](.github/ISSUE_TEMPLATE/data_issue.yml) — most welcome; a source citation is required |
| Suggest a feature | [Feature request form](.github/ISSUE_TEMPLATE/feature_request.yml) (acceptance criteria required) |
| Send a code or docs PR | [CONTRIBUTING.md](.github/CONTRIBUTING.md) + [PR template](.github/pull_request_template.md) |
| Report a security issue | [SECURITY.md](.github/SECURITY.md) — **do not open a public issue** |

Project rules: documentation is Chinese-first — if you change `README.zh-CN.md`, update this file too; no change may
cross the product red lines B-01~B-08; licensing must be confirmed before replacing synthesized audio with human recordings.

