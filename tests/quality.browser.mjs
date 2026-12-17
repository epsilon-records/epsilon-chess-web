import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  await page.goto('http://127.0.0.1:4173/');
  await page.locator('.account-message').waitFor();
  const square = name => page.locator('.square[aria-label^="' + name + ' "]');
  const toggle = page.getByLabel(/Live move quality/);
  await toggle.check();
  await square('e2').click();
  await square('e4').click();
  const badge = square('e4').locator('.quality');
  await badge.waitFor();
  const symbol = await badge.innerText();
  assert.ok((await page.locator('.review-move').first().innerText()).includes(symbol));
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const box = await square('e4').boundingBox();
    const mark = await badge.boundingBox();
    assert.ok(mark.x >= box.x + box.width / 2 && mark.x + mark.width <= box.x + box.width + 1);
    assert.ok(mark.y >= box.y && mark.y < box.y + box.height / 2);
  }
  await square('e7').click();
  await square('e5').click();
  await square('e5').locator('.quality').waitFor();
  await page.locator('.review-move').first().click();
  assert.equal(await badge.innerText(), symbol);
  const explanation = page.locator('.move-explanation');
  assert.equal(await explanation.innerText(), 'e4 · ' + await page.locator('.quality-note').innerText());
  assert.ok(await explanation.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
  await page.getByText('Return to latest move').click();
  await page.getByText('Take back', {exact:true}).click();
  assert.equal(await badge.innerText(), symbol);
  await toggle.uncheck();
  assert.equal(await page.locator('.quality, .move-explanation').count(), 0);
  await toggle.check();
  await page.getByText('New game', {exact:true}).click();
  assert.equal(await page.locator('.quality, .review-move').count(), 0);
} finally {
  await browser.close();
}
