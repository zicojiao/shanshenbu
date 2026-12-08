// Run against a local Worker with isolated leaderboard storage.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const base = process.env.BASE || 'http://localhost:8931';
const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu-sandbox'] });
const wait = (page, selector) => page.locator(selector).waitFor({ timeout: 60000 });

async function player() {
  return browser.newPage({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });
}

try {
  const solo = await player();
  await solo.goto(base);
  await wait(solo, '#stage[data-screen=title]');
  await solo.fill('#nickname', 'Solo QA ' + Date.now());
  let resumeResponse;
  const responseHeld = new Promise(resolve => {
    resumeResponse = resolve;
  });
  await solo.route('**/api/solo', async route => {
    const response = await route.fetch();
    await responseHeld;
    await route.fulfill({ response });
  });
  await solo.click('#start');
  await wait(solo, '#solo-status:not([hidden])');
  await solo.click('.toolbar .help-button');
  resumeResponse();
  await wait(solo, '#solo-status:text("Ready.")');
  assert.equal(await solo.locator('#stage').getAttribute('data-screen'), 'title');
  await solo.click('#help-dialog .dismiss');
  await wait(solo, '#stage[data-screen=playing]');
  await solo.click('#left');
  await wait(solo, '#stage[data-screen=over]');
  await wait(solo, '#result-rank:text("Leaderboard #")');
  assert.ok(await solo.locator('#result-record').isVisible());
  await solo.close();

  const host = await player();
  const guest = await player();
  for (const page of [host, guest]) await page.route('**/api/tokens', route => route.abort());
  await host.goto(base);
  await wait(host, '#stage[data-screen=title]');
  await host.fill('#nickname', 'Recovery Host');
  await host.click('#duel');
  let code;
  let releaseLostResponse;
  const lostResponse = new Promise(resolve => { releaseLostResponse = resolve; });
  await host.route('**/api/create', async route => {
    const response = await route.fetch();
    const room = await response.json();
    code = room.code;
    await lostResponse;
    await route.abort().catch(() => {});
  }, { times: 1 });
  await host.click('#create-room');
  await wait(host, '#room-request-status:text("Creating")');
  await wait(host, '#social-error:text("timed out")');
  releaseLostResponse();
  await host.click('#create-room');
  await wait(host, '#waiting:not([hidden])');
  assert.equal(await host.textContent('#invite-code'), code);

  await guest.goto(await host.inputValue('#invite-link'));
  await wait(guest, '#social-dialog[open]');
  await guest.click('#join-room');
  await guest.fill('#rank-name', 'Recovery Guest');
  let releaseJoinResponse;
  const joinResponseHeld = new Promise(resolve => { releaseJoinResponse = resolve; });
  await guest.route('**/api/join', async route => {
    const response = await route.fetch();
    assert.ok(response.ok());
    await joinResponseHeld;
    await route.abort().catch(() => {});
  }, { times: 1 });
  await guest.click('#name-submit');
  await wait(guest, '#room-request-status:text("Joining")');
  await wait(guest, '#social-error:text("timed out")');
  releaseJoinResponse();
  await guest.click('#join-room');
  await wait(guest, '#ready:not([hidden])');
  await host.route('**/api/finish', route => route.abort());
  await guest.click('#ready');
  await host.click('#ready');
  await Promise.all([host, guest].map(page => wait(page, '#stage[data-screen=playing]')));
  await Promise.all([host, guest].map(page => wait(page, '#stage[data-screen=spectating]')));
  await wait(host, '#panel-result:text("Your score hasn’t been confirmed yet")');
  await wait(guest, '#panel-result:text("Your opponent’s score couldn’t be confirmed")');
  await wait(guest, '#stage[data-screen=over]');
  console.log('Passed solo help, timed-out admission retry and duel settlement failure.');
  await host.close();
  await guest.close();

  const slowPortrait = await browser.newPage();
  let releasePortrait;
  const portraitHeld = new Promise(resolve => { releasePortrait = resolve; });
  await slowPortrait.route('**/ishowspeed-avatar.webp', async route => {
    await portraitHeld;
    await route.abort().catch(() => {});
  });
  await slowPortrait.goto(base, { waitUntil: 'domcontentloaded' });
  await wait(slowPortrait, '#stage[data-scene-unavailable=true]');
  assert.ok(await slowPortrait.locator('#retry-scene').isVisible());
  releasePortrait();
  await slowPortrait.close();

  const fallback = await player();
  await fallback.addInitScript(() => {
    const context = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind.startsWith('webgl') ? null : context.call(this, kind, ...args);
    };
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
  });
  await fallback.goto(base);
  await wait(fallback, '#stage[data-scene-unavailable=true]');
  assert.ok(await fallback.locator('#retry-scene').isVisible());
  assert.ok(await fallback.locator('#start').isDisabled());
  await fallback.click('.toolbar .settings-button');
  await wait(fallback, '#settings-dialog[open]');
  await fallback.click('#settings-dialog .dismiss');
  await fallback.click('#board');
  await wait(fallback, '#ranking li:first-child');
  await fallback.click('#close-social');
  await fallback.click('#title-actions [data-share=game]');
  await wait(fallback, '#share-dialog[open]');
  await fallback.close();
  console.log('Passed delayed solo help, room response loss and retry, both duel failure outcomes, stalled portrait, WebGL fallback, and rank/record display.');
} finally {
  await browser.close();
}
