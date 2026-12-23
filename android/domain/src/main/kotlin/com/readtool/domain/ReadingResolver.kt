package com.readtool.domain

/**
 * 读音解析：用户覆盖 → 词条语境 → 单字差异集 → 现代读音（→ 通用读音兜底）
 * 与网页端 app/js/engine/reading.js 同构，用例见 domain/src/test。
 *
 * 红线：B-01 不猜读音（没有依据就回落现代读音并标记）；B-02 不隐藏读音（双音同时返回，
 * 多音字表候选全部经 candidates 暴露）。
 *
 * 候选结构：
 *  - readings：旧读/今读差异的整词（或整字）展示行，保持旧行为；
 *  - candidates：该字全部已知读音（单音节），主读音在首位，供多音切换与纠正弹窗使用；
 *  - primarySyllable：主读音在本字上的音节（整词词条时取对应位置音节，如「般若」的 bō）；
 *  - audioIds：w:词条 → py:拼音音节 → c:字:变体 → c:字:any（py 为精确音节，必须早于
 *    c:字:变体，否则差异集字在词内会播成差异集读音而非词内读音）。
 */
enum class MatchType { OVERRIDE, PHRASE, CHAR, PLAIN, UNKNOWN }

data class Candidate(val variant: String, val p: String, val z: String?, val label: String)

data class PhraseHit(val word: String, val entry: WordEntry, val offset: Int)

data class ReadingResult(
    val char: String,
    val variant: String?,
    val p: String?,
    val z: String?,
    val label: String,
    val matchType: MatchType,
    val phrase: String?,
    val source: String,
    val note: String,
    val readings: List<Candidate>,
    /** 该字全部已知读音（单音节），主读音在首位 */
    val candidates: List<Candidate>,
    /** 主读音在本字上的音节（整词词条时为该字对应位置音节） */
    val primarySyllable: String?,
    val poly: List<PolyReading>,
    val approx: Boolean,
    val audioIds: List<String>,
)

class ReadingResolver(
    private val readings: Readings,
    private val lexicon: Lexicon,
    private val fallback: Map<String, String> = emptyMap(),
) {
    /**
     * 语境词条匹配：在同一 block 内按**阅读顺序拼接所有行/列**再匹配，
     * 允许词条跨越换行或分栏边界。
     * 旧实现只搜当前一行：当「潦水」「序属」等词条恰好被排版折到两行/两列时匹配失败，
     * 字会回落默认读音（如「潦」读成 liáo 而不是 lǎo）。
     */
    fun matchPhrase(page: PageModel, ch: CharNode): PhraseHit? {
        val hit = page.lineOf[ch.index] ?: return null
        val sameBlock = page.lines.filter { it.blockId == hit.line.blockId }
        if (sameBlock.isEmpty()) return null
        val sb = StringBuilder()
        var target = -1
        for (line in sameBlock) {
            for (node in line.chars) {
                if (node.index == ch.index) target = sb.length
                sb.append(node.c)
            }
        }
        if (target < 0) return null
        val text = sb.toString()
        val longest = minOf(readings.maxLen, text.length)
        for (len in longest downTo 2) {
            val from = maxOf(0, target - len + 1)
            val to = minOf(target, text.length - len)
            for (s in from..to) {
                val sub = text.substring(s, s + len)
                val entry = readings.byWord[sub]
                if (entry != null) return PhraseHit(sub, entry, target - s)
            }
        }
        return null
    }

    fun resolve(
        page: PageModel,
        ch: CharNode,
        mode: String,
        overrides: Map<String, String> = emptyMap(),
    ): ReadingResult {
        val lex = lexicon[ch.c]
        val diff = readings.chars[ch.c]
        val phrase = matchPhrase(page, ch)
        val entry = phrase?.entry

        fun syllables(full: String?): List<String> =
            (full ?: "").trim().split(Regex("\\s+")).filter { it.isNotEmpty() }

        fun syllableAt(full: String?): String {
            val arr = syllables(full)
            return arr.getOrNull(phrase?.offset ?: 0) ?: arr.firstOrNull() ?: ""
        }

        fun zyFor(p: String?): String? {
            if (p.isNullOrBlank()) return null
            return lex?.zy?.get(p) ?: lex?.poly?.firstOrNull { it.p == p }?.z
        }

        val oldSyl = syllableAt(entry?.old)
        val modernSyl = syllableAt(entry?.modern)

        // ---------- 逐字候选（单音节）：差异集 + 字库多音表 + 默认音/兜底 ----------
        val cands = mutableListOf<Candidate>()
        fun pushCand(variant: String, p: String?, z: String?, label: String) {
            if (p.isNullOrBlank()) return
            val i = cands.indexOfFirst { it.p == p }
            if (i >= 0) {
                val cur = cands[i]
                cands[i] = when {
                    cur.label.isBlank() && label.isNotBlank() -> Candidate(variant, p, cur.z ?: z, label)
                    cur.z == null && z != null -> cur.copy(z = z)
                    else -> cur
                }
                return
            }
            cands.add(Candidate(variant, p, z, label))
        }
        if (entry != null && entry.diff) {
            pushCand("old", oldSyl, zyFor(oldSyl) ?: diff?.old?.z, "旧读")
            pushCand("modern", modernSyl, zyFor(modernSyl) ?: diff?.modern?.z, "今读")
        } else if (entry == null && diff != null && diff.diff) {
            pushCand("old", diff.old.p, diff.old.z ?: zyFor(diff.old.p), "旧读")
            pushCand("modern", diff.modern.p, diff.modern.z ?: zyFor(diff.modern.p), "今读")
        }
        lex?.poly?.forEach { pr -> pushCand("", pr.p, pr.z ?: zyFor(pr.p), "") }
        lex?.p?.let { pushCand("modern", it, lex.z, "") }
        fallback[ch.c]?.let { pushCand("modern", it, null, "") }

        // ---------- 主读音：用户覆盖（旧数据 old/modern，新数据为具体拼音）----------
        val ov = overrides[ch.c]
        val ovPinyin = ov?.takeIf { it != "old" && it != "modern" }
        val hasBase = entry != null || (diff != null && diff.diff) || lex?.p != null || fallback.containsKey(ch.c)

        var variant: String? = null
        var p: String? = null
        var label = ""
        var matchType = MatchType.PLAIN
        var source = ""

        if (ovPinyin != null) {
            // 显式拼音纠正：直接按该音节显示；整词音频不再适用，改播单字/拼音音频
            variant = "custom"
            p = ovPinyin
            label = "已纠正"
            matchType = MatchType.OVERRIDE
        } else {
            val chosen: String? = when {
                !hasBase -> null
                ov == "old" || ov == "modern" -> ov
                entry != null -> if (entry.diff) "old" else "modern"
                diff != null && diff.diff -> if (mode == "scripture") "old" else "modern"
                else -> "modern"
            }
            variant = chosen
            when {
                chosen == null -> {
                    matchType = MatchType.UNKNOWN
                    p = null
                }
                entry != null -> {
                    matchType = MatchType.PHRASE
                    source = entry.src
                    p = if (entry.diff && chosen == "old") entry.old else entry.modern
                    label = when {
                        entry.diff -> if (chosen == "old") "旧读" else "今读"
                        else -> "此处读"
                    }
                }
                diff != null && diff.diff -> {
                    matchType = MatchType.CHAR
                    source = diff.src
                    p = if (chosen == "old") diff.old.p else diff.modern.p
                    label = if (chosen == "old") "旧读" else "今读"
                }
                lex?.p != null -> {
                    matchType = MatchType.PLAIN
                    p = lex.p
                }
                else -> {
                    matchType = MatchType.PLAIN
                    p = fallback[ch.c]
                }
            }
            if (ov != null) matchType = MatchType.OVERRIDE
        }

        val primarySyllable: String? = when {
            p == null -> null
            ovPinyin != null -> ovPinyin
            entry != null -> syllableAt(p)
            else -> p
        }

        val primaryCand = cands.firstOrNull { it.p == primarySyllable && it.variant == variant }
            ?: cands.firstOrNull { it.p == primarySyllable }
        val z = primaryCand?.z ?: zyFor(primarySyllable) ?: lex?.z

        // ---------- readings：旧读/今读展示行（保持原行为，主读音置顶）----------
        val list = mutableListOf<Candidate>()
        fun push(variant: String, p: String?, z: String?, label: String) {
            if (p.isNullOrBlank()) return
            if (list.any { it.p == p }) return
            list.add(Candidate(variant, p, z, label))
        }
        if (entry != null) {
            if (entry.diff) {
                push("old", entry.old, zyFor(oldSyl), "旧读")
                push("modern", entry.modern, zyFor(modernSyl), "今读")
            }
        } else if (diff != null && diff.diff) {
            push("old", diff.old.p, diff.old.z, "旧读")
            push("modern", diff.modern.p, diff.modern.z, "今读")
        }
        if (p != null) {
            val idx = list.indexOfFirst { it.p == p }
            if (idx > 0) list.add(0, list.removeAt(idx))
            if (idx < 0) list.add(0, Candidate(variant ?: "modern", p, z, label))
        }
        if (list.isNotEmpty() && list[0].z == null && z != null) list[0] = list[0].copy(z = z)

        // ---------- candidates：主音节置顶，补主读音标签 ----------
        if (primarySyllable != null) {
            val i = cands.indexOfFirst { it.p == primarySyllable }
            if (i < 0) {
                cands.add(0, Candidate(variant ?: "modern", primarySyllable, z, label))
            } else {
                if (i > 0) cands.add(0, cands.removeAt(i))
                if (cands[0].label.isBlank() && label.isNotBlank() && label != "旧读" && label != "今读") {
                    cands[0] = cands[0].copy(label = label)
                }
            }
        }

        // ---------- 音频候选：词条 → 拼音音节（精确）→ 字变体 → 字默认 ----------
        // py:{音节} 必须排在 c:{字}:{variant} 之前：差异集字的 c:字:modern 是「该字差异集读法」，
        // 不一定等于当前词条内读音（如「坦率」的率读 shuài，而 率:modern 音是 lǜ）。
        val audio = mutableListOf<String>()
        if (phrase != null && ovPinyin == null) {
            audio.add("w:${phrase.word}:$variant")
            audio.add("w:${phrase.word}:any")
        }
        if (!primarySyllable.isNullOrBlank()) {
            audio.add("py:$primarySyllable")
            if (variant == "old" || variant == "modern") audio.add("c:${ch.c}:$variant")
            audio.add("c:${ch.c}:any")
        } else {
            audio.add("c:${ch.c}:any")
        }

        return ReadingResult(
            char = ch.c,
            variant = variant,
            p = p,
            z = z,
            label = label,
            matchType = matchType,
            phrase = phrase?.word,
            source = source,
            note = lex?.polyNote ?: "",
            readings = list,
            candidates = cands,
            primarySyllable = primarySyllable,
            poly = lex?.poly ?: emptyList(),
            approx = p != null && lex?.p == null,
            audioIds = audio,
        )
    }
}
