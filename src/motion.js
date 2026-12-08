// 动作数据加载与采样：把 motion.json 变成任意时刻的关节位置表
import * as THREE from 'three';

export class Motion {
  constructor(data) {
    this.data = data;
    this.times = data.times;
    this.duration = this.times[this.times.length - 1];
    this.names = Object.keys(data.joints);
    // 预转 Vector3，采样时零分配之外的开销最小化
    this.tracks = {};
    for (const n of this.names) {
      this.tracks[n] = data.joints[n].map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    }
  }

  static async load(url, signal) {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`加载 ${url} 失败：${res.status}`);
    return new Motion(await res.json());
  }

  // 找到 t 所在的帧区间
  _seg(t) {
    const ts = this.times;
    let lo = 0, hi = ts.length - 1;
    if (t <= ts[0]) return [0, 0, 0];
    if (t >= ts[hi]) return [hi, hi, 0];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (ts[mid] <= t) lo = mid; else hi = mid;
    }
    return [lo, hi, (t - ts[lo]) / (ts[hi] - ts[lo])];
  }

  // 采样某一关节在 t 时刻的位置（写入 out）
  joint(name, t, out) {
    const tr = this.tracks[name];
    const [a, b, k] = this._seg(t);
    return out.copy(tr[a]).lerp(tr[b], k);
  }

  // 采样整副关节，返回 {name: Vector3}（每帧复用同一批对象）
  sample(t, cache = {}) {
    for (const n of this.names) {
      if (!cache[n]) cache[n] = new THREE.Vector3();
      this.joint(n, t, cache[n]);
    }
    // 派生关节
    const v = (n) => cache[n];
    if (!cache.hipMid) cache.hipMid = new THREE.Vector3();
    if (!cache.shMid) cache.shMid = new THREE.Vector3();
    if (!cache.earMid) cache.earMid = new THREE.Vector3();
    if (!cache.neck) cache.neck = new THREE.Vector3();
    cache.hipMid.addVectors(v('hipL'), v('hipR')).multiplyScalar(0.5);
    cache.shMid.addVectors(v('shL'), v('shR')).multiplyScalar(0.5);
    cache.earMid.addVectors(v('earL'), v('earR')).multiplyScalar(0.5);
    cache.neck.copy(cache.shMid).multiplyScalar(0.45).addScaledVector(cache.earMid, 0.55);
    return cache;
  }
}
