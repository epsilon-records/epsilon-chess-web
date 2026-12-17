// Run with Node after installing playwright-core and Chrome. No accounts required.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const auth = fileURLToPath(new URL('./premove-auth.mjs', import.meta.url));
const origin = 'http://127.0.0.1:5187';
const server = await createServer({
  server: { host: '127.0.0.1', port: 5187, strictPort: true, hmr: false },
  resolve: { alias: { '@clerk/clerk-js': auth, '@clerk/ui': auth } },
  define: {
    'import.meta.env.PUBLIC_API_BASE_URL': JSON.stringify(origin),
    'import.meta.env.PUBLIC_CLERK_PUBLISHABLE_KEY': JSON.stringify('test')
  }
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome' });
  const pages = { w: await browser.newPage(), b: await browser.newPage() };

  const errors = [];
  for (const [color, page] of Object.entries(pages)) {
    page.setDefaultTimeout(8000);
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.origin === origin ? route.continue() : route.abort();
    });
    await page.addInitScript(color => {
      window.posts = [];
      window.snapshot = JSON.parse(new URLSearchParams(location.search).get('snapshot'));
      const fetch = window.fetch;
      window.fetch = (input, init) => {
        const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
        if (!path.startsWith('/v1/')) return fetch(input, init);
        const reply = data => Promise.resolve(Response.json(data));
        switch (path) {
          case '/v1/me': return reply({ id: color, username: color, displayName: color });
          case '/v1/me/ratings':
          case '/v1/me/ratings/history': return reply([]);
          case '/v1/ws-ticket': return reply({ ticket: 'test' });
          case '/v1/games/test/moves':
            window.posts.push(JSON.parse(init.body));
            return reply({});
          case '/v1/games/test': return reply(window.snapshot);
          default: throw new Error(path);
        }
      };
      // Only socket events advance the test game.
      const interval = window.setInterval;
      window.setInterval = (fn, ms, ...args) => ms === 2000 ? 0 : interval(fn, ms, ...args);
      const Socket = window.WebSocket;
      window.WebSocket = class {
        static CONNECTING = 0;
        static OPEN = 1;
        readyState = 1;
        constructor(url, protocols) {
          if (new URL(url, location.href).pathname !== '/v1/ws') return new Socket(url, protocols);
          window.socket = this;
          queueMicrotask(() => this.onopen());
        }
        send() {}
        close() { this.onclose(); }
      };
    }, color);
  }

  const square = (page, name) => page.locator('.square[aria-label^="' + name + ' "]');
  async function tap(page, uci) {
    await square(page, uci.slice(0, 2)).click();
    await square(page, uci.slice(2, 4)).click();
  }
  async function notify(page, snapshot) {
    await page.evaluate(snapshot => {
      window.snapshot = snapshot;
      return window.socket.onmessage({ data: '{"type":"event"}' });
    }, snapshot);
  }
  const cancel = page => page.getByText('Cancel premove', { exact: true });

  async function scenario(fen, opponentMove, queued, expected, action) {
    const game = new Chess(fen);
    const turn = game.turn();
    const color = turn === 'w' ? 'b' : 'w';
    const opponent = pages[turn];
    const player = pages[color];
    const snapshot = {
      gameId: 'test', status: 'active', version: 5, moves: [], currentFen: game.fen(),
      whitePlayerId: 'w', blackPlayerId: 'b', whiteClockMs: 600000, blackClockMs: 600000
    };

    for (const page of Object.values(pages)) {
      await page.goto(origin + '/?game=test&snapshot=' + encodeURIComponent(JSON.stringify(snapshot)));
      await page.locator('.game-status').filter({ hasText: 'Live' }).waitFor();
    }
    await tap(player, opponentMove);
    assert.equal(await cancel(player).count(), 0);
    await square(player, queued.slice(0, 2)).click();
    await notify(player, snapshot); // Duplicate snapshot between taps must preserve selection.
    await square(player, queued.slice(2, 4)).click();
    await cancel(player).waitFor();
    snapshot.version--;
    await notify(player, snapshot);
    snapshot.version++;
    await cancel(player).waitFor();
    if (action === 'cancel') await cancel(player).click();
    if (action === 'disconnect') await player.evaluate(() => window.socket.close());
    if (action === 'signout') await player.getByText('Sign out', { exact: true }).click();
    if (action && action !== 'completed') await cancel(player).waitFor({ state: 'hidden' });
    const commands = page => page.evaluate(() => window.posts.map(p => [p.uci, p.expectedVersion]));
    assert.deepEqual(await commands(player), []);

    const move = game.move(opponentMove);
    await tap(opponent, opponentMove);
    assert.deepEqual(await commands(opponent), [[opponentMove, 5]]);
    const next = { ...snapshot, status: action === 'completed' ? 'completed' : 'active', version: 6, currentFen: game.fen(), moves: [{ uci: opponentMove, san: move.san }] };
    await notify(player, next);
    await notify(player, next);
    await cancel(player).waitFor({ state: 'hidden' });
    assert.deepEqual(await commands(player), expected ? [[expected, 6]] : []);
    assert.deepEqual(errors, []);
    console.log('passed', color, opponentMove, queued, action ?? expected ?? 'illegal');
  }

  await scenario(undefined, 'e2e4', 'e7e5', 'e7e5');
  await scenario('4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1', 'd7d5', 'e5d6', 'e5d6');
  await scenario('4k3/P6p/8/8/8/8/8/4K3 b - - 0 1', 'h7h6', 'a7a8', 'a7a8q');
  await scenario('4k2r/8/8/8/8/8/P7/4K3 w k - 0 1', 'a2a3', 'e8g8', 'e8g8');
  await scenario('4k2r/8/8/8/8/8/8/R3K3 w k - 0 1', 'a1a8', 'e8g8', null);
  for (const action of ['cancel', 'disconnect', 'signout', 'completed']) {
    await scenario(undefined, 'e2e4', 'e7e5', null, action);
  }
} finally {
  await browser?.close();
  await server.close();
}
