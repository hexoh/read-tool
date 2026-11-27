## What this PR does

<!-- One or two sentences on the change and its motivation. Link issues with Fixes #123 / Refs #123. -->

Related issue: `Fixes #`

## Type of change

- [ ] `feat` new feature
- [ ] `fix` bug fix
- [ ] `data` readings / glyphs / word lists / audio
- [ ] `refactor` no behavior change
- [ ] `docs` documentation
- [ ] `test` tests
- [ ] `ci` workflows and builds
- [ ] `chore` everything else

## Areas touched

<!-- Tick every affected module so reviewers know the regression surface. -->

- [ ] OCR (boxes / reading order / correction)
- [ ] Reading resolution (polyphones / old vs. current / context)
- [ ] Pronunciation and audio
- [ ] Character card and glyphs (Simplified / Traditional / variants)
- [ ] UI and readability (font size, tap targets)
- [ ] Character notebook / history / lookup
- [ ] In-app update and versioning
- [ ] Build, signing and CI
- [ ] Docs only, no runtime impact

## Verification

```bash
cd android && ./gradlew :domain:test    # must be green
cd android && ./gradlew assembleDebug   # must compile
python3 tools/ocr/verify_ocr.py         # required if OCR models or parameters changed
```

- [ ] Unit tests pass (`./gradlew :domain:test`, 19 cases today)
- [ ] `assembleDebug` compiles
- [ ] Manually verified on a device or emulator (arm64 / API 33)
- [ ] OCR touched: ran one horizontal and one vertical sample, boxes and order did not regress

Manual steps and results:

<!-- Say where you tapped and what you saw. For UI changes, attach a screenshot or screen recording. -->

## Product red lines (docs/feature.md §4)

- [ ] **B-01 No guessed readings** — no model inference for polyphones outside the variant set
- [ ] **B-02 No hidden readings** — never present one reading while suppressing knowledge of others
- [ ] **B-03 Original text unchanged** — no silent Simplified/Traditional substitution; results stay comparable with the photo
- [ ] **B-04 No silent failures** — missing audio / permission / results always produce an explicit message
- [ ] **B-05 No scripture text** — no scripture content, library or sermon material introduced
- [ ] **B-06 No promise of perfection** — uncertain results still show confidence or a quality warning
- [ ] **B-07 No image uploads** — no new networking, no analytics SDK
- [ ] **B-08 User corrections preserved** — nothing overwrites or rolls back manual edits

## Data change checks (tick "not applicable" or confirm each)

- [ ] Not applicable — no data changes
- [ ] Did not run `tools/build-data.js` (it would overwrite the 15,444-character lexicon with the 686-character baseline)
- [ ] Did not pass `--force` to the legacy `build_audio.py` (it would rebuild the 15,600-entry index down to 826)
- [ ] Both sides committed and identical: `tools/out/data|audio` **and** `android/app/src/main/assets/`
- [ ] Reading changes cite a source (dictionary / edition / page / checkable link)
- [ ] Any new or replaced asset (image, recording, font) is properly licensed

## Documentation

- [ ] Not applicable
- [ ] Updated the relevant spec under `docs/`
- [ ] Mirrored in both `README.zh-CN.md` and `README.md` (Chinese is the source; structures stay in sync)
- [ ] Added a line under `[Unreleased]` in `CHANGELOG.md`

## Author confirmation

- [ ] No keys, `keystore.properties`, `*.jks`, `local.properties` or any Secrets committed
- [ ] Did not hand-edit `versionName` / `versionCode` in `build.gradle.kts` (the tag is the single source of truth)
- [ ] Rebased onto the latest `main`; history stays linear
- [ ] Agree to license this contribution under the [MIT License](../LICENSE)
- [ ] Have read and follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

---

<!-- First-time contributor? Say so here — tell us where you'd like more guidance. -->
