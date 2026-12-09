import { newRoomCode } from '../room-code.js';
import { DurableObject } from 'cloudflare:workers';
import { leaderboard, personalStanding } from './leaderboard.js';
import tokens from 'agora-token';
import { Motion } from '../motion.js';
import { FlashStep } from '../flash-step.js';
import { ArcadeRun, COURSE_VERSION, validMove } from '../arcade-run.js';
import { courseRandom } from '../course.js';

import motionData from '../../data/motion.json';

const motion = new Motion(motionData);
const fail = (code, status = 400) => { throw Object.assign(new Error(code), { status }); };
const STALE = 45_000;
// A phone may suspend lobby heartbeats while the host shares the invitation.
const LOBBY_TIMEOUT = 10 * 60_000;

function verify(seed, version, inputs, ticks, elapsed) {
  if (!Array.isArray(inputs) || inputs.length > 12000 || !Number.isSafeInteger(ticks) ||
      ticks < 1 || ticks > Math.min(432000, (elapsed + 1500) * 0.12)) fail('invalidRun');
  const run = new ArcadeRun(new FlashStep(motion), courseRandom(seed), version);
  let i = 0;
  for (let tick = 0; tick < ticks; tick++) {
    while (inputs[i]?.[0] === tick) {
      const dir = inputs[i++][1];
      if (!validMove(dir, version)) fail('invalidRun');
      run.request(dir);
    }
    run.update(1 / 120, () => {});
    if (run.crash) {
      if (tick + 1 !== ticks || i !== inputs.length) fail('invalidRun');
      return run.score;
    }
  }
  fail('invalidRun');
}

const allowed = new Set(['board', 'solo', 'create', 'join', 'leave', 'finish', 'tokens', 'sync']);
const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

async function readBody(request) {
  if (!request.body) return {};
  let size = 0;
  let text = '';
  const decoder = new TextDecoder();
  for await (const bytes of request.body) {
    size += bytes.length;
    if (size > 180000) fail('invalidRun', 413);
    text += decoder.decode(bytes, { stream: true });
  }
  try { return JSON.parse(text + decoder.decode() || '{}') || {}; }
  catch { fail('invalidRun'); }
}

export class Arena extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS scores (name TEXT PRIMARY KEY COLLATE NOCASE, score INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS ranked ON scores(score DESC, name);
      CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, channel TEXT UNIQUE, seed INTEGER, start INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS players (ticket TEXT PRIMARY KEY, uid INTEGER, name TEXT, channel TEXT, seed INTEGER,
        seen INTEGER, start INTEGER, ready INTEGER DEFAULT 0, departed INTEGER DEFAULT 0,
        done INTEGER DEFAULT 0, score INTEGER DEFAULT 0, live INTEGER DEFAULT 0);
      CREATE UNIQUE INDEX IF NOT EXISTS seats ON players(channel, uid);
      CREATE INDEX IF NOT EXISTS activity ON players(seen);`);
    if (!this.sql.exec('PRAGMA table_info(players)').toArray().some(column => column.name === 'course_version')) {
      this.sql.exec('ALTER TABLE players ADD COLUMN course_version INTEGER NOT NULL DEFAULT 1');
    }
    if (!this.sql.exec('PRAGMA table_info(players)').toArray().some(column => column.name === 'track')) {
      this.sql.exec('ALTER TABLE players ADD COLUMN track TEXT');
    }
    if (!this.sql.exec('PRAGMA table_info(players)').toArray().some(column => column.name === 'ranking')) {
      this.sql.exec('ALTER TABLE players ADD COLUMN ranking TEXT');
    }
    if (!this.sql.exec('PRAGMA table_info(players)').toArray().some(column => column.name === 'finish_missing')) {
      this.sql.exec('ALTER TABLE players ADD COLUMN finish_missing INTEGER NOT NULL DEFAULT 0');
    }
    if (!this.sql.exec('PRAGMA table_info(players)').toArray().some(column => column.name === 'admission')) {
      this.sql.exec('ALTER TABLE players ADD COLUMN admission TEXT');
    }
    this.sql.exec('CREATE UNIQUE INDEX IF NOT EXISTS admissions ON players(admission) WHERE admission IS NOT NULL');
    if (!this.sql.exec('PRAGMA table_info(rooms)').toArray().some(column => column.name === 'host_uid')) {
      this.sql.exec('ALTER TABLE rooms ADD COLUMN host_uid INTEGER');
      this.sql.exec('UPDATE rooms SET host_uid=(SELECT uid FROM players WHERE channel=rooms.channel ORDER BY rowid LIMIT 1)');
    }
    this.nextSweep = 0;
  }

  async fetch(request) {
    try {
      const url = new URL(request.url);
      const action = url.pathname.split('/').pop();
      if (!allowed.has(action)) fail('missingRoom', 404);
      if (request.method !== (action === 'board' ? 'GET' : 'POST')) fail('serverError', 405);
      const body = action === 'board' ? { name: url.searchParams.get('name') } : await readBody(request);
      const key = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
      const value = this.ctx.storage.transactionSync(() => this.dispatch(action, body, key, Date.now()));
      return Response.json(value, { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
      if (!error.status) console.error('Arena request failed', error.name, error.message);
      return Response.json({ error: error.status ? error.message : 'serverError' }, { status: error.status || 500 });
    }
  }

  dispatch(action, body, key, now) {
    if (now >= this.nextSweep) {
      this.sql.exec('DELETE FROM players WHERE seen < ?', now - 3600000);
      this.sql.exec('DELETE FROM rooms WHERE NOT EXISTS (SELECT 1 FROM players WHERE players.channel=rooms.channel)');
      this.nextSweep = now + 60000;
    }
    if (action === 'board') return leaderboard(this.sql, body.name);
    if (['solo', 'create', 'join'].includes(action)) return this.enter(action, body, now);
    const p = this.sql.exec('SELECT * FROM players WHERE ticket=?', key || '').toArray()[0];
    if (!p) fail('expiredRoom', 403);
    const room = p.channel && this.sql.exec('SELECT * FROM rooms WHERE channel=?', p.channel).toArray()[0];
    if (action === 'leave') {
      if (body.scoreUnconfirmed === true && room?.start) {
        // A finish accepted before the confirmation deadline still counts.
        if (!p.done) this.sql.exec('UPDATE players SET departed=1, finish_missing=1 WHERE ticket=?', key);
        return this.snapshot(room, now, key);
      }
      this.sql.exec('UPDATE players SET departed=1 WHERE ticket=?', key);
      return {};
    }
    const timeout = room && !room.start ? LOBBY_TIMEOUT : STALE;
    if (p.departed || (p.channel && !p.done && now - p.seen > timeout)) fail('expiredRoom', 410);
    this.sql.exec('UPDATE players SET seen=? WHERE ticket=?', now, key);
    if (action === 'finish') {
      let score = p.score;
      let ranking = p.ranking ? JSON.parse(p.ranking) : null;
      if (!p.done) {
        const start = room ? room.start : p.start;
        if (!start || now < start) fail('invalidRun');
        score = verify(p.seed, p.course_version, body.inputs, body.ticks, now - start);
        const previous = this.sql.exec('SELECT score FROM scores WHERE name=?', p.name).toArray()[0];
        this.sql.exec('INSERT INTO scores VALUES (?,?) ON CONFLICT(name) DO UPDATE SET score=max(scores.score,excluded.score)', p.name, score);
        const standing = personalStanding(this.sql, p.name);
        ranking = { rank: standing.rank, bestScore: standing.score, newBest: score > (previous?.score ?? 0) };
        this.sql.exec('UPDATE players SET done=1, score=?, ranking=? WHERE ticket=?', score, JSON.stringify(ranking), key);
      }
      return room ? { score, ...this.snapshot(room, now, key) } : { score, ranking };
    }
    if (!room) fail('missingRoom', 404);
    if (action === 'tokens') {
      const { AGORA_APP_ID: id, AGORA_APP_CERTIFICATE: cert } = this.env;
      if (!id || !cert) fail('mediaUnavailable', 503);
      return {
        appId: id,
        rtc: tokens.RtcTokenBuilder.buildTokenWithUid(id, cert, room.channel, p.uid, tokens.RtcRole.PUBLISHER, 3600, 3600),
        rtm: tokens.RtmTokenBuilder.buildToken(id, cert, String(p.uid), 3600),
      };
    }
    const live = room.start && Number.isSafeInteger(body.score) ? Math.min(100000000, body.score) : 0;
    let confirmReady = body.ready === true;
    if (confirmReady && body.opponentUid !== undefined) {
      const activePeer = this.sql.exec('SELECT 1 FROM players WHERE channel=? AND uid=? AND uid!=? AND departed=0 AND seen>=?',
        room.channel, body.opponentUid, p.uid, now - STALE).toArray();
      confirmReady = activePeer.length > 0;
    }
    this.sql.exec('UPDATE players SET ready=max(ready,?), live=max(live,?) WHERE ticket=?', Number(confirmReady), live, key);
    const track = body.track;
    if (room.start && !p.done && track && [-1, 0, 1].includes(track.lane) &&
        Number.isSafeInteger(track.waves) && track.waves >= 0 &&
        Number.isInteger(track.danger) && track.danger >= 0 && track.danger < 8) {
      this.sql.exec('UPDATE players SET track=? WHERE ticket=?', JSON.stringify({
        lane: track.lane, waves: track.waves, danger: track.danger,
        headDanger: Number.isInteger(track.headDanger) && track.headDanger >= 0 && track.headDanger < 8 ? track.headDanger : 0,
      }), key);
    }
    return this.snapshot(room, now, key);
  }

  snapshot(room, now, ticket) {
    const timeout = room.start ? STALE : LOBBY_TIMEOUT;
    const players = this.sql.exec('SELECT * FROM players WHERE channel=? ORDER BY rowid', room.channel).toArray();
    const departed = v => !!v.departed || (!v.done && now - v.seen > timeout);
    if (!room.start && players.length === 2 && players.every(v => v.ready && !v.departed && now - v.seen <= STALE)) {
      room.start = now + 3000;
      this.sql.exec('UPDATE rooms SET start=? WHERE channel=?', room.start, room.channel);
    }
    const player = players.find(player => player.ticket === ticket);
    let ranking = player?.ranking ? JSON.parse(player.ranking) : null;
    if (ranking && players.every(seat => seat.done)) {
      const standing = personalStanding(this.sql, player.name);
      ranking = { rank: standing.rank, bestScore: standing.score, newBest: ranking.newBest && ranking.bestScore === standing.score };
    }
    return {
      ranking,
      asOf: now,
      startsIn: room.start ? room.start - now : null,
      players: players.map(v => ({ uid: v.uid, name: v.name, role: v.uid === room.host_uid ? 'host' : 'challenger', ready: !!v.ready, done: !!v.done, left: departed(v), scoreUnconfirmed: !!v.finish_missing, lagging: !v.done && now - v.seen > 5000, track: v.track ? JSON.parse(v.track) : null, score: v.done ? v.score : v.live })),
    };
  }

  enter(action, body, now) {
    const name = typeof body.name === 'string' && body.name.trim().normalize('NFC');
    if (!name || name.length > 24 || /[\u0000-\u001f\u007f]/u.test(name)) fail('invalidName');
    let courseVersion = Number.isInteger(body.courseVersion) && body.courseVersion >= 1 && body.courseVersion <= COURSE_VERSION
      ? body.courseVersion : 1;
    const requestedCode = String(body.code || '').trim().toUpperCase();
    const admission = action !== 'solo' && typeof body.admission === 'string' &&
      /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(body.admission) ? body.admission : null;
    if (admission) {
      const entry = this.sql.exec(`SELECT p.*, r.code, r.host_uid, r.start AS room_start
        FROM players p JOIN rooms r ON r.channel=p.channel WHERE p.admission=?`, admission).toArray()[0];
      if (entry) {
        const ownAction = entry.uid === entry.host_uid ? 'create' : 'join';
        if (entry.name !== name || ownAction !== action || (action === 'join' && entry.code !== requestedCode)) fail('serverError', 409);
        const host = this.sql.exec('SELECT seen, departed FROM players WHERE channel=? AND uid=?', entry.channel, entry.host_uid).toArray()[0];
        if (entry.departed || entry.room_start || !host || host.departed || now - host.seen > LOBBY_TIMEOUT) fail('closedRoom', 410);
        this.sql.exec('UPDATE players SET seen=? WHERE ticket=?', now, entry.ticket);
        return { ticket: entry.ticket, uid: entry.uid, seed: entry.seed, channel: entry.channel, code: entry.code, courseVersion: entry.course_version };
      }
    }
    let code, channel, seed = randomSeed();
    if (action === 'create') {
      for (let attempt = 0; attempt < 64; attempt++) {
        code = newRoomCode();
        if (!this.sql.exec('SELECT 1 FROM rooms WHERE code=?', code).toArray().length) break;
        if (attempt === 63) fail('serverError', 503);
      }
      channel = 'ssb_' + crypto.randomUUID();
      this.sql.exec('INSERT INTO rooms(code, channel, seed) VALUES (?,?,?)', code, channel, seed);
    }
    if (action === 'join') {
      code = requestedCode;
      const room = this.sql.exec('SELECT * FROM rooms WHERE code=?', code).toArray()[0];
      if (!room) fail('missingRoom', 404);
      channel = room.channel;
      seed = room.seed;
      const host = this.sql.exec('SELECT * FROM players WHERE channel=? AND uid=?', channel, room.host_uid).toArray()[0];
      if (!host || host.departed || now - host.seen > LOBBY_TIMEOUT) fail('closedRoom', 410);
      if (room.start) fail('matchStarted', 409);
      this.sql.exec('DELETE FROM players WHERE channel=? AND uid!=? AND (departed=1 OR seen<?)', channel, host.uid, now - LOBBY_TIMEOUT);
      if (this.sql.exec('SELECT 1 FROM players WHERE channel=? AND uid!=?', channel, host.uid).toArray().length) fail('fullRoom', 409);
      if (host.course_version > courseVersion) fail('updateToJoin', 409);
      this.sql.exec('UPDATE players SET ready=0 WHERE channel=?', channel);
      courseVersion = host.course_version;
    }
    const ticket = crypto.randomUUID();
    let uid;
    do { uid = 1 + randomSeed() % 2147483646; }
    while (channel && this.sql.exec('SELECT 1 FROM players WHERE channel=? AND uid=?', channel, uid).toArray().length);
    this.sql.exec('INSERT INTO players(ticket, uid, name, channel, seed, seen, start, course_version, admission) VALUES (?,?,?,?,?,?,?,?,?)',
      ticket, uid, name, channel || null, seed, now, now, courseVersion, admission);
    if (action === 'create') this.sql.exec('UPDATE rooms SET host_uid=? WHERE channel=?', uid, channel);
    return { ticket, uid, seed, channel, code, courseVersion };
  }
}
