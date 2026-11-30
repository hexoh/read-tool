#!/usr/bin/env bash
# 从 CHANGELOG.md 里抽出某个版本的正文，供 GitHub Release 使用。
#
# 用法：
#   bash tools/extract-release-notes.sh v1.2.0        # 也接受 1.2.0
#   bash tools/extract-release-notes.sh 1.2.0 CHANGELOG.md
#
# 抽出的是 `## [x.y.z] - YYYY-MM-DD` 到下一个 `## [`（或文末 compare 链接块）
# 之间的内容，去掉版本间的 `---` 分隔线和尾部空行。
#
# 抽不到内容时以非 0 退出：宁可这次发版失败，也不要发一个空正文的 Release
# ——空正文不会报警，只会等人来问「为什么发布页什么都没有」。

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CHANGELOG="${2:-$ROOT/CHANGELOG.md}"

VER="${1:-}"
if [ -z "$VER" ]; then
  echo "用法: $0 <版本|tag> [CHANGELOG 路径]" >&2
  exit 2
fi
VER="${VER#v}"

if [ ! -f "$CHANGELOG" ]; then
  echo "找不到 $CHANGELOG" >&2
  exit 1
fi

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

if [ -z "${NOTES//[[:space:]]/}" ]; then
  {
    echo "CHANGELOG.md 里没有 [${VER}] 段落，Release 正文会是空的。"
    echo "发版前先把它切出来：把 [Unreleased] 改成 ## [${VER}] - $(date +%Y-%m-%d)，提交后再打 tag。"
  } >&2
  exit 1
fi

printf '%s\n' "$NOTES"
