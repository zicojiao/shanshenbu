// 程序化人体：在绑定姿态下用有向距离场（SDF）平滑融合各部位，
// Surface Nets 提取连续网格，再按部位归属计算蒙皮权重、区域配色与烘焙 AO。
import * as THREE from 'three';
const { MathUtils } = THREE;

// ---------- SDF 基元 ----------
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

// 两端半径不同的圆锥胶囊（iq sdRoundCone 的任意端点版本）
function roundCone(a, b, r1, r2) {
  const ba = new THREE.Vector3().subVectors(b, a);
  const l2 = ba.lengthSq();
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pa = new THREE.Vector3();
  const lo = new THREE.Vector3().copy(a).min(b).subScalar(Math.max(r1, r2));
  const hi = new THREE.Vector3().copy(a).max(b).addScalar(Math.max(r1, r2));
  return {
    lo, hi,
    // 返回距离，并写出沿骨方向的参数 t（0..1）供褶皱使用
    d(px, py, pz) {
      pa.set(px - a.x, py - a.y, pz - a.z);
      const y = pa.dot(ba);
      const z = y - l2;
      const xx = pa.x * l2 - ba.x * y, xy = pa.y * l2 - ba.y * y, xz = pa.z * l2 - ba.z * y;
      const x2 = xx * xx + xy * xy + xz * xz;
      const y2 = y * y * l2;
      const z2 = z * z * l2;
      const k = Math.sign(rr) * rr * rr * x2;
      this.t = Math.min(Math.max(y * il2, 0), 1);
      if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
      if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
      return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
    },
  };
}

// 任意朝向椭球（近似距离）；axes 为三个单位向量
function ellipsoid(c, axes, radii) {
  const [u, v, w] = axes;
  const R = Math.max(...radii);
  return {
    lo: c.clone().subScalar(R), hi: c.clone().addScalar(R),
    d(px, py, pz) {
      const dx = px - c.x, dy = py - c.y, dz = pz - c.z;
      const a = (dx * u.x + dy * u.y + dz * u.z), b = (dx * v.x + dy * v.y + dz * v.z), e = (dx * w.x + dy * w.y + dz * w.z);
      const k0 = Math.sqrt((a / radii[0]) ** 2 + (b / radii[1]) ** 2 + (e / radii[2]) ** 2);
      const k1 = Math.sqrt((a / radii[0] ** 2) ** 2 + (b / radii[1] ** 2) ** 2 + (e / radii[2] ** 2) ** 2);
      return k1 < 1e-9 ? -R : k0 * (k0 - 1) / k1;
    },
  };
}
const AX = [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)];
const ell = (c, rx, ry, rz) => ellipsoid(c, AX, [rx, ry, rz]);

// Rounded cloth tube with an elliptical cross-section, cut flat at both hems.
// Bind-pose shoulder, sleeve and torso axes all lie in the XY plane.
function fabricTube(a, b, r0, r1, depthScale, edge) {
  const length = a.distanceTo(b);
  const axis = b.clone().sub(a).divideScalar(length);
  const bound = Math.max(r0, r1) + edge;
  return {
    lo: a.clone().min(b).subScalar(bound),
    hi: a.clone().max(b).addScalar(bound),
    d(x, y, z) {
      const dx = x - a.x, dy = y - a.y;
      const axial = dx * axis.x + dy * axis.y;
      const radius = THREE.MathUtils.lerp(r0, r1, THREE.MathUtils.clamp(axial / length, 0, 1));
      const radial = Math.hypot(dx * axis.y - dy * axis.x, (z - a.z) / depthScale) - radius;
      const cap = Math.max(-axial, axial - length);
      return Math.min(Math.max(radial, cap), 0) + Math.hypot(Math.max(radial, 0), Math.max(cap, 0)) - edge;
    },
  };
}

// 多项式平滑并集
function smin(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

// ---------- 配色（sRGB）----------
const COLORS = {
  skin: 0x9b6248, shirt: 0x63666a, pants: 0x5b503c, shoe: 0xede5cd,
  hair: 0x24211f, cuff: 0x565a60, collar: 0x595b5f, undershirt: 0x343139, sole: 0xd5c8a6,
};

function speedShirt(shoulderY) {
  return {
    lo: v3(-0.18, -0.03, -0.13),
    hi: v3(0.18, shoulderY + 0.04, 0.14),
    d(x, y, z) {
      const waist = MathUtils.smoothstep(y, 0.04, 0.17) * (1 - MathUtils.smoothstep(y, 0.20, 0.37));
      const chest = MathUtils.smoothstep(y, 0.25, 0.42);
      const width = 0.143 - 0.014 * waist + 0.016 * chest;
      const depth = 0.087 - 0.010 * waist + 0.018 * chest;
      const side = x / width;
      const radial = (Math.hypot(side, z / depth) - 1) * Math.min(width, depth);
      const drape = 0.0022 * Math.cos(64 * y + 7 * side + 3 * side * side) *
        (1 - MathUtils.smoothstep(y, 0.06, 0.25));
      const hem = 0.014 + 0.021 * side * side + 0.005 * side;
      const shoulder = shoulderY + 0.026 - 0.064 * side * side;
      const cap = Math.max(hem - y, y - shoulder);
      return Math.min(Math.max(radial + drape, cap), 0) + Math.hypot(Math.max(radial + drape, 0), Math.max(cap, 0)) - 0.006;
    },
  };
}

function addSpeedFoot(add, bone, ankle) {
  const at = (y, z) => ankle.clone().add(v3(0, y, z));
  const heel = ell(at(-0.037, -0.024), 0.046, 0.050, 0.065);
  const toe = ell(at(-0.047, 0.085), 0.054, 0.030, 0.078);
  const sole = ankle.y - 0.075;
  const shoe = (part) => ({
    lo: part.lo, hi: part.hi,
    d(x, y, z) { return Math.max(part.d(x, y, z), sole - y); },
  });
  const trim = { regionFn: (x, y) => y < sole + 0.016 ? 'sole' : null };
  add(bone, 'shoe', 0.013, shoe(heel), trim);
  add(bone, 'shoe', 0.018, shoe(toe), trim);
}

// ---------- 人体部件（绑定姿态坐标：髋中点为原点，X=舞者左，Y=上，Z=前）----------
function buildParts(bp) {
  const parts = [];
  const add = (bone, region, k, prim, extra = {}) => parts.push({ bone, region, k, prim, ...extra });
  const S = bp.shMid.y;
  const E = bp.earMid;
  const e = (x, y, z) => E.clone().add(v3(x, y, z));

  // --- 躯干：骨盆（裤）、腹、胸（衬衫）---
  add('pelvis', 'pants', 0.025, ell(v3(0, -0.074, -0.012), 0.150, 0.133, 0.100));
  add('spine', 'shirt', 0.021, speedShirt(S), {
    // Blend the torso's skinning anchors without a horizontal split in the fabric.
    chestBlend: true,
  });
  add('chest', 'collar', 0.007, ell(v3(0, S + 0.020, 0.012), 0.059, 0.012, 0.064));
  // --- 颈 ---
  const neckTop = bp.neck.clone().add(v3(0, -0.016, -0.012));
  add('neck', 'skin', 0.03, roundCone(v3(0, S - 0.03, -0.012), neckTop, 0.054, 0.043));

  // --- 头部 ---
  const headScale = bp.shL.distanceTo(bp.shR) / 0.36;
  add('head', 'hair', 0.009, ell(e(0, 0.036, -0.036), 0.078 * headScale, 0.060 * headScale, 0.071 * headScale));
  add('head', 'skin', 0.016, ell(e(0, -0.024, -0.024), 0.054 * headScale, 0.065 * headScale, 0.059 * headScale));

  // --- 手臂：短袖 + 小臂 + 手 ---
  for (const [s, sx] of [['L', 1], ['R', -1]]) {
    const sh = bp['sh' + s], el = bp['el' + s], wr = bp['wr' + s];
    const d = new THREE.Vector3().subVectors(el, sh).normalize();
    const nrm = new THREE.Vector3(-d.y, d.x, 0).normalize(); // 掌面法向（朝外）
    if (nrm.x * sx < 0) nrm.negate();
    const fwd = v3(0, 0, 1);
    const alongArm = (x, y, z) => (x - sh.x) * d.x + (y - sh.y) * d.y + (z - sh.z) * d.z;
    const sleeve = fabricTube(sh.clone().addScaledVector(d, 0.046), sh.clone().addScaledVector(d, 0.174), 0.040, 0.048, 1.14, 0.004);
    add('chest', 'shirt', 0.036, ell(sh.clone().add(v3(-sx * 0.043, -0.030, 0)), 0.082, 0.044, 0.065));
    add('upArm' + s, 'shirt', 0.027, ell(sh.clone().addScaledVector(d, 0.064), 0.045, 0.057, 0.049));
    add('upArm' + s, 'shirt', 0.021, sleeve, { regionFn: (x, y, z) => alongArm(x, y, z) > 0.163 ? 'cuff' : null });
    const armRegion = 'undershirt';
    add('upArm' + s, armRegion, 0.004, roundCone(sh.clone().addScaledVector(d, 0.06), el, 0.044, 0.038));
    add('foreArm' + s, armRegion, 0.012, roundCone(el, wr, 0.039, 0.030), { wrinkle: 0.0018 });
    const hd = new THREE.Vector3().subVectors(wr, el).normalize();
    add('hand' + s, 'skin', 0.012, ellipsoid(wr.clone().addScaledVector(hd, 0.045), [hd, fwd, nrm], [0.048, 0.041, 0.016]));
    add('hand' + s, 'skin', 0.008, ellipsoid(wr.clone().addScaledVector(hd, 0.088).addScaledVector(nrm, -0.004), [hd, fwd, nrm], [0.035, 0.031, 0.013]));
    add('hand' + s, 'skin', 0.006, roundCone(wr.clone().addScaledVector(hd, 0.02).addScaledVector(fwd, 0.024), wr.clone().addScaledVector(hd, 0.068).addScaledVector(fwd, 0.046).addScaledVector(nrm, -0.01), 0.012, 0.0095));
  }

  // --- 腿与鞋 ---
  for (const s of ['L', 'R']) {
    const hip = bp['hip' + s], kn = bp['knee' + s], an = bp['an' + s];
    add('thigh' + s, 'pants', 0.03, roundCone(hip.clone().add(v3(0, -0.02, -0.004)), kn, 0.089, 0.071), { wrinkle: 0.0035 });
    add('shin' + s, 'pants', 0.02, roundCone(kn, an.clone().add(v3(0, 0.068, 0)), 0.075, 0.065), { wrinkle: 0.0055 });
    add('shin' + s, 'pants', 0.015, ell(an.clone().add(v3(0, 0.060, 0.002)), 0.070, 0.049, 0.067), { wrinkle: 0.0022 });
    addSpeedFoot(add, 'foot' + s, an);
  }
  return parts;
}

// ---------- 场函数 ----------
function makeField(parts, h) {
  const n = parts.length;
  const lo = parts.map((p) => p.prim.lo.clone().subScalar(p.k + 3 * h + 0.01));
  const hi = parts.map((p) => p.prim.hi.clone().addScalar(p.k + 3 * h + 0.01));
  const raw = new Float32Array(n);
  const FAR = 1;
  function field(x, y, z, keepRaw = false) {
    let d = FAR;
    for (let i = 0; i < n; i++) {
      const L = lo[i], H = hi[i];
      if (x < L.x || y < L.y || z < L.z || x > H.x || y > H.y || z > H.z) {
        if (keepRaw) raw[i] = FAR;
        continue;
      }
      const p = parts[i];
      let di = p.prim.d(x, y, z);
      if (p.wrinkle) {
        // 布料褶皱：沿骨方向的横向褶，越靠下越密
        const t = p.prim.t ?? 0;
        di += p.wrinkle * (Math.sin(t * 23 + x * 61 + z * 37) * 0.5 + Math.sin(t * 47 - x * 29 + z * 83 + 1.3) * 0.35 + Math.sin(t * 11 + z * 140) * 0.15) * (0.4 + t);
      }
      if (keepRaw) raw[i] = di;
      d = smin(d, di, p.k);
    }
    return d;
  }
  return { field, raw };
}

// ---------- Surface Nets ----------
function surfaceNets(field, lo, hi, h) {
  const nx = Math.ceil((hi.x - lo.x) / h) + 1;
  const ny = Math.ceil((hi.y - lo.y) / h) + 1;
  const nz = Math.ceil((hi.z - lo.z) / h) + 1;
  const F = new Float32Array(nx * ny * nz);
  const id = (i, j, k) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++) {
    const z = lo.z + k * h;
    for (let j = 0; j < ny; j++) {
      const y = lo.y + j * h;
      for (let i = 0; i < nx; i++) F[id(i, j, k)] = field(lo.x + i * h, y, z);
    }
  }
  const cellVert = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cid = (i, j, k) => (k * (ny - 1) + j) * (nx - 1) + i;
  const verts = [];
  const corner = new Float32Array(8);
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const OFF = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      const o = OFF[c];
      corner[c] = F[id(i + o[0], j + o[1], k + o[2])];
      if (corner[c] < 0) mask |= 1 << c;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    for (const [a, b] of EDGES) {
      const fa = corner[a], fb = corner[b];
      if ((fa < 0) === (fb < 0)) continue;
      const t = fa / (fa - fb);
      const oa = OFF[a], ob = OFF[b];
      sx += oa[0] + (ob[0] - oa[0]) * t;
      sy += oa[1] + (ob[1] - oa[1]) * t;
      sz += oa[2] + (ob[2] - oa[2]) * t;
      cnt++;
    }
    cellVert[cid(i, j, k)] = verts.length / 3;
    verts.push(lo.x + (i + sx / cnt) * h, lo.y + (j + sy / cnt) * h, lo.z + (k + sz / cnt) * h);
  }
  const tris = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) tris.push(a, c, b, a, d, c); else tris.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const f0 = F[id(i, j, k)] < 0;
    // x 向边
    if (f0 !== (F[id(i + 1, j, k)] < 0)) quad(cellVert[cid(i, j - 1, k - 1)], cellVert[cid(i, j, k - 1)], cellVert[cid(i, j, k)], cellVert[cid(i, j - 1, k)], !f0);
    // y 向边
    if (f0 !== (F[id(i, j + 1, k)] < 0)) quad(cellVert[cid(i - 1, j, k - 1)], cellVert[cid(i - 1, j, k)], cellVert[cid(i, j, k)], cellVert[cid(i, j, k - 1)], !f0);
    // z 向边
    if (f0 !== (F[id(i, j, k + 1)] < 0)) quad(cellVert[cid(i - 1, j - 1, k)], cellVert[cid(i, j - 1, k)], cellVert[cid(i, j, k)], cellVert[cid(i - 1, j, k)], !f0);
  }
  return { verts: new Float32Array(verts), tris };
}

// ---------- 主入口 ----------
export function buildBodyGeometry(bindPose, boneIndex, appearance) {
  const t0 = performance.now();
  const h = 0.0068;
  const parts = buildParts(bindPose);
  const { field, raw } = makeField(parts, h);
  const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (const p of parts) { lo.min(p.prim.lo); hi.max(p.prim.hi); }
  lo.subScalar(0.03); hi.addScalar(0.03);
  const { verts, tris } = surfaceNets(field, lo, hi, h);
  const nv = verts.length / 3;

  // 顶点投影回等值面 + 解析法线
  const eps = 0.0015;
  const normals = new Float32Array(nv * 3);
  const grad = (x, y, z, out) => {
    out[0] = field(x + eps, y, z) - field(x - eps, y, z);
    out[1] = field(x, y + eps, z) - field(x, y - eps, z);
    out[2] = field(x, y, z + eps) - field(x, y, z - eps);
    const l = Math.hypot(out[0], out[1], out[2]) || 1;
    out[0] /= l; out[1] /= l; out[2] /= l;
  };
  const g = [0, 0, 0];
  for (let v = 0; v < nv; v++) {
    let x = verts[3 * v], y = verts[3 * v + 1], z = verts[3 * v + 2];
    for (let it = 0; it < 2; it++) {
      const f = field(x, y, z);
      grad(x, y, z, g);
      const step = Math.max(-h, Math.min(h, f));
      x -= g[0] * step; y -= g[1] * step; z -= g[2] * step;
    }
    verts[3 * v] = x; verts[3 * v + 1] = y; verts[3 * v + 2] = z;
    grad(x, y, z, g);
    normals[3 * v] = g[0]; normals[3 * v + 1] = g[1]; normals[3 * v + 2] = g[2];
  }

  // 区域、AO、蒙皮权重
  const colors = new Float32Array(nv * 3);
  const portrait = new Float32Array(nv * 3);
  const skinIndex = new Uint16Array(nv * 4);
  const skinWeight = new Float32Array(nv * 4);
  const palette = {};
  for (const [region, color] of Object.entries(COLORS)) palette[region] = new THREE.Color(color);
  const boneNames = Object.keys(boneIndex);
  const boneD = new Float32Array(boneNames.length);
  const partBone = parts.map((p) => boneIndex[p.bone]);
  const shirtIndex = parts.findIndex(p => p.chestBlend);
  const boneSide = boneNames.map((n) => (n.endsWith('L') ? 1 : n.endsWith('R') ? -1 : 0));
  const AO_H = [0.012, 0.025, 0.045, 0.07];
  const tmp = [];
  const tint = new THREE.Color();
  const skin = palette.skin;
  for (let v = 0; v < nv; v++) {
    const x = verts[3 * v], y = verts[3 * v + 1], z = verts[3 * v + 2];
    field(x, y, z, true);
    // 区域：原始距离最小的部件
    let best = 0;
    for (let i = 1; i < parts.length; i++) if (raw[i] < raw[best]) best = i;
    const part = parts[best];
    const region = (part.regionFn && part.regionFn(x, y, z)) || part.region;
    // AO：沿法线多步采样
    const nx = normals[3 * v], ny = normals[3 * v + 1], nz = normals[3 * v + 2];
    let occ = 0, wsum = 0.5;
    for (const hh of AO_H) {
      occ += Math.max(hh - field(x + nx * hh, y + ny * hh, z + nz * hh), 0) / hh * wsum;
      wsum *= 0.55;
    }
    const ao = Math.max(0.35, 1 - occ * 1.1);
    const c = tint.copy(palette[region]);
    if (part.bone === 'neck') {
      // Match the warm shadow below the jaw and carry it into the collar.
      const jaw = MathUtils.smoothstep(y, bindPose.shMid.y + 0.015, bindPose.neck.y);
      c.copy(skin).multiplyScalar(0.82 + 0.40 * jaw);
    }
    appearance.project(portrait, 3 * v, part.bone, region, x, y, z, bindPose);
    colors[3 * v] = c.r * ao; colors[3 * v + 1] = c.g * ao; colors[3 * v + 2] = c.b * ao;

    // 蒙皮：每根骨骼取其部件的最小距离，指数衰减混合，取前 4
    boneD.fill(1);
    for (let i = 0; i < parts.length; i++) {
      const b = partBone[i];
      if (raw[i] < boneD[b]) boneD[b] = raw[i];
    }
    if (shirtIndex >= 0 && Math.abs(raw[shirtIndex]) < 0.032) {
      const chest = MathUtils.smoothstep(y, 0.19, 0.39);
      const distance = raw[shirtIndex];
      boneD[boneIndex.spine] = distance + 0.031 * chest;
      boneD[boneIndex.chest] = Math.min(boneD[boneIndex.chest], distance + 0.031 * (1 - chest));
    }
    let dmin = 1;
    for (let b = 0; b < boneD.length; b++) {
      // 左右侧骨骼不跨过身体中线（防止裆部、腋下被对侧拉扯）
      if (boneSide[b] !== 0 && boneSide[b] * x < -0.004) boneD[b] = 1;
      if (boneD[b] < dmin) dmin = boneD[b];
    }
    tmp.length = 0;
    for (let b = 0; b < boneD.length; b++) {
      const dd = boneD[b] - dmin;
      if (dd < 0.045) tmp.push([b, Math.exp(-dd / 0.0085)]);
    }
    tmp.sort((a, b2) => b2[1] - a[1]);
    let ws = 0;
    for (let q = 0; q < 4 && q < tmp.length; q++) ws += tmp[q][1];
    for (let q = 0; q < 4; q++) {
      skinIndex[4 * v + q] = q < tmp.length ? tmp[q][0] : 0;
      skinWeight[4 * v + q] = q < tmp.length ? tmp[q][1] / ws : 0;
    }
  }

  // 绕序校正：面法线与 SDF 梯度反向的三角形翻转
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    const ux = verts[3 * b] - verts[3 * a], uy = verts[3 * b + 1] - verts[3 * a + 1], uz = verts[3 * b + 2] - verts[3 * a + 2];
    const wx = verts[3 * c] - verts[3 * a], wy = verts[3 * c + 1] - verts[3 * a + 1], wz = verts[3 * c + 2] - verts[3 * a + 2];
    const fx = uy * wz - uz * wy, fy = uz * wx - ux * wz, fz = ux * wy - uy * wx;
    const nx = normals[3 * a] + normals[3 * b] + normals[3 * c];
    const ny = normals[3 * a + 1] + normals[3 * b + 1] + normals[3 * c + 1];
    const nz = normals[3 * a + 2] + normals[3 * b + 2] + normals[3 * c + 2];
    if (fx * nx + fy * ny + fz * nz < 0) { tris[t + 1] = c; tris[t + 2] = b; }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('portrait', new THREE.BufferAttribute(portrait, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  geo.setIndex(tris);
  geo.computeBoundingSphere();
  console.info(`[body] ${nv} 顶点 / ${tris.length / 3} 面，用时 ${(performance.now() - t0).toFixed(0)}ms`);
  return geo;
}
