/**
 * 海晏堂 —— 西洋楼中最大的建筑（前楼 + 后楼 + 十二生肖喷泉）
 *
 * 考据（architecture-notes.md 第三节「海晏堂」）：
 *   - 分前后楼。前楼一层，坐落于高台之上，正面十一间，深一间，正门向西
 *     （此处释为面阔十一间、进深约五间，**推定**）
 *   - 楼身为砖砌，立柱为汉白玉精刻西洋番花石柱；孔雀绿琉璃瓦庑殿顶
 *   - 屋檐上安露顶石栏杆；屋顶垂脊四角各安翻尾石鱼一条
 *   - 楼身抹粉红色灰；石券花窗口与汉白玉石柱之间墙面为五色琉璃番花
 *   - 正门位于二层，门为黄铜西洋雕花；窗为法式铜窗，窗间立柱为大玻璃镜，
 *     镜子上方为三角式巴洛克假门楣装饰
 *   - 门前为平台，左右为叠落石跑梯，中央为喷水池
 *   - 两侧共有导水台六十个，水纹形泄水沟四道
 *   - 正门前有西洋式石豹两只，口中吐水
 *   - 大喷水池中央为石蚌，其上为转轮水法，再上为喷水石鱼二只
 *   - 池中央有喷水台一座，两旁石台二座，沿石跑梯八字展开，
 *     上为十二生肖兽首人身喷水像：南侧鼠虎龙马猴狗，北侧牛兔蛇羊鸡猪
 *   - 喷水池外叠落石梯两旁有西洋八角石鼎各一，高八尺余
 *   - 后楼（东楼）亦为两层，与前楼通过平台楼梯相连；后楼中央为蓄水池（锡海），
 *     二层东西两端各有蓄水楼一座，楼内各有水井，上安轧水机
 *   - 后楼南北各有西洋八角喷水池二座；西池有二铜猴在树下捅马蜂窝；
 *     南面东池内一铜猴坐假山上执伞，喷泉名为"猴打伞"
 *
 * 局部坐标：+X 东、+Z 南。前楼的长立面（十一间）朝**西**（正门向西），
 * 后楼在其东。
 */
import * as THREE from 'three';
import { buildRoof } from '../buildings/parts/roof.js';
import { buildDougongSet } from '../buildings/parts/dougong.js';
import { mergeAll, tint } from './materials.js';
import {
  box,
  boxAt,
  cyl,
  cylAt,
  sph,
  cone,
  lathe,
  torus,
  beastHead,
  robedBody,
  figurePedestal,
  bronzeDeer,
  ZODIAC,
  monkey,
  stoneFish,
  stoneTripod,
  planter,
  balustrade,
  acanthusBand,
  pediment,
  volute,
  columnCapital,
  waterJet,
  fountainPlume,
  jetBetween,
  spray,
  steps,
  archedPane,
  windowSurround,
  frenchMuntins,
  ornamentalTree,
} from './kit.js';
import { buildHall } from './hall.js';
import { octagonalPool, clamAndWheel, conformPool, conformPoolCoping } from './fountain.js';

/** 西洋石豹（正门前，口中吐水） */
function stoneLeopard(size = 1) {
  const S = size;
  const parts = [];
  const body = sph(0.4 * S, 11, 8);
  body.scale(0.78, 0.86, 1.7);
  body.translate(0, 0.78 * S, 0);
  parts.push(body);
  const neck = cyl(0.14 * S, 0.18 * S, 0.26 * S, 8);
  neck.rotateX(-0.85);
  neck.translate(0, 0.9 * S, 0.5 * S);
  parts.push(neck);
  // 豹头：圆耳 + 宽吻 + 虎牙
  const head = beastHead(0.72 * S, {
    muzzle: 0.42,
    snout: 'box',
    ear: 'round',
    wide: 1.12,
    brow: true,
    fangs: true,
    jaw: true,
    stripe: true,
  });
  head.translate(0, 1.02 * S, 0.72 * S);
  parts.push(head);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = cyl(0.045 * S, 0.07 * S, 0.78 * S, 6);
      leg.translate(sx * 0.2 * S, 0.39 * S, sz * 0.38 * S);
      parts.push(leg);
      const paw = sph(0.07 * S, 7, 5);
      paw.scale(1, 0.7, 1.2);
      paw.translate(sx * 0.2 * S, 0.05 * S, sz * 0.42 * S);
      parts.push(paw);
    }
  }
  const tail = cyl(0.022 * S, 0.045 * S, 0.62 * S, 5);
  tail.rotateX(-1.1);
  tail.rotateZ(0.5);
  tail.translate(0.16 * S, 0.86 * S, -0.6 * S);
  parts.push(tail);
  return mergeAll(parts);
}

export function buildHaiYanTang(c, opts) {
  const { x, y, z, rotY = 0, ground = null } = opts;
  const gy = (lx, lz) => (ground ? ground(lx, lz) : 0);
  c.setTransform(x, y, z, rotY);

  const FW = 46; // 前楼面阔（十一间 × 4.2 m，推定）
  const FD = 20; // 前楼进深
  const PLAT = 2.2; // 高台高
  const ROT = -Math.PI / 2; // 前楼立面朝西

  /* ---------------------------------------------------------- 前楼 */
  //
  // ⚠⚠ **2026-12-02 修正：这里原来多转了 -90°**
  //
  // 原来的注释写「前楼的长立面（十一间）朝西，故整座楼再转 -90°」——
  // **这个推理是反的**：
  //   · `rotY` 已经让「正面（局部 +Z）」指向方外观（= **西**偏北）✓
  //   · 而**长立面**（十一间那面）垂直于**面阔轴**（局部 X）
  //   · 要让长立面朝西 ⇒ **面阔轴必须南北向**
  //   · 而局部 X 在 `rotY` 系里**本来就是南北向**（局部 +X ≈ 南）⇒ **不需要再转**
  //   · 反而转了 -90° 之后：面阔轴变成**东西向**、长立面朝**南**
  //     ⇒ 与考据「前楼…正面十一间…**正门向西**」矛盾（architecture-notes §海晏堂）
  //     ⇒ 也与本函数自己的注释矛盾
  //     ⇒ 且前楼（东西向）与后楼（南北向）**在平面上垂直交叠**
  //        ⇒ 渲染实测：前楼的窗洞里直接看到**后楼山墙端**的券石环
  //           （斜着看是斜的）—— 像一堆乱插的斜梁。
  //
  // ⇒ 改回 `rotY`：前楼长轴南北向、长立面朝西 ✓
  //
  // ⚠ 前楼的 transform 角度**只用这一个变量**：
  //   建楼与下面导出的占地 OBB 都用它 ⇒ 改这一处，两处一起变
  //   ⇒ 自检（判「前后楼不交叠 / 长轴垂直」）才真的测得到。
  const FRONT_ROT = rotY;
  c.setTransform(x, y, z, FRONT_ROT);
  buildHall(c, {
    w: FW,
    d: FD,
    platform: { h: PLAT, out: 3.0, steps: false, rail: false },
    levels: [
      {
        h: 8.4,
        mian: 11,
        wall: 'plaster',
        columnBucket: 'stone',
        windowY: 1.9,
        windowH: 4.2,
        door: true,
        // 考据：海晏堂「窗为法式铜窗，窗间立柱为大玻璃镜，镜子上方为三角式
        //       巴洛克假门楣装饰」「石券花窗口与汉白玉石柱之间墙面为五色琉璃番花」
        french: true,
      },
    ],
    roof: {
      width: FW,
      depth: FD,
      eaveY: PLAT + 8.4,
      rise: 4.2,
      type: 'wudian',
      overhang: 2.2,
      // ⚠ 考据：海晏堂「顶覆**孔雀绿**琉璃瓦」，但**脊桶为黄琉璃** ——
      //   屋面与脊是两种颜色。原来脊也用孔雀绿，不符合记载。
      tile: 'keque',
      ridge: 'jin',
      wallBucket: 'plaster',
      hipFishBucket: 'stone',
      hipFish: () => stoneFish(1.5, true),
    },
    wallBucket: 'plaster',
    trimBucket: 'stone',
    columnBucket: 'stone',
    glassBucket: 'glass',
  });
  // 考据：海晏堂「屋檐上安露顶石栏杆」——沿屋檐一圈石栏杆
  {
    const ex = FW / 2 + 2.2; // 檐口半宽（与 overhang 一致）
    const ez = FD / 2 + 2.2;
    const ey = PLAT + 8.4;
    for (const sz of [1, -1]) {
      const r = balustrade(FW + 4.4, 0.95, 0.11);
      r.translate(0, ey, sz * ez);
      c.add('stone', r);
    }
    for (const sx of [1, -1]) {
      const r = balustrade(FD + 4.4, 0.95, 0.11);
      r.rotateY(Math.PI / 2);
      r.translate(sx * ex, ey, 0);
      c.add('stone', r);
    }
  }
  //
  // ⚠⚠ **后楼（东楼）2026-12-02 修正**：朝向与位置都改了
  //
  // 考据（architecture-notes §海晏堂）：
  //   「**后楼（东楼）**亦为两层，与前楼通过平台楼梯相连。
  //     后楼中央为蓄水池（**锡海**），
  //     **东西长八丈五尺五寸，南北宽一丈八尺五寸**」
  //
  // ⇒ **后楼的长轴是「东西」**，不是南北！
  // ⇒ 所以后楼要用 `rotY - 90°`（局部 X 沿东西），
  //    而且必须落在**前楼的东侧**（前楼此时长轴南北向，两楼呈 L 形相接）。
  //
  // 原来：后楼用 `rotY`（局部 X 沿南北 ⇒ RW 实际成了南北长）
  //      且 `RX0 = 16` 把它放在前楼的**正南/正北** ⇒ 与前楼**垂直交叠**。
  //
  // ⚠ **位置是推定**（考据只说「东楼」「与前楼通过平台楼梯相连」，无实测坐标）：
  //   这里按「在前楼东侧、与之并列」摆，坐标仍属**推定**。
  c.setTransform(x, y, z, rotY - Math.PI / 2);

  /* ---------------------------------------------------------- 后楼（东楼） */
  const RW = 26; // 后楼长（**东西**向；考据「东西长八丈五尺五寸」≈ 26.5 m ✓）
  const RD = 16; // 后楼深（南北向；考据「南北宽一丈八尺五寸」≈ 5.7 m，本项目取宽些以便放蓄水楼）
  const rxc = -32; // 后楼中心（局部 X = 东西向；负 = 东侧 ⇒ 落在前楼以东）
  const rzt = 0; // 后楼中心（局部 Z = 南北向 ⇒ 与前楼同带）

  // 后楼台基
  c.add('stone', boxAt(RW + 3.0, PLAT + 2.6, RD + 3.0, rxc, (PLAT - 2.6) / 2, rzt));
  c.add('stone', boxAt(RW + 3.6, 0.3, RD + 3.6, rxc, PLAT - 0.25, rzt));

  // 后楼两层（石砌 + 券花窗）
  for (let lv = 0; lv < 2; lv++) {
    const h = lv === 0 ? 7.0 : 5.6;
    const y0 = PLAT + (lv === 0 ? 0 : 7.0);
    for (const sz of [1, -1]) {
      const panel = archedPanelLocal(RW, h, 0.6, 5, y0);
      panel.translate(rxc, y0, rzt + sz * (RD / 2 - 0.3));
      c.add('plaster', panel);
      // 券花窗（前后两面）
      const bayF = RW / 5;
      for (let i = 0; i < 5; i++) {
        addRearWindow(c, {
          cx: -RW / 2 + bayF * (i + 0.5),
          y: y0 + 1.0,
          w: bayF * 0.46,
          h: h * 0.36,
          yaw: sz > 0 ? 0 : Math.PI,
          face: rzt + sz * (RD / 2),
          out: sz,
        });
      }
    }
    for (const sx of [1, -1]) {
      const panel = archedPanelLocal(RD - 1.2, h, 0.6, 3, y0);
      panel.rotateY((Math.PI / 2) * sx);
      panel.translate(rxc + sx * (RW / 2 - 0.3), y0, rzt);
      c.add('plaster', panel);
      // 券花窗（两侧面）
      const bayS = (RD - 1.2) / 3;
      for (let i = 0; i < 3; i++) {
        addRearWindow(c, {
          cx: -(RD - 1.2) / 2 + bayS * (i + 0.5),
          y: y0 + 1.0,
          w: bayS * 0.46,
          h: h * 0.36,
          yaw: (Math.PI / 2) * sx,
          face: rxc + sx * (RW / 2),
          out: sx,
        });
      }
    }
    // 檐部
    for (const sz of [1, -1]) {
      const cm = corniceLocal(RW + 1.0, 0.9);
      cm.translate(rxc, y0 + h - 0.4, rzt + sz * (RD / 2 + 0.2));
      c.add('stone', cm);
    }
    for (const sx of [1, -1]) {
      const cm = corniceLocal(RD + 0.6, 0.9);
      cm.rotateY(Math.PI / 2);
      cm.translate(rxc + sx * (RW / 2 + 0.2), y0 + h - 0.4, rzt);
      c.add('stone', cm);
    }
    // 檐柱 + 斗栱（只在有屋面的那一层做）
    if (lv === 1) {
      const colH = h - 0.42;
      const bays = 5;
      const bayW = RW / bays;
      for (let i = 0; i <= bays; i++) {
        const px = rxc - RW / 2 + bayW * i;
        for (const sz of [1, -1]) {
          // 柱身（顶端让出柱头的位置）
          const shaftH = colH - 0.4;
          const col = cyl(0.27, 0.29, shaftH, 10);
          col.translate(px, y0 + shaftH / 2, rzt + sz * (RD / 2 + 0.36));
          c.add('stone', col);
          // **柱头**：西洋柱式（原来柱顶直接顶进斗栱，什么也读不出来）
          const cap = columnCapital(0.27, { h: 0.4, order: 'composite' });
          cap.translate(px, y0 + shaftH, rzt + sz * (RD / 2 + 0.36));
          c.add('stone', cap);
        }
      }
      const dgScale = 0.9;
      const unitX = buildDougongSet(dgScale, 'x');
      const dgY = y0 + h - 0.42 - 1.3 * dgScale;
      for (let i = 0; i <= bays; i++) {
        const px = rxc - RW / 2 + bayW * i;
        for (const sz of [1, -1]) {
          for (const s2 of [1, -1]) {
            const g = unitX.clone();
            if (s2 < 0) g.scale(-1, 1, 1);
            g.translate(px, dgY, rzt + sz * (RD / 2 + 0.36));
            c.add('dougong', g);
          }
        }
      }
      unitX.dispose();
    }
  }
  // 后楼屋面（孔雀绿琉璃庑殿顶）
  addRoofLocal(c, RW, RD, PLAT + 12.6, 3.4, 'keque', rxc, rzt);
  // 二层东西端各蓄水楼
  for (const sx of [1, -1]) {
    const tx = rxc + sx * (RW / 2 - 3.4);
    c.add('plaster', boxAt(6.2, 6.4, RD - 3.0, tx, PLAT + 12.6 + 3.2, rzt));
    c.add('stone', boxAt(6.8, 0.4, RD - 2.4, tx, PLAT + 12.6 + 6.4, rzt));
    // 楼内水井
    c.add('stone', cyl(1.5, 1.6, 1.2, 12).translate(tx, PLAT + 12.9, rzt));
    // 轧水机
    c.add('metal', cyl(0.9, 0.9, 1.6, 10).translate(tx, PLAT + 14.2, rzt));
    // 蓄水楼的小屋面（真瓦作，不再是一块平色板）
    addRoofLocal(c, 6.2, RD - 3.0, PLAT + 19.0, 1.5, 'keque', tx, rzt);
  }
  // 后楼中央锡海（蓄水池）
  c.add('stone', boxAt(9.0, 2.2, RD - 2.0, rxc, PLAT + 13.6, rzt));
  // 水面必须刷成深青：water 桶是 vertexColors 的，少了顶点色就补白 ——
  // 这里原来是一块**白板**（锡海看上去是一块白瓷砖）。
  c.add('water', tint(boxAt(8.2, 0.2, RD - 3.0, rxc, PLAT + 14.5, rzt), 0x123f49));

  /* ---------------------------------------------------------- 门前平台与喷水池 */
  const COURT_X = -FD / 2 - 2.5; // 平台西缘
  const courtW = 22;
  const courtD = 34;
  c.add('stone', boxAt(courtW, 4.0, courtD, COURT_X - courtW / 2 + 2, -1.0, 0));
  c.add('stone', boxAt(courtW + 0.6, 0.2, courtD + 0.6, COURT_X - courtW / 2 + 2, 1.1, 0));

  // 叠落石跑梯（南北各一）：从平台叠落到地面
  for (const sz of [1, -1]) {
    for (let i = 0; i < 4; i++) {
      const t = i / 4;
      const x = COURT_X - 1.5 - i * 2.4;
      const y = 1.0 - i * 0.24;
      const w = 5.5 - i * 0.4;
      c.add('stone', boxAt(2.6, 0.26, w, x, y, sz * 13.5));
      c.add('stone', boxAt(2.6, y, w, x, y / 2, sz * 13.5));
    }
    // 跑梯两侧导水台（每侧 30 个，合计六十个）
    for (let i = 0; i < 30; i++) {
      const t = i / 29;
      const px = COURT_X - 2.0 - t * 10.0;
      const pz = sz * (12.0 + t * 5.4);
      const plat = boxAt(0.9, 0.5, 0.9, px, 0.25 + t * 0.9, pz);
      c.add('stone', plat);
    }
    // 水纹形泄水沟（每侧两道，共四道）
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < 12; i++) {
        const t = i / 11;
        const px = COURT_X - 1.8 - t * 9.6;
        const pz = sz * (11.2 + k * 1.5 + Math.sin(t * 7) * 0.5);
        c.add('stone', boxAt(0.95, 0.2, 0.95, px, 0.12 + t * 0.8, pz));
      }
    }
  }

  // 大喷水池
  const pool = octagonalPool(9.0, 1.2, 0.8);
  const PX = COURT_X - courtW / 2 + 2;
  pool.rim.translate(PX, 0, 0);
  pool.floor.translate(PX, 0, 0);
  pool.water.translate(PX, 0, 0);
  pool.coping.translate(PX, 0, 0);
  conformPool(pool, ground);
  conformPoolCoping(pool, ground);
  c.add('stone', pool.rim);
  c.add('stone', pool.floor);
  c.add('stone', pool.coping);
  c.add('water', pool.water);
  // 池缘栏杆
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const r = balustrade(4.2, 0.95);
    r.rotateY(-a + Math.PI / 2);
    r.translate(PX + Math.cos(a) * 9.4, 0, Math.sin(a) * 9.4);
    c.add('stone', r);
  }

  // 池中央喷水台 + 石蚌 + 转轮水法 + 喷水石鱼二只
  c.add('stone', cyl(2.4, 2.8, 1.2, 12).translate(PX, 0.6, 0));
  const clam = clamAndWheel(1.0);
  clam.translate(PX, 1.2, 0);
  c.add('stone', clam);
  for (const sx of [-1, 1]) {
    const f = stoneFish(1.2, true);
    f.rotateY(sx > 0 ? -0.6 : 0.6);
    f.translate(PX + sx * 2.6, 4.6, 0);
    c.add('stone', f);
    c.add(
      'water',
      jetBetween(
        [PX + sx * 2.6, 4.0, 0],
        [PX + sx * 1.2, 0.2, 0],
        0.11
      )
    );
  }
  // 两旁石台二座
  for (const sz of [-1, 1]) {
    c.add('stone', cyl(1.8, 2.1, 1.0, 10).translate(PX, 0.5, sz * 7.2));
    c.add('water', waterJet(2.6, 0.11).translate(PX, 1.0, sz * 7.2));
  }

  /* ---------------------------------------------------------- 十二生肖 */
  // 考据：海晏堂「池中央有喷水台一座，两旁石台二座，沿石跑梯八字展开，
  //       上为十二生肖兽首人身喷水像：右侧（南侧）鼠虎龙马猴狗，
  //       左侧（北侧）牛兔蛇羊鸡猪」「正午时十二铜像一同喷水」。
  //
  // 形制：铜像立在**石台**上（石台归 stone 桶），铜像本体（兽首 + 袍身）
  //       归 metal 桶；十二者的头型各不相同，见 kit.ZODIAC。
  const south = ['shu', 'hu', 'long', 'ma', 'hou', 'gou'];
  const north = ['niu', 'tu', 'she', 'yang', 'ji', 'zhu'];
  const place = (key, px, pz, faceYaw) => {
    const z = ZODIAC.find((q) => q.key === key);
    if (!z) return;
    const base = gy(px, pz);
    // 石台（承座）：方座 + 束腰 + 圆座 + 线脚
    const ped = figurePedestal(1.0, 0.95);
    ped.translate(px, base, pz);
    c.add('stone', ped);
    // 人身（袍服）
    const body = robedBody(1.0, 2.0);
    body.rotateY(faceYaw);
    body.translate(px, base + 1.03, pz);
    c.add('metal', body);
    // 兽首
    const head = beastHead(0.82, z.head);
    head.rotateY(faceYaw);
    head.translate(px, base + 3.03, pz);
    c.add('metal', head);
    // 口中喷水（射向池心）
    const dir = [PX - px, 0, -pz];
    const len = Math.hypot(dir[0], dir[2]) || 1;
    const mouth = [
      px + (dir[0] / len) * 0.66,
      base + 3.16,
      pz + (dir[2] / len) * 0.66,
    ];
    const target = [PX + (dir[0] / len) * 1.2, base + 1.1, pz + (dir[2] / len) * 1.2];
    c.add('water', jetBetween(mouth, target, 0.10));
  };
  south.forEach((k, i) => {
    const t = i / 5;
    const px = -19 - t * 11.5;
    const pz = 3.6 + t * 10.0;
    place(k, px, pz, Math.atan2(PX - px, -pz));
  });
  north.forEach((k, i) => {
    const t = i / 5;
    const px = -19 - t * 11.5;
    const pz = -3.6 - t * 10.0;
    place(k, px, pz, Math.atan2(PX - px, -pz));
  });

  /* ---------------------------------------------------------- 八角石鼎 */
  for (const sz of [-1, 1]) {
    const ding = stoneTripod(1.0, 2.7);
    ding.translate(COURT_X - 19.5, 0, sz * 16.5);
    c.add('stone', ding);
  }

  /* ---------------------------------------------------------- 正门前石豹 */
  for (const sz of [-1, 1]) {
    const leo = stoneLeopard(1.5);
    leo.rotateY(-Math.PI / 2);
    leo.translate(-FD / 2 - 2.0, 1.0, sz * 3.4);
    c.add('stone', leo);
    c.add(
      'water',
      jetBetween(
        [-FD / 2 - 3.1, 1.75, sz * 3.4],
        [-FD / 2 - 6.0, 0.2, sz * 3.4],
        0.07
      )
    );
  }

  /* ---------------------------------------------------------- 后楼八角喷水池四座 */
  const poolSpots = [
    [rxc - 9.5, 14.0, 'west'],
    [rxc + 9.5, 14.0, 'east'],
    [rxc - 9.5, -14.0, 'west'],
    [rxc + 9.5, -14.0, 'east'],
  ];
  for (const [px, pz, tag] of poolSpots) {
    const p = octagonalPool(4.6, 0.8, 0.5);
    p.rim.translate(px, 0, pz);
    p.floor.translate(px, 0, pz);
    p.water.translate(px, 0, pz);
    p.coping.translate(px, 0, pz);
    conformPool(p, ground);
    conformPoolCoping(p, ground);
    c.add('stone', p.rim);
    c.add('stone', p.floor);
    c.add('stone', p.coping);
    c.add('water', p.water);
    // 冲天水柱：用**束状**的 fountainPlume（几根细流 + 顶端散花），
    // 不要一根实心白柱 —— 那看着像白玉碑插在池里。
    c.add('water', fountainPlume(2.4, 0.035, 5, 0.13).translate(px, 0, pz));
    // 池中主雕塑：石座 + 铜鹿（海晏堂的兽首铜雕群之一）。
    // 原来池里只有一根水柱，池心是**空的** —— 喷泉没有主角。
    {
      const ped = figurePedestal(1.5, 0.85);
      ped.translate(px, 0.1, pz);
      c.add('stone', ped);
      const deer = bronzeDeer(1.35);
      deer.rotateY(0.7);
      deer.translate(px, 0.95, pz);
      c.add('metal', deer);
    }
    if (tag === 'west') {
      // 西池：二铜猴在**池边树上**捅马蜂窝。
      //
      // ⚠ 树原本放在 `pz + 1.4` —— 那是**池中心**，
      // 树直接长在水里（截图里能看到树泡在池中）。
      // 正确位置：池**外侧**（沿 z 轴向外退到池沿之外），
      // 猴也在树下、贴着池沿。
      const treeZ = pz + (pz > 0 ? 6.4 : -6.4);
      const treeX = px + (px < rxc ? -1.2 : 1.2);
      for (const sx of [-1, 1]) {
        const mk = monkey(1.1);
        mk.rotateY(sx > 0 ? -0.4 : 0.4);
        mk.translate(treeX + sx * 1.3, 0.2, treeZ - (pz > 0 ? 1.1 : -1.1));
        c.add('metal', mk);
      }
      // 树（马蜂窝在树上）
      // 之前这里是「一根圆柱 + 一个半径 1.5m 的实心绿球」——远看像棒棒糖。
      // 现在用 ornamentalTree：分枝树干 + 多个不规则叶簇。
      const tree = ornamentalTree(5.6, 88);
      for (const g of tree.wood) c.add('bark', g.clone().translate(treeX, 0, treeZ));
      for (const g of tree.green) c.add('green', g.clone().translate(treeX, 0, treeZ));
      // 马蜂窝（挂在枝上）
      c.add('wood', sph(0.42, 7, 5).translate(treeX + 0.7, 3.6, treeZ - 0.4));
    } else if (pz > 0) {
      // 南面东池：铜猴坐假山上执伞
      const rock = sph(1.3, 9, 7);
      rock.scale(1, 0.75, 1);
      rock.translate(px, 0.7, pz);
      c.add('rock', rock);
      const mk = monkey(1.0);
      mk.translate(px, 1.3, pz);
      c.add('metal', mk);
      // 伞
      c.add('metal', cyl(0.06, 0.06, 2.4, 6).translate(px, 2.9, pz));
      c.add('metal', cone(1.5, 0.7, 10).translate(px, 4.0, pz));
    }
  }

  c.clearTransform();

  /**
   * 前楼与后楼在**主坐标**里的占地（OBB 四角 + 半长）—— 供离线自检用。
   *
   * ## 为什么导出这个
   *
   * 2026-12-02：前楼被**多转了 90°**（`rotY - π/2`），
   * 与考据「前楼…正面十一间…**正门向西**」矛盾（长立面变成了朝南），
   * 且前楼（东西向）与后楼（南北向）在平面上**垂直交叠**
   * ⇒ 渲染实测：前楼的窗洞里直接看到后楼山墙端的券石环。
   *
   * ⇒ 自检（`check-western-invariants.mjs`）据此判两条：
   *   ① 两楼占地**不得交叠**（正确形制是 L 形相接：前楼南北向、后楼东西向）
   *   ② 两楼的**长轴必须垂直**（前楼面阔南北、后楼「东西长八丈五尺五寸」）
   *
   * ⚠ 这里导出的是**被测代码自己的输出**（不是自检重算一遍）
   * ⇒ 代码一改，导出的值跟着改 ⇒ 自检立刻能抓到。
   */
  const obb = (cx, cz, rot, halfX, halfZ) => {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const corners = [];
    for (const lx of [-halfX, halfX]) {
      for (const lz of [-halfZ, halfZ]) {
        corners.push([x + cx * c + lz * s, z - cx * s + lz * c]);
      }
    }
    return { corners, rot, halfX, halfZ };
  };
  const footprints = {
    // 前楼：transform = rotY（面阔沿局部 X = 南北向），台基外挑 3.0
    front: obb(0, 0, FRONT_ROT, FW / 2 + 3.0, FD / 2 + 3.0),
    // 后楼：transform = rotY - π/2（RW 沿局部 X = 东西向），台基外挑 1.5
    back: obb(rxc, rzt, rotY - Math.PI / 2, RW / 2 + 1.5, RD / 2 + 1.5),
  };
  return { footprints };
}

/* ------------------------------------------------------------------ 局部工具 */

/**
 * 后楼墙板上的一扇券花窗：券脚/券石/拱心石/窗楣/窗台 + 玻璃 + 法式铜棂。
 *
 * ⚠ 2026-10-30 验收补：后楼原先只有"墙上开洞"的墙板，四面全是**裸洞口**
 * ——没有窗套、没有玻璃、没有棂条，从东面或侧面看过去就是一片破面。
 * 现在按前楼的规格补齐，深度关系与前楼一致：
 *   墙外皮 ─┬─ 铜棂（退进 0.05 m）
 *           └─ 玻璃（退进 0.12 m）
 *
 * @param cx   洞口中心的局部 x（与墙板一致）
 * @param y    洞口底标高
 * @param w,h  洞口尺寸
 * @param yaw  墙面朝向
 * @param face 墙外皮坐标（带符号）
 * @param out  外法线方向（+1 / -1）
 */
function addRearWindow(c, o) {
  const { cx, y, w, h, yaw, face, out } = o;
  const sw = windowSurround(w, h, 0.6 * 1.25);
  sw.rotateY(yaw);
  sw.translate(cx, y, face - out * 0.186);
  c.add('stone', sw);
  const pane = archedPane(w, h, 0.12);
  pane.rotateY(yaw);
  pane.translate(cx, y, face - out * 0.12);
  c.add('glass', pane);
  const mt = frenchMuntins(w, h, 0.09);
  mt.rotateY(yaw);
  mt.translate(cx, y, face - out * 0.05);
  c.add('metal', mt);
}

/** 局部带券洞的墙板（供后楼使用） */
function archedPanelLocal(w, h, t, n, baseY) {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0);
  shape.lineTo(w / 2, 0);
  shape.lineTo(w / 2, h);
  shape.lineTo(-w / 2, h);
  shape.closePath();
  const bay = w / n;
  for (let i = 0; i < n; i++) {
    const cx = -w / 2 + bay * (i + 0.5);
    const ow = bay * 0.46;
    const oh = h * 0.36;
    const r = ow / 2;
    const p = new THREE.Path();
    p.moveTo(cx - r, 1.0);
    p.lineTo(cx - r, 1.0 + oh - r);
    p.absarc(cx, 1.0 + oh - r, r, Math.PI, 0, true);
    p.lineTo(cx + r, 1.0);
    p.closePath();
    shape.holes.push(p);
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 8 });
  g.translate(0, 0, -t / 2);
  g.computeVertexNormals();
  const pos = g.attributes.position;
  const nrm = g.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    const nz = Math.abs(nrm.getZ(i));
    let u;
    let v;
    if (nx >= ny && nx >= nz) {
      u = pos.getZ(i);
      v = pos.getY(i);
    } else if (ny >= nx && ny >= nz) {
      u = pos.getX(i);
      v = pos.getZ(i);
    } else {
      u = pos.getX(i);
      v = pos.getY(i);
    }
    uv[i * 2] = u / 32;
    uv[i * 2 + 1] = v / 32;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** 局部线脚 */
function corniceLocal(len, depth) {
  const parts = [];
  const layers = [
    [0.0, 0.16, 1.0],
    [0.16, 0.12, 1.14],
    [0.28, 0.1, 0.94],
  ];
  for (const [y, t, k] of layers) {
    parts.push(boxAt(len * k, t, depth * k, 0, y + t / 2, 0));
  }
  return mergeAll(parts);
}

/**
 * 局部屋面（真清式屋面：筒瓦 + 望板 + 屋脊 + 博风板）。
 *
 * ⚠ 2026-10-30 验收改：原先是三块叠起来的方盒子 —— 一大片平涂的孔雀绿琉璃，
 * 既没有瓦垄也没有举折，近看就是一块色板（AGENTS §4.1「屋面要做成真瓦作」）。
 * 现在改成调用建筑系统的 `buildRoof`，与前楼同一套屋面做法；
 * 考据：后楼「亦为两层」，用孔雀绿琉璃庑殿顶。
 */
function addRoofLocal(c, w, d, eaveY, rise, tileKey, ox = 0, oz = 0) {
  const r = buildRoof({
    width: w,
    depth: d,
    eaveY,
    rise,
    type: 'wudian',
    overhang: 1.8,
    overhangX: 1.5,
    hipRunX: Math.max(2.4, d * 0.26),
    upturn: 0.9,
    bulge: 0.5,
    segments: 1,
  });
  const tileBucket = `tile-${tileKey}`;
  for (const [key, list] of r.geoms) {
    let bucket = key;
    if (key === 'tile' || key === 'ridge' || key === 'finial') bucket = tileBucket;
    else if (key === 'wall') bucket = 'plaster';
    else if (key === 'shanhua') bucket = 'stone';
    else if (key === 'eave' || key === 'wood') bucket = 'wood';
    for (const g of list) {
      if (!g || !g.attributes?.position) continue; // roof.js 的 finial 桶里混有数组
      g.translate(ox, 0, oz);
      c.add(bucket, g);
    }
  }
}
