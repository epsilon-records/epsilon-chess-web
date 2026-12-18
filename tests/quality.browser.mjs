import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  await page.goto('http://127.0.0.1:4173/');
  await page.locator('.account-message').waitFor({state:'attached'});
  const square = name => page.locator('.square[aria-label^="' + name + ' "]');
  const toggle = page.getByRole('button',{name:/Live Move Quality/});
  await toggle.click();
  await square('e2').click();
  await square('e4').click();
  const badge = square('e4').locator('.quality');
  await badge.waitFor();
  const symbol = await badge.innerText();
  assert.ok((await page.locator('.review-move').first().innerText()).includes(symbol));
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    // A wrapping toolbar resizes the board. Read both rectangles in the same frame.
    await page.waitForFunction(() => {
      const header = document.querySelector('.topbar');
      return document.querySelector('.play').style.getPropertyValue('--top-height') === header.offsetHeight + 'px';
    });
    const [box, mark] = await badge.evaluate(el =>
      [el.parentElement, el].map(node => node.getBoundingClientRect().toJSON()));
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
  await page.getByText('Resume Live Game').click();
  await page.getByRole('button', {name:'Take Back Move'}).click();
  assert.equal(await badge.innerText(), symbol);
  await toggle.click();
  assert.equal(await page.locator('.quality, .move-explanation').count(), 0);
  await toggle.click();
  await page.getByRole('button', {name:'New Game',exact:true}).click();
  await page.getByRole('menuitem',{name:'Local Two-Player Game'}).click();
  assert.equal(await page.locator('.quality, .review-move').count(), 0);
} finally {
  await browser.close();
}
