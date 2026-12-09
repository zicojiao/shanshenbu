import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ArcadeRun, perfectCueWindow, perfectTiming } from '../src/arcade-run.js';
import { FlashStep } from '../src/flash-step.js';
import { Motion } from '../src/motion.js';
import { courseRandom } from '../src/course.js';

const motion = new Motion(JSON.parse(readFileSync(new URL('../data/motion.json', import.meta.url))));
const tick = 1 / 120;

test('version 2 peak waves require a reachable sidestep every 0.42 seconds', () => {
  for (const seed of [1, 42, 123456, 98765]) {
    const run = new ArcadeRun(new FlashStep(motion), courseRandom(seed), 2);
    let due = Infinity, direction, lastCue = 0, lastLane;
    while (run.cleared < 85 && !run.crash) {
      if (run.time >= due) {
        run.request(direction);
        due = Infinity;
      }
      run.update(tick, (event, row) => {
        if (event !== 'cue') return;
        const open = [-1, 0, 1].filter(lane => !row.obstacles.some(o => o.lane === lane));
        const from = run.step.landing;
        const to = open.includes(from) ? from : open.find(lane => Math.abs(from - lane) === 1);
        assert.notEqual(to, undefined);
        if (row.index >= 30) {
          assert.equal(open.length, 1);
          assert.equal(Math.abs(lastLane - to), 1);
          assert.ok(Math.abs(run.time - lastCue - 0.42) <= tick);
          assert.ok(Math.abs(row.flight - 0.52) < 1e-9);
        }
        if (to !== from) {
          due = run.time + 0.1;
          direction = to - from;
        }
        lastLane = to;
        lastCue = run.time;
      });
    }
    assert.equal(run.cleared, 85, 'A cue-following player can survive the full ramp and peak');
  }
});

function playCourse(seed, version, reaction = 0.18) {
  const run = new ArcadeRun(new FlashStep(motion), courseRandom(seed), version);
  const waves = [];
  let due = Infinity, direction;
  while (!run.crash && run.cleared < 100) {
    if (run.time >= due) {
      run.request(direction);
      due = Infinity;
    }
    run.update(tick, (event, row) => {
      if (event !== 'cue') return;
      const blocked = row.obstacles.map(o => o.lane);
      waves.push({ impact: row.impact, flight: row.flight, warning: row.impact - run.time, sweep: row.obstacles[0].x - row.obstacles[0].baseX, blocked });
      const from = run.step.landing;
      if (!blocked.includes(from)) return;
      const to = [-1, 0, 1].find(lane => Math.abs(lane - from) === 1 && !blocked.includes(lane));
      assert.notEqual(to, undefined);
      direction = to - from;
      due = run.time + reaction;
    });
  }
  assert.equal(run.cleared, 100, 'seed ' + seed);
  return { waves, score: run.score };
}

test('version 3 mixes short bursts and recovery with reproducible, reachable lanes', () => {
  const starts = new Set();
  for (let seed = 1; seed <= 24; seed++) {
    const result = playCourse(seed, 3);
    if (seed === 1) assert.deepEqual(playCourse(seed, 3), result);
    starts.add(JSON.stringify(result.waves.slice(0, 8)));
    let burst = 0, peaks = 0;
    for (let i = 1; i < result.waves.length; i++) {
      const gap = result.waves[i].impact - result.waves[i - 1].impact;
      if (gap < 0.8) {
        burst++;
        assert.ok(burst <= 4);
      } else if (burst) {
        assert.ok(burst >= 2 && gap >= 1.45);
        burst = 0;
        peaks++;
      }
    }
    assert.ok(peaks > 0);
  }
  assert.equal(starts.size, 24);
});

test('relaxed courses give a slower player time to react, including during bursts', () => {
  for (let seed = 1; seed <= 24; seed++) {
    const { waves } = playCourse(seed, 4, 0.55);
    let burst = 0;
    for (let i = 0; i < waves.length; i++) {
      assert.ok(waves[i].warning >= 1);
      if (!i) continue;
      const gap = waves[i].impact - waves[i - 1].impact;
      assert.ok(gap >= 1.2);
      if (gap < 1.5) {
        assert.equal(waves[i].blocked.length, 1);
        assert.ok(++burst <= 2);
      } else {
        if (burst) assert.ok(gap >= 1.9);
        burst = 0;
      }
    }
  }
});

test('denser courses increase wave frequency with a constant approach speed', () => {
  for (let seed = 1; seed <= 24; seed++) {
    const { waves } = playCourse(seed, 5, 0.65);
    const previous = playCourse(seed, 4, 0.55).waves;
    assert.ok(waves.at(-1).impact < previous.at(-1).impact * 0.9);
    for (const [index, wave] of waves.entries()) {
      assert.equal(wave.flight, 1.75);
      assert.ok(wave.warning >= 1.14);
      if (index > 0) assert.ok(wave.impact - waves[index - 1].impact >= 1.25);
    }
  }
});

test('new courses require a reachable dodge on every wave and only increase frequency', () => {
  for (let seed = 1; seed <= 24; seed++) {
    const { waves } = playCourse(seed, 6, 0.75);
    let safe = [0];
    for (let i = 0; i < waves.length; i++) {
      const wave = waves[i];
      assert.equal(wave.flight, 1.65);
      assert.ok(wave.warning >= 1.14);
      const next = [-1, 0, 1].filter(lane => !wave.blocked.includes(lane));
      for (const from of safe) {
        assert.ok(wave.blocked.includes(from));
        assert.ok(next.some(to => Math.abs(to - from) === 1));
      }
      safe = next;
      if (i) {
        const gap = wave.impact - waves[i - 1].impact;
        assert.ok(gap >= 1.22 && gap <= 1.86);
        if (i < 5) assert.ok(gap >= 1.56);
        if (i >= 30) assert.ok(gap <= 1.46);
      }
    }
  }
});

test('perfect dodges reward a wider range of successful swipes', () => {
  function firstWave(version, lead, direction) {
    const run = new ArcadeRun(new FlashStep(motion), courseRandom(1), version);
    while (!run.crash && !run.cleared) {
      if (!run.step.landing && run.rows[0] && run.time >= run.rows[0].impact - lead) run.request(direction);
      run.update(tick, () => {});
    }
    return run.score;
  }
  for (const direction of [-1, 1]) {
    assert.equal(firstWave(6, 0.55, direction), 100);
    for (const lead of [0.40, 0.55, 0.70, 0.85]) {
      assert.equal(firstWave(7, lead, direction), 150);
    }
    assert.equal(firstWave(7, 1.05, direction), 100);
    assert.equal(firstWave(7, 0.1, direction), 0);
  }
});

test('curving courses introduce side entries gradually and keep every marked dodge reachable', () => {
  let earlyBends = 0, lateBends = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const result = playCourse(seed, 8, 0.75);
    if (seed === 1) assert.deepEqual(playCourse(seed, 8, 0.75), result);
    result.waves.forEach((wave, index, waves) => {
      assert.equal(wave.flight, 1.65);
      assert.ok(wave.warning >= 1.14);
      const bent = Math.abs(wave.sweep) > 0.01;
      if (index < 4) assert.equal(bent, false);
      if (index === 4) assert.equal(bent, true);
      if (index < 15 && bent) earlyBends++;
      if (index >= 85 && bent) lateBends++;
      if (index) assert.ok(wave.impact - waves[index - 1].impact >= 1.15 - 1e-9);
    });
  }
  assert.ok(lateBends > earlyBends * 1.8);
});

test('the white dodge cue ends before a late input would collide', () => {
  assert.equal(perfectTiming(0.30, 8), true);
  assert.equal(perfectCueWindow(0.30, 8), false);
  assert.equal(perfectCueWindow(0.45, 8), true);
  for (let seed = 1; seed <= 12; seed++) {
    // On the 120 Hz simulation clock this reacts near the end of the white cue.
    playCourse(seed, 8, 0.68);
  }
});

test('head pads use the target lane, replay identically and leave every wave reachable', () => {
  for (const seed of [1, 2, 7, 42]) {
    const run = new ArcadeRun(new FlashStep(motion), courseRandom(seed));
    const replay = new ArcadeRun(new FlashStep(motion), courseRandom(seed));
    const openingMoves = [];
    let previous = -1;
    while (!run.crash && run.cleared < 100) {
      const row = run.rows.find(row => row.impact >= run.time);
      if (row && row.index !== previous && row.impact - run.time <= 0.60) {
        const from = run.step.landing;
        const open = [-1, 0, 1].filter(lane => Math.abs(lane - from) <= 1 &&
          !row.obstacles.some(o => o.lane === lane && o.kind !== 'headPad'));
        const target = open.includes(from) ? from : open[0];
        const padded = row.obstacles.some(o => o.kind === 'headPad' && o.lane === target);
        const input = (target - from) * 2; // Hold Up even on lanes without a pad.
        run.request(input);
        replay.request(input);
        if (row.index < 4) openingMoves.push([target - from, padded]);
        assert.equal(Boolean(run.shake), padded);
        previous = row.index;
      }
      run.update(tick, () => {});
      replay.update(tick, () => {});
    }
    assert.equal(run.cleared, 100);
    assert.equal(replay.score, run.score);
    assert.deepEqual(openingMoves.slice(0, 3), [[-1, false], [1, false], [0, true]]);
    assert.equal(openingMoves[3][1], true);
    assert.equal(Math.abs(openingMoves[3][0]), 1);
  }
});

test('staying upright in the third wave hits the center pad', () => {
  const run = new ArcadeRun(new FlashStep(motion), courseRandom(9));
  run.request(-1);
  while (!run.crash) {
    if (run.cleared === 1 && run.step.landing === -1) run.request(1);
    run.update(tick, () => {});
  }
  assert.equal(run.cleared, 2);
  assert.equal(run.crash.kind, 'headPad');
});

test('following each wave cue immediately clears the preceding head pad', () => {
  for (let seed = 1; seed <= 24; seed++) {
    const run = new ArcadeRun(new FlashStep(motion), courseRandom(seed));
    let input;
    while (!run.crash && run.cleared < 100) {
      if (input !== undefined) {
        run.request(input);
        input = undefined;
      }
      run.update(tick, (event, row) => {
        if (event !== 'cue') return;
        const from = run.step.landing;
        const reachable = [-1, 0, 1].filter(lane => Math.abs(lane - from) <= 1 &&
          !row.obstacles.some(obstacle => obstacle.lane === lane && obstacle.kind !== 'headPad'));
        const isPadded = lane => row.obstacles.some(obstacle => obstacle.lane === lane && obstacle.kind === 'headPad');
        const to = reachable.find(lane => !isPadded(lane)) ?? reachable[0];
        assert.notEqual(to, undefined);
        if (to !== from || isPadded(to)) input = (to - from) * (isPadded(to) ? 2 : 1);
      });
    }
    assert.equal(run.cleared, 100, `seed ${seed} hit ${run.crash?.kind} on wave ${run.cleared + 1}`);
  }
});
