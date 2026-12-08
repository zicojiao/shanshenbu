// Half-extents and center height of the orange foam pad in both game modes.
export const HEAD_PAD = { width: 0.085, depth: 0.045, height: 0.7025, halfHeight: 0.0875 };
export const HEAD_RADIUS = 0.10;

export function headClearance(head, x, z) {
  const dx = Math.max(0, Math.abs(head.x - x) - HEAD_PAD.width);
  const dy = Math.max(0, Math.abs(head.y - HEAD_PAD.height) - HEAD_PAD.halfHeight);
  const dz = Math.max(0, Math.abs(head.z - z) - HEAD_PAD.depth);
  return Math.hypot(dx, dy, dz) - HEAD_RADIUS;
}

// One drum phrase, in seconds. Hold the outward lean as the foam pad passes.
export const SHAKE_DURATION = 1.04;
function phraseWeight(elapsed) {
  return smooth(elapsed / 0.13) * smooth((SHAKE_DURATION - elapsed) / 0.16);
}

function smooth(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

// Pose the same joints as the sampled sidestep. Work in the dancer's frame so
// the planted foot and the current lane survive a left- or right-handed phrase.
export function bearShakePose(base, elapsed, direction, pose) {
  const depth = phraseWeight(elapsed);
  if (!depth) return base;
  const beat = 2 * Math.PI * elapsed / SHAKE_DURATION;
  // Wind up to the inside, then carry the head beyond the landing foot.
  const sway = direction * (smooth((elapsed - 0.21) / 0.31) - 0.22 * Math.sin(beat));
  const tilt = -0.30 * sway;
  const hip = base.hipMid;
  for (const name in base) (pose[name] ??= base[name].clone()).copy(base[name]);

  for (const name of ['hipL', 'hipR', 'hipMid', 'shL', 'shR', 'shMid', 'neck', 'earL', 'earR', 'earMid', 'nose']) {
    const point = pose[name];
    const x = point.x - hip.x, y = point.y - hip.y;
    point.x = hip.x + 0.025 * sway + x * Math.cos(tilt) - y * Math.sin(tilt);
    point.y = hip.y - 0.035 + x * Math.sin(tilt) + y * Math.cos(tilt);
  }
  for (const [side, sign] of [['L', 1], ['R', -1]]) {
    const shoulder = pose['sh' + side], elbow = pose['el' + side], wrist = pose['wr' + side];
    // Open the elbows, circle the hands overhead, then swing down on the accent.
    const angle = 0.5 + 0.96 * Math.sin(beat + sign * direction * 0.72);
    elbow.set(shoulder.x + sign * 0.24 * Math.cos(angle),
      shoulder.y + 0.24 * Math.sin(angle), shoulder.z + 0.06);
    wrist.set(elbow.x + sign * 0.21 * Math.cos(angle + 0.78),
      elbow.y + 0.21 * Math.sin(angle + 0.78), elbow.z + 0.08);
    for (const finger of ['index', 'pinky', 'thumb']) {
      pose[finger + side].sub(base['wr' + side]).add(wrist);
    }
    const crossing = sign === -direction ? smooth((elapsed - 0.32) / 0.23) : 0;
    for (const foot of ['an', 'heel', 'toe']) {
      const point = pose[foot + side];
      point.x -= sign * 0.18 * crossing;
      point.y += 0.065 * crossing;
      point.z += 0.13 * crossing;
    }
    pose['knee' + side].z += 0.2;
  }
  for (const name in base) pose[name].lerp(base[name], 1 - depth);
  return pose;
}
