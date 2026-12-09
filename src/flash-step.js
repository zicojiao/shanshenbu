import { MathUtils } from 'three';

// 保留原片第 3 次闪身。时间节点依次经过起势、屈膝、最低点、重心转移和收脚。
const TIMING = [
  [0, 3.372],
  [0.09, 3.772],
  [0.17, 3.906],
  [0.31, 4.173],
  [0.48, 4.473],
  [0.54, 4.640],
];
const DURATION = TIMING.at(-1)[0];
const BLEND_IN = 0.07;
const INPUT_BUFFER = 0.12;

function sourceTime(elapsed) {
  for (let i = 1; i < TIMING.length; i++) {
    const [end, sourceEnd] = TIMING[i];
    if (elapsed <= end) {
      const [start, sourceStart] = TIMING[i - 1];
      return MathUtils.lerp(sourceStart, sourceEnd, (elapsed - start) / (end - start));
    }
  }
  return TIMING.at(-1)[1];
}

export class FlashStep {
  constructor(motion) {
    this.motion = motion;
    this.source = {};
    this.pose = {};
    this.previous = motion.sample(TIMING[0][1]);
    this.sourceOrigin = this.previous.hipMid.x;
    const sourceEnd = motion.sample(TIMING.at(-1)[1]);
    this.distance = this.sourceOrigin - sourceEnd.hipMid.x;
    this.mirrored = Object.fromEntries(Object.keys(this.previous).map((name) => {
      const other = name.endsWith('L') ? name.slice(0, -1) + 'R'
        : name.endsWith('R') ? name.slice(0, -1) + 'L' : name;
      return [name, other];
    }));
    this.reset();
  }

  reset() {
    this.anchor = 0;
    this.landing = 0;
    this.direction = -1;
    this.elapsed = 0;
    this.active = false;
    this.queued = 0;
    this.sample();
  }

  get progress() {
    return this.active ? this.elapsed / DURATION : 0;
  }

  request(direction) {
    if (this.active) {
      if (DURATION - this.elapsed > INPUT_BUFFER) return false;
      this.queued = direction;
      return true;
    }
    if (Math.abs(this.anchor + direction) > 1) return;
    for (const name in this.pose) this.previous[name].copy(this.pose[name]);
    this.landing = this.anchor + direction;
    this.direction = direction;
    this.elapsed = 0;
    this.active = true;
    return true;
  }

  update(dt) {
    if (!this.active) return;
    this.elapsed = Math.min(DURATION, this.elapsed + dt);
    this.sample();
    if (this.elapsed < DURATION) return;
    this.anchor = this.landing;
    this.active = false;
    const queued = this.queued;
    this.queued = 0;
    if (queued) this.request(queued);
  }

  sample() {
    this.motion.sample(sourceTime(this.elapsed), this.source);
    const mirror = this.direction > 0;
    const blend = this.active ? MathUtils.smoothstep(this.elapsed, 0, BLEND_IN) : 1;
    for (const name in this.source) {
      const point = this.source[mirror ? this.mirrored[name] : name];
      const out = this.pose[name] ??= point.clone();
      out.copy(point);
      out.x = (point.x - this.sourceOrigin) * (mirror ? -1 : 1) + this.anchor * this.distance;
      out.lerp(this.previous[name], 1 - blend);
    }
  }
}
