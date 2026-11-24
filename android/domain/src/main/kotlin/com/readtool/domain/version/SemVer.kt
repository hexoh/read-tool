package com.readtool.domain.version

/**
 * 版本号解析与比较。
 *
 * 约定（见 docs/update-and-versioning.md §2）：
 * - git tag 形如 `v1.4.2`，versionName 为 `1.4.2`，versionCode = major*10000 + minor*100 + patch。
 * - App 端只用它判断「远端是否更新」，不参与 versionCode 计算（安装顺序由 gradle 保证）。
 */
object SemVer {

    data class V(val major: Int, val minor: Int, val patch: Int) : Comparable<V> {
        override fun compareTo(other: V): Int =
            compareValuesBy(this, other, { it.major }, { it.minor }, { it.patch })

        override fun toString(): String = "$major.$minor.$patch"

        /** 与 gradle 里 versionCode 的算法保持一致，仅用于展示与排查 */
        fun toCode(): Int = major * 10000 + minor * 100 + patch
    }

    /** `v1.4.2` / `1.4.2` → V；其它形式（含 -beta 后缀、缺段）一律视为不可解析 */
    fun parse(text: String?): V? {
        val t = text?.trim()?.removePrefix("v")?.removePrefix("V") ?: return null
        if (t.isEmpty() || t.contains('-')) return null
        val parts = t.split('.')
        if (parts.size != 3) return null
        val nums = IntArray(3)
        for (i in 0..2) {
            if (parts[i].isEmpty() || parts[i].any { !it.isDigit() }) return null
            nums[i] = parts[i].toIntOrNull() ?: return null
        }
        return V(nums[0], nums[1], nums[2])
    }

    /** remote 是否比 local 新。任一不可解析都返回 false —— 宁可漏提示，不可误提示。 */
    fun isNewer(remote: String?, local: String?): Boolean {
        val r = parse(remote) ?: return false
        val l = parse(local) ?: return false
        return r > l
    }
}
