# Security Policy

This document explains how to report a security issue in read-tool **privately**, and what we commit to in return.

> **Please do not report security vulnerabilities through public issues.** A public issue exposes the problem to every
> user immediately, including anyone who would abuse it.
> Ordinary bugs, recognition errors and reading mistakes belong in the [issue templates](ISSUE_TEMPLATE/), not here.

---

## 1. Supported versions

Version numbers come from git tags (`vX.Y.Z`); the Android build additionally derives `versionCode` (`v1.2.0 → 10200`).

| Version | Security updates |
| --- | --- |
| Latest release | ✅ Fixed |
| Previous minor version | ⚠️ High severity only |
| Older versions / self-built APKs | ❌ Not guaranteed |

> Maintainer: once the first tag is published, replace the first row with that specific version. The repo has no tags yet,
> so `main` is currently a development branch.
> `[TO FILL: first public version number]`

---

## 2. How to report

| Channel | When to use | Where |
| --- | --- | --- |
| **GitHub private vulnerability report** (preferred) | Any security issue | Repo → Security → Advisories → [Report a vulnerability](https://github.com/hexoh/read-tool/security/advisories/new) |
| Email | When GitHub is not an option | `[TO FILL: security contact email]` |

For email, use a subject like `[SECURITY] short description`, and state whether you need an encrypted reply (PGP key welcome).

### 2.1 What to include

1. **Affected version** — APK filename or release tag (`vX.Y.Z`), plus `versionCode`.
2. **Environment** — device model, Android version, ABI (arm64-v8a / x86_64), emulator or physical device.
3. **Category** — closest match from §3.
4. **Reproduction steps** — the full path from a cold start; say where any file came from (bundled sample vs. your own photo).
5. **Impact** — what can be read, what can be changed, and whether user interaction is required.
6. **Evidence** — log excerpts, screenshots, PoC. **Do not attach full scripture text, photos of other people, or any
   personal data**; crop or substitute a self-made sample where necessary.
7. **Disclosure status** — whether you have told anyone else, and any planned public disclosure date.

---

## 3. Risks we care about

This is an **on-device only** app: no accounts, no image uploads, no network content. The attack surface therefore sits in
two places — **local data** and the **update chain**.

| Category | Concrete cases |
| --- | --- |
| Update chain | Bypassing sha256 / signature verification, downgrade attacks, forged release assets, hijacked update endpoint |
| Signing & keys | Leaked keystore, `keystore.properties`, or GitHub Secrets (`KEYSTORE_BASE64` / `STORE_PASSWORD` / `KEY_ALIAS` / `KEY_PASSWORD`); secrets ending up in build output |
| Local data | Path traversal in `assets` or `cacheDir`; malformed json (lexicon / readings / confusables) causing crashes or out-of-bounds access |
| Privacy | Any background upload, undisclosed image egress, or image paths / page text appearing in logs (red line B-07) |
| Permissions & intents | Camera / gallery / installer intents being hijacked or injected by another app |
| Dependencies & CI | Vulnerable third-party libraries, poisoned Actions, build artifacts that do not match the source |

**Out of scope** (use a normal issue instead of the private channel):

- Known upstream issues in PaddleOCR PP-OCRv6 or ONNX Runtime — report them upstream; we will follow with upgrades.
- Content and compliance questions: shipping no scripture text is deliberate (red line B-05), not a vulnerability.
- Audio licensing or audio quality — see [Known limitations](../README.md#8-known-limitations) and `docs/audio-pack.md`.
- Anything that requires physical access, a rooted device, or pre-existing malware.
- Social engineering, spam, and purely theoretical reports without a plausible path.

---

## 4. Our process

| Stage | Target | Notes |
| --- | --- | --- |
| Acknowledge | Within 3 business days | Reply in the private channel with a tracking reference |
| Initial assessment | Within 7 business days | Severity and in-scope determination |
| Fix and verify | Typically ≤ 30 days, by severity | High severity first; releases follow the tag flow in `docs/release.md` |
| Public disclosure | After the fixed release ships | Credit and timing agreed with you |

> Maintainer: the targets above are suggestions — adjust them to your actual availability. `[TO FILL: maintainer availability]`

Severity, simplified:

- **High** — replace the installed package without user awareness, read arbitrary files, exfiltrate user images.
- **Medium** — requires specific interaction, or only corrupts single-page data (e.g. silent Simplified/Traditional
  substitution, red line B-03).
- **Low** — limited disclosure, debug builds only, or rooted devices only.

### 4.1 Coordinated disclosure

We follow **coordinated disclosure**: details go public after a fixed release. If you want to publish earlier, talk to us
first. If we have neither fixed the issue nor explained why within 90 days, you may disclose on your own — we will not
hold that against you.

### 4.2 Credit

With your consent, we credit you in the release notes or under the "Security" heading of `CHANGELOG.md`
(name, handle, or anonymous — your choice).

---

## 5. Maintainer checklist (before every release)

- [ ] `android/keystore.properties`, `*.jks` and `local.properties` are not committed (`.gitignore` covers them)
- [ ] `android/gradle.properties` contains no machine-specific paths such as `org.gradle.java.home`
- [ ] The release ships both `readtool-<version>.apk` and `.apk.sha256`, and the in-app update check passes
- [ ] New dependencies have verified licenses and provenance; no SDK that phones home was introduced
- [ ] No keys, passwords or real scripture photos pasted into the repo, issues or PRs

If a key does leak: **rotate it immediately** (GitHub Secrets / password manager) and evaluate a re-release per
`docs/release.md §1.3.1`. The signing key itself cannot be rotated — a published key that changes breaks upgrade paths for
existing installs, which makes a leak a top-priority incident.

---

## 6. Related documents

- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)
- Community behavior: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- Releases and signing: [docs/release.md](../docs/release.md)
- Product red lines (including "no unauthorized image upload", B-07): [docs/feature.md §4](../docs/feature.md)
