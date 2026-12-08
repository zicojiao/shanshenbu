import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connectAgora } from '../src/agora-duel.js';

function setup(t, { loginFailure = false } = {}) {
  const calls = [];
  const rtcEvents = {}, rtmEvents = {};
  const call = name => async (...args) => { calls.push([name, ...args]); };
  const track = name => ({ stop: () => calls.push([name + '.stop']), close: () => calls.push([name + '.close']) });
  const rtc = {
    on: (event, callback) => { rtcEvents[event] = callback; },
    join: call('join'), publish: call('rtc.publish'), unpublish: call('unpublish'), renewToken: call('rtc.renew'),
    subscribe: call('rtc.subscribe'), leave: call('leave'),
  };
  class RTM {
    constructor(id, uid) { calls.push(['identity', id, uid]); }
    addEventListener(event, callback) { rtmEvents[event] = callback; }
    async login(opts) {
      calls.push(['login', opts]);
      if (loginFailure) throw new Error('login failed');
    }
    subscribe = call('rtm.subscribe');
    renewToken = call('rtm.renew');
    publish = call('rtm.publish');
    unsubscribe = call('unsubscribe');
    logout = call('logout');
  }
  const session = { uid: 17, channel: 'duel_123' };
  const duel = connectAgora({
    session, rtcSDK: { setLogLevel() {}, createClient: () => rtc, createCustomVideoTrack: () => track('video'),
      createMicrophoneAudioTrack: async () => track('audio') },
    rtmSDK: { RTM }, getTokens: async () => ({ appId: 'app', rtc: 'mediaToken', rtm: 'signalToken' }),
    canvas: { captureStream: () => ({ getTracks: () => [track('capture')], getVideoTracks: () => [{}] }) },
    remote: {}, onScore: (...args) => calls.push(['score', ...args]), onStatus: (...args) => calls.push(['status', ...args]),
  });
  t.after(() => duel.close());
  return { duel, calls, rtcEvents, rtmEvents };
}

test('publishes game video, exchanges scores, renews both tokens and releases both clients', async t => {
  const { duel, calls, rtcEvents, rtmEvents } = setup(t);
  await duel.ready;
  assert.deepEqual(calls.find(c => c[0] === 'join'), ['join', 'app', 'duel_123', 'mediaToken', 17]);
  assert.deepEqual(calls.find(c => c[0] === 'identity'), ['identity', 'app', '17']);
  assert.deepEqual(calls.find(c => c[0] === 'login'), ['login', { token: 'signalToken' }]);
  assert.ok(calls.some(c => c[0] === 'rtm.subscribe' && c[1] === 'duel_123'));
  duel.publishScore(140);
  assert.deepEqual(calls.find(c => c[0] === 'rtm.publish'), ['rtm.publish', 'duel_123', '{"score":140}', { customType: 'ssb.score' }]);
  rtmEvents.message({ channelName: 'duel_123', customType: 'ssb.score', publisher: '38', message: '{"score":120}' });
  assert.deepEqual(calls.find(c => c[0] === 'score'), ['score', '38', 120]);
  await rtcEvents['token-privilege-will-expire']();
  await rtmEvents.tokenPrivilegeWillExpire();
  assert.ok(calls.some(c => c[0] === 'rtc.renew' && c[1] === 'mediaToken'));
  assert.ok(calls.some(c => c[0] === 'rtm.renew' && c[1] === 'signalToken'));
  assert.equal(await duel.toggleMic(), true);
  assert.equal(await duel.toggleMic(), false);
  await duel.close();
  const names = calls.map(c => c[0]);
  assert.ok(names.indexOf('video.close') < names.indexOf('leave'));
  assert.ok(names.indexOf('unsubscribe') < names.indexOf('logout'));
});

test('failed signaling login leaves video available and skips channel subscription', async t => {
  const { duel, calls } = setup(t, { loginFailure: true });
  await duel.ready;
  duel.publishScore(50);
  assert.ok(!calls.some(c => c[0] === 'rtm.subscribe' || c[0] === 'rtm.publish'));
  assert.ok(calls.some(c => c[0] === 'status' && c[1] === 'rtm' && c[2] === false));
  assert.ok(calls.some(c => c[0] === 'status' && c[1] === 'rtc' && c[2] === true));
});
