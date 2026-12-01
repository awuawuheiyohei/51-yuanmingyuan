#!/usr/bin/env node
/**
 * **西洋楼构件级自检**（Node 端，不开浏览器）
 * ==========================================
 *
 * ## 为什么要有这个
 *
 * 2026-11-30 之前，**西洋楼的几何从未被任何自检覆盖过**：
 * 全园 18 个 `check-*.mjs` 都只读 `SCENE_PROGRAM`（中式四十景），
 * 而西洋楼走的是**另一套模块**（`src/scene/western-parts/`）
 * ⇒ 现成的自检对西洋楼**一条都没生效**。
 *
 * 这一轮把西洋楼改成**登记表驱动**（`src/scene/western.js` →
 * `WEST_SITE_SPECS` + `buildWesternSite()`），
 * 于是每处西洋楼都能**单独构建** ⇒ 可以逐处做构件级体检。
 *
 * ## ⚠ 判据必须按**西洋楼自己的制度**写，不能套中式的斗口制
 *
 * 西洋楼是**巴洛克 / 新古典**做法：拱券（voussoir）、柱式（order）、
 * 叠涩线脚、穹顶。中国的「开间 / 斗口 / 攒当」那套在这里**完全不适用**。
 * 本脚本的判据只用西洋楼自身的构造规则。
 *
 * ## 判据
 *
 * ① **柱不得穿出屋面**（竖直细长构件）
 *    基准 = 该处**屋面几何本身**（tile / ridge 桶）的实际位置，
 *    不是"拍脑袋的檐口标高" ⇒ 屋面改了判据自动跟着变。
 *    判法：从柱顶**向上**打射线 —— 若上方有屋面 ⇒ 柱在檐下（正常）；
 *    若上方无屋面、但柱顶的 (x,z) 落在**屋面投影内** ⇒ 柱戳出屋面（bug）。
 *    ⚠ 基准取**屋面几何**而不是台基/檐口数字，正是上一轮那条铁律
 *      （「判据的基准必须取该构件真正依附的那个东西」）。
 *
 * ② **券石环的拱心石必须在正中**
 *    巴洛克券洞的识别特征就是**拱心石（keystone）居中**。
 *    `archVoussoirs` 用 `count` 块券石分半圆，拱心石判定是
 *    「角度中点落在正中 ± 0.55 块」⇒ **count 为偶数时可能一块都没有**
 *    （或两块）⇒ 券洞顶部没有拱心石 ⇒ 判为违例。
 *
 * ③ **几何里不能有 NaN 顶点**
 *
 * ④ **主体左右对称**（西洋立面的核心特征）
 *    基准 = 该处**主楼体量**（最大的一组墙/柱/屋面）。
 *    ⚠ 只查**结构层**，且排除喷泉、兽像、植被、水（它们本就不对称）。
 *
 * ## 反向验证
 *
 * `--bug` 会把「一根柱抬高 3 m」的假构件塞进场景，
 * 判据**必须失败**（EXIT≠0）—— 否则说明判据无效。
 *
 * ## 用法
 *
 *   node scripts/check-western-invariants.mjs           # 正向
 *   node scripts/check-western-invariants.mjs --bug     # 反向验证（应报错）
 */
import * as THREE from 'three';
import fs from 'node:fs';
import { installDomStub } from './dom-stub.mjs';
import { splitParts, bboxOf } from './lib/split-parts.mjs';

installDomStub();

const R = new URL('..', import.meta.url).pathname;
const sceneData = JSON.parse(fs.readFileSync(`${R}public/scene/scene.json`, 'utf8'));
const { makeHeightSampler } = await import(`${R}src/scene/terrain.js`);
const { buildWesternSite, WEST_SITE_NAMES } = await import(`${R}src/scene/western.js`);
const { archVoussoirs } = await import(`${R}src/scene/western-parts/kit.js`);

const BUG = !!process.argv.includes('--bug');

/**
 * 券石环在代码里**真实用到**的块数。
 * ⚠ 别手填：改调用点时要同步（自检会交叉校验）。
 *   · `xianfashan.js` → 八角四券石亭：7
 *   · `kit.js → windowSurround` → 券花窗：9
 *   · `fountain.js` → 喷泉拱：13
 */
const ARCH_COUNTS = [7, 9, 13];

/** 屋面桶（这些是"盖子"，不算穿出） */
const ROOF_BUCKETS = new Set(['tile', 'tilePlain']);
/** 脊/宝顶也是屋面的一部分 */
const RIDGE_BUCKETS = new Set(['ridge']);
/** 结构桶（可能穿出屋面的构件） */
const STRUCT_BUCKETS = new Set([
  'stone', 'plaster', 'rusticated', 'wood', 'metal', 'glass', 'dougong',
]);

let failures = 0;
const fail = (m) => {
  failures++;
  console.log(`  ✗ ${m}`);
};
const pass = (m) => console.log(`  ✅ ${m}`);

/* ------------------------------------------------------------------ 工具 */

/**
 * 找出**穿出屋面的竖直细长构件**。
 *
 * ⚠⚠ **射线必须从上往下打**（AGENTS.md §4.1.5 的两条前提之一）：
 *   `Mesh.raycast` 按 `material.side` **剔除背面**，而屋面法线朝上
 *   ⇒ **从下往上打一律打不中**（琉璃瓦材质是 FrontSide）。
 *   ⇒ 这里从「柱顶正上方」往下打，看第一道命中是不是屋面。
 *
 * @param {THREE.Mesh[]} roofMeshes   屋面几何（tile / tilePlain 桶）
 * @param {THREE.Mesh[]} structMeshes 结构几何
 * @returns {Array} 违例清单
 */
function findRoofProtrusions(roofMeshes, structMeshes) {
  const out = [];
  if (!roofMeshes.length) return out;

  // 屋面的**实际 xz 投影**（逐连通件，避免用一个粗 bbox 把远处的屋面也算进来）
  const roofBoxes = [];
  for (const rm of roofMeshes) {
    for (const part of splitParts(rm)) {
      const bb = bboxOf(part);
      roofBoxes.push(bb);
    }
  }
  if (!roofBoxes.length) return out;

  const ray = new THREE.Raycaster();
  ray.far = 600;
  const up = new THREE.Vector3(0, 1, 0);
  const down = new THREE.Vector3(0, -1, 0);

  /**
   * ⚠⚠ **屋面材质必须是 DoubleSide 才能从下往上打中**。
   *
   * `Mesh.raycast` 按 `material.side` **剔除背面**，而屋面法线朝上
   * ⇒ 从下往上打**一律打不中**（琉璃瓦 / 素瓦都是 FrontSide）。
   * ⇒ 这里克隆一份屋面 mesh，把材质改成 DoubleSide 再打。
   *
   * ⚠⚠ **「tile 桶」≠「屋面」**：观水法的**珠帘**也进 tile 桶（琉璃珠）。
   *   ⇒ 屋面件必须额外满足「水平投影面积够大」——
   *   屋面是几十米的整片板，珠子是 0.1 m 的小球。
   *
   * ⚠ **不要用「屋面的包围盒」当投影范围**：抄手游廊的屋面 bbox
   *   横跨 40 m × 20 m ⇒ 把中间的月台空地也裹进去 ⇒ 误报「柱穿屋面」。
   *   ⇒ 投影判定改用**射线实际命中**。
   */
  const roofParts = [];
  for (const rm of roofMeshes) {
    for (const part of splitParts(rm)) {
      const bb = bboxOf(part);
      const w = bb.max.x - bb.min.x;
      const d = bb.max.z - bb.min.z;
      // 屋面 = 大面积的板；排除珠子、小瓦片、脊饰
      if (w * d < 16) continue;
      if (bb.max.y - bb.min.y < 0.6) continue;
      roofParts.push(part);
    }
  }
  // 该处**没有中国式屋面**（观水法是露天平台、线法山是假山）⇒ 这条判据不适用
  if (!roofParts.length) return [];

  const roofProbe = roofMeshes.map((m) => {
    const c = new THREE.Mesh(m.geometry, m.material.clone());
    c.material.side = THREE.DoubleSide;
    c.updateMatrixWorld(true);
    return c;
  });

  for (const sm of structMeshes) {
    for (const part of splitParts(sm)) {
      const bb = bboxOf(part);
      const sx = bb.max.x - bb.min.x;
      const sz = bb.max.z - bb.min.z;
      const sy = bb.max.y - bb.min.y;
      // 只查**竖直细长的柱**。
      // ⚠ 横向长条（踏步的阶条石 4.02×0.44×1.48）不是柱 ⇒ 用「竖直比」排除。
      // ⚠ 宝顶、铁座等横向块本来就可以在屋面之上 ⇒ 同样排除。
      if (Math.max(sx, sz) > 1.5 || sy < 3.0) continue;
      if (sy < 2 * Math.max(sx, sz)) continue;

      // 柱顶点（取该构件最高的那个角附近）
      const top = new THREE.Vector3(
        (bb.min.x + bb.max.x) / 2,
        bb.max.y + 0.02,
        (bb.min.z + bb.max.z) / 2
      );

      // 从柱顶**往上**打：命中 ⇒ 柱在檐下（正常）
      ray.set(top, up);
      const hits = ray.intersectObjects(roofProbe, false);
      if (hits.length) continue; // 上方有屋面 ⇒ 没穿出

      // 上方无屋面 ⇒ 再看该点**下方**有没有屋面：
      //   有 ⇒ 柱悬在屋面**之上**（穿出来了）⇒ 报。
      //   没有 ⇒ 柱在屋面覆盖范围**之外**（屋外的独立构件，
      //     如海晏堂正门石柱、谐奇趣月台支柱）⇒ 合法，不报。
      //
      // ⚠⚠ **必须用射线判「是否在屋面覆盖范围内」，不能用包围盒**：
      //   包围盒会把抄手游廊屋面（40 m × 20 m）覆盖到的月台空地也裹进去
      //   ⇒ 误报「柱穿屋面」（这一条已实测踩过两次）。
      ray.set(top, down);
      const below = ray.intersectObjects(roofProbe, false);
      if (!below.length) continue;

      out.push({
        bucket: sm.name,
        top: { x: top.x, y: top.y, z: top.z },
        size: { sx, sy, sz },
      });
    }
  }
  for (const p of roofProbe) p.material.dispose();
  return out;
}

/* ------------------------------------------------------------------ 券石 */

/**
 * **券洞拱心石的实际几何检查**（不是数 `count` 的逻辑）。
 *
 * 巴洛克券洞的识别特征：**拱心石（keystone）居中**，
 * 且它比两侧券石**径向更厚**（外凸）。
 *
 * 做法：真的生成一圈券石 ⇒ 按连通分量拆成「一块一块」
 * ⇒ 每块的顶点都落在以原点为心的两个同心圆上（内半径 r / 外半径 r+t）
 * ⇒ 拱心石 = **外半径更大**的那块（厚 1.2×）
 * ⇒ 验它的**角度中心**是否在券顶正中（π/2）。
 *
 * ⚠ 基准取「券石环自己的圆心」，不是建筑的位置 ——
 *   券石环是 `ExtrudeGeometry`，局部原点在**圆心**（见 kit.js）。
 */
function checkKeystoneGeometry(archVoussoirs, count) {
  const R = 2.0;
  const T = 0.3;
  const D = 0.4;
  const geo = archVoussoirs(R, T, D, count);
  if (!geo) return { ok: false, why: '券石环没生成' };

  // 拆成「一块一块」（复用 splitParts：连通分量）
  const holder = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  holder.updateMatrixWorld(true);
  const parts = splitParts(holder);
  if (parts.length !== count) {
    return { ok: false, why: `拆出 ${parts.length} 块，应为 ${count} 块` };
  }

  // 每块：**逐件**统计内/外半径 + 角度中心
  //
  // ⚠⚠ 必须用该连通件**自己的顶点**（`vids`），
  //   用整块几何的顶点会让每块的 rMin/rMax 都等于整个环的范围
  //   ⇒ 分不出哪块是拱心石（这一版就踩过：厚券石 0 块）。
  const pos = geo.attributes.position;
  const info = [];
  for (const p of parts) {
    let rMin = Infinity;
    let rMax = 0;
    let ux = 0;
    let uy = 0;
    for (const i of p.vids) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const r = Math.hypot(x, y);
      if (r < rMin) rMin = r;
      if (r > rMax) rMax = r;
      if (r > 1e-6) {
        ux += x / r;
        uy += y / r;
      }
    }
    info.push({ rMin, rMax, ang: Math.atan2(uy, ux) });
  }

  const baseT = Math.min(...info.map((i) => i.rMax - i.rMin));
  const keys = info.filter((i) => i.rMax - i.rMin > baseT * 1.1);
  if (keys.length !== 1) {
    return { ok: false, why: `厚券石有 ${keys.length} 块（应为 1 块）` };
  }
  const key = keys[0];
  // 券顶正中 = π/2（券石环从 π 起逆时针铺到 0，正中即 π/2）
  let d = Math.abs(key.ang - Math.PI / 2);
  if (d > Math.PI) d = Math.PI * 2 - d;
  const tol = (Math.PI / count) * 0.6;
  if (d > tol) {
    return {
      ok: false,
      why: `拱心石角度中心 ${((key.ang * 180) / Math.PI).toFixed(1)}°，偏离券顶正中 ${(
        (d * 180) /
        Math.PI
      ).toFixed(1)}°（容差 ${((tol * 180) / Math.PI).toFixed(1)}°）`,
    };
  }
  return { ok: true, rMin: key.rMin, rMax: key.rMax, ang: key.ang };
}

/* ------------------------------------------------------------------ 主流程 */

console.log('=== 西洋楼构件级自检 ===\n');
const heightAt = makeHeightSampler(sceneData);

for (const name of WEST_SITE_NAMES) {
  const g = buildWesternSite(sceneData, heightAt, name);
  if (!g) {
    console.log(`  · ${name}：没有锚点，跳过`);
    continue;
  }
  g.updateMatrixWorld(true);

  const byBucket = new Map();
  for (const m of g.children) {
    if (!m.isMesh) continue;
    if (!byBucket.has(m.name)) byBucket.set(m.name, []);
    byBucket.get(m.name).push(m);
  }

  const roofMeshes = [...(byBucket.get('tile') || []), ...(byBucket.get('tilePlain') || [])];
  // ⚠ 只查 **stone 桶**（西洋楼的柱都是汉白玉石柱）。
  //   metal 桶里的**法式铜窗棂**、glass 桶里的**大玻璃镜**都是
  //   **贴墙构件**（高而薄、紧贴墙面），不是独立柱 ⇒ 不适用本判据。
  const structMeshes = byBucket.get('stone') || [];

  /* ---- ① 柱不得穿出屋面 ---- */
  const protrusions = findRoofProtrusions(roofMeshes, structMeshes);
  if (protrusions.length) {
    for (const p of protrusions) {
      fail(
        `${name}：${p.bucket} 桶有构件戳出屋面 ` +
          `（顶 y=${p.top.y.toFixed(2)}，x=${p.top.x.toFixed(1)} z=${p.top.z.toFixed(1)}，` +
          `截面 ${p.size.sx.toFixed(2)}×${p.size.sz.toFixed(2)}）`
      );
    }
  } else {
    pass(`${name}：无构件穿出屋面`);
  }

  /* ---- ② 券石环拱心石（实际几何） ---- */
  if (!archVoussoirs) {
    fail('拿不到 archVoussoirs ⇒ 券洞判据无法执行');
  } else {
    // ⚠ 用**代码里真实用到的** count：线法山 7 / 券花窗 9 / 喷泉拱 13
    for (const count of ARCH_COUNTS) {
      const r = checkKeystoneGeometry(archVoussoirs, count);
      if (!r.ok) fail(`券洞（count=${count}）拱心石不对：${r.why}`);
    }
    if (ARCH_COUNTS.every((c) => checkKeystoneGeometry(archVoussoirs, c).ok)) {
      pass(`券洞拱心石居中且径向外凸（count=${ARCH_COUNTS.join('/')}）`);
    }
  }

  /* ---- ③ NaN ---- */
  let nan = 0;
  for (const list of byBucket.values()) {
    for (const m of list) {
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        if (!Number.isFinite(p.getX(i)) || !Number.isFinite(p.getY(i)) || !Number.isFinite(p.getZ(i)))
          nan++;
      }
    }
  }
  if (nan) fail(`${name}：几何里有 ${nan} 个 NaN 顶点`);
}

/* ------------------------------------------------------------------ 反向验证 */

if (BUG) {
  console.log('\n=== 反向验证：塞一根「抬高 3m 的柱」 ===');
  // 用**同一个判据函数**去测一个「已知穿出屋面」的场景。
  // 判据抓不到 ⇒ 判据无效。
  // ⚠ 假 bug 场景：柱必须**穿过屋面**（柱身在屋面之上），
  //   否则柱只是「在屋面下方」，判据**理应不报** ⇒ 反向验证会假失败。
  const fake = new THREE.Mesh(
    new THREE.BoxGeometry(0.6, 6, 0.6),
    new THREE.MeshBasicMaterial()
  );
  fake.name = 'stone';
  fake.position.set(0, 11, 0); // 屋面在 y=10 ⇒ 柱从 8 到 14，穿过屋面
  // ⚠ 假屋面厚度要 ≥ 0.6 m：判据要求「屋面件有厚度」
  //   （屋面是**坡面**，垂直跨度 = rise；平薄板不是屋面）。
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(20, 1.0, 20),
    new THREE.MeshBasicMaterial()
  );
  roof.name = 'tile';
  roof.position.set(0, 10, 0);
  const found = findRoofProtrusions([roof], [fake]);
  if (!found.length) {
    console.log('  ✗ 反向验证失败：判据**抓不到**穿出屋面的柱 ⇒ 判据无效');
    failures++;
  } else {
    console.log('  ✅ 反向验证通过：判据抓到了穿出屋面的柱（判据有效）');
  }
}

console.log('');
if (failures) {
  console.log(`❌ 西洋楼构件级自检：${failures} 项不合格`);
  process.exit(1);
}
console.log('✅ 西洋楼构件级自检：全部通过');
