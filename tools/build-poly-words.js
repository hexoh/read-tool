#!/usr/bin/env node
/**
 * P2：现代文多音词条（kind=poly）批量生成
 *
 *   node tools/build-poly-words.js [--dry]
 *
 * 数据来源：pinyin-pro@3.29.5 自带词典（MIT）dict2/dict3/dict4 的「词 → 拼音」条目。
 * 筛选规则（全部满足才收）：
 *  1. 纯汉字词，2–4 字；
 *  2. 拼音音节数 == 字数，且每个音节都是该字在 lexicon 里的已知读音（主音或多音表）；
 *  3. 至少有一个多音字在词内的读音 ≠ 该字默认主音（否则不改变结果，无收录价值）。
 * 优先级：人工白名单常用词优先；其余按 dict2（每字最多 4 个词）→ dict3 补齐，总数 800。
 *
 * 产物：tools/data/poly-words.json（words: [词, 词内拼音, 来源标签]）
 * 注意：不写入 context-terms.ritual（否则现代文会被判成诵读页）；由 expand-polyphones.js 合并进 readings.json。
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "tools", "data", "poly-words.json");
const LEX = path.join(ROOT, "tools", "out", "data", "lexicon.json");
const DRY = process.argv.includes("--dry");
const LIMIT = 800;

// 常用词优先（只在候选集中命中时生效）
const PRIORITY = `
银行 行业 行列 行家 行情 同行 内行 外行 支行 总行 商行 行长 行规 懂行 入行 各行
成长 生长 增长 长辈 长者 长相 校长 市长 部长 县长 班长 家长 长年
音乐 乐器 乐曲 乐团 乐队 乐谱 乐章
高兴 兴趣 兴奋 兴致 尽兴 扫兴
宁愿 宁可 宁肯
处理 处世 处所 处境 处事 处方 处分 相处 设身处地
假期 假日 放假 休假 请假 暑假 寒假 病假 事假 婚假
冠军 夺冠 冠亚军
弹琴 弹奏 弹性 弹力 子弹 炮弹 弹药 炸弹 导弹 手榴弹
种子 种类 种植 播种 物种 工种 火种 种地 种田
重量 重新 重复 重叠 重逢 重阳 沉重 重视 重要 重温 重启
更新 更换 更改 更正 更衣
间隔 间断 间接 间谍 空间 时间
数落 数说 数一数二 数九寒天 数学 数量 数据
差别 差异 差距 差错 差价 差劲 差事 出差 参差
参与 参加 参考 参观 参数 人参
堵塞 塞子 塞车 边塞 塞外 要塞 闭塞 茅塞顿开
宝藏 藏身 隐藏 西藏 藏族
模范 模样 模型 模具 模仿
露水 露脸 露馅 露面 暴露 显露
接触 传染 传记 传奇
调节 调整 调解 调和 调皮 调味 调换 调查 调动 调度 声调 音调
漂白 漂泊 漂浮 漂流 漂亮 漂洗
剥削 削皮 削弱
吐血 血型 血液 血管
着陆 着落 着手 着重 着急 着火 着凉 穿着 看着
的士 目的 打的
了解 了结 一目了然
归还 还钱 还书 还债 还是 还有 还要
首都 都市 都城 古都 都是 全都
尽量 尽力 尽管
悄然 悄声 悄悄
卡车 卡片 贺卡 关卡 卡住
挨个 挨近 挨打 挨饿
答应 回答 答案 答复
等待 对待 待会儿
提防 提高 提供
方便 便宜 便利 大腹便便
成分 过分 部分 充分 水分 分开 分工
供应 供给 供不应求 供奉 供品 供认
应该 应当 应届 应聘 应酬 应验
模特 模糊 模拟 模板
`.trim().split(/\s+/);

async function loadDict(file, name) {
  // 直接读源文本并按对象字面量解析，避免依赖 ESM 默认导出名
  const src = fs.readFileSync(path.join(ROOT, "tools", "node_modules", "pinyin-pro", "dist", "esm", "data", file), "utf8");
  const m = src.match(/const\s+\w+\s*=\s*(\{[\s\S]*?\});\s*\n\s*(?:const|export|Pattern)/);
  if (!m) throw new Error("无法解析 " + file);
  return new Function("return (" + m[1] + ")")();
}

function main() {
  const lex = JSON.parse(fs.readFileSync(LEX, "utf8")).chars;
  // 去声调比较：词条词典里常见轻声（种子 zhǒng zi、便宜 pián yi），按同音节容忍
  const toneless = (p) => p.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ü/g, "v");

  function collect(dict, tag, minL, maxL) {
    const out = [];
    for (const [w, py] of Object.entries(dict)) {
      if (!/^[\u4e00-\u9fff]+$/.test(w)) continue;
      const cs = [...w];
      if (cs.length < minL || cs.length > maxL) continue;
      const syl = String(py).trim().split(/\s+/);
      if (syl.length !== cs.length) continue;
      let ok = true;
      const disPcs = [];
      const allPcs = [];
      for (let i = 0; i < cs.length; i++) {
        const info = lex[cs[i]];
        if (!info) { ok = false; break; }
        const s = syl[i];
        const known = [info.p, ...((info.poly || []).map((r) => r.p))].filter(Boolean);
        const isPoly = info.poly && info.poly.length > 1;
        // 多音字要求词内读音是已知读音之一（或同音节的轻声变体）；
        // 非多音字只做同音节校验（容忍 子/头/们 等轻声后缀）
        const knownOk = known.includes(s) || known.some((k) => toneless(k) === toneless(s));
        if (!knownOk) { ok = false; break; }
        if (isPoly) {
          allPcs.push(cs[i]);
          if (s !== info.p) disPcs.push(cs[i]);
        }
      }
      if (ok && disPcs.length) out.push({ w, py: syl.join(" "), tag, disPcs, allPcs });
    }
    return out;
  }

  Promise.all([
    loadDict("dict2.mjs", "dict2"),
    loadDict("dict3.mjs", "dict3"),
    loadDict("dict4.mjs", "dict4"),
  ]).then(([d2, d3, d4]) => {
    const c2 = collect(d2, "pinyin-pro:dict2", 2, 2);
    const c3 = collect(d3, "pinyin-pro:dict3", 3, 3);
    const c4 = collect(d4, "pinyin-pro:dict4", 4, 4);
    const byWord = new Map();
    for (const x of [...c2, ...c3, ...c4]) if (!byWord.has(x.w)) byWord.set(x.w, x);

    const selected = [];
    const selectedSet = new Set();
    const countByChar = {};
    const covered = new Set();
    const add = (x) => {
      if (!x || selectedSet.has(x.w)) return false;
      selected.push(x);
      selectedSet.add(x.w);
      x.allPcs.forEach((c) => { countByChar[c] = (countByChar[c] || 0) + 1; });
      x.disPcs.forEach((c) => covered.add(c));
      return true;
    };

    // 1) 白名单优先
    let priorityHits = 0;
    for (const w of PRIORITY) {
      if (add(byWord.get(w))) priorityHits++;
    }

    // 2) dict2 覆盖优先：先收能带来新多音字的词（每字最多 6 个）
    const isNew = (x) => x.disPcs.some((c) => !covered.has(c));
    for (const x of c2) {
      if (selected.length >= LIMIT - 140) break;
      if (!isNew(x)) continue;
      if (x.allPcs.some((c) => (countByChar[c] || 0) >= 6)) continue;
      add(x);
    }
    // 3) dict2 常用补充：每字最多 4 个，避免单一多音字占满
    for (const x of c2) {
      if (selected.length >= LIMIT - 25) break;
      if (x.allPcs.some((c) => (countByChar[c] || 0) >= 4)) continue;
      add(x);
    }

    // 4) dict3 补齐：优先覆盖尚未出现过的多音字
    const c3sorted = [...c3].sort((a, b) =>
      (b.disPcs.some((c) => !covered.has(c)) ? 1 : 0) - (a.disPcs.some((c) => !covered.has(c)) ? 1 : 0)
    );
    for (const x of c3sorted) {
      if (selected.length >= LIMIT) break;
      add(x);
    }

    selected.sort((a, b) => a.w.localeCompare(b.w, "zh-Hans-CN"));
    const allCovered = new Set();
    selected.forEach((x) => x.disPcs.forEach((c) => allCovered.add(c)));
    console.log(`候选：dict2 ${c2.length} · dict3 ${c3.length} · dict4 ${c4.length}`);
    console.log(`白名单命中 ${priorityHits}/${PRIORITY.length}；最终收录 ${selected.length} 条，覆盖多音字 ${allCovered.size} 个`);
    console.log("样例：" + selected.slice(0, 20).map((x) => `${x.w}:${x.py}`).join("  "));

    if (DRY) return;
    const out = {
      version: "0.1.0-draft",
      note: "现代文多音词条（kind=poly）。由 pinyin-pro@3.29.5 词典（MIT）按「词内读音≠字库默认主音」筛出，未审定，仅作语境判定草稿。",
      source: "pinyin-pro@3.29.5 dict2/dict3/dict4 (MIT) + 人工白名单排序",
      words: selected.map((x) => [x.w, x.py, x.tag]),
    };
    fs.writeFileSync(OUT, JSON.stringify(out));
    console.log(`写入 ${path.relative(ROOT, OUT)} ${(fs.statSync(OUT).size / 1024).toFixed(1)}KB`);
  }).catch((e) => { console.error(e); process.exit(1); });
}

main();
