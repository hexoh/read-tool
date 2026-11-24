package com.readtool.app.update

import android.content.Context
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 更新功能的本地状态。只存四样东西，不引入数据库：
 * 上次检查时间（做 6h 节流）、上次结果（「关于」页展示）、最新看到的 tag、用户已忽略的 tag。
 */
class UpdatePrefs(context: Context) {

    private val p = context.applicationContext
        .getSharedPreferences("readtool_update", Context.MODE_PRIVATE)

    var lastCheckAt: Long
        get() = p.getLong(KEY_LAST_CHECK, 0L)
        set(v) = p.edit().putLong(KEY_LAST_CHECK, v).apply()

    /** 形如 `no_update` / `new:v1.4.2` / `fail:net`，直接用于展示与诊断 */
    var lastResult: String
        get() = p.getString(KEY_LAST_RESULT, "") ?: ""
        set(v) = p.edit().putString(KEY_LAST_RESULT, v).apply()

    var latestTag: String
        get() = p.getString(KEY_LATEST_TAG, "") ?: ""
        set(v) = p.edit().putString(KEY_LATEST_TAG, v).apply()

    /** 用户点过「以后再说」的版本，同版本不再主动打扰 */
    var dismissedTag: String
        get() = p.getString(KEY_DISMISSED, "") ?: ""
        set(v) = p.edit().putString(KEY_DISMISSED, v).apply()

    /** 后台已下载且校验通过的安装包所属 tag */
    var readyTag: String
        get() = p.getString(KEY_READY, "") ?: ""
        set(v) = p.edit().putString(KEY_READY, v).apply()

    /** 上次启动时的 versionName —— 用来判断「这次是不是刚装完更新」 */
    var seenVersion: String
        get() = p.getString(KEY_SEEN_VERSION, "") ?: ""
        set(v) = p.edit().putString(KEY_SEEN_VERSION, v).apply()

    fun isDismissed(tag: String): Boolean = tag.isNotEmpty() && tag == dismissedTag

    fun lastCheckText(): String {
        val t = lastCheckAt
        if (t <= 0L) return "还没检查过"
        val fmt = SimpleDateFormat("M月d日 HH:mm", Locale.CHINA)
        val result = when {
            lastResult == "no_update" -> "已是最新"
            lastResult.startsWith("new:") -> "发现 ${lastResult.removePrefix("new:")}"
            // 不给用户看错误码，原始值留给「复制诊断信息」
            lastResult.startsWith("fail:") -> "检查失败"
            else -> "—"
        }
        return "${fmt.format(Date(t))} · $result"
    }

    private companion object {
        const val KEY_LAST_CHECK = "last_check_at"
        const val KEY_LAST_RESULT = "last_result"
        const val KEY_LATEST_TAG = "latest_tag"
        const val KEY_DISMISSED = "dismissed_tag"
        const val KEY_READY = "ready_tag"
        const val KEY_SEEN_VERSION = "seen_version"
    }
}
