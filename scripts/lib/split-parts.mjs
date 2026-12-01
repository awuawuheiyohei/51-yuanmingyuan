/**
 * **连通分量拆解** —— 把合并后的材质桶拆回「一件一件」。
 *
 * ## 为什么需要
 *
 * 材质合并（`mergeGroupByMaterial` / `mergeAll`）之后，
 * 一个 mesh 里装着几百上千件**互不相连**的构件
 * ⇒ 用 mesh 的包围盒判断「这一件是什么形状」必然失败
 * （AGENTS.md 的老教训：判据的基准要对）。
 *
 * 合并时各构件的**顶点不共享** ⇒ 用并查集按顶点哈希做连通分量，
 * 得到的每个分量正好对应「一件构件」。
 *
 * ## 用法
 *
 *   const parts = splitParts(mesh);   // [{ n, min:[x,y,z], max:[x,y,z] }, ...]
 *
 * ⚠ 坐标是**世界坐标**：已把 mesh 的 world matrix 应用上去
 *   （几何里的坐标是局部的，mesh 本身可能有位移/旋转）。
 */
import * as THREE from 'three';

/**
 * 把一个 mesh 的三角形按连通分量拆开。
 * @param {THREE.Mesh} mesh
 * @returns {{n:number, min:number[], max:number[], vids:number[]}[]}
 */
export function splitParts(mesh) {
  const geo = mesh.geometry;
  const pos = geo.attributes.position;
  if (!pos) return [];
  const idx = geo.index;
  const tri = Math.floor((idx ? idx.count : pos.count) / 3);
  if (!tri) return [];

  const vhash = new Map();
  const key = (i) => {
    const k = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let id = vhash.get(k);
    if (id === undefined) {
      id = vhash.size;
      vhash.set(k, id);
    }
    return id;
  };
  const parent = [];
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const uni = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  for (let t = 0; t < tri; t++) {
    const ii = [0, 1, 2].map((k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k));
    const [a, b, c] = ii.map(key);
    parent[a] ??= a;
    parent[b] ??= b;
    parent[c] ??= c;
    uni(a, b);
    uni(b, c);
  }
  const comp = new Map();
  for (let t = 0; t < tri; t++) {
    const ii = [0, 1, 2].map((k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k));
    const r = find(key(ii[0]));
    let e = comp.get(r);
    if (!e) {
      e = {
        n: 0,
        min: [Infinity, Infinity, Infinity],
        max: [-Infinity, -Infinity, -Infinity],
        /** 该连通件的顶点索引（用于逐件统计，不是整块几何） */
        vids: [],
      };
      comp.set(r, e);
    }
    e.n++;
    for (const i of ii) {
      e.vids.push(i);
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (x < e.min[0]) e.min[0] = x;
      if (y < e.min[1]) e.min[1] = y;
      if (z < e.min[2]) e.min[2] = z;
      if (x > e.max[0]) e.max[0] = x;
      if (y > e.max[1]) e.max[1] = y;
      if (z > e.max[2]) e.max[2] = z;
    }
  }

  // ⚠ 把 mesh 的 world matrix 应用上去：几何里的坐标是**局部**的。
  const parts = [...comp.values()];
  mesh.updateMatrixWorld(true);
  const m = mesh.matrixWorld.elements;
  for (const p of parts) {
    let nx0 = Infinity, ny0 = Infinity, nz0 = Infinity;
    let nx1 = -Infinity, ny1 = -Infinity, nz1 = -Infinity;
    for (const cx of [p.min[0], p.max[0]]) {
      for (const cy of [p.min[1], p.max[1]]) {
        for (const cz of [p.min[2], p.max[2]]) {
          const wx = m[0] * cx + m[4] * cy + m[8] * cz + m[12];
          const wy = m[1] * cx + m[5] * cy + m[9] * cz + m[13];
          const wz = m[2] * cx + m[6] * cy + m[10] * cz + m[14];
          if (wx < nx0) nx0 = wx;
          if (wy < ny0) ny0 = wy;
          if (wz < nz0) nz0 = wz;
          if (wx > nx1) nx1 = wx;
          if (wy > ny1) ny1 = wy;
          if (wz > nz1) nz1 = wz;
        }
      }
    }
    p.min = [nx0, ny0, nz0];
    p.max = [nx1, ny1, nz1];
  }
  return parts;
}

/** 一个连通件的包围盒（THREE.Box3） */
export function bboxOf(part) {
  return new THREE.Box3(
    new THREE.Vector3(part.min[0], part.min[1], part.min[2]),
    new THREE.Vector3(part.max[0], part.max[1], part.max[2])
  );
}
