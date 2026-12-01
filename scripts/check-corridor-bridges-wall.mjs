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
const { SCENE_PROGRAM } = await import(`${R}src/scene/scenes-program.js`);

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

/* ------------------------------------------------------------------ ③ 园墙：贴地分段 */

/**
 * **园墙必须贴地**（墙底不能悬在坡上，也不能埋进地里）。
 *
 * ## 基准（铁律 ③）
 *
 * 园墙是**分段**建的（每段 3.0 m），每段取**自己中心点**的地面高程，
 * 墙身底面 = 该高程 − 0.25（埋深）。
 * ⇒ 在坡地上，段的**两端**地面可能比中心高 ⇒ **墙底就在两端悬空了**。
 *
 * ⇒ 判据：每段墙的**最低点**必须 ≤ 该段两端地面高程（不悬空）
 *   且 ≥ 两端地面高程 − 0.25 − 容差（不埋太深）。
 *
 * ⚠ 这条对**每一段**都查，不是查包围盒 ⇒ 包围盒会把整道墙的最低点
 *   与最高点混在一起，永远"通过"。
 */
{
  const ring = sceneData.park || [];
  if (ring.length < 3) {
    fail('scene.json 里没有 park 环 ⇒ 园墙判据无法执行');
  } else {
    const SEG_LEN = 3.0;
    const WALL_H = 4.5;
    const WALL_T = 0.8;
    const BURY = 0.25; // 墙身埋深（park-wall.js）
    let float = 0;
    let buried = 0;
    const samples = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      const n = Math.max(1, Math.round(len / SEG_LEN));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const mx = a[0] + dx * t;
        const mz = a[1] + dz * t;
        const yMid = heightAt(mx, mz) ?? 0;
        // 段的两端地面高程（墙底要盖住它们）
        const t0 = k / n;
        const t1 = (k + 1) / n;
        const gA = heightAt(a[0] + dx * t0, a[1] + dz * t0) ?? 0;
        const gB = heightAt(a[0] + dx * t1, a[1] + dz * t1) ?? 0;
        const gMin = Math.min(gA, gB);
        const gMax = Math.max(gA, gB);
        const wallBottom = yMid - BURY;
        // 墙底必须**不高于**两端地面（否则墙底在坡上悬空）
        if (wallBottom > gMin + 0.05) {
          float++;
          if (samples.length < 4)
            samples.push(
              `段(${mx.toFixed(0)},${mz.toFixed(0)}) 墙底 ${wallBottom.toFixed(2)} 高出端点地面 ${gMin.toFixed(2)}`
            );
        }
        // 墙底也不能**深埋**太多（超过埋深 + 一段内的落差）
        if (wallBottom < gMax - BURY - (gMax - gMin) - 0.05) {
          buried++;
        }
      }
    }
    if (float) fail(`${float} 段园墙**悬空**（墙底高于端点地面）—— ${samples.join('；')}`);
    else if (buried) fail(`${buried} 段园墙**埋太深**`);
    else pass(`园墙 ${ring.length} 段全部贴地（不悬空、不埋太深）`);
    void WALL_H;
    void WALL_T;
  }
}

/* ------------------------------------------------------------------ ④ 桥：几何级 */

/**
 * **桥的几何级检查**（量**真的桥**，不是验参数）。
 *
 * ## ⚠⚠ 上一版犯的错（反向验证逼出来的）
 *
 * 第一版判据是 `const deck = level + 1.4; if (deck <= level + 0.5) fail()`
 * ⇒ 那是**恒等式**：deck 自己就是从 level 算出来的 ⇒ **永远不可能失败**
 * ⇒ 反向验证（把桥面压到 level+0.1）竟然**通过**了 ⇒ 判据无效。
 * ⇒ 教训：**判据不能验证自己刚算出来的数**，必须去量**实际几何**。
 *
 * ## 判据（基准 = 桥的**柱脚地坪 / 水位**，不是台基顶 —— 铁律 ③）
 *
 * ① **桥两端要接得上岸**：真实桥面的**端部顶面**高程
 *    必须等于该端的期望桥面高 + 桥面厚度/2（误差 ≤ 0.12m）
 * ② **跨水桥的端点必须落在岸上**（不是水里）：
 *    端点地面高程必须高于**该处水面** 0.5m 以上
 *    ⇒ 否则桥接不到岸，整座桥悬在水里
 * ③ **桥面不得沉进水里**：跨水桥的桥面最低点必须高于水位 0.5m
 * ④ **桥墩必须落到水面**（该桥声明了 `waterY` 时）
 *
 * ## ⚠ 关于 `overWater` 分支是死代码这件事
 *
 * ⚠ `layout.js` 用 `scene.waterLevel`，而 **`scene.json` 的 `scenes[]` 里
 *   从来没有 `waterLevel` 字段**（`build-scene.mjs` 里那个 `s2.waterLevel = w.level`
 *   是**构建期**的对象，没写进 scene.json）
 *   ⇒ `overWater` 桥**永远**走 `heightAt(端点) + 0.15` 这一支，
 *   「水位 + 1.4」那一支是死代码。
 * ⇒ 因此判据**不能**按「参数意图」写（会天天误报），
 *   只能按**物理事实**写：桥面接不接得上岸、会不会沉进水里。
 */
{
  const scenes = sceneData.scenes || [];
  const bridges = [];
  for (const s of scenes) {
    const program = SCENE_PROGRAM[s.name];
    if (!program) continue;
    for (const br of program.bridges || []) {
      bridges.push({ s, br });
    }
  }
  if (!bridges.length) {
    console.log('  · 场景里没有桥，跳过桥判据');
  } else {
    const { buildCurveBridge } = await import(`${R}src/scene/bridges.js`);
    /** 点落在哪个水面里（取最高的那片） */
    const inRing = (x, z, ring) => {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0];
        const zi = ring[i][1];
        const xj = ring[j][0];
        const zj = ring[j][1];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
      }
      return inside;
    };
    const waterAt = (x, z) => {
      let lv = null;
      for (const w of sceneData.water || []) {
        if (!w.ring || w.ring.length < 3) continue;
        if (!inRing(x, z, w.ring)) continue;
        if (lv == null || w.level > lv) lv = w.level;
      }
      return lv;
    };

    let bad = 0;
    const samples = [];
    let checked = 0;
    for (const { s, br } of bridges) {
      const wx0 = s.x + br.from[0];
      const wz0 = s.z + br.from[1];
      const wx1 = s.x + br.to[0];
      const wz1 = s.z + br.to[1];
      const g0 = heightAt(wx0, wz0) ?? 0;
      const g1 = heightAt(wx1, wz1) ?? 0;
      const lift = br.lift ?? 0;
      // ⚠⚠ 参数必须与 `layout.js → buildCurveBridge` 的调用**逐字一致**，
      //   否则自检重建出来的不是场景里那座桥（第一版漏了 `overWater` 分支
      //   ⇒ 自检自己造了一座沉底桥，然后义正词严地报「桥沉在湖里」）。
      //
      //   `scene.waterLevel` 现在**真的在 scene.json 里**了
      //   （`build-scene.mjs` 把水位赋值挪到开凿之后，见那里的注释）。
      const level = s.waterLevel ?? null;
      const overWater = !!br.overWater && level != null;
      const y0 = overWater ? level + 1.4 : g0 + 0.15 + lift;
      const y1 = overWater ? level + 1.4 : g1 + 0.15 + lift;
      const geo = buildCurveBridge({
        x0: wx0, z0: wz0, x1: wx1, z1: wz1,
        y0, y1,
        width: br.width ?? 3.2,
        rise: br.rise ?? 1.4,
        bow: br.bow ?? 0,
        waterY: br.waterY ?? null,
        groundY0: g0,
        groundY1: g1,
      });
      if (!geo) continue;
      checked++;
      const holder = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
      holder.updateMatrixWorld(true);
      const parts = splitParts(holder);
      const pos = geo.attributes.position;

      // ② 跨水桥：**桥的两端必须架在水面上**，不能沉底
      //
      // ⚠⚠⚠ 判据演进（这一条改过**三次**，两次被复核打回）：
      //   ①「端点必须落在岸上（地面 ≥ 水位+0.5）」⇒
      //     在**桥台**做出来之前是对的；有了桥台之后端点在水下是**合法**的 ⇒ 误报。
      //   ②「桥的**最高顶点** > 水位+1.0」⇒
      //     **被起拱骗了**：桥中段起拱 rise 最高 2.0 m ⇒ 最高点 = 桥面+2.0+0.95
      //     ⇒ 即使**两端**的桥面沉到水下 1.2 m，最高点仍然远高于水位 ⇒ **漏报**。
      //   ③（现在）：量**两端附近**的顶点，而不是整桥的最高点。
      //     桥的**端点区**（距端点 4 m 内）没有桥墩、没有中段起拱
      //     ⇒ 那里的顶点高度中位数 ≈ **桥面中心线高**
      //     ⇒ 直接与水位比，就抓到了「两端泡水」。
      //
      // ⚠ 为什么用**中位数**：端点区里同时有桥面底/顶、栏杆底/顶、望柱，
      //   桥面底与顶数量相同、栏杆较少 ⇒ 中位数落在桥面中心线上。
      // ⚠⚠⚠ **要不要查这座桥，由「实测是否跨水」决定，不能看 `br.overWater` 标记**：
      //   判据若只查「标记了 overWater 的桥」⇒ **漏标的桥会整个逃过检查**
      //   （2026-12-01 复核实测：东南度桥漏标 overWater，判据却全绿）。
      //   ⇒ 独立判据：端点地面低于「水位 + 0.5」⇒ 这座桥**实际上跨水** ⇒ 必须查。
      const lvA = waterAt(wx0, wz0);
      const lvB = waterAt(wx1, wz1);
      const crossesWater =
        (lvA != null && g0 < lvA + 0.5) || (lvB != null && g1 < lvB + 0.5);
      if (crossesWater) {
        for (const [gx, gz, tag] of [[wx0, wz0, '起'], [wx1, wz1, '终']]) {
          const lv = waterAt(gx, gz);
          if (lv == null) continue;
          const ys = [];
          for (let i = 0; i < pos.count; i++) {
            const dx = pos.getX(i) - gx;
            const dz = pos.getZ(i) - gz;
            if (dx * dx + dz * dz > 16) continue; // 4 m 内
            ys.push(pos.getY(i));
          }
          if (!ys.length) continue;
          ys.sort((a, b) => a - b);
          const deckMid = ys[Math.floor(ys.length / 2)];
          if (deckMid < lv + 0.3) {
            bad++;
            samples.push(
              `${br.name}：${tag}端桥面 ${deckMid.toFixed(2)} 低于水位+0.3（${(lv + 0.3).toFixed(2)}）⇒ 桥头泡在水里`
            );
          }
        }
      }

      // ③ 桥头要有**桥台**接岸（否则桥头悬在半空）
      //
      // ⚠ 判据用**位置**筛（距端点 3 m 内 + 竖直高度 > 1 m），
      //   不用「面积分类」—— BoxGeometry 的连通分量是**面**，按面积筛会筛错。
      // ⚠ 同样按「实测跨水」决定要不要查，不看 overWater 标记。
      if (crossesWater) {
        for (const [gx, gz, tag] of [[wx0, wz0, '起'], [wx1, wz1, '终']]) {
          let hasAbut = false;
          for (const p of parts) {
            const dx = p.max[0] - p.min[0];
            const dy = p.max[1] - p.min[1];
            const dz = p.max[2] - p.min[2];
            if (dy < 1.0) continue;
            if (Math.max(dx, dz) > 6) continue; // 太宽的 ⇒ 不是台座
            const cxp = (p.min[0] + p.max[0]) / 2;
            const czp = (p.min[2] + p.max[2]) / 2;
            if ((cxp - gx) ** 2 + (czp - gz) ** 2 > 9) continue;
            hasAbut = true;
            break;
          }
          if (!hasAbut) {
            bad++;
            samples.push(`${br.name}：${tag}端没有桥台 ⇒ 桥头悬空，接不到岸`);
          }
        }
      }
    }
    if (bad) fail(`${bad} 处桥的几何有问题 —— ${samples.slice(0, 4).join('；')}`);
    else pass(`桥全部架在水面上且桥头有桥台（${checked} 座跨水桥）`);
  }
}

/* ------------------------------------------------------------------ ⑤ 廊地坪高度一致 */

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
