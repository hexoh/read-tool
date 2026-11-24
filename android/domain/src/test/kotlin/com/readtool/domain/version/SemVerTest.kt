package com.readtool.domain.version

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SemVerTest {

    @Test
    fun `解析带 v 前缀的 tag`() {
        assertEquals(SemVer.V(1, 4, 2), SemVer.parse("v1.4.2"))
        assertEquals(SemVer.V(1, 4, 2), SemVer.parse("1.4.2"))
        assertEquals(SemVer.V(0, 0, 1), SemVer.parse(" v0.0.1 "))
    }

    @Test
    fun `不合法的版本号一律返回 null`() {
        assertNull(SemVer.parse(null))
        assertNull(SemVer.parse(""))
        assertNull(SemVer.parse("1.4"))
        assertNull(SemVer.parse("1.4.2.3"))
        assertNull(SemVer.parse("v1.4.2-beta.1"))
        assertNull(SemVer.parse("v1.x.2"))
        assertNull(SemVer.parse("latest"))
    }

    @Test
    fun `分段比较而不是字符串比较`() {
        assertTrue(SemVer.isNewer("1.4.10", "1.4.9"))
        assertFalse(SemVer.isNewer("1.4.9", "1.4.10"))
        assertTrue(SemVer.isNewer("2.0.0", "1.99.99"))
        assertFalse(SemVer.isNewer("1.0.0", "1.0.0"))
    }

    @Test
    fun `任一方不可解析时不提示更新`() {
        assertFalse(SemVer.isNewer("latest", "1.0.0"))
        assertFalse(SemVer.isNewer("2.0.0", "unknown"))
        assertFalse(SemVer.isNewer(null, null))
    }

    @Test
    fun `versionCode 与 gradle 公式一致`() {
        // 与 android/app/build.gradle.kts 里 major*10000+minor*100+patch 对应
        assertEquals(10402, SemVer.parse("v1.4.2")!!.toCode())
        assertEquals(10000, SemVer.parse("v1.0.0")!!.toCode())
        assertEquals(999999, SemVer.parse("v99.99.99")!!.toCode())
    }
}
