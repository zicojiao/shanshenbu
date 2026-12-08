// Run against a running game with BASE=http://localhost:8931 npm run test:mobile.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  channel: process.env.CHROME ? undefined : 'chrome',
  executablePath: process.env.CHROME,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox'],
});
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
  const session = await page.context().newCDPSession(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(process.env.BASE || 'http://localhost:8931', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#stage[data-screen=title]', { timeout: 60000 });
  const settingsButton = page.locator('.toolbar .settings-button');
  const settings = page.locator('#settings-dialog');
  const closeSettings = settings.locator('.dismiss');
  assert.equal(await settings.locator('input[name=character]').count(), 0);
  const music = page.locator('#music-enabled');
  const effects = page.locator('#effects-enabled');
  await settingsButton.tap();
  assert.ok(await settings.locator('#settings-title:focus').count());
  await settings.locator('label:has(input[name="language"][value="zh-CN"])').click();
  assert.equal(await page.locator('#settings-title').textContent(), '设置');
  assert.equal(new URL(page.url()).searchParams.get('lang'), 'zh-CN');
  await music.click();
  assert.equal(await music.isChecked(), false);
  assert.ok(await effects.isChecked());
  await page.reload();
  await page.waitForSelector('#stage[data-screen=title]');
  await settingsButton.click();
  assert.ok(await page.locator('input[name="language"][value="zh-CN"]').isChecked());
  assert.equal(await music.isChecked(), false);
  await effects.click();
  await music.click();
  assert.equal(await effects.isChecked(), false);
  assert.ok(await music.isChecked());
  await closeSettings.click();
  const share = page.locator('#title-actions [data-share="game"]');
  await page.evaluate(() => Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }));
  await share.click();
  await page.locator('#share-dialog[open]').waitFor();
  assert.ok((await page.locator('#share-message').inputValue()).includes(new URL(page.url()).origin));
  await page.locator('#close-share').click();

  await page.locator('#start').click();
  await page.locator('#guest-play').click();
  const guide = page.locator('#swipe-guide');
  assert.ok(await guide.isVisible());
  assert.equal(await page.evaluate(() => localStorage.getItem('shanshenbu.swipeGuideSeen')), null);
  await settingsButton.click();
  assert.equal(await page.locator('#stage').getAttribute('data-screen'), 'paused');
  await closeSettings.click();
  await page.waitForSelector('#stage[data-screen=playing]');
  await page.locator('.toolbar .help-button').click();
  assert.equal(await page.locator('#stage').getAttribute('data-screen'), 'paused');
  await page.waitForTimeout(3100);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#stage[data-screen=playing]');
  await page.locator('#pause').click();
  assert.ok(await guide.isHidden());
  assert.equal(await page.locator('#overlay').evaluate(dialog => dialog.matches(':modal')), true);
  await page.locator('#home').click();
  await page.locator('#start').click();
  await page.locator('#guest-play').click();
  assert.ok(await guide.isVisible());

  async function swipe(from, to) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y: 280 }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to, y: 282 }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await swipe(200, 110);
  assert.ok(await guide.isVisible());
  await page.waitForFunction(() => Number(document.querySelector('#score').value) >= 100);
  await swipe(110, 200);
  assert.ok(await guide.isHidden());
  assert.equal(await page.evaluate(() => localStorage.getItem('shanshenbu.swipeGuideSeen')), '1');
  await page.waitForFunction(() => Number(document.querySelector('#score').value) >= 200);
  // Restart in the center so the opening obstacle guarantees a collision.
  await page.locator('#pause').click();
  await page.locator('#home').click();
  await page.locator('#start').click();
  await page.locator('#guest-play').click();
  assert.ok(await guide.isHidden());
  await page.waitForSelector('#stage[data-screen="recap"] #round-recap:not([hidden])');
  assert.equal(await page.locator('#overlay').evaluate(dialog => dialog.open), false);
  await page.waitForSelector('#stage[data-screen="over"] #overlay[open]');
  assert.ok(await page.locator('#panel-title:focus').count());
  await page.locator('#home').tap();
  assert.equal(await page.locator('button:focus-visible').count(), 0);
  const invite = new URL(page.url());
  invite.searchParams.set('room', 'K7M4');
  await page.goto(invite.href);
  await page.waitForSelector('#social-dialog[open]');
  assert.ok(await page.locator('#social-title:focus').count());
  assert.equal(await page.locator('button:focus-visible').count(), 0);
  await page.keyboard.press('Tab');
  assert.ok(await page.locator('#close-social:focus-visible').count());
  assert.equal(await page.locator('#close-social').evaluate(button => getComputedStyle(button).outlineStyle), 'solid');
  assert.deepEqual(errors, []);
  console.log('Settings, preferences after reload, sharing, swipe guide, pause/resume, touch dodges, solo results, and dialog focus passed.');
} finally {
  await browser.close();
}
