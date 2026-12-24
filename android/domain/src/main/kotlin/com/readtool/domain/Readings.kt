package com.readtool.domain

/** 读音数据：与 app/data/readings.json、lexicon.json 对应 */

data class WordEntry(
    val w: String,
    val old: String,
    val modern: String,
    val src: String,
    /** diff=旧读/今读差异词条；poly=语境多音词条（old == modern，用于确定此处读音） */
    val kind: String = "",
) {
    val diff: Boolean get() = old != modern
    /** 非旧/今读差异的语境词条（多音字词组） */
    val context: Boolean get() = !diff
}

data class Variant(val p: String, val z: String? = null)

data class CharDiff(val old: Variant, val modern: Variant, val src: String) {
    val diff: Boolean get() = old.p != modern.p
}

data class PolyReading(val p: String, val z: String? = null)

data class CharInfo(
    val p: String? = null,
    val z: String? = null,
    val old: Variant? = null,
    val modern: Variant? = null,
    val poly: List<PolyReading> = emptyList(),
    val polyNote: String? = null,
    val rad: String? = null,
    val strk: Int? = null,
    val struct: String? = null,
    val trad: List<String> = emptyList(),
    val simp: String? = null,
    val vari: List<String> = emptyList(),
    val cp: String? = null,
    val zy: Map<String, String> = emptyMap(),
)

class Lexicon(val chars: Map<String, CharInfo>) {
    operator fun get(c: String): CharInfo? = chars[c]
}

class Readings(
    val words: List<WordEntry>,
    val chars: Map<String, CharDiff>,
    val polyphones: Map<String, List<PolyReading>>,
    /** 复核阶段：self-checked=已做机械/编辑复核；signed-off=审定人已签核（见 tools/data/review.json） */
    val reviewStage: String = "",
    /** 签核状态：pending-signoff / signed-off；空=未复核 */
    val reviewStatus: String = "",
    /** 审定人（tools/data/review.json 的 signoff.signedBy） */
    val reviewBy: String? = null,
    /** 签核日期 YYYY-MM-DD */
    val reviewAt: String? = null,
    /** 签核结论：approved / approved-with-changes / rejected */
    val reviewDecision: String? = null,
) {
    val byWord: Map<String, WordEntry> = words.associateBy { it.w }
    val maxLen: Int = words.maxOfOrNull { it.w.length } ?: 2
}

data class ContextTerms(
    val ritual: List<String>,
    val formulas: List<String>,
    val negative: List<String>,
    val modernMarkers: List<String>,
)
