package com.readtool.app.update

import android.content.Context
import android.os.Build
import com.readtool.app.BuildConfig

/**
 * 「复制诊断信息」的内容。离线应用没有远程日志，这几行是排障的全部依据。
 * 不含图片、不含用户文本、不含设备标识（见 docs/update-and-versioning.md §8）。
 */
object Diagnostics {

    fun text(context: Context, prefs: UpdatePrefs, dataVersion: String): String = buildString {
        appendLine("识字 ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})")
        appendLine("构建 ${BuildConfig.BUILD_TIME}")
        appendLine("数据 $dataVersion")
        appendLine("上次检查 ${prefs.lastCheckText()}")
        if (prefs.lastResult.isNotBlank()) appendLine("结果码 ${prefs.lastResult}")
        appendLine("安装权限 ${if (ApkInstaller.canInstall(context)) "已授权" else "未授权"}")
        appendLine("仓库 ${GitHubReleases.REPO}")
        append("设备 Android ${Build.VERSION.RELEASE} (${Build.SUPPORTED_ABIS.firstOrNull() ?: "?"})")
    }
}

/**
 * GitHub 自动生成的发布说明带 markdown（`## What's Changed`、`* xxx by @yyy`）。
 * 目标用户看不得这些符号，这里做一次极简清洗，只留人话。
 */
fun plainNotes(body: String): String = body.lines()
    .map { it.trim() }
    .filter { it.isNotEmpty() }
    .map { line ->
        line.trimStart('#', '*', '-', ' ').trim()
            .replace(Regex("\\s+by\\s+@\\S+.*$"), "")
            .trim()
    }
    .filter { it.isNotEmpty() }
    .filter { !it.equals("What's Changed", ignoreCase = true) }
    .filter { !it.startsWith("Full Changelog", ignoreCase = true) }
    .take(6)
    .joinToString("\n")
