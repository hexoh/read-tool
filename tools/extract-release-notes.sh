#!/usr/bin/env bash
# 生成 GitHub Release 正文。取值顺序：
#
#   1. CHANGELOG.md 里的 `## [x.y.z]` 手写段落 —— 有就用它（重要版本可精修措辞）
#   2. 没有手写段落时，按 Conventional Commits 从前一个 tag 到本 tag 的提交自动整理
#      （feat→Added / fix→Fixed / perf、refactor、docs、ci 等→Changed）
#   3. 两者都没有内容 → 非 0 退出（空正文的 Release 不会报警，只会等人来问
#      「为什么发布页什么都没有」）
#
# 所以发版不必再手动切 CHANGELOG：日常版本推 tag 即可，正文自动出。
#
# 用法：
#   bash tools/extract-release-notes.sh v1.2.0              # 也接受 1.2.0
#   bash tools/extract-release-notes.sh 1.2.0 CHANGELOG.md  # 指定 CHANGELOG 路径
#
# 本地预览不受影响（只打印，不改任何文件）。

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CHANGELOG="${2:-$ROOT/CHANGELOG.md}"

VER="${1:-}"
if [ -z "$VER" ]; then
  echo "用法: $0 <版本|tag> [CHANGELOG 路径]" >&2
  exit 2
fi
VER="${VER#v}"

# ---------- 1. 手写段落 ----------
NOTES=""
if [ -f "$CHANGELOG" ]; then
  NOTES="$(
    awk -v ver="$VER" '
      # 版本标题：`## [1.2.0] - 2026-11-30` 或 `## [1.2.0]`
      $0 == "## [" ver "]" || index($0, "## [" ver "] ") == 1 { inside = 1; next }
      inside && /^## \[/ { exit }               # 下一个版本，收尾
      inside && /^\[[^]]+\]:/ { exit }          # 文末的 compare 链接块
      inside && /^---[[:space:]]*$/ { next }    # 版本之间的分隔线不要
      inside { line[++n] = $0 }
      END {
        while (n > 0 && line[n] ~ /^[[:space:]]*$/) n--   # 去掉尾部空行
        s = 1
        while (s <= n && line[s] ~ /^[[:space:]]*$/) s++   # 去掉标题下的空行
        for (i = s; i <= n; i++) print line[i]
      }
    ' "$CHANGELOG"
  )"
fi

if [ -n "${NOTES//[[:space:]]/}" ]; then
  printf '%s\n' "$NOTES"
  exit 0
fi

# ---------- 2. 自动从提交生成 ----------
if ! git -C "$ROOT" rev-parse --git-dir >/dev/null 2>&1; then
  echo "CHANGELOG.md 里没有 [${VER}] 段落，且 $ROOT 不是 git 仓库，无法自动生成。" >&2
  exit 1
fi

# 浅克隆看不到历史与旧 tag，自动生成会悄悄只剩 1 条提交 —— 直接拦住，别发出残缺正文
if [ "$(git -C "$ROOT" rev-parse --is-shallow-repository 2>/dev/null || echo false)" = "true" ]; then
  echo "当前是浅克隆（shallow），看不到上一个 tag 和历史提交，自动生成的正文会残缺。" >&2
  echo "请在 checkout 步骤设置 fetch-depth: 0，或本地执行 git fetch --unshallow。" >&2
  exit 1
fi

# 有 tag 就用 tag，没有（本地预览未打 tag 的版本）就用 HEAD
if git -C "$ROOT" rev-parse -q --verify "refs/tags/v$VER" >/dev/null 2>&1; then
  END_REF="v$VER"
else
  END_REF="HEAD"
fi

# 前一个 tag：可达当前提交、按版本号排序、排除自己
PREV_TAG="$(
  git -C "$ROOT" tag --merged "$END_REF" --list 'v*' --sort=-v:refname 2>/dev/null \
    | grep -vx "v$VER" | head -n 1 || true
)"
if [ -n "$PREV_TAG" ]; then
  RANGE="$PREV_TAG..$END_REF"
else
  RANGE="$END_REF"
fi

RAW="$(git -C "$ROOT" log --no-merges --pretty=format:'%s' "$RANGE" 2>/dev/null || true)"

added=()
changed=()
fixed=()
removed=()
security=()

while IFS= read -r subject; do
  [ -z "$subject" ] && continue
  case "$subject" in
    Merge\ *|Revert\ \"Merge*) continue ;;
  esac

  text="$subject"
  bucket="changed"
  if [[ "$subject" =~ ^([A-Za-z]+)(\([^\)]*\))?(!)?:[[:space:]]*(.*)$ ]]; then
    type="$(printf '%s' "${BASH_REMATCH[1]}" | tr '[:upper:]' '[:lower:]')"
    text="${BASH_REMATCH[4]}"
    [ -z "$text" ] && continue
    case "$type" in
      feat|feature)        bucket="added" ;;
      fix|bugfix)          bucket="fixed" ;;
      revert|remove|drop)  bucket="removed" ;;
      security)            bucket="security" ;;
      *)                   bucket="changed" ;;
    esac
  fi

  case "$bucket" in
    added)    added+=("$text") ;;
    fixed)    fixed+=("$text") ;;
    removed)  removed+=("$text") ;;
    security) security+=("$text") ;;
    *)        changed+=("$text") ;;
  esac
done <<< "$RAW"

TOTAL=$(( ${#added[@]} + ${#changed[@]} + ${#fixed[@]} + ${#removed[@]} + ${#security[@]} ))

if [ "$TOTAL" -eq 0 ]; then
  {
    echo "CHANGELOG.md 里没有 [${VER}] 段落，${RANGE} 范围内也没有可用的提交（已被 CI 拦截）。"
    echo "处理方法：在 CHANGELOG.md 里手写 ## [${VER}] - $(date +%Y-%m-%d) 段落，或确认 tag 打在了有提交的提交上。"
  } >&2
  exit 1
fi

{
  printf '_Auto-generated from commits in `%s` (no hand-written `## [%s]` section in CHANGELOG.md)._\n' "$RANGE" "$VER"
  if [ "${#added[@]}" -gt 0 ]; then
    printf '\n### Added\n\n'
    printf -- '- %s\n' "${added[@]}"
  fi
  if [ "${#changed[@]}" -gt 0 ]; then
    printf '\n### Changed\n\n'
    printf -- '- %s\n' "${changed[@]}"
  fi
  if [ "${#fixed[@]}" -gt 0 ]; then
    printf '\n### Fixed\n\n'
    printf -- '- %s\n' "${fixed[@]}"
  fi
  if [ "${#removed[@]}" -gt 0 ]; then
    printf '\n### Removed\n\n'
    printf -- '- %s\n' "${removed[@]}"
  fi
  if [ "${#security[@]}" -gt 0 ]; then
    printf '\n### Security\n\n'
    printf -- '- %s\n' "${security[@]}"
  fi
}
