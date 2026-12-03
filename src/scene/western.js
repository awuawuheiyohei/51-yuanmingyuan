/**
 * 西洋楼景区（长春园东北部）—— 按考据重做的巴洛克石构建筑群
 *
 * 依据：`data/research/architecture-notes.md` 第三节「西洋楼考据」。
 * 瓦色取 `scenes-program.js` 的 `TILE_COLORS`（西洋楼逐条实记，不按等级顺推）。
 *
 * 中轴自西南向东北：谐奇趣 → 方外观 → 海晏堂 → 大水法 → 线法山；
 * 远瀛观在大水法正北；观水法在大水法水池之南、坐南朝北。
 *
 * 各建筑位置来自圆明园管理处官方导览图配准后的实测坐标（sceneData.westBuildings）。
 *
 * ## 「逐处」构建（2026-11-30）
 *
 * 之前的白模体检只覆盖了中式 42 景 —— 西洋楼走的是**另一套模块**
 * （`src/scene/western-parts/`），现成的 `check-*.mjs` 对它**一条都没生效**
 * （那些脚本只读 `SCENE_PROGRAM`）。
 *
 * 要逐处体检，前提是**每处能独立构建** ⇒ 下面把各处西洋楼做成一张
 * **登记表** `WEST_SITE_SPECS`：
 *
 * - `locate(ctx)` 只从**坐标**推出该处的位置与朝向（不碰几何）
 *   ⇒ 各处之间**没有构建顺序依赖** ⇒ 可以单独建某一处。
 * - `build(c, p)` 用该处自己的 builder 往收集器里加几何。
 *
 * 两条出口**走同一套代码**：
 * - `buildWesternEnsemble()` —— 运行时：所有处共用一个收集器 ⇒ 合并后仍是
 *   16 个材质桶（draw call 不变）。
 * - `buildWesternSite()` —— 体检用：只建一处，每桶一个 Mesh（可按桶着色）。
 *
 * @param {object} sceneData
 * @param {Function} heightAt
 * @returns {THREE.Group | null}
 */
import * as THREE from 'three';
import { createCollector, makeWesternMaterials } from './western-parts/materials.js';
import { mergeGroupByMaterial } from './buildings/merge.js';
import { buildHarmonyHall } from './western-parts/harmony.js';
import { buildFangWaiGuan } from './western-parts/fangwai.js';
import { buildHaiYanTang } from './western-parts/haiyan.js';
import { buildDaShuiFa } from './western-parts/dawuifa.js';
import { buildYuanYingGuan } from './western-parts/yuanying.js';
import { buildGuanShuiFa } from './western-parts/guanshuifa.js';
import { buildXianFaShan } from './western-parts/xianfashan.js';
import { buildHall } from './western-parts/hall.js';
import { buildYangQueLong, buildXuShuiLou } from './western-parts/yangque.js';

/**
 * 中轴单位向量（西南 → 东北）与其"南侧"法向。
 * 由导览图实测坐标推出：谐奇趣 (503,-659) → 线法山 (922,-842)。
 */
const AXIS = (() => {
  const a = new THREE.Vector2(503, -659);
  const b = new THREE.Vector2(922, -842);
  const dir = b.clone().sub(a).normalize();
  // 法向取与远瀛观相反的一侧（远瀛观在大水法正北）
  const perp = new THREE.Vector2(-dir.y, dir.x);
  if (perp.x < 0) perp.negate(); // 让 perp 指向"南"（+Z 偏多）的一侧
  return { dir, perp };
})();

/** 观水法相对大水法的偏移（米）——**推定** */
const GUAN_SHUI_FA_OFFSET = 26.5;

/** 让建筑的"正面"（默认朝 +Z）朝向目标点 */
const faceTo = (bx, bz, tx, tz) => Math.atan2(tx - bx, tz - bz);

/**
 * 局部坐标 → 地面高差（相对建筑基面）。
 * 景区这一带地形起伏近 2 m，池壁/池水/兽像都得按它落地，否则会悬空或被草皮穿帮。
 */
function makeGround(bx, by, bz, brot, heightAt) {
  const c = Math.cos(brot);
  const s = Math.sin(brot);
  return (lx, lz) => {
    const wx = bx + lx * c + lz * s;
    const wz = bz - lx * s + lz * c;
    return heightAt(wx, wz) - by;
  };
}

/* ============================================================ 逐处登记表 */

/**
 * 每处西洋楼的**登记表**。
 *
 * ## 为什么是「登记表」而不是一长串 if
 *
 * ① **可单独构建**：白模体检要「一处一图」⇒ 必须能只建某一处。
 *    `locate()` 只读坐标 ⇒ 各处之间无构建顺序依赖。
 * ② **同一套代码**：运行时（整片合并）与体检（单处不合并）共用同一份
 *    `build()` ⇒ 体检看到的几何**就是**运行时渲染的几何。
 *
 * ⚠ `debugView` 决定该处是否进 `?view=west&b=<名>` 的机位表
 *   （泽兰堂/转湘帆是中式官式小殿，不进西洋楼机位表）。
 */
export const WEST_SITE_SPECS = [
  /* ------------------------------------------------------------ 谐奇趣 */
  {
    name: '谐奇趣',
    debugView: true,
    locate(ctx) {
      const he = ctx.byName.get('谐奇趣');
      if (!he) return null;
      const rotY = ctx.faceTo(he.x, he.z, ctx.anchor.x, ctx.anchor.z);
      return { x: he.x, y: ctx.heightAt(he.x, he.z), z: he.z, rotY };
    },
    build(c, p, ctx) {
      buildHarmonyHall(c, { ...p, ground: groundFor(p, ctx) });
    },
  },

  /* ------------------------------------------------------------ 养雀笼 */
  // 考据：养雀笼是**一座门**（不是一座封闭的楼）——
  //   「明间为穿堂门」「西为中式牌楼，东为西洋宫门样式」
  //   「东门和西门外的左右券窗下都设有小型喷水塔」。
  // 坐标：**图上读像素** —— 官方导览图现状上谐奇趣与方外观之间那组小建筑，
  //   其中一座画着**门洞**（穿堂门 ✓）。详见 architecture-notes.md §5.7/§5.8。
  //
  // 朝向：**牌楼面朝谐奇趣**（中式园林那一侧）⇒ 穿过明间即往东进西洋景区，
  //   与「通往东部西洋各景的入口」一致。局部 +Z = 牌楼面（西），
  //   局部 −Z = 宫门面（东），长边沿南北、通堂沿东西。
  {
    name: '养雀笼',
    debugView: true,
    locate(ctx) {
      const yq = ctx.byName.get('养雀笼');
      if (!yq) return null;
      const he = ctx.byName.get('谐奇趣');
      const rotY = he ? ctx.faceTo(yq.x, yq.z, he.x, he.z) : -Math.PI / 2;
      return { x: yq.x, y: ctx.heightAt(yq.x, yq.z), z: yq.z, rotY };
    },
    build(c, p, ctx) {
      buildYangQueLong(c, { ...p, ground: groundFor(p, ctx) });
    },
  },

  /* ------------------------------------------------------------ 方外观 */
  {
    name: '方外观',
    debugView: true,
    locate(ctx) {
      const fw = ctx.byName.get('方外观');
      if (!fw) return null;
      const rotY = ctx.faceTo(fw.x, fw.z, ctx.anchor.x, ctx.anchor.z);
      return { x: fw.x, y: ctx.heightAt(fw.x, fw.z), z: fw.z, rotY };
    },
    build(c, p, ctx) {
      buildFangWaiGuan(c, { ...p, ground: groundFor(p, ctx) });
    },
  },

  /* ------------------------------------------------------------ 海晏堂 */
  {
    name: '海晏堂',
    debugView: true,
    locate(ctx) {
      const hy = ctx.byName.get('海晏堂');
      if (!hy) return null;
      const fw = ctx.byName.get('方外观');
      const rotY = ctx.faceTo(hy.x, hy.z, fw ? fw.x : ctx.anchor.x, fw ? fw.z : ctx.anchor.z);
      return { x: hy.x, y: ctx.heightAt(hy.x, hy.z), z: hy.z, rotY };
    },
    build(c, p, ctx) {
      const r = buildHaiYanTang(c, { ...p, ground: groundFor(p, ctx) });
      // 前/后楼的占地（供离线自检判「不得交叠 / 长轴垂直」）
      if (r && r.footprints) c.__footprints = r.footprints;
    },
  },

  /* ------------------------------------------------------------ 大水法 */
  {
    name: '大水法',
    debugView: true,
    locate(ctx) {
      const dw = ctx.byName.get('大水法');
      if (!dw) return null;
      return {
        x: dw.x,
        y: ctx.heightAt(dw.x, dw.z),
        z: dw.z,
        rotY: Math.atan2(AXIS.perp.x, AXIS.perp.y),
      };
    },
    build(c, p, ctx) {
      buildDaShuiFa(c, { ...p, ground: groundFor(p, ctx) });
    },
  },

  /* ------------------------------------------------------------ 远瀛观 */
  {
    name: '远瀛观',
    debugView: true,
    locate(ctx) {
      const yy = ctx.byName.get('远瀛观');
      if (!yy) return null;
      const rotY = ctx.faceTo(yy.x, yy.z, ctx.anchor.x, ctx.anchor.z);
      return { x: yy.x, y: ctx.heightAt(yy.x, yy.z), z: yy.z, rotY };
    },
    build(c, p, ctx) {
      buildYuanYingGuan(c, { ...p, ground: groundFor(p, ctx) });
    },
  },

  /* ------------------------------------------------------------ 观水法（推定位置） */
  {
    name: '观水法',
    debugView: true,
    locate(ctx) {
      const dw = ctx.byName.get('大水法');
      if (!dw) return null;
      const dwRot = Math.atan2(AXIS.perp.x, AXIS.perp.y);
      const x = dw.x + AXIS.perp.x * GUAN_SHUI_FA_OFFSET;
      const z = dw.z + AXIS.perp.y * GUAN_SHUI_FA_OFFSET;
      // 观水法坐南朝北：正面朝 -（景区坐标的南向），故相对大水法再转 180°
      return { x, y: ctx.heightAt(x, z), z, rotY: dwRot + Math.PI };
    },
    build(c, p, ctx) {
      buildGuanShuiFa(c, { ...p, ground: groundFor(p, ctx) });
    },
  },

  /* ------------------------------------------------------------ 线法山 */
  {
    name: '线法山',
    debugView: true,
    locate(ctx) {
      const xf = ctx.byName.get('线法山');
      if (!xf) return null;
      return {
        x: xf.x,
        y: ctx.heightAt(xf.x, xf.z),
        z: xf.z,
        rotY: Math.atan2(AXIS.perp.x, AXIS.perp.y),
      };
    },
    build(c, p, ctx) {
      buildXianFaShan(c, { ...p, ground: groundFor(p, ctx) });
    },
  },

  /* ------------------------------------------------------------ 独立蓄水楼 */
  // 考据：《圆明园志》「蓄水楼五楹，楼北并连，有平台三楹，内为养水池。
  //   楼内上层东北角通水井，上安吸水机」；屋顶「四面斜坡，但没有正脊」= 盝顶。
  // 坐标：**图上读像素** —— 官方导览图现状上「谐奇趣西北」唯一的那座独立建筑
  //   （详见 architecture-notes.md §5.7）。⚠ 推定锚点，非实测；
  //   OSM 同名节点（方外观正东 151 m、现状图上无建筑）已否决。
  //
  // 朝向：rotY = 0（正面朝 +Z 即南）——
  //   「楼**北**并连」说的是楼自身的方位，平台在北侧 ⇒ 楼坐北朝南。
  {
    name: '蓄水楼',
    debugView: true,
    locate(ctx) {
      const xs = ctx.byName.get('蓄水楼');
      if (!xs) return null;
      return { x: xs.x, y: ctx.heightAt(xs.x, xs.z), z: xs.z, rotY: 0 };
    },
    build(c, p, ctx) {
      buildXuShuiLou(c, { ...p, ground: groundFor(p, ctx) });
    },
  },

  /* ------------------------------------------------------------ 泽兰堂 */
  // 考据只把泽兰堂列在长春园"园北"，未给形制 → 按小式官式殿宇处理（推定）
  {
    name: '泽兰堂',
    debugView: false,
    locate(ctx) {
      const zl = ctx.byName.get('泽兰堂');
      if (!zl) return null;
      return {
        x: zl.x,
        y: ctx.heightAt(zl.x, zl.z),
        z: zl.z,
        rotY: ctx.faceTo(zl.x, zl.z, ctx.anchor.x, ctx.anchor.z),
      };
    },
    build(c, p, ctx) {
      c.setTransform(p.x, p.y, p.z, p.rotY);
      buildHall(c, {
        w: 16,
        d: 11,
        platform: { h: 0.9, out: 1.3, steps: true, rail: true },
        levels: [{ h: 4.6, mian: 3, wall: 'plaster', columnBucket: 'stone', windowH: 2.4 }],
        roof: {
          width: 16,
          depth: 11,
          eaveY: 5.5,
          rise: 2.8,
          type: 'xieshan',
          overhang: 1.5,
          tile: 'lv',
          ridge: 'lv',
        },
        wallBucket: 'plaster',
        trimBucket: 'stone',
        columnBucket: 'stone',
      });
      c.clearTransform();
    },
  },

  /* ------------------------------------------------------------ 转湘帆 */
  {
    name: '转湘帆',
    debugView: false,
    locate(ctx) {
      const zx = ctx.byName.get('转湘帆');
      if (!zx) return null;
      const zl = ctx.byName.get('泽兰堂');
      return {
        x: zx.x,
        y: ctx.heightAt(zx.x, zx.z),
        z: zx.z,
        rotY: ctx.faceTo(zx.x, zx.z, zl ? zl.x : ctx.anchor.x, zl ? zl.z : ctx.anchor.z),
      };
    },
    build(c, p, ctx) {
      c.setTransform(p.x, p.y, p.z, p.rotY);
      buildHall(c, {
        w: 14,
        d: 10,
        platform: { h: 0.9, out: 1.2, steps: true, rail: true },
        levels: [{ h: 4.3, mian: 3, wall: 'plaster', columnBucket: 'stone', windowH: 2.2 }],
        roof: {
          width: 14,
          depth: 10,
          eaveY: 5.2,
          rise: 2.6,
          type: 'xieshan',
          overhang: 1.4,
          tile: 'lv',
          ridge: 'lv',
        },
        wallBucket: 'plaster',
        trimBucket: 'stone',
        columnBucket: 'stone',
      });
      c.clearTransform();
    },
  },
];

/** 西洋楼各处名（供白模页与自检脚本遍历） */
export const WEST_SITE_NAMES = WEST_SITE_SPECS.map((s) => s.name);

/** 构造上下文（含坐标表与工具函数） */
function makeContext(sceneData, heightAt) {
  const anchor = sceneData.westAnchor;
  const list = sceneData.westBuildings || [];
  if (!anchor || !list.length) return null;
  return {
    anchor,
    byName: new Map(list.map((b) => [b.name, b])),
    heightAt,
    faceTo,
  };
}

/**
 * 给某处算「局部坐标 → 地面高差」函数。
 *
 * ⚠ 景区这一带地形起伏近 2 m，池壁/池水/兽像都得按它落地，
 *   否则会悬空或被草皮穿帮（见 makeGround 的说明）。
 */
function groundFor(p, ctx) {
  return makeGround(p.x, p.y, p.z, p.rotY, ctx.heightAt);
}

/* ============================================================ 对外接口 */

export function buildWesternEnsemble(sceneData, heightAt) {
  try {
    return buildWestern(sceneData, heightAt);
  } catch (err) {
    console.error(
      '西洋楼构建失败：' + (err && err.stack ? err.stack.split('\n').join(' <<< ') : err)
    );
    throw err;
  }
}

/**
 * **只建一处西洋楼**（给白模体检 / 构件级自检用）。
 *
 * ⚠ 与 `buildWesternEnsemble` 走**同一套** `build()` 代码
 *   ⇒ 体检看到的就是运行时渲染的。
 *
 * @param {string} name 处名（`WEST_SITE_NAMES` 之一）
 * @returns {THREE.Group | null} 每桶一个 Mesh 的组（**未跨桶合并**）
 */
export function buildWesternSite(sceneData, heightAt, name) {
  const ctx = makeContext(sceneData, heightAt);
  if (!ctx) return null;
  const spec = WEST_SITE_SPECS.find((s) => s.name === name);
  if (!spec) return null;
  const p = spec.locate(ctx);
  if (!p) return null;

  const c = createCollector(makeWesternMaterials());
  spec.build(c, p, ctx);
  const group = c.build();
  group.userData.footprints = c.__footprints || null;
  group.name = `west-${name}`;
  group.userData.siteName = name;
  group.userData.ownerName = name;
  for (const m of group.children) {
    if (m.isMesh) m.userData.ownerName = name;
  }
  return group;
}

/* ============================================================ 内部构建 */

function buildWestern(sceneData, heightAt) {
  const ctx = makeContext(sceneData, heightAt);
  if (!ctx) return null;

  const group = new THREE.Group();
  group.name = 'western';

  /** 调试取景用的机位表：名字 → {x, z, rotY（正面朝向）} */
  const views = [];

  // ⚠ 所有处**共用一个收集器** ⇒ 合并后仍是 16 个材质桶（draw call 不变）。
  const c = createCollector(makeWesternMaterials());

  for (const spec of WEST_SITE_SPECS) {
    const p = spec.locate(ctx);
    if (!p) continue;
    if (spec.debugView) views.push({ name: spec.name, x: p.x, z: p.z, rotY: p.rotY });
    spec.build(c, p, ctx);
  }

  /* ------------------------------------------------------------ 合并 */
  const built = c.build();
  // 把各材质桶的 Mesh 摊平到景区组里，再按材质整体合并
  for (const child of [...built.children]) group.add(child);

  // 整组西洋楼按材质合并：逐座建筑出 Mesh 会让 draw calls 翻好几倍
  mergeGroupByMaterial(group);

  // 喷泉院里不长树：已在构建期排除（scripts/build-scene.mjs 的 westCourts），
  // 不在运行期改实例矩阵。
  installWestDebugView(group, ctx.anchor, heightAt, views);

  return group;
}

/* ============================================================ 调试视角 */

/**
 * 西洋楼没有现成的调试视角（`?view=scene|close|garden|top` 都不对着它）。
 * 这里加一个 `?view=west`：只有在明确要求时才挂钩渲染器取相机，
 * 正常浏览时零开销、零副作用。
 *
 *   ?view=west&b=大水法            某景的**正面**（按考据定朝向）
 *   ?view=west&b=海晏堂&d=60&h=6&aim=8   距离 / 机位高 / 取景目标高
 *   ?view=west&plan=1              西洋楼全景俯视（查平面关系）
 *   ?view=west&cam=x,y,z&tgt=x,y,z 自定义机位（世界坐标）
 *
 * 取景用**移轴两点透视**：光轴水平，竖线保持竖直（建筑摄影的常规机位）。
 */
function installWestDebugView(group, anchor, heightAt, views = []) {
  if (typeof location === 'undefined') return;

  const params = new URLSearchParams(location.search);
  const view = params.get('view') || '';
  if (!view.startsWith('west')) return;

  // 统计西洋楼自身的 draw call 与三角面（合并之后）
  {
    let tris = 0;
    let meshes = 0;
    group.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      meshes++;
      const g = o.geometry;
      const cnt = g.index ? g.index.count : g.attributes.position.count;
      tris += cnt / 3;
    });
    console.log(
      `✓ 西洋楼：${meshes} 个材质桶（draw call）· ${Math.round(tris).toLocaleString()} 三角面`
    );
  }

  // 机位以大水法处的地面高程为基准（该景区在园东北的台地上，高程约 47 m）
  const g = heightAt(anchor.x, anchor.z);
  const num = (k, dflt) => {
    const v = Number(params.get(k));
    return Number.isFinite(v) && v !== 0 ? v : dflt;
  };

  let cam = null;
  let tgt = null;
  let level = true; // 是否用移轴两点透视（水平光轴）

  const camArg = params.get('cam');
  const tgtArg = params.get('tgt');
  if (camArg && tgtArg) {
    cam = camArg.split(',').map(Number);
    tgt = tgtArg.split(',').map(Number);
    level = params.get('level') !== '0';
  } else if (params.get('plan')) {
    // 俯视：看平面关系（池子、喷水塔、平台的位置对不对）
    const h = num('h', 150);
    cam = [anchor.x - 30, g + h, anchor.z + 10];
    tgt = [anchor.x + 10, g, anchor.z - 40];
    level = false;
  } else if (params.get('b')) {
    // 按考据定朝向取正面
    const v = views.find((q) => q.name === params.get('b'));
    if (v) {
      const d = num('d', 46);
      const eye = num('h', 5);
      const aim = num('aim', 7);
      // yaw：绕建筑正面轴左右挪机位（度，0 = 正对正面）
      const yaw = ((Number(params.get('yaw')) || 0) * Math.PI) / 180;
      const fx = Math.sin(v.rotY + yaw);
      const fz = Math.cos(v.rotY + yaw);
      const bg = heightAt(v.x, v.z);
      cam = [v.x + fx * d, bg + eye, v.z + fz * d];
      tgt = [v.x, bg + aim, v.z];
    }
  }

  if (!cam || !tgt) {
    // 兜底：整片西洋楼（东南向高空）
    cam = [anchor.x + 140, g + 74, anchor.z + 160];
    tgt = [anchor.x + 16, g + 10, anchor.z - 8];
    level = false;
  }

  const orig = THREE.Object3D.prototype.updateMatrixWorld;
  THREE.Object3D.prototype.updateMatrixWorld = function (force) {
    // 相机没有父节点，渲染器每帧会调 camera.updateMatrixWorld()，
    // 在这里改机位最省事（只在调试视角存在时安装）。
    if (this.isCamera) {
      this.position.set(cam[0], cam[1], cam[2]);
      if (level) {
        // 移轴两点透视：光轴水平 + setViewOffset 把目标顶到画面中央
        const dx = tgt[0] - cam[0];
        const dz = tgt[2] - cam[2];
        const dist = Math.hypot(dx, dz) || 1;
        this.rotation.set(0, Math.atan2(-dx, -dz), 0, 'YXZ');
        const theta = Math.atan2(tgt[1] - cam[1], dist);
        const H = 1000;
        const W = H * (this.aspect || 1.6);
        const half = Math.tan(THREE.MathUtils.degToRad(this.fov) / 2);
        if (Math.abs(theta) > 0.96) this.clearViewOffset();
        else this.setViewOffset(W, H, 0, (-H * Math.tan(theta)) / half, W, H);
      } else {
        this.lookAt(tgt[0], tgt[1], tgt[2]);
      }
    }
    return orig.call(this, force);
  };
}
