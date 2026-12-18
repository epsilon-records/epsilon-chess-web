import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch(process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  page.setDefaultTimeout(30000);
  // Control the monotonic timer independently of corrections to wall time.
  await page.addInitScript(() => {
    window.elapsed = 0;
    navigator.clipboard.writeText = async value => { window.copiedPgn = value; };
    performance.now = () => window.elapsed;
  });
  await page.goto('http://127.0.0.1:4173/');
  await page.locator('.account-message').waitFor({state:'attached'});
  const button = name => page.getByRole('button', { name, exact:true });
  const square = name => page.locator('.square[aria-label^="' + name + ' "]');
  async function checkResult(result) {
    await button('Edit').click();
    await item('Copy PGN').click();
    const copied = await page.evaluate(() => window.copiedPgn);
    assert.ok(copied.includes('[Result "' + result + '"]'));
    assert.equal(copied.trim().split(/\s+/).at(-1),result);
    await button('File').click();
    await item('Share Game…').click();
    const link = new URL(await page.getByRole('dialog').getByRole('textbox').inputValue());
    assert.equal(new URLSearchParams(link.hash.slice(1)).get('pgn'),copied);
    await page.keyboard.press('Escape');
  }
  assert.ok(await button('Take Back Move').isDisabled());
  await button('Game').click();
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.getByRole('menu').count(),0);
  assert.equal(await page.locator(':focus').innerText(),'Edit');
  await button('Game').click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.getByRole('menuitem',{name:'Local Two-Player Game'}).hover();
  assert.equal(await page.locator(':focus').innerText(),'Local Two-Player Game');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator(':focus').innerText(),'Game');
  await button('Game').click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator(':focus').getAttribute('aria-checked'),'true');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator(':focus').getAttribute('aria-haspopup'),'menu');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('.control-caption').innerText(), 'Untimed');
  await button('New Game').click();
  await page.getByRole('menuitem', {name:'Local Two-Player Game'}).click();
  const start = Date.UTC(2026,0,1);
  for (const [from,to,ms] of [['e2','e4',0],['e7','e5',500],['g1','f3',3500],['b8','c6',4000]]) {
    await page.clock.setFixedTime(new Date(start + ms));
    await page.evaluate(value => window.elapsed = value, ms);
    await square(from).click();
    await square(to).click();
  }
  assert.deepEqual(await page.locator('.clock').allTextContents(), ['4:59','4:57']);
  assert.ok(await button('Take Back Move').isDisabled());
  assert.equal(await page.locator('.review-move').count(), 4);
  await page.locator('.notation').filter({hasText:"King's Knight Opening: Normal Variation · C44"}).waitFor();
  assert.equal(await page.locator('.book').count(),1);
  assert.equal(await page.locator('.review-move small').count(),4);
  for (const [width,height,colorScheme] of [[1240,820,'light'],[960,684,'dark'],[960,700,'dark']]) {
    await page.setViewportSize({width,height});
    await page.emulateMedia({colorScheme});
    await page.locator(':focus').evaluateAll(elements => elements.forEach(el => el.blur()));
    const board = await page.locator('.board').boundingBox();
    assert.ok(board.y >= 0 && board.y + board.height <= height && Math.abs(board.width-board.height)<1);
    assert.equal(board.y,174);
    assert.ok(Math.abs(board.x - (width === 1240 ? 99 : (601 - board.width)/2)) <= 1);
    assert.equal(board.width,height-184);
    assert.ok((await button('Latest Move').boundingBox()).y < height);
    assert.equal((await page.locator('.player-strip').first().boundingBox()).y,67);
    if (process.env.EVIDENCE) await page.screenshot({path:process.env.EVIDENCE+'/'+width+'x'+height+'-game.png'});
    await button('Game').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.locator(':focus').innerText(),'Local Two-Player Game');
    if (process.env.EVIDENCE) await page.screenshot({path:process.env.EVIDENCE+'/'+width+'x'+height+'-menu.png'});
    assert.ok(await page.getByRole('menuitem',{name:'Take Back Move'}).isDisabled());
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.getByRole('menu').getAttribute('aria-label'),'View');
    await page.keyboard.press('ArrowUp');
    assert.match(await page.locator(':focus').innerText(),/Previous Move/);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator(':focus').innerText(),'View');
  }
  await button('Game').click();
  await page.getByRole('menuitem',{name:'Online Game…'}).click();
  assert.equal(await page.locator(':focus').getAttribute('id'),'queue-pool');
  await page.locator('summary').click();
  await button('First Position').click();
  assert.ok(await button('Previous Move').isDisabled());
  assert.equal(await square('e4').getAttribute('aria-label'),'e4 empty');
  await button('Next Move').click();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('.game-status').innerText(),'Reviewing move 2');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.locator('.game-status').innerText(),'Reviewing move 1');
  await button('Resume Live Game').click();
  assert.ok(await button('Latest Move').isDisabled());
  await button('Flip Board').click();
  assert.equal(await page.locator('.rank-label').first().innerText(),'1');
  assert.equal(await page.locator('.file-label').first().innerText(),'h');
  await page.evaluate(() => window.elapsed = 305000);
  await page.clock.setFixedTime(new Date(start + 305000));
  await page.getByText('White ran out of time').waitFor();
  await page.clock.setFixedTime(new Date(start + 4000));
  await page.waitForTimeout(500); // allow a clock tick after the wall clock rolls back
  await square('d2').click();
  await square('d4').click();
  assert.equal(await page.locator('.review-move').count(),4);
  await button('File').click();
  await page.getByRole('menuitem',{name:'Settings…'}).click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator(':focus').innerText(),'File');
  const item = name => page.getByRole('menuitem',{name,exact:true});
  await checkResult('0-1');
  await button('Game').click();
  assert.ok(await item('Resign…').isDisabled());
  await item('Local Two-Player Game').click();
  await button('Game').click();
  assert.ok(await item('Resign…').isDisabled());
  await page.keyboard.press('Escape');
  await button('Highlight Squares').click();
  await square('e4').click();
  await button('Draw Move Arrows').click();
  await square('e2').click();
  await square('e4').click();
  await button('Draw Move Arrows').click();
  await button('Edit Position Note').click();
  await page.getByRole('dialog').getByRole('textbox').fill('Private note');
  await button('Save').click();
  assert.equal(await page.locator('.annotations line').count(),1);
  assert.equal(await page.locator('.marked').count(),1);
  await square('e2').click();
  await square('e4').click();
  assert.equal(await page.locator('.annotations line, .marked').count(),0);
  await button('First Position').click();
  assert.equal(await page.locator('.annotations line').count(),1);
  await button('Edit Position Note').click();
  assert.equal(await page.getByRole('dialog').getByRole('textbox').inputValue(),'Private note');
  await page.keyboard.press('Escape');
  await button('Clear Position Annotations').click();
  assert.ok(await button('Clear Position Annotations').isDisabled());
  await button('Resume Live Game').click();
  await button('Game').click();
  await item('Resign…').click();
  await button('Cancel').click();
  await button('Game').click();
  await item('Resign…').click();
  await button('Resign').click();
  await page.getByText('Black resigned. White wins.').waitFor();
  await square('e7').click();
  await square('e5').click();
  assert.equal(await page.locator('.review-move').count(),1);
  await checkResult('1-0');
  await page.evaluate(() => history.replaceState({}, '', '/?game=private#invite=secret'));
  for (const [name,key] of [['Share Position…','fen'],['Share Game…','pgn']]) {
    await button('File').click();
    await item(name).click();
    const url = new URL(await page.getByRole('dialog').getByRole('textbox').inputValue());
    assert.equal(url.pathname,'/share');
    assert.equal(url.search,'');
    assert.doesNotMatch(url.href,/private|secret|Private/);
    const content = new URLSearchParams(url.hash.slice(1)).get(key);
    assert.ok(content);
    if (key === 'pgn') assert.match(content,/1-0/);
    await page.keyboard.press('Escape');
  }
  await button('Game').click();
  await item('Local Two-Player Game').click();
  for (const move of ['f2f3','e7e5','g2g4','d8h4']) {
    await square(move.slice(0,2)).click();
    await square(move.slice(2)).click();
    if (move === 'f2f3') await checkResult('*');
  }
  await checkResult('0-1');
  assert.match(await page.evaluate(() => window.copiedPgn),/Qh4# 0-1$/);
  await button('Game').click();
  await item('Local Two-Player Game').click();
  for (const move of ['g1f3','g8f6','f3g1','f6g8','g1f3','g8f6','f3g1','f6g8']) {
    await square(move.slice(0,2)).click();
    await square(move.slice(2)).click();
  }
  await checkResult('1/2-1/2');
  await page.setViewportSize({width:840,height:580});
  assert.ok((await page.locator('.board').boundingBox()).y + (await page.locator('.board').boundingBox()).height <= 580);
} finally {
  await browser.close();
}
