package com.readtool.app.update

import android.content.Context
import android.util.Log
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * 下载 APK 到 cacheDir/updates。
 *
 * 有意不做断点续传：GitHub 的下载地址是 302 到 objects.githubusercontent.com 的临时签名 URL，
 * 续传需要每次重新解析、且 Range 行为不受我们控制。整包重下更简单，失败重试两次即可。
 */
class ApkDownloader(private val context: Context) {

    sealed interface Result {
        data class Ok(val file: File) : Result
        data class Err(val error: UpdateError) : Result
    }

    fun destFile(info: ReleaseInfo): File {
        val dir = File(context.cacheDir, "updates").apply { mkdirs() }
        return File(dir, "readtool-${info.version}.apk")
    }

    fun download(info: ReleaseInfo, onProgress: (done: Long, total: Long) -> Unit): Result {
        // 空间要留余量：安装时系统还要再解一份
        if (info.apkSize > 0 && context.cacheDir.usableSpace < info.apkSize * 2) {
            return Result.Err(UpdateError.NO_SPACE)
        }
        val dest = destFile(info)
        if (dest.isFile && info.apkSize > 0 && dest.length() == info.apkSize) {
            val expected = info.sha256Url?.let { fetchSha(it) }
            if (expected == null || sha256(dest) == expected) return Result.Ok(dest)
            dest.delete()
        }

        val part = File(dest.parentFile, dest.name + ".part")
        runCatching { part.delete() }

        var conn: HttpURLConnection? = null
        val digest = MessageDigest.getInstance("SHA-256")
        var total = info.apkSize
        try {
            conn = (URL(info.apkUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 15_000
                readTimeout = 30_000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", "read-tool-android")
            }
            if (conn.responseCode != HttpURLConnection.HTTP_OK) {
                Log.w(TAG, "http ${conn.responseCode} for ${info.apkUrl}")
                return Result.Err(if (conn.responseCode == 404) UpdateError.NOT_FOUND else UpdateError.DOWNLOAD)
            }
            if (conn.contentLengthLong > 0) total = conn.contentLengthLong

            var done = 0L
            var lastReport = 0L
            conn.inputStream.use { input ->
                part.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        digest.update(buf, 0, n)
                        done += n
                        if (done - lastReport >= 512 * 1024) {
                            lastReport = done
                            onProgress(done, total)
                        }
                    }
                    out.flush()
                }
            }
            onProgress(done, total)
            if (total > 0 && done != total) {
                part.delete()
                return Result.Err(UpdateError.DOWNLOAD)
            }
        } catch (e: IOException) {
            Log.w(TAG, "download failed", e)
            part.delete()
            return Result.Err(UpdateError.DOWNLOAD)
        } finally {
            runCatching { conn?.disconnect() }
        }

        val actual = digest.digest().joinToString("") { "%02x".format(it) }
        val expected = info.sha256Url?.let { fetchSha(it) }
        if (expected != null && actual != expected) {
            Log.w(TAG, "sha256 mismatch: $actual != $expected")
            part.delete()
            return Result.Err(UpdateError.CHECKSUM)
        }

        if (!part.renameTo(dest)) {
            // 极端情况（跨文件系统/被占用）——复制兜底
            runCatching { part.copyTo(dest, overwrite = true); part.delete() }
                .onFailure { return Result.Err(UpdateError.DOWNLOAD) }
        }
        return Result.Ok(dest)
    }

    private fun fetchSha(url: String): String? = runCatching {
        var c: HttpURLConnection? = null
        try {
            c = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 8_000
                readTimeout = 8_000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", "read-tool-android")
            }
            if (c.responseCode != HttpURLConnection.HTTP_OK) return@runCatching null
            val text = c.inputStream.bufferedReader().use { it.readText() }
            text.trim().split(' ', '\t').firstOrNull()
                ?.lowercase()
                ?.takeIf { s -> s.length == 64 && s.all { it in '0'..'9' || it in 'a'..'f' } }
        } finally {
            runCatching { c?.disconnect() }
        }
    }.getOrNull()

    private fun sha256(file: File): String? = runCatching {
        val md = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                md.update(buf, 0, n)
            }
        }
        md.digest().joinToString("") { "%02x".format(it) }
    }.getOrNull()

    private companion object {
        const val TAG = "UpdateDownload"
    }
}
