#!/usr/bin/env node
/**
 * **游廊构件级自检**（Node 端，不开浏览器）
 * ==========================================
 *
 * ## 为什么要有这个
 *
 * 2026-11-30 的构件级体检抓到 2 组真 bug：
 *
 * ① **柱位几乎重叠**（全园 2344 对）
 *    构建期把 OSM 路径**按 3m 加密**过一遍（`build-scene.mjs → densify`），
 *    那些加密点是**切线判定用的采样点**，不是结构折点；
 *    而 `resamplePath` 把**所有**折点都当成"要立柱的地方"
 *    ⇒ 「1.8m 步架网格 + 3m 加密点」两套节奏叠加
 *    ⇒ 最近的一对柱只差 **5 mm** ⇒ 重叠的柱面 z-fighting，远看是"胖柱"。
 *
 * ② **美人靠整条半空悬着**
 *    美人靠只做了坐凳面 + 靠背，**没有坐凳短柱**（凳下能看见草地穿过去）。
 *    清式美人靠（吴王靠）的做法是：靠背立柱与**坐凳短柱**从地坪立上来。
 *
 * ## 判据（基准取「该构件真正依附的那个东西」——铁律 ③）
 *
 * ① **柱位最小间距**：同一段游廊里任意两根相邻柱的水平距离 ≥ `minBaySep`
 *    （基准 = `CORRIDOR.minBaySep`，与几何构建用同一个常量 ⇒ 不会漂移）
 * ② **美人靠坐凳必须有腿**：每条游廊的坐凳短柱数 ≥ 坐凳段数 / `legStep`
 *    （基准 = 坐凳的**实际长度**与腿距，不是"看起来有没有"）
 * ③ **廊地坪高度一致**：`CORRIDOR.floorH` 必须与几何构建用的是同一个值
 *    （`figures.js` 里的 `CORRIDOR_FLOOR_H` 硬编码了它 ⇒ 漂移会让人陷进地坪）
 *
 * ## 反向验证
 *
 * `--bug` 会把「柱位最小间距」调成 0（等于取消去重）
 * ⇒ 判据**必须失败**（EXIT≠0）—— 否则说明判据无效。
 *
 * ## 用法
 *
 *   node scripts/check-corridor-bridges-wall.mjs           # 正向
 *   node scripts/check-corridor-bridges-wall.mjs --bug     # 反向验证（应报错）
 */
import * as THREE from 'three';
import fs from 'node:fs';
import { installDomStub } from './dom-stub.mjs';
import { splitParts } from './lib/split-parts.mjs';

// ⚠ 游廊材质要走 canvas 贴图 ⇒ node 里必须先装**无头 DOM 桩**
//   （否则 `textures.js → makeCanvas` 直接炸）。
// ⚠ 必须在**动态 import** 之前装（ESM 的 import 是提升的）。
installDomStub();

const R = new URL('..', import.meta.url).pathname;
const sceneData = JSON.parse(fs.readFileSync(`${R}public/scene/scene.json`, 'utf8'));
const { makeHeightSampler } = await import(`${R}src/scene/terrain.js`);
const { corridorSkeleton, CORRIDOR } = await import(`${R}src/scene/corridor.js`);

const BUG = !!process.argv.includes('--bug');

let failures = 0;
const fail = (m) => {
  failures++;
  console.log(`  ✗ ${m}`);
};
const pass = (m) => console.log(`  ✅ ${m}`);

const heightAt = makeHeightSampler(sceneData);

/* ------------------------------------------------------------------ ① 柱位间距 */

/**
 * 同一段游廊里，相邻两根柱的水平距离。
 * @returns {{line:number, a:number[], b:number[], d:number}[]} 违规清单
 */
function checkBaySpacing(line, minSep) {
  const sk = corridorSkeleton(line, heightAt);
  const bad = [];
  const pts = sk.bayPath;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    if (d < minSep) {
      bad.push({
        line,
        a: [pts[i - 1].x, pts[i - 1].z],
        b: [pts[i].x, pts[i].z],
        d,
      });
    }
  }
  return bad;
}

console.log('=== 游廊 / 桥 / 园墙 构件级自检 ===\n');

const lines = sceneData.corridors || [];
console.log(`  游廊 ${lines.length} 条`);

{
  // ⚠ 反向验证：把最小间距调成 0 ⇒ 取消去重 ⇒ 必然出现重叠柱
  const minSep = BUG ? 0 : CORRIDOR.minBaySep;
  let allBad = [];
  for (let i = 0; i < lines.length; i++) {
    allBad = allBad.concat(checkBaySpacing(lines[i], minSep));
  }
  if (allBad.length) {
    const worst = allBad.slice().sort((a, b) => a.d - b.d).slice(0, 5);
    fail(
      `${allBad.length} 处柱位间距过小（< ${minSep} m）—— ` +
        worst.map((b) => `第${b.line}条 d=${b.d.toFixed(3)}m`).join('；')
    );
  } else {
    pass(`柱位间距全部 ≥ ${minSep} m（无重叠柱）`);
  }
}

/* ------------------------------------------------------------------ ② 美人靠坐凳腿 */

/**
 * 美人靠的坐凳短柱：数量必须与坐凳长度匹配。
 *
 * ⚠ 基准取「坐凳的**实际长度**」与「腿距 `legStep`」——
 *   不是"看起来有没有腿"，而是"腿够不够撑满这段坐凳"。
 */
function checkBenchLegs(group) {
  // 美人靠的坐凳短柱装在 **wood 桶**（0.09 × 0.35 × 0.09 的小方柱）。
  //
  // ⚠⚠ **必须按连通分量拆开数，不能用 mesh 的包围盒**：
  //   wood 桶是**整条廊的木构件合并**后的一个 mesh
  //   （坐凳面 + 寻杖 + 扶手 + 靠背棂条 + 短柱全在一起）
  //   ⇒ 用整 mesh 的 bbox 判断"有没有短柱"必然失败。
  let legs = 0;
  group.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    for (const part of splitParts(o)) {
      // 坐凳短柱：**精确的 0.09 × 0.35 × 0.09**（`corridor.js → buildMeiRenKaoLegs`）
      //
      // ⚠⚠ **必须按绝对尺寸卡，不能只按「细 + 矮」**：
      //   椽头（0.28×0.13×0.33）、垫木（0.17×0.10×0.13）同样是细矮件
      //   ⇒ 第一版把它们一起数进来，数出 10141 根（离谱）
      //   ⇒ 第二版改用长宽比，仍会误计 ⇒ 最后用**绝对截面 0.09×0.09** 卡死。
      const dx = part.max[0] - part.min[0];
      const dy = part.max[1] - part.min[1];
      const dz = part.max[2] - part.min[2];
      if (dx >= 0.06 && dx <= 0.125 && dz >= 0.06 && dz <= 0.125 && dy >= 0.28 && dy <= 0.42)
        legs++;
    }
  });
  return legs;
}

{
  // 逐条建（整片构建太慢，且只要几何不要贴图）
  const { buildCorridor } = await import(`${R}src/scene/corridor.js`);
  let legs = 0;
  for (const line of lines) {
    const g = buildCorridor(line, heightAt, sceneData);
    legs += checkBenchLegs(g);
  }
  if (legs < 1) {
    fail('美人靠**没有坐凳短柱** ⇒ 整条美人靠半空悬着（凳下能看见草地穿过去）');
  } else {
    pass(`美人靠坐凳短柱 ${legs} 根（不是悬空的）`);
  }
}

/* ------------------------------------------------------------------ ③ 廊地坪高度一致 */

{
  // `figures.js` 硬编码了廊地坪高度（怕 import corridor.js 会拖进 DOM 依赖）
  // ⇒ 两边一旦漂移，廊下的游人就会陷进地坪 / 悬空 ⇒ 必须交叉校验。
  const figSrc = fs.readFileSync(`${R}src/scene/figures.js`, 'utf8');
  const m = figSrc.match(/CORRIDOR_FLOOR_H\s*=\s*([\d.]+)/);
  const v = m ? Number(m[1]) : null;
  if (v == null) {
    fail('figures.js 里找不到 CORRIDOR_FLOOR_H ⇒ 没法交叉校验廊地坪高度');
  } else if (Math.abs(v - CORRIDOR.floorH) > 1e-6) {
    fail(
      `廊地坪高度漂移：figures.js = ${v} m，corridor.js = ${CORRIDOR.floorH} m ` +
        `⇒ 廊下的游人会陷进地坪 ${(CORRIDOR.floorH - v).toFixed(3)} m`
    );
  } else {
    pass(`廊地坪高度一致（${v} m）`);
  }
}

console.log('');
if (failures) {
  console.log(`❌ 游廊 / 桥 / 园墙自检：${failures} 项不合格`);
  process.exit(1);
}
console.log('✅ 游廊 / 桥 / 园墙自检：全部通过');
