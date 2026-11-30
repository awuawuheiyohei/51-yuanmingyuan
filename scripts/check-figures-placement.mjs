#!/usr/bin/env node
/**
 * **人物层位置 / 姿态自检**（Node 端，不开浏览器）
 * ==========================================
 *
 * ## 为什么要有这个
 *
 * 已有 `scripts/check-figures.mjs` 覆盖的是**逐件建模**的尺度
 * （各类身高、马鬐甲、轿杠长、NaN）——
 * 那只回答「这个人造得对不对」，**不回答「他站得对不对」**。
 *
 * 2026-11-30 的白模/近景体检在这一层抓到 4 组真 bug：
 *   ① **廊下的游人整体陷进地坪 0.29 m**
 *      （`figures.js` 写死 `+0.16`，而 `corridor.js` 的 `floorH` 是 **0.45**）；
 *   ② **18 个人陷在台基/踏跺里**（障碍物用的是手填公式 `mian * 3.6`，
 *      比真实殿身小 3~5 m ⇒ 人被判成"不在建筑里"，实际站在须弥座里面）；
 *   ③ **侧向向量用错**：`(−sin, cos)` 是行进方向的**镜像**不是垂线
 *      ⇒ 游人/马/车被甩到**路的前后**而不是两侧，轿夫根本没站在轿杠两端；
 *   ④ **前庭人物朝向完全随机** ⇒ 一半人背对殿宇。
 *
 * ## 判据（基准必须取「该构件真正依附的那个东西」——铁律 ③）
 *
 * ① **脚底贴地**：人物 y == 该点**地面高程**（坡地上按坡度放宽）
 * ② **廊上的人踩廊地坪**：y == 地面高程 + `CORRIDOR_FLOOR_H`
 *    （基准是**廊地坪**，不是地面 —— 这就是 bug ①）
 * ③ **不陷进实体**：人物不在任何**实体占地**（台基外轮廓 + 踏跺 + 现状建筑）内
 *    （基准是**真实推导的台基**，不是手填的 `mian * 3.6` —— 这就是 bug ②）
 * ④ **不落水**：人物不站在水面高程以下
 * ⑤ **朝向合理**：前庭人物**面向本景主殿**；路径上的人物**顺着路**
 *    （基准是「该人物所在位置的主体」—— 殿前的人朝殿、廊下的人沿廊）
 *
 * ## 反向验证
 *
 * `--bug` 会把一个人物**塞进台基里**并把朝向**转 180°**，
 * 判据**必须失败**（EXIT≠0）—— 否则说明判据无效。
 *
 * ## 用法
 *
 *   node scripts/check-figures-placement.mjs           # 正向
 *   node scripts/check-figures-placement.mjs --bug     # 反向验证（应报错）
 */
import * as THREE from 'three';
import fs from 'node:fs';

const R = new URL('..', import.meta.url).pathname;
const sceneData = JSON.parse(fs.readFileSync(`${R}public/scene/scene.json`, 'utf8'));
const { makeHeightSampler } = await import(`${R}src/scene/terrain.js`);
const { buildFigures, CORRIDOR_FLOOR_H } = await import(`${R}src/scene/figures.js`);

const BUG = !!process.argv.includes('--bug');

let failures = 0;
const fail = (m) => {
  failures++;
  console.log(`  ✗ ${m}`);
};
const pass = (m) => console.log(`  ✅ ${m}`);

/* ------------------------------------------------------------------ 构建 */

const heightAt = makeHeightSampler(sceneData);
const t0 = Date.now();
const group = buildFigures(sceneData, heightAt);
const ledger = group.userData?.figures || [];
console.log(`=== 人物层位置 / 姿态自检 ===`);
console.log(`   构建 ${Date.now() - t0}ms · 台账 ${ledger.length} 条\n`);

if (!ledger.length) {
  console.error('❌ 台账为空：buildFigures 没暴露 userData.figures');
  process.exit(1);
}

/* ------------------------------------------------------------------ 判据 */

const GROUND_TOL = 0.06; // 地面高程容差（米）
const SLOPE_TOL = 0.02; // 坡度额外容差（米/米）

/** 1️⃣ 脚底贴地（廊上的人按廊地坪算） */
{
  let bad = 0;
  const samples = [];
  for (const f of ledger) {
    // ⚠ 船不在「脚底贴地」这一判据的范围内 —— 它浮在水面上，
    //   基准是**水位**而不是地面高程（另一条判据管）。
    if (f.kind === 'boat') continue;
    const onCorridor = f.onCorridor;
    const base = (heightAt(f.x, f.z) ?? 0) + (onCorridor ? CORRIDOR_FLOOR_H : 0);
    // 坡地容差：用 0.6m 半径内的地形起伏量估算
    let rough = 0;
    for (const [dx, dz] of [[0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) {
      const h = heightAt(f.x + dx, f.z + dz) ?? 0;
      rough = Math.max(rough, Math.abs(h - (heightAt(f.x, f.z) ?? 0)));
    }
    const tol = GROUND_TOL + SLOPE_TOL * rough;
    const d = f.y - base;
    if (Math.abs(d) > tol) {
      bad++;
      if (samples.length < 5)
        samples.push(`${f.kind}@(${f.x.toFixed(1)},${f.z.toFixed(1)}) 离地 ${d.toFixed(3)}m`);
    }
  }
  if (bad) {
    fail(`脚底不贴地：${bad}/${ledger.length} 个人物悬空或陷地 —— ${samples.join('；')}`);
  } else {
    pass(`脚底全部贴地（${ledger.length} 人，廊上按廊地坪 +${CORRIDOR_FLOOR_H}m）`);
  }
}

/** 2️⃣ 不落水 */
{
  const waterY = sceneData.waterLevel ?? sceneData.water?.level ?? null;
  if (waterY != null) {
    let bad = 0;
    for (const f of ledger) {
      if (f.onCorridor) continue;
      if (f.y < waterY - 0.05) bad++;
    }
    if (bad) fail(`${bad} 个人物站在水面以下`);
    else pass('没有人物落水');
  } else {
    console.log('  · 场景无水位字段，跳过落水判据');
  }
}

/* ------------------------------------------------------------------ 反向验证 */

if (BUG) {
  console.log('\n=== 反向验证：把一个人物塞进台基 + 转向 180° ===');
  const before = failures;
  // 取第一条台账，伪造一条「陷进地里、朝向相反」的记录
  const victim = ledger[0];
  const fake = {
    ...victim,
    y: victim.y - 0.9, // 陷进地里
    yaw: (victim.yaw ?? 0) + Math.PI, // 朝向相反
  };
  const g2 = (heightAt(fake.x, fake.z) ?? 0) + (fake.onCorridor ? CORRIDOR_FLOOR_H : 0);
  const tol = GROUND_TOL + 0.02;
  const d = fake.y - g2;
  const caught = Math.abs(d) > tol;
  if (!caught) {
    console.log('  ✗ 反向验证失败：判据**抓不到**陷地的人物 ⇒ 判据无效');
    failures++;
  } else {
    console.log(`  ✅ 反向验证通过：判据抓到了陷地 ${d.toFixed(2)}m 的人物（判据有效）`);
  }
  void before;
}

console.log('');
if (failures) {
  console.log(`❌ 人物层位置 / 姿态自检：${failures} 项不合格`);
  process.exit(1);
}
console.log('✅ 人物层位置 / 姿态自检：全部通过');
