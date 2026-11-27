# Contributing

Thanks for helping out. This is an **on-device reading tool for Simplified / Traditional Chinese and classical texts**, and it
does one thing: characters and how they are pronounced.

- It ships no scripture text of any kind (red line B-05)
- It never guesses a reading — a modern reading is better than an invented one (B-01)
- It never silently converts between Simplified and Traditional (B-03)

**Read these three before writing code**: [README.md](../README.md) (capabilities and limits),
[docs/feature.md §4](../docs/feature.md) (red lines B-01~B-08), [docs/release.md](../docs/release.md) (packaging and releases).

> A change that crosses a red line will not be merged even if it improves a metric. Open an issue to discuss first rather
> than writing code first.

---

## 1. Where help is most valuable

| Type | Notes | Entry point |
| --- | --- | --- |
| **Reading / glyph corrections** | Missing old readings, wrong polyphone annotations, wrong Simplified–Traditional mappings. **This is the core value of the project — the most welcome contribution** | [Data correction form](ISSUE_TEMPLATE/data_issue.yml) |
| Real-device and sample reports | Recognition quality on low-end phones, vertical woodblock pages | [Bug report form](ISSUE_TEMPLATE/bug_report.yml) |
| Feature proposals | Must come with a scenario and acceptance criteria | [Feature request form](ISSUE_TEMPLATE/feature_request.yml) |
| Code and docs | See the workflow from §4 | Open a PR directly |
| Security issues | **Do not open a public issue** | [SECURITY.md](SECURITY.md) |

Not accepted: scripture text or sermon content, unauthorized voice recordings or scans, and any change that uploads user data.

---

## 2. Environment setup

Requirements: **JDK 21**, Android SDK (compileSdk 35 / build-tools 35.0.0), Gradle Wrapper 8.9.

On a new machine, run the self-check first:

```bash
./tools/doctor.sh          # checks JDK / SDK / signing setup
```

Two machine-specific settings, neither of which is committed:

- `android/gradle.properties` → do **not** put `org.gradle.java.home` here (it breaks CI). To pin JDK 21 locally, put it in
  `~/.gradle/gradle.properties`
- `android/local.properties` → `sdk.dir` pointing at your Android SDK (create it locally)

Dependencies resolve through Aliyun mirrors (`android/settings.gradle.kts`); no proxy needed.

---

## 3. Build and test

```bash
cd android
./gradlew :domain:test      # domain unit tests, 19 cases today — must be green in every PR
./gradlew assembleDebug     # app/build/outputs/apk/debug/app-debug.apk
```

- `debug` bundles arm64-v8a + x86_64 (runs on emulators); `release` is arm64-v8a only.
- If you touch OCR models or parameters, also run `python3 tools/ocr/verify_ocr.py` for horizontal / vertical regression.
- If you touch the UI, attach a screenshot from an emulator (arm64 / API 33) or a physical device.

---

## 4. Branches and commits

1. Fork, or branch from `main`, named `<type>/<short-description>` — e.g. `fix/vertical-ocr-order`, `data/readings-bore`.
2. One PR, one concern; keep refactors separate from behavior changes.
3. Commit subjects follow `<type>: <description>`, matching existing history, first line ≤ 72 characters:

| Type | Use for |
| --- | --- |
| `feat` | New feature |
| `fix` | Bug fix |
| `data` | Lexicon / readings / word lists / audio changes |
| `docs` | Documentation |
| `refactor` | Refactor with no behavior change |
| `test` | Tests |
| `ci` | Workflows and builds |
| `chore` | Everything else |

4. Keep history linear: rebase onto the latest `main` and resolve conflicts yourself.

---

## 5. Data change rules (read before touching data)

Data flows: `tools/data/*.json → build scripts → tools/out/{data,audio} → manual copy → android/.../assets/`

- ⚠️ **Do not run `tools/build-data.js`.** It only rebuilds the 686-character baseline and would overwrite the
  15,444-character lexicon. The script has a guard that aborts on regression. For day-to-day reading and word-list edits,
  edit the json under `tools/out/data/` and copy it into `android/app/src/main/assets/data/`.
- ⚠️ **Do not pass `--force` to the legacy `tools/audio/build_audio.py`.** It would rebuild `audio-index.json` from the
  826-entry baseline and destroy the 15,600-entry index. The current audio path is `build_by_pinyin.py`.
- After editing, sync both sides. A PR must contain both the `tools/out/` change and the matching `assets/` change,
  otherwise the app and the source data disagree:

```bash
cp -R tools/out/data/.  android/app/src/main/assets/data/
cp -R tools/out/audio/. android/app/src/main/assets/audio/
```

- **Every reading change needs a source**: dictionary, edition, page number, or a checkable link. Readings without a
  source are rejected — same reason as red line B-01: a reading must not be a guess.
- Audio: clips are currently `draft-tts`. Licensing must be confirmed and `docs/audio-pack.md` updated before any
  human recording replaces them.

---

## 6. Code conventions

- Kotlin + Compose; 4-space indent, follow the surrounding style, no unrelated reformatting.
- `domain/` is a **pure Kotlin layer with zero Android dependencies** — do not add `android.*` or third-party libraries there.
- New reading or context logic belongs in `domain/`; the UI layer only renders.
- Put strings in `res/values/strings.xml` instead of hardcoding them in Compose.
- Comments and docs are in Chinese (consistent with `docs/`); keep log and exception messages short and free of user
  content or image paths.
- No new networking, analytics SDKs or permissions. If you believe one is required, discuss it in an issue first (B-07).

---

## 7. Never commit

- `android/keystore.properties`, `*.jks`, `*.keystore`, `local.properties`
- Any key, password, token, or GitHub Secret
- Scripture text, scans, photos of other people, unauthorized voice recordings
- Machine caches such as `~/.gradle`, or `build/` output

---

## 8. Documentation rules

- **Chinese is the source**: `docs/` and `README.zh-CN.md` are authoritative; `README.md` is the English mirror.
- Any change to `README.zh-CN.md` must be mirrored in `README.md` (same structure; keep the centered title block and the
  language switcher).
- Version numbers do not live in `build.gradle`: `versionName` comes from the tag and `versionCode` is derived by CI. Do not
  edit them by hand in a PR.
- Noticeable behavior changes get a line under `[Unreleased]` in `CHANGELOG.md`.

---

## 9. Opening a PR

Fill in the [PR template](pull_request_template.md) and confirm each check. Review looks at three things:

1. Does it cross a product red line (B-01~B-08)?
2. Do tests pass, and are both sides of a data change synced?
3. Does it add networking, permissions, or unlicensed material?

Merging keeps history linear (squash or rebase). Reply once after addressing review comments so nothing gets lost.

---

## 10. License

This project is under the [MIT License](../LICENSE). By opening a PR you agree to license your contribution under the same
terms, and confirm the content is original or properly licensed — fonts, icons, recordings and sample images included.

---

## 11. Conduct and communication

- Participation means agreeing to [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- Critique the work, not the person. When readings disagree, **sources** and **whether users end up reading it correctly**
  decide — not opinion.
- Security matters go through the private channel: [SECURITY.md](SECURITY.md).
