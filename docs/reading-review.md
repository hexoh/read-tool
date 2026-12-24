# 读音复核与审定签核（P4）

> 状态：**机械自检 + 审定人签核完成，音频已转正**（2026-12-23）。
> 签核人：Allen He / 人工智能语音技术专家；结论：`approved-with-changes`；备注：已逐条核对。
> 红线 B-01 的签核门槛已满足；音频状态 `tts-signed`（Tingting TTS 合成音定稿，非真人录音，不冒充 `recorded`）。

## 1. 为什么分“自检”和“签核”两步

`docs/feature.md` Q-2 的「读音审定人（佛/道旧读与古文方向）」尚未到位。在没有真人的情况下，
工具与脚本能做的是**机械校验 + 编辑交叉核对**，并把需要专业判断的条目整理成清单；
签核只能由具名审定人完成。因此 `readings.json` 里写的是：

```json
"review": { "stage": "self-checked", "status": "pending-signoff", "signedBy": null, ... }
```

设置页「数据与语音 → 读音复核」会显示「自动复核完成 · 待审定人签核」；签核后才变为「已签核」。

## 2. 复核流程

```bash
node tools/expand-polyphones.js      # 数据构建（已把源 tts / 补充多音字 / 变调归一 合进来）
python3 tools/audio/build_extra.py    # 用现有 Tingting TTS 补/重录词条音频
python3 tools/audio/rebuild_syllables.py   # 重选多音代表字并重录受影响单音节（声调核验）
node tools/review-readings.js         # 机械校验 + 词典交叉核对 + 音频可播性检查 → 报告与清单
node tools/promote-audio.js           # 签核通过后转正：audio-index status draft-tts → tts-signed
cd android && ./gradlew :domain:test  # 领域单测
```

`review-readings.js` 退出码：存在阻塞项未过时为 1（可接入 CI）；`C13/C14` 为已知缺口，标为非阻塞。

### 检查项

| 编号 | 检查 |
| --- | --- |
| C01–C04 | 音节数=字数、old/modern 齐全、kind 与差异一致、无重复、最长词条 ≤ 10 |
| C05–C06 | 带调音节都在字库主音/多音表内；无依据音节只允许词典轻声 |
| C07 | 105 条差异集 / 16 个差异字 / 40 个多音源与 `readings.source.json` 逐字段一致 |
| C08 | 现代多音词条与 pinyin-pro 词级读音一致（只用于发现录入错误；同源，不能替代审音） |
| C09 | TTS 同音字串逐字读音 = 标注音节（105 词条 + 16 差异字） |
| C10 | 音频索引引用的文件在 `tools/out/audio` 与 `android assets` 均存在 |
| C11 | 按客户端顺序逐词逐字模拟命中音频，命中音频读音 = 标注音节（3202 个位置） |
| C12 | 多音表无重复、主音在内 |
| C13 | 多音读音缺独立 `py:` 音频（原 52 个，F-10 补 10 个，余 42 个；非阻塞，见缺口 O-01） |
| C14 | 7 个叹词/拟声多音读音无注音（非阻塞，见 O-03） |
| C15 | 637 组异体字成员都在字库、无重复 |

## 3. 本次复核产出（2026-12-23）

- **已修 F-01**：补充 `了 liào`、`澄 dēng`、`好 hāo`（`tools/data/poly-extra.json`）。
- **已修 F-02**：修正 j/q/x + üe/üan/ün 注音算法，补 21 条多音注音 + 7 个字主音注音（决却确学绝觉诀）。
- **已修 F-03**：4 条差异集 TTS 同音字串（释迦牟尼→释加谋尼、执著→执酌、斗姆→抖母、无为→无围）重录 7 个音频。
- **已修 F-04**：5 条现代词条“一/不”变调归一为本调（yī/bù）。
- **已修 F-05**：108 个词条补整词 TTS 音频 `w:{词}:modern`；`ReadingResolver` 音频顺序改为
  `w:词 → py:音节 → c:字:变体 → c:字:any`，修复 17 处差异集字在词内播错音（坦率、率领、给予、应届、边塞等）。
- **已修 F-07**：用户试听发现的古词条误读：`序属` xù zhǔ → **xù shǔ**（隶书/适值，教材与人教注释读 shǔ）；`所识` suǒ zhì → **suǒ shí**（认识，非通“志”）。此前的复核把它们误归为“文言异读”，已改回并重跑数据，字典差异项 125 → 123 条。
- **已修 F-08**：单音节音频系统性错音根因——`build_by_pinyin.py` 按字库顺序取第一个 GB2312 一级字作代表字，多音字代表字被 Tingting 按另一读音朗读，并共用给同拼音所有字（如 `mù` 用「牟」读成 móu →「暮」变成 mo；`wèi` 用「为」读成 wéi；`liǎo` 用「了」读成 le；`liáo` 用「撩」读成 liāo）。新增 `tools/audio/rebuild_syllables.py`：按字频排序候选、优先单音字并对 TTS 合成做 F0 声调核验，重录 301 个受影响的音节（`tools/out/audio/py-rep-selection.json` 记录映射，`build_by_pinyin.py` 以后优先读取）；另用 `tools/audio/revert_rare_reps.py` 还原了 67 个「常用字读音本来就对、却换成生僻字」的音节。`tools/data/char-freq.json` 由 pinyin-pro 词库统计生成。
- **已修 F-09**：`ReadingResolver.matchPhrase` 原本只搜当前行/列，词条跨换行或分栏就匹配失败、回落单字默认音（「潦」默认 liáo）；改为同 block 按阅读顺序拼接所有行/列再匹配，并补跨列单测。
- **已修 F-10**（2026-12-24，审定人要求补 O-01）：新增 `tools/audio/fill_missing_syllables.py`，补 10 个常用次要读音单音音频（单字 6：揣 chuǎi、了 le、撩 liāo、咧 liě、切 qiē、啊 à；整词切音节 4：着急→zháo、横祸→hèng、迫击炮→pǎi、哪吒→né；钥匙→shi 切割/声调核验未过未写入）。写 `py:{拼音}` 条目，不覆盖字默认音；元数据 `tools/out/audio/py-missing-fill.json`，`build_by_pinyin.py` 重建时保留；`audio-index` 升 `0.5.0-signed-tts`（py 1280→1290）。试听页 `tools/out/audio/o01-audition/index.html`。
- **音频**：仍全部是 Tingting TTS 合成音（`status: tts-signed`），未做真人录音；1554 个文件 / 9.72 MB。

### 待审定人重点

1. 差异集 105 条：补 `src` 的辞书/文献级出处（当前多为“梵 …”“道家核心概念”等泛称）。
2. 古文名篇 522 条中 **123 条**与现代词典不同（通假/古音/词类活用），逐条在 `tools/out/review/todo-classic.json` 与 `signoff.csv`（人工复核=必查）。**注意**：这 123 条里已查出 2 条是误标（「序属」应为 shǔ、「所识」应为 shí，见 F-07），剩余条目仍可能混有同类错误，需审定人把关。
3. 多音字表 1054 字：来自 pinyin-pro，建议抽 10%。
4. 异体字 637 组：3 组混合读音沿用原人工组，其余同音异写，语义异体建议抽检。
5. 缺口 O-01：剩余 42 个多音次要读音无单音节 `py:` 音频（词条内由整词音频覆盖；单独点“多音：”会提示暂无语音）。其中 `zháo/shǎi/hèng/pèn/rāng/niù/děi` 等可用整词切音节再补（试听候选见 `tools/out/audio/o01-audition/index.html`），`ń/ńg/ňg/hng` 等叹词仅近似。

## 4. 签核操作（已完成，2026-12-23）

> 当前 `tools/data/review.json` 已填：`signedBy = "Allen He / 人工智能语音技术专家"`、`signedAt = "2026-12-23"`、
> `decision = "approved-with-changes"`、`comment = "已逐条核对"`；重跑 `review-readings.js` 后状态为 `signed-off`；
> `node tools/promote-audio.js` 已把音频转正为 `0.4.0-signed-tts / tts-signed`。以下留作复签/换人签核的操作说明。

审定人核对 `tools/out/review/report.md` 及三份 CSV 后，编辑 `tools/data/review.json`：

```json
"signoff": {
  "signedBy": "姓名（资质/方向）",
  "signedAt": "YYYY-MM-DD",
  "decision": "approved | approved-with-changes | rejected",
  "comment": "范围、保留意见"
}
```

重跑 `node tools/review-readings.js`：`stage` 变 `signed-off`、`status` 变 `signed-off`，
写入 `readings.json.review`，设置页随之显示审定人姓名与日期。**只有到这一步**，音频 `status` 才可转正：
运行 `node tools/promote-audio.js`，把 `audio-index.json` 从 `draft-tts` 改为 `tts-signed`（现有 TTS 定稿；
若日后换真人录音，再按 `docs/audio-pack.md §6` 改为 `recorded`），同步到 Android assets。

## 5. 产物

| 文件 | 内容 |
| --- | --- |
| `tools/data/review.json` | 复核阶段、签核登记、方法/决定/修正/缺口（唯一手改入口） |
| `tools/out/review/report.md` | 人读报告（总览、检查、已修、待确认、签核） |
| `tools/out/review/report.json` | 结构化结果（检查项、样例、统计） |
| `tools/out/review/signoff.csv` | 1425 条词条逐条清单（自动核对结论、必查/抽查、音频类型） |
| `tools/out/review/signoff-polyphones.csv` | 1054 个多音字清单（读音、注音、音频、来源） |
| `tools/out/review/signoff-variants.csv` | 637 组异体字清单 |
| `tools/out/review/todo-classic.json` | 125 条文言异读待确认条目 |
