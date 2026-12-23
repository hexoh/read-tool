package com.readtool.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private fun rect() = CharRect(0f, 0f, 10f, 10f)

private fun page(vararg chars: String, vertical: Boolean = true, axis: String = "v"): PageModel {
    val blocks = listOf(Block("body", "body", axis))
    val nodes = chars.mapIndexed { i, c ->
        CharNode(i, c, "body", col = 0, row = i, box = rect())
    }
    return PageModel(vertical, blocks, nodes).also { it.buildLines() }
}

private val readings = Readings(
    words = listOf(
        WordEntry("般若", "bō rě", "bān ruò", "梵 prajñā"),
        WordEntry("涅槃", "niè pán", "niè pán", "梵 nirvāṇa"),
    ),
    chars = mapOf(
        "般" to CharDiff(Variant("bō", "ㄅㄛ"), Variant("bān", "ㄅㄢ"), "般若读 bō"),
    ),
    polyphones = emptyMap(),
)

private val lexicon = Lexicon(
    mapOf(
        "般" to CharInfo(p = "bān", z = "ㄅㄢ", zy = mapOf("bō" to "ㄅㄛ", "bān" to "ㄅㄢ", "ruò" to "ㄖㄨㄛˋ")),
        "若" to CharInfo(p = "ruò", z = "ㄖㄨㄛˋ", zy = mapOf("rě" to "ㄖㄜˇ", "ruò" to "ㄖㄨㄛˋ")),
        "涅" to CharInfo(p = "niè", z = "ㄋㄧㄝˋ", zy = mapOf("niè" to "ㄋㄧㄝˋ")),
        "槃" to CharInfo(p = "pán", z = "ㄆㄢˊ", zy = mapOf("pán" to "ㄆㄢˊ")),
        "云" to CharInfo(p = "yún", z = "ㄩㄣˊ"),
    ),
)

private val resolver = ReadingResolver(readings, lexicon)

class ReadingResolverTest {
    @Test
    fun `词组语境优先，普通页也按旧读`() {
        val p = page("般", "若", "涅", "槃")
        val r = resolver.resolve(p, p.chars[0], "general")
        assertEquals(MatchType.PHRASE, r.matchType)
        assertEquals("般若", r.phrase)
        assertEquals("old", r.variant)
        assertEquals("bō rě", r.p)
        assertEquals("ㄅㄛ", r.z)
    }

    @Test
    fun `双音并列，不隐藏读音`() {
        val p = page("般", "若")
        val r = resolver.resolve(p, p.chars[1], "general")
        assertEquals(listOf("bō rě", "bān ruò"), r.readings.map { it.p })
        assertEquals("旧读", r.readings[0].label)
        assertEquals("今读", r.readings[1].label)
    }

    @Test
    fun `无词条时普通页回落今读`() {
        val p = page("般")
        val r = resolver.resolve(p, p.chars[0], "general")
        assertEquals(MatchType.CHAR, r.matchType)
        assertEquals("modern", r.variant)
        assertEquals("bān", r.p)
    }

    @Test
    fun `诵读页单字差异按旧读`() {
        val p = page("般")
        val r = resolver.resolve(p, p.chars[0], "scripture")
        assertEquals("old", r.variant)
        assertEquals("bō", r.p)
    }

    @Test
    fun `用户纠正优先级最高`() {
        val p = page("般", "若")
        val r = resolver.resolve(p, p.chars[0], "scripture", mapOf("般" to "modern"))
        assertEquals(MatchType.OVERRIDE, r.matchType)
        assertEquals("bān ruò", r.p)
    }

    @Test
    fun `无差异词条不产生双音`() {
        val p = page("涅", "槃")
        val r = resolver.resolve(p, p.chars[0], "general")
        assertEquals(1, r.readings.size)
        assertEquals("niè pán", r.p)
    }

    @Test
    fun `字库未收用兜底读音并标记 approx`() {
        val p = page("味")
        val local = ReadingResolver(readings, lexicon, mapOf("味" to "wèi"))
        val r = local.resolve(p, p.chars[0], "general")
        assertEquals("wèi", r.p)
        assertTrue(r.approx)
        assertEquals(MatchType.PLAIN, r.matchType)
    }

    @Test
    fun `既无字库也无兜底时不编造读音`() {
        val p = page("𠀀")
        val r = resolver.resolve(p, p.chars[0], "general")
        assertNull(r.p)
        assertEquals(MatchType.UNKNOWN, r.matchType)
    }
}

class PolyphoneCandidateTest {
    private val read = Readings(
        words = listOf(
            WordEntry("般若", "bō rě", "bān ruò", "梵 prajñā", "diff"),
            WordEntry("银行", "yín háng", "yín háng", "多音字词条", "poly"),
            WordEntry("处理", "chǔ lǐ", "chǔ lǐ", "现代多音词条", "poly"),
            WordEntry("兴尽", "xìng jìn", "xìng jìn", "文言多音词条", "poly"),
        ),
        chars = mapOf("般" to CharDiff(Variant("bō", "ㄅㄛ"), Variant("bān", "ㄅㄢ"), "般若读 bō")),
        polyphones = emptyMap(),
    )
    private val lex = Lexicon(
        mapOf(
            "般" to CharInfo(p = "bān", z = "ㄅㄢ", poly = listOf(PolyReading("bān", "ㄅㄢ"), PolyReading("bō", "ㄅㄛ"), PolyReading("pán", "ㄆㄢˊ"))),
            "若" to CharInfo(p = "ruò", z = "ㄖㄨㄛˋ"),
            "银" to CharInfo(p = "yín", z = "ㄧㄣˊ"),
            "行" to CharInfo(p = "xíng", z = "ㄒㄧㄥˊ", poly = listOf(PolyReading("xíng", "ㄒㄧㄥˊ"), PolyReading("háng", "ㄏㄤˊ"))),
            "兴" to CharInfo(p = "xīng", z = "ㄒㄧㄥ", poly = listOf(PolyReading("xīng", "ㄒㄧㄥ"), PolyReading("xìng", "ㄒㄧㄥˋ"))),
            "尽" to CharInfo(p = "jìn", z = "ㄐㄧㄣˋ"),
            "处" to CharInfo(p = "chù", z = "ㄔㄨˋ", poly = listOf(PolyReading("chù", "ㄔㄨˋ"), PolyReading("chǔ", "ㄔㄨˇ"))),
            "理" to CharInfo(p = "lǐ", z = "ㄌㄧˇ"),
        ),
    )
    private val r = ReadingResolver(read, lex)

    @Test
    fun `语境多音词条给出此处读音并标此处读`() {
        val p = page("银", "行")
        val res = r.resolve(p, p.chars[1], "general")
        assertEquals(MatchType.PHRASE, res.matchType)
        assertEquals("háng", res.primarySyllable)
        assertEquals("yín háng", res.p)
        assertEquals("此处读", res.label)
        assertEquals("银行", res.phrase)
        assertTrue(res.audioIds.contains("py:háng"))
        // 不隐藏其他读音：xíng 仍在候选中
        assertTrue(res.candidates.any { it.p == "xíng" })
    }

    @Test
    fun `普通多音字主音在首位且候选含全部读音与拼音音频`() {
        val p = page("行")
        val res = r.resolve(p, p.chars[0], "general")
        assertEquals("xíng", res.p)
        assertEquals("xíng", res.primarySyllable)
        assertEquals(listOf("xíng", "háng"), res.candidates.map { it.p })
        assertTrue(res.audioIds.contains("py:xíng"))
    }

    @Test
    fun `拼音纠错可直接切到其他读音`() {
        val p = page("行")
        val res = r.resolve(p, p.chars[0], "general", mapOf("行" to "háng"))
        assertEquals(MatchType.OVERRIDE, res.matchType)
        assertEquals("custom", res.variant)
        assertEquals("háng", res.p)
        assertEquals("háng", res.primarySyllable)
        assertEquals("已纠正", res.label)
        assertEquals("háng", res.candidates.first().p)
        assertTrue(res.audioIds.contains("py:háng"))
    }

    @Test
    fun `文言多音词条按词条读音，不标旧读今读`() {
        val p = page("兴", "尽")
        val res = r.resolve(p, p.chars[0], "general")
        assertEquals(MatchType.PHRASE, res.matchType)
        assertEquals("xìng", res.primarySyllable)
        assertEquals("xìng jìn", res.p)
        assertEquals("此处读", res.label)
        assertTrue(res.audioIds.first() == "w:兴尽:modern")
        assertTrue(res.audioIds.contains("py:xìng"))
        assertTrue(res.candidates.any { it.p == "xīng" })
    }

    @Test
    fun `现代多音词条处理按词内读音给出并命中拼音音频`() {
        val p = page("处", "理")
        val res = r.resolve(p, p.chars[0], "general")
        assertEquals(MatchType.PHRASE, res.matchType)
        assertEquals("chǔ", res.primarySyllable)
        assertEquals("chǔ lǐ", res.p)
        assertEquals("此处读", res.label)
        assertTrue(res.audioIds.contains("py:chǔ"))
        assertTrue(res.candidates.any { it.p == "chù" })
    }

    @Test
    fun `未命中词条时多音字仍回落默认主音，不猜读音`() {
        val p = page("处")
        val res = r.resolve(p, p.chars[0], "general")
        assertEquals(MatchType.PLAIN, res.matchType)
        assertEquals("chù", res.p)
        assertEquals(listOf("chù", "chǔ"), res.candidates.map { it.p })
    }

    @Test
    fun `差异词候选包含旧读今读与第三读音`() {
        val p = page("般", "若")
        val res = r.resolve(p, p.chars[0], "general")
        assertEquals("bō", res.primarySyllable)
        assertEquals(listOf("bō", "bān", "pán"), res.candidates.map { it.p })
        assertEquals("旧读", res.candidates[0].label)
        assertEquals("今读", res.candidates[1].label)
    }
}

class ClassicWordsTest {
    private val read = Readings(
        words = listOf(
            WordEntry("序属", "xù zhǔ", "xù zhǔ", "古文名篇词条（滕王阁序）", "poly"),
            WordEntry("吴会", "wú kuài", "wú kuài", "古文名篇词条（滕王阁序）", "poly"),
            WordEntry("宁移", "nìng yí", "nìng yí", "古文名篇词条（滕王阁序）", "poly"),
            WordEntry("处涸辙", "chǔ hé zhé", "chǔ hé zhé", "古文名篇词条（滕王阁序）", "poly"),
        ),
        chars = emptyMap(),
        polyphones = emptyMap(),
    )
    private val lex = Lexicon(
        mapOf(
            "序" to CharInfo(p = "xù", z = "ㄒㄩˋ"),
            "属" to CharInfo(p = "shǔ", z = "ㄕㄨˇ", poly = listOf(PolyReading("shǔ", "ㄕㄨˇ"), PolyReading("zhǔ", "ㄓㄨˇ"))),
            "吴" to CharInfo(p = "wú", z = "ㄨˊ"),
            "会" to CharInfo(p = "huì", z = "ㄏㄨㄟˋ", poly = listOf(PolyReading("huì", "ㄏㄨㄟˋ"), PolyReading("kuài", "ㄎㄨㄞˋ"))),
            "宁" to CharInfo(p = "níng", z = "ㄋㄧㄥˊ", poly = listOf(PolyReading("níng", "ㄋㄧㄥˊ"), PolyReading("nìng", "ㄋㄧㄥˋ"))),
            "移" to CharInfo(p = "yí", z = "ㄧˊ"),
            "处" to CharInfo(p = "chù", z = "ㄔㄨˋ", poly = listOf(PolyReading("chù", "ㄔㄨˋ"), PolyReading("chǔ", "ㄔㄨˇ"))),
            "涸" to CharInfo(p = "hé", z = "ㄏㄜˊ"),
            "辙" to CharInfo(p = "zhé", z = "ㄓㄜˊ"),
        ),
    )
    private val r = ReadingResolver(read, lex)

    @Test
    fun `古文词条序属读 zhǔ 并命中拼音音频`() {
        val p = page("序", "属")
        val res = r.resolve(p, p.chars[1], "general")
        assertEquals(MatchType.PHRASE, res.matchType)
        assertEquals("zhǔ", res.primarySyllable)
        assertEquals("序属", res.phrase)
        assertEquals("此处读", res.label)
        assertTrue(res.audioIds.contains("py:zhǔ"))
        assertTrue(res.candidates.any { it.p == "shǔ" })
    }

    @Test
    fun `古文词条吴会读 kuài、宁移读 nìng`() {
        val p1 = page("吴", "会")
        val r1 = r.resolve(p1, p1.chars[1], "general")
        assertEquals("kuài", r1.primarySyllable)
        assertEquals("此处读", r1.label)

        val p2 = page("宁", "移")
        val r2 = r.resolve(p2, p2.chars[0], "general")
        assertEquals("nìng", r2.primarySyllable)
        assertTrue(r2.audioIds.contains("py:nìng"))
    }

    @Test
    fun `三字古文词条处涸辙整词命中，首字读 chǔ`() {
        val p = page("处", "涸", "辙")
        val res = r.resolve(p, p.chars[0], "general")
        assertEquals(MatchType.PHRASE, res.matchType)
        assertEquals("chǔ", res.primarySyllable)
        assertEquals("处涸辙", res.phrase)
        assertEquals("chǔ hé zhé", res.readings.first().p)
    }
}

class ReviewFixesTest {
    private val read = Readings(
        words = listOf(
            WordEntry("了望台", "liào wàng tái", "liào wàng tái", "现代多音词条", "poly"),
            WordEntry("专横", "zhuān hèng", "zhuān hèng", "现代多音词条", "poly"),
            WordEntry("便宜", "pián yi", "pián yi", "现代多音词条", "poly"),
            WordEntry("坦率", "tǎn shuài", "tǎn shuài", "现代多音词条", "poly"),
            WordEntry("一觉", "yī jiào", "yī jiào", "现代多音词条", "poly"),
            WordEntry("潦水", "lǎo shuǐ", "lǎo shuǐ", "古文名篇词条（滕王阁序）", "poly"),
        ),
        chars = mapOf(
            "率" to CharDiff(Variant("shuài", "ㄕㄨㄞˋ"), Variant("lǜ", "ㄌㄩˋ"), "差异字"),
        ),
        polyphones = emptyMap(),
    )
    private val lex = Lexicon(
        mapOf(
            "了" to CharInfo(p = "liǎo", z = "ㄌㄧㄠˇ", poly = listOf(PolyReading("le", "˙ㄌㄜ"), PolyReading("liǎo", "ㄌㄧㄠˇ"), PolyReading("liào", "ㄌㄧㄠˋ"))),
            "望" to CharInfo(p = "wàng", z = "ㄨㄤˋ"),
            "台" to CharInfo(p = "tái", z = "ㄊㄞˊ"),
            "专" to CharInfo(p = "zhuān", z = "ㄓㄨㄢ"),
            "横" to CharInfo(p = "héng", z = "ㄏㄥˊ", poly = listOf(PolyReading("héng", "ㄏㄥˊ"), PolyReading("hèng", "ㄏㄥˋ"))),
            "便" to CharInfo(p = "biàn", z = "ㄅㄧㄢˋ", poly = listOf(PolyReading("biàn", "ㄅㄧㄢˋ"), PolyReading("pián", "ㄆㄧㄢˊ"))),
            "宜" to CharInfo(p = "yí", z = "ㄧˊ"),
            "坦" to CharInfo(p = "tǎn", z = "ㄊㄢˇ"),
            "率" to CharInfo(p = "lǜ", z = "ㄌㄩˋ", poly = listOf(PolyReading("lǜ", "ㄌㄩˋ"), PolyReading("shuài", "ㄕㄨㄞˋ"))),
            "一" to CharInfo(p = "yī", z = "ㄧ"),
            "觉" to CharInfo(p = "jué", z = "ㄐㄩㄝˊ", poly = listOf(PolyReading("jué", "ㄐㄩㄝˊ"), PolyReading("jiào", "ㄐㄧㄠˋ"))),
            "潦" to CharInfo(p = "liáo", z = "ㄌㄧㄠˊ", poly = listOf(PolyReading("liáo", "ㄌㄧㄠˊ"), PolyReading("lào", "ㄌㄠˋ"), PolyReading("lǎo", "ㄌㄠˇ"))),
            "水" to CharInfo(p = "shuǐ", z = "ㄕㄨㄟˇ"),
        ),
    )
    private val r = ReadingResolver(read, lex)

    @Test
    fun `了望台的了好读 liào 并命中词条音频`() {
        val p = page("了", "望", "台")
        val res = r.resolve(p, p.chars[0], "general")
        assertEquals("liào", res.primarySyllable)
        assertEquals(MatchType.PHRASE, res.matchType)
        assertEquals("w:了望台:modern", res.audioIds.first())
        assertTrue(res.audioIds.contains("py:liào"))
        assertTrue(res.candidates.any { it.p == "liǎo" })
    }

    @Test
    fun `专横的横读 hèng 并由整词音频覆盖缺音节`() {
        val p = page("专", "横")
        val res = r.resolve(p, p.chars[1], "general")
        assertEquals("hèng", res.primarySyllable)
        assertEquals("w:专横:modern", res.audioIds.first())
        assertTrue(res.candidates.any { it.p == "héng" })
    }

    @Test
    fun `便宜为轻声词条，整词音频优先于单字回落`() {
        val p = page("便", "宜")
        val res = r.resolve(p, p.chars[1], "general")
        assertEquals("yi", res.primarySyllable)
        assertEquals("w:便宜:modern", res.audioIds.first())
        assertEquals("此处读", res.label)
    }

    @Test
    fun `词内读音的 py 音频必须排在差异字变体音频之前`() {
        val p = page("坦", "率")
        val res = r.resolve(p, p.chars[1], "general")
        assertEquals("shuài", res.primarySyllable)
        val py = res.audioIds.indexOf("py:shuài")
        val vari = res.audioIds.indexOf("c:率:modern")
        assertTrue(py in 0 until vari)
    }

    @Test
    fun `词条跨越换行或分栏边界仍能命中`() {
        // 竖排：潦 在第 0 列末字，水 在第 1 列首字；旧实现只搜当前列会漏掉「潦水」
        val blocks = listOf(Block("body", "body", "v"))
        val nodes = listOf(
            CharNode(0, "潦", "body", col = 0, row = 0, box = rect()),
            CharNode(1, "水", "body", col = 1, row = 0, box = rect()),
        )
        val p = PageModel(true, blocks, nodes).also { it.buildLines() }
        val res = r.resolve(p, p.chars[0], "general")
        assertEquals(MatchType.PHRASE, res.matchType)
        assertEquals("潦水", res.phrase)
        assertEquals("lǎo", res.primarySyllable)
        assertTrue(res.audioIds.contains("py:lǎo"))
    }

    @Test
    fun `一觉的觉读 jiào 且一已按本调标注`() {
        val p = page("一", "觉")
        val res = r.resolve(p, p.chars[1], "general")
        assertEquals("jiào", res.primarySyllable)
        assertEquals("yī jiào", res.p)
        assertTrue(res.candidates.any { it.p == "jué" })
    }
}

class ReadingOrderTest {
    @Test
    fun `竖排列号升序等于右起向左，页眉单独成行`() {
        val p = PageModel(
            vertical = true,
            blocks = listOf(Block("body", "body", "v"), Block("header", "header_footer", "h")),
            chars = listOf(
                CharNode(0, "般", "body", 0, 0, rect()),
                CharNode(1, "若", "body", 0, 1, rect()),
                CharNode(2, "涅", "body", 1, 0, rect()),
                CharNode(3, "识", "header", 0, 0, rect()),
                CharNode(4, "字", "header", 1, 0, rect()),
            ),
        )
        p.buildLines()
        val body = p.lines.filter { it.blockId == "body" }.map { it.text }
        assertEquals(listOf("般若", "涅"), body)
        assertEquals(listOf("识字"), p.lines.filter { it.blockId == "header" }.map { it.text })
    }

    @Test
    fun `朗读顺序跳过注文与标点`() {
        val p = PageModel(
            vertical = true,
            blocks = listOf(Block("body", "body", "v"), Block("note", "interlinear_note", "v", skipWhenReading = true)),
            chars = listOf(
                CharNode(0, "般", "body", 0, 0, rect()),
                CharNode(1, "若", "body", 0, 1, rect()),
                CharNode(2, "注", "note", 0, 0, rect(), note = true),
            ),
        )
        p.buildLines()
        assertEquals(listOf("般", "若"), p.readingOrder().map { it.c })
        assertEquals(3, p.readingOrder(skipNotes = false).size)
    }
}

class ContextJudgeTest {
    private val terms = ContextTerms(
        ritual = listOf("般若", "涅槃", "南无"),
        formulas = listOf("如是我闻"),
        negative = listOf("版权所有", "定价"),
        modernMarkers = listOf("这个", "可以"),
    )

    private fun block(kind: String, text: String) = Block("b1", kind) to text.mapIndexed { i, c ->
        CharNode(i, c.toString(), "b1", 0, i, rect())
    }

    @Test
    fun `竖排加诵读术语判为诵读页`() {
        val (b, chars) = block("body", "般若涅槃南无")
        val v = ContextJudge.judgeBlock(b, chars, true, terms, lexicon)
        assertTrue(v.score >= 6)
        assertEquals(Verdict.SCRIPTURE, v.verdict)
    }

    @Test
    fun `双行夹注额外计分`() {
        val (b1, c1) = block("body", "般若")
        val (b2, c2) = block("interlinear_note", "般若")
        val body = ContextJudge.judgeBlock(b1, c1, true, terms, lexicon).score
        val note = ContextJudge.judgeBlock(b2, c2, true, terms, lexicon).score
        assertTrue(note > body)
    }

    @Test
    fun `现代白话与标点判为普通页`() {
        val (b, chars) = block("body", "这个字可以这样读，你看。")
        assertEquals(Verdict.GENERAL, ContextJudge.judgeBlock(b, chars, true, terms, lexicon).verdict)
    }

    @Test
    fun `版权信息作为强负样本压到普通页`() {
        val (b, chars) = block("body", "版权所有定价般若")
        val v = ContextJudge.judgeBlock(b, chars, true, terms, lexicon)
        assertEquals(Verdict.GENERAL, v.verdict)
        assertTrue(v.evidence.any { it.delta <= -6 })
    }
}

class FormsTest {
    private val lex = Lexicon(
        mapOf(
            "槃" to CharInfo(trad = emptyList(), simp = "盘", vari = listOf("盤", "盘")),
            "读" to CharInfo(trad = listOf("讀"), vari = listOf("讀")),
            "般" to CharInfo(),
        ),
    )

    @Test
    fun `原字恒在首位且字形不重复`() {
        val f = Forms.of("槃", lex)
        assertEquals(listOf("槃", "盘", "盤"), f.map { it.glyph })
        assertEquals(f.size, f.map { it.glyph }.toSet().size)
    }

    @Test
    fun `同形不重复列`() {
        assertEquals(listOf("原字", "繁体"), Forms.of("读", lex).map { it.label })
    }

    @Test
    fun `无候选时只给原字`() {
        assertEquals(1, Forms.of("般", lex).size)
    }

    @Test
    fun `异体组正体在首、其余进 more`() {
        val lex2 = Lexicon(mapOf("峰" to CharInfo(vari = listOf("峯", "夆"))))
        val vari = Forms.of("峰", lex2).first { it.key == "vari" }
        assertEquals("异体", vari.label)
        assertEquals("峯", vari.glyph)
        assertEquals(listOf("夆"), vari.more)
    }
}

class HitTestTest {
    private val chars = listOf(
        CharNode(0, "般", "b", 0, 0, CharRect(0f, 0f, 40f, 24f)),
        CharNode(1, "若", "b", 0, 0, CharRect(40f, 0f, 24f, 24f)),
        CharNode(2, "波", "b", 0, 0, CharRect(0f, 30f, 24f, 24f)),
    )

    @Test
    fun `取最近框中心而非矩形包含`() {
        assertEquals("若", HitTest.nearest(chars, 38f, 12f)?.c)
    }

    @Test
    fun `超出容差不选中`() {
        assertNull(HitTest.nearest(chars, 300f, 300f))
    }
}
