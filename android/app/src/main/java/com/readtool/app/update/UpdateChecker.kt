package com.readtool.app.update

import android.content.Context
import com.readtool.domain.version.SemVer

/**
 * 「要不要更新」的唯一判定点。只有两个输入：本机 versionName、GitHub 上的最新 tag。
 */
class UpdateChecker(
    private val context: Context,
    private val prefs: UpdatePrefs,
) {

    sealed interface Outcome {
        data object Skipped : Outcome
        data object UpToDate : Outcome
        data class New(val info: ReleaseInfo) : Outcome
        data class Failed(val error: UpdateError) : Outcome
    }

    fun localVersion(): String = runCatching {
        context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "0.0.0"
    }.getOrDefault("0.0.0")

    /**
     * @param force 用户主动点「检查更新」时为 true，忽略 6h 节流。
     *        自动检查失败不打扰用户，只记进「关于」页（见方案 §3）。
     */
    fun check(force: Boolean): Outcome {
        val now = System.currentTimeMillis()
        if (!force && now - prefs.lastCheckAt < CACHE_MS) return Outcome.Skipped

        val outcome = when (val r = GitHubReleases.latest()) {
            is GitHubReleases.Result.Err -> Outcome.Failed(r.error)
            is GitHubReleases.Result.Ok -> {
                prefs.latestTag = r.info.tag
                if (SemVer.isNewer(r.info.tag, localVersion())) Outcome.New(r.info) else Outcome.UpToDate
            }
        }
        prefs.lastCheckAt = now
        prefs.lastResult = when (outcome) {
            is Outcome.Failed -> "fail:${outcome.error.code}"
            is Outcome.New -> "new:${outcome.info.tag}"
            else -> "no_update"
        }
        return outcome
    }

    private companion object {
        const val CACHE_MS = 6L * 60 * 60 * 1000
    }
}
