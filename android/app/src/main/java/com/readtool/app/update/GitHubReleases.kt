package com.readtool.app.update

import android.util.Log
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** 一次发布的全部信息 —— 字段直接对应 GitHub Releases API 的返回 */
data class ReleaseInfo(
    val tag: String,
    val version: String,
    val notes: String,
    val apkUrl: String,
    val apkSize: Long,
    val sha256Url: String?,
    val pageUrl: String,
)

/**
 * 从 GitHub Releases 拉「最新一条」。不维护自建清单：
 * `tag_name` 就是版本、`body` 就是更新说明、`assets` 就是下载地址（见 docs/update-and-versioning.md §2.3）。
 *
 * 注意 `/releases/latest` 会自动排除 draft 与 prerelease —— 这也是发版出问题时的止血开关。
 */
object GitHubReleases {

    const val REPO = "hexoh/read-tool"
    private const val API = "https://api.github.com/repos/$REPO/releases/latest"
    private const val PAGE = "https://github.com/$REPO/releases"
    private const val TAG = "UpdateApi"

    sealed interface Result {
        data class Ok(val info: ReleaseInfo) : Result
        data class Err(val error: UpdateError) : Result
    }

    fun latest(): Result {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(API).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8_000
                readTimeout = 8_000
                setRequestProperty("Accept", "application/vnd.github+json")
                setRequestProperty("User-Agent", "read-tool-android")
                setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
            }
            when (val code = conn.responseCode) {
                HttpURLConnection.HTTP_OK -> parse(conn.inputStream.bufferedReader().use { it.readText() })
                HttpURLConnection.HTTP_NOT_FOUND -> Result.Err(UpdateError.NOT_FOUND)
                403, 429 -> Result.Err(UpdateError.RATE_LIMITED)
                500, 502, 503, 504 -> Result.Err(UpdateError.NETWORK)
                else -> {
                    Log.w(TAG, "unexpected http $code")
                    Result.Err(UpdateError.NETWORK)
                }
            }
        } catch (e: IOException) {
            Log.w(TAG, "network failed", e)
            Result.Err(UpdateError.NETWORK)
        } catch (e: Exception) {
            Log.w(TAG, "unexpected", e)
            Result.Err(UpdateError.BAD_RESPONSE)
        } finally {
            runCatching { conn?.disconnect() }
        }
    }

    private fun parse(body: String): Result {
        return try {
            val root = JSONObject(body)
            val tag = root.optString("tag_name")
            if (tag.isBlank()) return Result.Err(UpdateError.BAD_RESPONSE)
            val assets = root.optJSONArray("assets") ?: org.json.JSONArray()
            var apkUrl = ""
            var apkSize = 0L
            var shaUrl: String? = null
            for (i in 0 until assets.length()) {
                val a = assets.optJSONObject(i) ?: continue
                val name = a.optString("name").lowercase()
                val url = a.optString("browser_download_url")
                when {
                    name.endsWith(".apk") -> {
                        apkUrl = url
                        apkSize = a.optLong("size")
                    }
                    name.endsWith(".apk.sha256") -> shaUrl = url
                }
            }
            if (apkUrl.isBlank()) return Result.Err(UpdateError.NO_APK)
            Result.Ok(
                ReleaseInfo(
                    tag = tag,
                    version = tag.removePrefix("v"),
                    notes = root.optString("body").trim(),
                    apkUrl = apkUrl,
                    apkSize = apkSize,
                    sha256Url = shaUrl,
                    pageUrl = root.optString("html_url").ifBlank { PAGE },
                )
            )
        } catch (e: Exception) {
            Log.w(TAG, "parse failed", e)
            Result.Err(UpdateError.BAD_RESPONSE)
        }
    }
}
