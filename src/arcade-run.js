import { bearShakePose, HEAD_PAD, headClearance, SHAKE_DURATION } from './bear-shake.js';

const LANES = [-1, 0, 1];
const OPENING = [[0], [-1, 1], [-1, 0], [-1, 1]];
const PATTERNS = [[-1], [0], [1], [-1, 0], [-1, 1], [0, 1]];
export const OBSTACLES = {
  headPad: HEAD_PAD,
  football: { width: 0.16, depth: 0.13, height: 0.14 },
  folder: { width: 0.15, depth: 0.105, height: 0.19 },
  bear: { width: 0.125, depth: 0.105, height: 0.26 },
};
const APPROACH = 3.3;
export const COURSE_VERSION = 9;

// Replay tuples retain [tick, input]. ±1 moves one lane, 0 taps Up, ±2 moves with Up.
export function validMove(input, version) {
  return input === -1 || input === 1 || (version >= 9 && (input === 0 || input === -2 || input === 2));
}
export function perfectTiming(lead, version) {
  return lead >= 0.12 && lead <= (version >= 7 ? 0.90 : 0.66);
}
// The score uses the time the move began. Give the body enough time to
// clear the impact lane before presenting the window as a cue to move now.
export function perfectCueWindow(lead, version) {
  return lead >= 0.45 && perfectTiming(lead, version);
}

const RAMP_WAVES = 28;

const ORIGINAL_PACES = {
  recovery: { minGap: 1.45, maxGap: 1.85, minWaves: 3, maxWaves: 5, lanes: 1 },
  steady: { minGap: 0.98, maxGap: 1.28, minWaves: 3, maxWaves: 6, lanes: 0 },
  burst: { minGap: 0.62, maxGap: 0.78, minWaves: 2, maxWaves: 4, lanes: 2 },
};
const RELAXED_PACES = {
  recovery: { minGap: 1.9, maxGap: 2.35, minWaves: 4, maxWaves: 6, lanes: 1 },
  steady: { minGap: 1.5, maxGap: 1.85, minWaves: 3, maxWaves: 5, lanes: 0 },
  burst: { minGap: 1.2, maxGap: 1.45, minWaves: 1, maxWaves: 2, lanes: 1 },
};

const DENSE_PACES = {
  recovery: { minGap: 1.65, maxGap: 1.9, minWaves: 3, maxWaves: 4, lanes: 1 },
  steady: { minGap: 1.4, maxGap: 1.6, minWaves: 3, maxWaves: 5, lanes: 0 },
  burst: { minGap: 1.25, maxGap: 1.4, minWaves: 2, maxWaves: 3, lanes: 1 },
};
const COURSE_PACES = { 3: ORIGINAL_PACES, 4: RELAXED_PACES, 5: DENSE_PACES };

// Each interval ends at the impact of its own wave. Change pace between phrases
// so a fast wave can never overtake a slower obstacle already on the floor.
function* wavePaces(random, { recovery, steady, burst }, flight) {
  let phrase = recovery;
  while (true) {
    const length = phrase.minWaves + Math.floor(random() * (phrase.maxWaves - phrase.minWaves + 1));
    for (let i = 0; i < length; i++) {
      const interval = phrase.minGap + random() * (phrase.maxGap - phrase.minGap);
      yield { interval, flight: flight ?? interval * 0.92, lanes: phrase.lanes };
    }
    if (phrase === burst) phrase = recovery;
    else if (phrase === recovery) phrase = random() < 0.75 ? steady : burst;
    else phrase = random() < 0.8 ? burst : recovery;
  }
}

function* activeWavePaces(random, version) {
  for (let wave = 0; ; wave++) {
    const progress = Math.min(wave / 30, 1);
    const density = version >= 8 ? 0.47 : 0.40;
    const interval = 1.62 - density * progress + random() * 0.24;
    yield { interval, flight: 1.65 };
  }
}

// Alternate between the middle and the wings. Block every previously safe lane,
// with either one or both adjacent wings available when leaving the middle.
function activePattern(previousOpen, random) {
  if (!previousOpen.includes(0)) return [-1, 1];
  const pick = random();
  if (pick < 0.5) return [0];
  return pick < 0.75 ? [-1, 0] : [0, 1];
}

function choosePattern(previousOpen, previousBlocked, random, blockedCount) {
  const candidates = PATTERNS.filter((blocked) => {
    if (blocked === previousBlocked) return false;
    if (blockedCount && blocked.length !== blockedCount) return false;
    return previousOpen.every((lane) =>
      LANES.some((safe) => !blocked.includes(safe) && Math.abs(lane - safe) <= 1));
  });
  return candidates[Math.floor(random() * candidates.length)];
}

export class ArcadeRun {
  constructor(step, random = Math.random, version = COURSE_VERSION) {
    this.step = step;
    this.shakePose = {};
    this.random = random;
    this.version = version;
    this.reset();
  }

  reset() {
    this.step.reset();
    this.shake = null;
    this.queuedUp = false;
    this.pose = this.step.pose;
    this.time = 0;
    this.lastStepAt = -Infinity;
    const paces = COURSE_PACES[this.version];
    // New courses overlap approaching rows while keeping their travel speed constant.
    this.paces = paces ? wavePaces(this.random, paces, this.version >= 5 ? 1.75 : undefined) : null;
    if (this.version >= 6) this.paces = activeWavePaces(this.random, this.version);
    this.pace = this.paces?.next().value;
    this.nextImpact = this.version >= 4 ? 2.8 : 2.25;
    this.rows = [];
    this.index = 0;
    this.previousOpen = LANES;
    this.previousBlocked = null;
    this.cleared = 0;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.perfects = 0;
    this.crash = null;
  }

  request(input) {
    if (!validMove(input, this.version)) return;
    if (input === 0) {
      this.tryShake(this.step.active ? this.step.direction : -1);
      return;
    }
    const direction = Math.sign(input);
    const up = Math.abs(input) === 2;
    const landing = this.step.landing;
    if (!this.step.request(direction)) return;
    if (landing === this.step.landing) this.queuedUp = up;
    else this.startStep(up);
  }

  startStep(up) {
    this.lastStepAt = this.time;
    this.shake = null;
    this.queuedUp = false;
    if (up) this.tryShake(this.step.direction);
  }

  tryShake(direction) {
    const row = this.rows.find(row => row.impact >= this.time);
    const lane = this.step.landing;
    if (!row?.obstacles.some(item => item.kind === 'headPad' && item.lane === lane)) return;
    if (this.shake?.row === row && this.shake.lane === lane) return;
    // Put the outward lean on the beat while still allowing a mistimed input to hit.
    const lead = Math.max(0.44, Math.min(0.95, row.impact - this.time));
    this.shake = { row, lane, direction, start: this.time, speed: 0.65 / lead };
    row.shakeAt = this.time;
  }

  spawn(flight) {
    const index = this.index++;
    const openingLength = this.pace ? 2 : OPENING.length;
    const blockedCount = this.pace?.lanes ?? (this.version === 2 && index >= 8 ? 2 : 0);
    const holdLane = this.version >= 9 && index % 8 === 2;
    const blocked = holdLane ? this.previousBlocked : index < openingLength ? OPENING[index]
      : this.version >= 6 ? activePattern(this.previousOpen, this.random)
      : choosePattern(this.previousOpen, this.previousBlocked, this.random, blockedCount);
    this.previousOpen = LANES.filter((lane) => !blocked.includes(lane));
    this.previousBlocked = blocked;
    // Introduce one side entry on wave five, then mix bends into more waves.
    const intensity = Math.min(1, Math.max(0, (index - 4) / 26));
    const curved = this.version >= 8 && (index === 4 || (index > 4 && this.random() < 0.22 + 0.53 * intensity));
    const arc = curved && index > 8 && this.random() < 0.5;
    const side = curved && this.random() < 0.5 ? -1 : 1;
    const obstacles = blocked.map((lane, i) => {
      const kind = index >= 5 && (index + i) % 3 === 2 ? 'bear'
        : (index + i) % 2 === 0 ? 'football' : 'folder';
      const baseX = lane * this.step.distance;
      // Start paired obstacles on the same side of their marked lanes so their paths stay distinct.
      const offset = curved ? side * this.step.distance * (0.65 + 0.35 * intensity) : 0;
      return { lane, kind, baseX, x: baseX, offset, arc, clearance: Infinity };
    });
    // Wave three keeps the ground opening, wave four moves it. Later waves
    // can offer a clear alternative next to a padded lane.
    if (this.version >= 9 && (holdLane || index === 3 || (index > 4 && this.random() < 0.38))) {
      const padded = holdLane || index === 3 ? this.previousOpen
        : [this.previousOpen[Math.floor(this.random() * this.previousOpen.length)]];
      for (const lane of padded) {
        const x = lane * this.step.distance;
        obstacles.push({ lane, kind: 'headPad', baseX: x, x, offset: 0, clearance: Infinity });
      }
    }
    this.rows.push({ index, flight, obstacles, impact: this.nextImpact, z: APPROACH, cued: false });
    if (this.paces) {
      this.pace = this.paces.next().value;
      this.nextImpact += this.pace.interval;
      return;
    }
    this.nextImpact += this.version === 1
      ? Math.max(1.13, 1.97 - index * 0.045)
      : 1.97 - 1.55 * Math.min(index / RAMP_WAVES, 1);
  }

  update(dt, onEvent) {
    this.time += dt;
    const landing = this.step.landing;
    const stepSpeed = this.version === 2 ? 1 + 0.75 * Math.min(this.cleared / RAMP_WAVES, 1)
      : this.pace ? 1.4 : 1;
    this.step.update(dt * stepSpeed);
    if (landing !== this.step.landing) this.startStep(this.queuedUp);
    this.pose = this.step.pose;
    if (this.shake) {
      const elapsed = (this.time - this.shake.start) * this.shake.speed;
      if (elapsed >= SHAKE_DURATION) this.shake = null;
      else this.pose = bearShakePose(this.step.pose, elapsed, this.shake.direction, this.shakePose);
    }
    const flight = this.pace?.flight ?? (this.version === 1
      ? Math.max(1.17, 1.75 - this.index * 0.03)
      : 1.75 - 1.23 * Math.min(this.index / RAMP_WAVES, 1));
    if (this.nextImpact - this.time <= flight) this.spawn(flight);

    for (const row of this.rows) {
      const remaining = row.impact - this.time;
      row.z = APPROACH * remaining / row.flight;
      const cueLead = this.version >= 4 ? Math.min(1.15, row.flight * 0.92)
        : this.version === 1 ? 0.5 : Math.min(0.75, row.flight * 0.74);
      // A move for the next wave can end the lean before the first head pad passes.
      const canCue = this.version < 9 || row === this.rows[0];
      if (!row.cued && canCue && remaining <= cueLead) {
        row.cued = true;
        onEvent('cue', row);
      }
      for (const obstacle of row.obstacles) {
        const { width, height, depth } = OBSTACLES[obstacle.kind];
        if (this.version >= 8) {
          // Ease onto the marked lane before the collision window opens.
          const q = Math.max(0, Math.min(1, (remaining - 0.52) / (row.flight - 0.52)));
          const bend = obstacle.arc ? Math.sin(Math.PI * q) ** 2 : q * q * (3 - 2 * q);
          obstacle.x = obstacle.baseX + obstacle.offset * bend;
        } else {
          // The bears settle onto their marked line as the row reaches the dancer.
          const sway = obstacle.kind === 'bear' ? Math.min(1, Math.max(0, remaining / 0.67)) : 0;
          obstacle.x = obstacle.baseX + sway * 0.12 * Math.sin(remaining * 5 + obstacle.lane * 1.7);
        }
        let clearance;
        if (obstacle.kind === 'headPad') {
          clearance = headClearance(this.pose.earMid, obstacle.x, row.z);
        } else {
          const { hipMid, shMid } = this.step.pose;
          const chest = Math.max(0, Math.min(1, (height - hipMid.y) / (shMid.y - hipMid.y)));
          const x = hipMid.x + (shMid.x - hipMid.x) * chest;
          const z = hipMid.z + (shMid.z - hipMid.z) * chest;
          const dx = Math.max(0, Math.abs(x - obstacle.x) - width);
          const dz = Math.max(0, Math.abs(z - row.z) - depth);
          clearance = Math.hypot(dx, dz) - 0.115;
        }
        obstacle.clearance = Math.min(obstacle.clearance, clearance);
        if (clearance < 0) {
          this.crash = obstacle;
          onEvent('crash', obstacle);
          return;
        }
      }
    }

    const row = this.rows[0];
    if (!row || row.z > -0.36) return;
    this.rows.shift();
    this.cleared++;
    const closest = row.obstacles.reduce((a, b) => a.clearance < b.clearance ? a : b);
    const lead = row.impact - (row.shakeAt ?? this.lastStepAt);
    const perfect = perfectTiming(lead, this.version) && closest.clearance < (this.version >= 7 ? 0.32 : 0.18);
    if (perfect) {
      this.perfects++;
      this.combo++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
    } else {
      this.combo = 0;
    }
    const points = 100 + (perfect ? 50 * Math.min(this.combo, 10) : 0);
    this.score += points;
    onEvent('clear', { perfect, points, closest });
  }
}
