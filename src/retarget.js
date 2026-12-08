// 姿态重定向：把采样到的关节点换算成每根骨骼的世界位置与朝向
// 约定：躯干/头 X=舞者左、Y=上、Z=前；四肢 Y=骨骼方向，Z≈前（扭转由父骨骼向下传递，保证蒙皮稳定）
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

export const BONE_NAMES = ['pelvis', 'spine', 'chest', 'neck', 'head',
  'upArmL', 'foreArmL', 'handL', 'upArmR', 'foreArmR', 'handR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];

// 双骨 IK：root->end 固定骨长，用 hint（实测肘/膝）决定弯曲平面
function solveTwoBone(root, end, l1, l2, hint, outMid) {
  const axis = new THREE.Vector3().subVectors(end, root);
  let d = axis.length();
  const maxD = (l1 + l2) * 0.999;
  const minD = Math.abs(l1 - l2) + 1e-3;
  if (d > maxD) { axis.multiplyScalar(maxD / d); d = maxD; }
  if (d < minD) { axis.multiplyScalar(minD / Math.max(d, 1e-6)); d = minD; }
  axis.normalize();
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
  const proj = new THREE.Vector3().subVectors(hint, root).addScaledVector(axis, -a);
  proj.addScaledVector(axis, -proj.dot(axis));
  if (proj.lengthSq() < 1e-8) proj.set(0, 0, 1);
  proj.normalize();
  outMid.copy(root).addScaledVector(axis, a).addScaledVector(proj, h);
}

const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _m = new THREE.Matrix4();

// 由三个正交方向构造四元数
function basisQuat(x, y, z, out) {
  return out.setFromRotationMatrix(_m.makeBasis(x, y, z));
}

// 四肢朝向：Y=骨向，Z 尽量贴近 ref（父骨骼的前向），退化时用 fallback
function limbQuat(dir, ref, fallback, out, outZ) {
  _y.copy(dir).normalize();
  _x.crossVectors(_y, ref);
  if (_x.lengthSq() < 1e-4) _x.crossVectors(_y, fallback);
  _x.normalize();
  _z.crossVectors(_x, _y).normalize();
  if (outZ) outZ.copy(_z);
  return basisQuat(_x, _y, _z, out);
}

// 绑定姿态：直立、面朝 +Z、双臂 A 字下垂。建模与蒙皮都以它为基准
export function makeBindPose(P) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const S = P.spineLen - 0.012;
  const pose = {};
  pose.hipL = V(P.hipWidth / 2, 0, 0);
  pose.hipR = V(-P.hipWidth / 2, 0, 0);
  pose.shL = V(P.shoulderWidth / 2, S, 0);
  pose.shR = V(-P.shoulderWidth / 2, S, 0);
  pose.earL = V(0.075, S + 0.22, 0);
  pose.earR = V(-0.075, S + 0.22, 0);
  pose.nose = V(0, S + 0.21, 0.0995);
  const armA = THREE.MathUtils.degToRad(17);
  for (const [s, sx] of [['L', 1], ['R', -1]]) {
    const d = V(sx * Math.sin(armA), -Math.cos(armA), 0);
    const sh = pose['sh' + s];
    const el = sh.clone().addScaledVector(d, P.upperArm);
    const wr = el.clone().addScaledVector(d, P.forearm);
    pose['el' + s] = el;
    pose['wr' + s] = wr;
    pose['index' + s] = wr.clone().addScaledVector(d, 0.075).add(V(0, 0, 0.02));
    pose['pinky' + s] = wr.clone().addScaledVector(d, 0.075).add(V(0, 0, -0.02));
    pose['thumb' + s] = wr.clone().addScaledVector(d, 0.04).add(V(0, 0, 0.04));
    const hip = pose['hip' + s];
    const kn = hip.clone().add(V(0, -P.thigh, 0));
    const an = kn.clone().add(V(0, -P.shin, 0));
    pose['knee' + s] = kn;
    pose['an' + s] = an;
    pose['heel' + s] = an.clone().add(V(0, -0.05, -0.055));
    pose['toe' + s] = an.clone().add(V(0, -0.07, 0.145));
  }
  pose.hipMid = pose.hipL.clone().add(pose.hipR).multiplyScalar(0.5);
  pose.shMid = pose.shL.clone().add(pose.shR).multiplyScalar(0.5);
  pose.earMid = pose.earL.clone().add(pose.earR).multiplyScalar(0.5);
  pose.neck = pose.shMid.clone().multiplyScalar(0.45).addScaledVector(pose.earMid, 0.55);
  return pose;
}

export class Retargeter {
  constructor(props) {
    this.p = props;
    // 每根骨骼的世界变换，逐帧覆写
    this.bones = {};
    for (const n of BONE_NAMES) this.bones[n] = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    this._v = Array.from({ length: 16 }, () => new THREE.Vector3());
  }

  solve(pose) {
    const P = this.p, B = this.bones;
    const [spineDir, pX, pY, pZ, cX, cY, cZ, t0, t1, t2, refZ, root, mid, end, hX, hZ] = this._v;

    const hipMid = pose.hipMid, shMid = pose.shMid;
    spineDir.subVectors(shMid, hipMid).normalize();

    // ---- 骨盆：x=髋线（舞者左），y=脊柱，z=前 ----
    pX.subVectors(pose.hipL, pose.hipR).normalize();
    pZ.crossVectors(pX, spineDir).normalize();
    pY.crossVectors(pZ, pX).normalize();
    B.pelvis.p.copy(hipMid);
    basisQuat(pX, pY, pZ, B.pelvis.q);

    // ---- 胸廓：x=肩线，y=脊柱，z=前（肩胯错位即两者 yaw 差）；锚在肩中点 ----
    cX.subVectors(pose.shL, pose.shR).normalize();
    cZ.crossVectors(cX, spineDir).normalize();
    cY.crossVectors(cZ, cX).normalize();
    B.chest.p.copy(shMid);
    basisQuat(cX, cY, cZ, B.chest.q);

    // ---- 腰：骨盆与胸廓各一半 ----
    B.spine.p.lerpVectors(hipMid, shMid, 0.45);
    B.spine.q.copy(B.pelvis.q).slerp(B.chest.q, 0.5);

    // ---- 颈：肩中点指向头底 ----
    B.neck.p.copy(shMid);
    limbQuat(t0.subVectors(pose.neck, shMid), cZ, cY, B.neck.q);

    // ---- 头：x=耳线，z=鼻尖相对耳中点的前向 ----
    hX.subVectors(pose.earL, pose.earR).normalize();
    hZ.subVectors(pose.nose, pose.earMid);
    hZ.addScaledVector(hX, -hZ.dot(hX)).normalize();
    t1.crossVectors(hZ, hX).normalize();
    B.head.p.copy(pose.neck);
    basisQuat(hX, t1, hZ, B.head.q);

    // ---- 手臂：肩宽刚性，IK 对准实测腕部 ----
    for (const [s, sx] of [['L', 1], ['R', -1]]) {
      root.copy(shMid).addScaledVector(cX, sx * P.shoulderWidth / 2);
      solveTwoBone(root, pose['wr' + s], P.upperArm, P.forearm, pose['el' + s], mid);
      end.subVectors(pose['wr' + s], mid).normalize().multiplyScalar(P.forearm).add(mid);
      B['upArm' + s].p.copy(root);
      limbQuat(t0.subVectors(mid, root), cZ, cY.clone().negate(), B['upArm' + s].q, refZ);
      B['foreArm' + s].p.copy(mid);
      limbQuat(t0.subVectors(end, mid), refZ, cZ, B['foreArm' + s].q, refZ);
      // 手：Y=腕 -> 食指/小指根中点
      t2.addVectors(pose['index' + s], pose['pinky' + s]).multiplyScalar(0.5).sub(pose['wr' + s]);
      B['hand' + s].p.copy(end);
      limbQuat(t2, refZ, cZ, B['hand' + s].q);
    }

    // ---- 腿：髋宽刚性，IK 对准实测踝部 ----
    for (const [s, sx] of [['L', 1], ['R', -1]]) {
      root.copy(hipMid).addScaledVector(pX, sx * P.hipWidth / 2);
      solveTwoBone(root, pose['an' + s], P.thigh, P.shin, pose['knee' + s], mid);
      end.subVectors(pose['an' + s], mid).normalize().multiplyScalar(P.shin).add(mid);
      B['thigh' + s].p.copy(root);
      limbQuat(t0.subVectors(mid, root), pZ, pY, B['thigh' + s].q, refZ);
      B['shin' + s].p.copy(mid);
      limbQuat(t0.subVectors(end, mid), refZ, pZ, B['shin' + s].q);
      // 脚：z=脚跟->脚尖，x=横向，y=脚背
      const f = t0.subVectors(pose['toe' + s], pose['heel' + s]).normalize();
      const x = t1.crossVectors(UP, f);
      if (x.lengthSq() < 1e-6) x.copy(pX);
      x.normalize();
      const y = t2.crossVectors(f, x).normalize();
      B['foot' + s].p.copy(end);
      basisQuat(x, y, f, B['foot' + s].q);
    }
    return B;
  }
}
