// Run against a local Worker preview. The completed duel writes test scores.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { ArcadeRun, COURSE_VERSION } from '../src/arcade-run.js';
import { courseRandom } from '../src/course.js';
import { FlashStep } from '../src/flash-step.js';
import { Motion } from '../src/motion.js';

const base = process.env.BASE || 'http://localhost:8931';
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-unsafe-swiftshader', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'],
});
async function player(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  page.on('pageerror', error => console.error(error.message));
  return page;
}
async function waitText(page, id, text) {
  await page.locator(id).filter({ hasText: text }).waitFor({ timeout: 30000 });
}
try {
  const host = await player(320, 568);
  const guest = await player(600, 420);
  // Exercise score and lane updates even when neither device can use Agora.
  if (!process.env.TEST_RTC) {
    for (const page of [host, guest]) await page.route('**/api/tokens', route => route.abort());
  }
  await host.goto(base);
  await host.click('.toolbar .settings-button');
  await host.click('label:has(input[name="language"][value="zh-CN"])');
  await host.click('#settings-dialog .dismiss');
  await host.click('#duel');
  await host.fill('#rank-name', '练步房主');
  await host.click('#name-submit');
  await host.click('#create-room');
  await host.locator('#waiting').waitFor();
  const code = await host.textContent('#invite-code');
  assert.match(code, /^[ACDEFHJKMNPRTUVWXY2-9]{4}$/);
  assert.match(code, /[A-Z]/);
  assert.match(code, /[2-9]/);
  assert.equal(await host.locator('#ready').isVisible(), false);
  await waitText(host, '#challenger-name', '等待加入');
  await host.click('#copy-invite');
  await waitText(host, '#copy-status', '链接已复制');
  const link = await host.evaluate(() => navigator.clipboard.readText());
  assert.equal(new URL(link).searchParams.get('room'), code);
  assert.equal(new URL(link).searchParams.get('lang'), 'zh-CN');
  assert.equal(await host.locator('#waiting').evaluate(el => el.scrollWidth <= el.clientWidth), true);
  await guest.goto(link);
  await guest.locator('#social-dialog[open] #room-code').waitFor({ timeout: 60000 });
  await guest.reload();
  await guest.locator('#social-dialog[open] #room-code').waitFor();
  assert.equal(await guest.inputValue('#room-code'), code);
  await guest.click('#join-room');
  await guest.fill('#rank-name', 'Studio guest');
  await guest.click('#name-submit');
  await waitText(guest, '#host-name', '练步房主');
  assert.equal(new URL(guest.url()).searchParams.has('room'), false);
  await waitText(host, '#challenger-name', 'Studio guest');
  const full = await host.request.post(base + '/api/join', { data: {code, name:'Third seat'} });
  assert.equal((await full.json()).error, 'fullRoom');
  await host.click('#ready');
  await waitText(guest, '#host-status', '已准备');
  await waitText(guest, '#challenger-status', '未准备');
  await Promise.all([guest.locator('#leaving-status').waitFor(), guest.click('#close-social')]);
  await waitText(host, '#challenger-status', '已离开');
  await guest.click('.toolbar .settings-button');
  await guest.click('label:has(input[name="language"][value="en"])');
  await guest.click('#settings-dialog .dismiss');
  await guest.click('#duel');
  await guest.fill('#room-code', code.toLowerCase());
  await guest.click('#join-room');
  await waitText(guest, '#host-status', 'Not ready');
  await guest.click('#ready');
  await waitText(host, '#challenger-status', '已准备');
  for (const page of [host, guest]) {
    await page.evaluate(() => {
      const stage = document.querySelector('#stage');
      const observer = new MutationObserver(() => {
        if (stage.dataset.screen === 'playing') {
          window.duelStartedAt = Date.now();
          observer.disconnect();
        }
      });
      observer.observe(stage, { attributes: true, attributeFilter: ['data-screen'] });
    });
  }
  // Deliver the guest's countdown snapshots late, after calibration in the lobby.
  if (process.env.DROP_FINISH_RESPONSE) {
    await guest.route('**/api/finish', async route => {
      const response = await route.fetch();
      assert.ok(response.ok());
      await route.abort();
    });
  }
  await guest.route('**/api/sync', async route => {
    const response = await route.fetch();
    const snapshot = await response.json();
    if (snapshot.startsIn > 0) await new Promise(resolve => setTimeout(resolve, 1100));
    await route.fulfill({ response });
  });
  await host.evaluate(() => {
    const stage = document.querySelector('#stage');
    let steps = 0, headDodges = 0;
    function dodge() {
      if (stage.dataset.screen !== 'playing') return;
      const score = Number(document.querySelector('#score').value);
      const message = document.querySelector('#message');
      if (headDodges < 2 && !message.hidden && message.textContent.startsWith('头部软垫')) {
        const input = message.textContent.includes('←') ? -2 : message.textContent.includes('→') ? 2 : 0;
        if (headDodges === 0 ? input === 0 : input !== 0) {
          headDodges++;
          document.querySelector('[data-move="' + input + '"]').click();
        }
      }
      if (steps === 0 || (steps === 1 && score > 0)) {
        steps++;
        document.querySelector(steps === 1 ? '#left' : '#right').click();
      }
    }
    new MutationObserver(dodge).observe(stage, { attributes: true, childList: true, subtree: true });
    dodge();
  });
  await host.bringToFront();
  const finished = host.waitForResponse(res => res.url().endsWith('/api/finish') && res.ok());
  await host.click('#ready');
  await Promise.all([waitText(host, '#room-state','倒计时'), waitText(guest, '#room-state','Starting in')]);
  await guest.evaluate(() => {
    window.watchSamples = [];
    const stage = document.querySelector('#stage');
    const sample = () => {
      if (stage.dataset.screen !== 'spectating') return;
      window.watchSamples.push({
        score: Number(document.querySelector('#opponent-score').textContent),
        waves: document.querySelector('#watch-waves').textContent,
        lanes: document.querySelector('#track-fallback').offsetHeight > 0,
        video: document.querySelector('#opponent').dataset.video === 'true',
        avatar: document.querySelector('#track-fallback img').getAttribute('src'),
        exit: document.querySelector('#leave-room').offsetHeight > 0,
      });
    };
    new MutationObserver(sample).observe(stage, { attributes: true, subtree: true, childList: true });
  });
  const finishResponse = await finished;
  const moves = finishResponse.request().postDataJSON().inputs.map(([, move]) => move);
  assert.ok(moves.includes(0) && moves.some(move => Math.abs(move) === 2), JSON.stringify(finishResponse.request().postDataJSON()));
  const submitted = await finishResponse.json();
  const [hostStart, guestStart] = await Promise.all([host, guest].map(page => page.evaluate(() => window.duelStartedAt)));
  const skew = Math.abs(hostStart - guestStart);
  console.log('Start skew with 1100 ms guest countdown delay:', skew, 'ms');
  assert.ok(skew < 700);
  await guest.unroute('**/api/sync');
  assert.ok(submitted.players.every(player => player.done));
  const settlement = Date.now();
  await Promise.all([host, guest].map(p => p.locator('#stage[data-screen="over"]').waitFor()));
  console.log('Both result screens after final response:', Date.now() - settlement, 'ms');
  const samples = await guest.evaluate(() => window.watchSamples);
  console.log('Verified scores', submitted.players.map(p => p.score), 'spectator updates', [...new Set(samples.map(s => s.score))]);
  if (!process.env.DROP_FINISH_RESPONSE || submitted.players.some(p => p.score > 100)) {
    assert.ok(samples.some(s => s.exit && (process.env.TEST_RTC ? s.video : s.lanes) && s.score >= 100 && /[1-9]/.test(s.waves)));
    assert.ok(samples.some(s => s.avatar === '/ishowspeed-avatar.webp'));
  }
  await waitText(host, '#verdict-title', '你赢了');
  assert.ok(await host.locator('#duel-verdict .victory-art').isVisible());
  assert.equal(await host.locator('#duel-verdict .victory-art img').getAttribute('src'), '/ishowspeed-avatar.webp');
  await waitText(guest, '#verdict-title', 'Opponent wins');
  assert.equal(await host.textContent('#verdict-self-score'), await guest.textContent('#verdict-peer-score'));
  await guest.click('#continue');
  await waitText(guest, '#personal-name', 'Studio guest');
  await host.click('#home');
  await host.click('#duel');
  await host.click('#create-room');
  await host.locator('#waiting').waitFor();
  const second = await host.inputValue('#invite-link');
  await guest.goto(second);
  await guest.click('#join-room');
  await waitText(guest, '#host-name', '练步房主');
  await host.click('#close-social');
  await waitText(guest, '#social-error', '对手已离开');
  await guest.goto(second);
  await guest.click('#join-room');
  await waitText(guest, '#social-error', '房主已离开');
  // A second seat driven through the Worker API makes departure ordering reproducible.
  await guest.close();
  const motion = new Motion(JSON.parse(readFileSync(new URL('../data/motion.json', import.meta.url))));
  for (const outcome of ['left', 'expired', 'finished']) {
    await host.click('#duel');
    await host.click('#create-room');
    await host.locator('#waiting').waitFor();
    const code = await host.textContent('#invite-code');
    const join = await host.request.post(base + '/api/join', { data: { code, name: 'Peer', courseVersion: COURSE_VERSION } });
    assert.ok(join.ok());
    const peer = await join.json();
    const post = async (action, data) => {
      const response = await host.request.post(base + '/api/' + action, { headers: { Authorization: 'Bearer ' + peer.ticket }, data });
      assert.ok(response.ok(), action);
      return response.json();
    };
    await post('sync', { ready: true });
    await host.click('#ready');
    await host.locator('#waiting .help-button').click();
    await host.locator('#help-dialog[open]').waitFor();
    await host.waitForSelector('#stage[data-screen=playing]');
    assert.ok(await host.locator('#help-dialog').isHidden());
    assert.ok(await host.locator('.toolbar .help-button').isHidden());
    if (outcome === 'left') await post('leave', {});
    if (outcome === 'expired') {
      await host.route('**/api/sync', route => route.fulfill({ status: 410, json: { error: 'expiredRoom' } }));
    }
    if (outcome === 'finished') {
      await host.locator('#left').dispatchEvent('click');
      const run = new ArcadeRun(new FlashStep(motion), courseRandom(peer.seed), peer.courseVersion);
      let ticks = 0;
      while (!run.crash) { run.update(1 / 120, () => {}); ticks++; }
      await host.waitForFunction(() => Number(document.querySelector('#score').value) >= 100);
      await post('finish', { inputs: [], ticks });
      await post('leave', {});
      await waitText(host, '#verdict-title', '你赢了');
    } else {
      await waitText(host, '#panel-result', outcome === 'left' ? '对手已离开' : '房间已失效');
      assert.ok(await host.locator('#controls').isHidden());
      assert.ok(await host.locator('#run-results').isHidden());
    }
    await host.click('#home');
    if (outcome === 'expired') await host.unroute('**/api/sync');
  }
  await host.click('#duel');
  await host.click('#create-room');
  await host.locator('#waiting').waitFor();
  await host.route('**/api/leave', route => route.abort());
  await host.click('#close-social');
  await host.locator('#retry-leave').waitFor();
  await host.click('#close-social');
  assert.ok(await host.locator('#social-dialog').isHidden());
  console.log('Passed active abandonment, expired sync, finished peer departure, pre-round help and offline local exit.');
  console.log('Passed invitation, clipboard, nickname, lowercase mixed code, both seats, full room, leave/rejoin, readiness reset, countdown, duel results, rank and closed-room paths.');
} finally {
  await browser.close();
}
