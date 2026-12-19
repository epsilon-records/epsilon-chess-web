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
  // Listening precedes Vite's first SSR transform and dependency optimization.
  const warmup = await fetch(origin, { signal: AbortSignal.timeout(60000) });
  assert.equal(warmup.status, 200);
  assert.match(await warmup.text(), /class="game-status"/);
  browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  const pages = { w: await browser.newPage(), b: await browser.newPage() };

  const errors = [];
  for (const [color, page] of Object.entries(pages)) {
    await page.clock.setFixedTime(new Date('2026-01-01T00:00:00Z'));
    page.setDefaultTimeout(8000);
    page.setDefaultNavigationTimeout(30000);
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.origin === origin ? route.continue() : route.abort();
    });
    await page.addInitScript(color => {
      window.posts = [];
      window.invitations = [];
      const params = new URLSearchParams(location.search);
      const terms = JSON.parse(params.get('terms'));
      window.queueReads = 0;
      window.gameReads = [];
      window.matchedId = 'test';
      window.snapshot = JSON.parse(new URLSearchParams(location.search).get('snapshot'));
      const fetch = window.fetch;
      window.fetch = (input, init) => {
        const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
        if (!path.startsWith('/v1/')) return fetch(input, init);
        const reply = data => Promise.resolve(Response.json(data));
        if (path.startsWith('/v1/invitations/')) {
          window.invitations.push({path, method:init.method, auth:init.headers.Authorization, body:JSON.parse(init.body)});
          const preview = path.endsWith('/preview');
          const failure = params.get(preview ? 'previewError' : 'acceptError');
          if (failure) {
            const [status, error] = failure.split(':');
            return Promise.resolve(Response.json({error}, {status:Number(status)}));
          }
          if (preview) {
            if (params.get('pause') === 'preview') return new Promise(resolve => {
              window.finishInvitation = () => resolve(Response.json(terms));
            });
            return reply(terms);
          }
        }
        switch (path) {
          case '/v1/me': return reply({ id: color, username: 'player_with_a_very_long_username', displayName: color });
          case '/v1/me/ratings':
          case '/v1/me/ratings/history': return reply([]);
          case '/v1/ws-ticket': return reply({ ticket: 'test' });
          case '/v1/games/test/moves':
            window.posts.push(JSON.parse(init.body));
            return reply({});
          case '/v1/matchmaking/queue':
            if (params.has('legacy')) {
              if (init?.method === 'POST') {
                window.join = JSON.parse(init.body);
                return reply({...window.join,queued:true});
              }
              return reply({pool:'classical',queued:false,initialClockMs:null,incrementMs:null});
            }
            window.queueReads++;
            if (window.delayQueue) return new Promise(resolve => {
              window.delayQueue = false;
              window.releaseQueue = () => resolve(Response.json({gameId:'stale'}));
            });
            return reply({ gameId: window.matchedId, queued: false });
          case '/v1/games/race':
            return new Promise(resolve => {
              window.raceReplies.push(snapshot => resolve(Response.json(snapshot)));
            });
          case '/v1/invitations':
            window.created = JSON.parse(init.body);
            // fall through
          case '/v1/invitations/accept':
          case '/v1/games/invited': {
            const gameRead = path === '/v1/games/invited';
            if (gameRead) window.gameReads.push('invited');
            const data = gameRead ? window.snapshot : {gameId:'invited',token:'mock-private-link'};
            if (gameRead !== (new URLSearchParams(location.search).get('pause') === 'snapshot')) return reply(data);
            return new Promise(resolve => {
              window.finishInvitation = () => resolve(Response.json(data));
            });
          }
          case '/v1/games/test':
          case '/v1/games/fresh':
          case '/v1/games/stale': {
            const id = path.split('/').pop();
            window.gameReads.push(id);
            if (id === 'stale') return new Promise(resolve => {
              window.releaseStale = () => resolve(Response.json({...window.snapshot, status:'active', gameId:id}));
            });
            return reply(window.snapshot);
          }
          default: throw new Error(path);
        }
      };
      // Poll only when requested so delayed replies and socket events are deterministic.
      const interval = window.setInterval;
      window.setInterval = (fn, ms, ...args) => {
        if (ms !== 2000) return interval(fn, ms, ...args);
        window.poll = fn;
        return 0;
      };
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

  async function testQueueTransitions(page, active) {
    const button = name => page.getByRole('button',{name,exact:true});
    const poll = () => page.evaluate(() => window.poll());
    const gameReads = () => page.evaluate(() => window.gameReads.length);
    const before = await gameReads();
    await tap(page,'d2d4');
    await poll();
    await poll();
    assert.equal(await page.evaluate(() => window.queueReads),2);
    assert.equal(await gameReads(),before,'dismissed match was fetched again');
    assert.match(await page.locator('.review-move').innerText(),/^d4/);

    // Both polls have passed the queue guard before either game request returns.
    await page.evaluate(() => {
      window.matchedId = 'race';
      window.raceReplies = [];
      window.first = window.poll();
    });
    await page.waitForFunction(() => window.raceReplies.length === 1);
    await page.evaluate(() => { window.second = window.poll(); });
    await page.waitForFunction(() => window.raceReplies.length === 2);
    await page.evaluate(async snapshot => {
      window.raceReplies[1]({...snapshot,gameId:'race',version:2,status:'completed'});
      await window.second;
      window.raceReplies[0]({...snapshot,gameId:'race',version:1,status:'active'});
      await window.first;
    }, active);
    assert.equal(await page.locator('.game-status').innerText(),'Black to move.',
      'late active v1 replaced the local board after completed v2');
    assert.match(await page.locator('.review-move').innerText(),/^d4/);
    await poll();
    assert.equal(await page.evaluate(() => window.raceReplies.length),2);

    // A snapshot requested for an older session must not replace the new local game.
    await page.evaluate(() => { window.matchedId = 'stale'; window.pendingPoll = window.poll(); });
    await page.waitForFunction(() => !!window.releaseStale);
    await button('Game').click();
    await page.getByRole('menuitem',{name:'Local Two-Player Game'}).click();
    await page.evaluate(async () => { window.releaseStale(); await window.pendingPoll; });
    await page.getByText('White to move.',{exact:true}).waitFor();

    await button('Highlight Squares').click();
    await square(page,'e4').click();
    await button('Draw Move Arrows').click();
    await tap(page,'e2e4');
    await button('Edit Position Note').click();
    await page.getByRole('dialog').getByRole('textbox').fill('Local note');
    assert.equal(await page.locator('.marked, .annotations line').count(),2);
    await page.evaluate(() => { window.delayQueue = true; window.oldQueue = window.poll(); });
    await page.waitForFunction(() => !!window.releaseQueue);
    await page.evaluate(snapshot => {
      window.matchedId = 'fresh';
      window.snapshot = {...snapshot,gameId:'fresh'};
    }, active);
    await poll();
    await page.locator('.game-status').filter({hasText:'Live'}).waitFor();
    const reads = await gameReads();
    await page.evaluate(async () => { window.releaseQueue(); await window.oldQueue; });
    assert.equal(await gameReads(),reads,'late queue reply must not start another fetch');
    assert.equal(await page.locator('.marked, .annotations line, dialog[open]').count(),0);
    for (const name of ['Draw Move Arrows','Highlight Squares','Edit Position Note','Live Move Quality · Stockfish comparison']) {
      assert.ok(await button(name).isDisabled(),name);
    }
    await tap(page,'e7e5');
    await cancel(page).waitFor();
    await poll();
    await cancel(page).waitFor();
    assert.equal(await page.evaluate(() => window.posts.length),0);
  }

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
      const response = await page.goto(origin + '/?game=test&snapshot=' + encodeURIComponent(JSON.stringify(snapshot)), {
        waitUntil: 'domcontentloaded'
      });
      assert.equal(response.status(), 200);
      await page.locator('.game-status').filter({ hasText: 'Live' }).waitFor();
    }
    assert.equal(await player.locator('.analysis-toggle, .quality').count(), 0);
    assert.ok(await player.getByRole('button', {name:/Live Move Quality/}).isDisabled());
    assert.ok(await player.getByRole('button', {name:'Take Back Move'}).isDisabled());
    assert.equal(await player.locator('.book').count(), 0);
    if (action === 'completed') {
      for (const [width,height] of [[1240,820],[960,700]]) {
        await player.setViewportSize({width,height});
        await player.evaluate(() => window.scrollTo(0,0));
        await player.waitForFunction(() => {
          const board = document.querySelector('.board').getBoundingClientRect();
          return board.bottom <= innerHeight && board.top >= document.querySelector('.topbar').getBoundingClientRect().bottom;
        });
        assert.ok(await player.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.ok(await player.getByText('Sign out',{exact:true}).isVisible());
        if (process.env.EVIDENCE) await player.screenshot({path:process.env.EVIDENCE+'/'+width+'x'+height+'-signed.png'});
      }
      const game = player.getByRole('button',{name:'Game',exact:true});
      await game.click();
      for (const name of ['Local Two-Player Game','Online Game…','Time Control (next game)','Resign…']) {
        assert.ok(await player.getByRole('menuitem',{name}).isDisabled());
      }
      await player.keyboard.press('Escape');
      await player.getByRole('button',{name:'File',exact:true}).click();
      assert.ok(await player.getByRole('menuitem',{name:'Share Position…'}).isDisabled());
      await player.keyboard.press('Escape');
      assert.ok(await player.locator('#queue-pool').isDisabled());
      assert.ok(await player.getByRole('button',{name:'Invite a friend'}).isDisabled());
      assert.ok(await player.getByRole('button',{name:'Find opponent'}).isDisabled());
    }
    await tap(player, opponentMove);
    assert.equal(await cancel(player).count(), 0);
    await square(player, queued.slice(0, 2)).click();
    // A clock correction between taps must preserve the selected source.
    await notify(player, { ...snapshot, whiteClockMs: 543000, blackClockMs: 484000 });
    const clocks = player.locator('.clock');
    assert.deepEqual(await clocks.allTextContents(), ['8:04', '9:03']);
    await square(player, queued.slice(2, 4)).click();
    await cancel(player).waitFor();
    await notify(player, { ...snapshot, whiteClockMs: 541000, blackClockMs: 482000 });
    await cancel(player).waitFor();
    assert.deepEqual(await clocks.allTextContents(), ['8:02', '9:01']);
    snapshot.version--;
    await notify(player, snapshot);
    assert.deepEqual(await clocks.allTextContents(), ['8:02', '9:01']);
    snapshot.version++;
    // One second after the correction, only the opponent's clock should run.
    await player.clock.setFixedTime(new Date(await player.evaluate(() => Date.now()) + 1000));
    const ticking = turn === 'w' ? ['8:02', '9:00'] : ['8:01', '9:01'];
    await player.locator('.clock').filter({ hasText: turn === 'w' ? '9:00' : '8:01' }).waitFor();
    assert.deepEqual(await clocks.allTextContents(), ticking);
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
    const next = { ...snapshot, status: action === 'completed' ? 'completed' : 'active', version: 6, initialFen: move.before, currentFen: game.fen(), moves: [{ uci: opponentMove, san: move.san, fenAfter: move.after }] };
    await notify(player, next);
    await notify(player, next);
    await cancel(player).waitFor({ state: 'hidden' });
    assert.deepEqual(await commands(player), expected ? [[expected, 6]] : []);
    if (action === 'completed') {
      // A stale active update cannot reopen a terminal match, even at the same version.
      await notify(player, {...next,status:'active'});
      assert.match(await player.locator('.game-status').innerText(),/Game over/);
      await player.getByRole('button',{name:'Game',exact:true}).click();
      const item = name => player.getByRole('menuitem',{name});
      for (const name of ['Local Two-Player Game','Online Game…','Time Control (next game)']) {
        assert.ok(await item(name).isEnabled(), name + ' should be available after completion');
      }
      await item('Online Game…').click();
      for (const selector of ['#queue-pool', '#queue-mode']) assert.ok(await player.locator(selector).isEnabled());
      for (const name of ['Find opponent', 'Invite a friend']) assert.ok(await player.getByRole('button',{name}).isEnabled());
      await player.getByRole('button',{name:'First Position'}).click();
      await player.getByRole('button',{name:'Game',exact:true}).click();
      await item('Local Two-Player Game').click();
      await player.getByText('White to move.',{exact:true}).waitFor();
      assert.equal(await player.locator('.review-move').count(),0);
      await testQueueTransitions(player, snapshot);
    }
    assert.deepEqual(errors, []);
    console.log('passed', color, opponentMove, queued, action ?? expected ?? 'illegal');
  }

  const terms = {gameId:'invited', whitePlayerId:'b', blackPlayerId:'w', mode:'rated',
    ratingPool:'classical', initialFen:new Chess().fen(), initialClockMs:10800000, incrementMs:60000};
  const invited = {gameId:'invited',version:1,status:'active',currentFen:terms.initialFen,
    moves:[],whitePlayerId:'b',blackPlayerId:'w',whiteClockMs:terms.initialClockMs,blackClockMs:terms.initialClockMs,
    initialFen:terms.initialFen,mode:terms.mode,incrementMs:terms.incrementMs};

  async function invitationConsent() {
    const page = pages.w;
    const link = (options = {}) => origin + '/?' + new URLSearchParams({
      terms:JSON.stringify(terms), snapshot:JSON.stringify(invited), ...options
    }) + '#invite=mock%2Btoken';
    const accept = page.getByRole('button',{name:'Accept and play'});
    const cancel = page.getByRole('button',{name:'Cancel invitation'});
    const calls = () => page.evaluate(() => window.invitations);
    const preview = {path:'/v1/invitations/preview',method:'POST',auth:'Bearer test',body:{token:'mock+token'}};
    const confirm = {...preview,path:'/v1/invitations/accept',body:{...preview.body,terms}};
    await page.goto(link({pause:'preview'}));
    await page.waitForFunction(() => !!window.finishInvitation);
    assert.ok(await accept.isDisabled());
    assert.deepEqual(await calls(),[preview]);
    await cancel.press('Enter');
    await page.evaluate(() => window.finishInvitation());
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    assert.equal(await accept.count(),0);
    assert.deepEqual(await calls(),[preview]);
    const rapid = {...terms,ratingPool:'rapid',initialClockMs:1800000,incrementMs:0};
    await page.goto(link({terms:JSON.stringify(rapid)}));
    await page.getByText(/Accepting starts/).waitFor();
    assert.match(await page.locator('.invitation').innerText(),/rapid/);
    await cancel.click();
    assert.deepEqual(await calls(),[preview]);
    await page.goto(link({guest:'1'}));
    await page.waitForFunction(() => !!window.mockSignIn);
    assert.deepEqual(await calls(),[]);
    await page.evaluate(() => window.mockSignIn());
    await page.getByText(/Accepting starts/).waitFor();
    await page.evaluate(() => window.mockSignIn());
    assert.deepEqual(await calls(),[preview]);
    assert.equal(new URL(page.url()).hash,'');
    await cancel.press('Enter');
    assert.equal(await accept.count(),0);
    assert.deepEqual(await calls(),[preview]);
    await page.goto(link());
    await page.getByText(/Accepting starts/).waitFor();
    assert.deepEqual(await calls(),[preview]);
    await page.reload();
    await page.getByText(/Signed in to the Epsilon Chess federation/).waitFor({state:'attached'});
    assert.deepEqual(await calls(),[]);

    for (const options of [{terms:JSON.stringify({...terms,blackPlayerId:'other'})},
      {terms:JSON.stringify({...terms,initialFen:terms.initialFen.replace(' w ',' b ')})},
      {terms:JSON.stringify({...terms,initialClockMs:10800001})},
      {terms:JSON.stringify({...terms,incrementMs:60001})},
      {terms:'{}'}, {previewError:'404:missing'}, {previewError:'410:invitation_expired'},
      {previewError:'409:invitation_already_accepted'}, {acceptError:'403:consent_required'},
      {acceptError:'409:invitation_already_accepted'}, {acceptError:'410:invitation_expired'}]) {
      await page.goto(link(options));
      if (options.acceptError) await accept.click();
      const message = await page.locator('.queue-message').innerText();
      const code = options.acceptError ?? options.previewError ?? '';
      if (code.startsWith('403')) assert.match(message,/changed/);
      if (code.startsWith('410')) assert.match(message,/expired/);
      if (code.startsWith('409')) assert.match(message,/already been accepted/);
      assert.equal(await accept.count(),0);
      assert.deepEqual(await calls(),options.acceptError ? [preview,confirm] : [preview]);
      assert.deepEqual(await page.evaluate(() => window.gameReads),[]);
      assert.equal(await page.evaluate(() => !!window.socket),false);
    }
    await page.goto(link({pause:'snapshot',snapshot:JSON.stringify({...invited,blackPlayerId:'other'})}));
    await accept.click();
    await page.waitForFunction(() => !!window.finishInvitation);
    await page.evaluate(() => window.finishInvitation());
    await page.getByText(/game could not be loaded/).waitFor();
    assert.equal(await page.evaluate(() => !!window.socket),false);
    await page.goto(link({pause:'invitation'}));
    await page.getByText(/Accepting starts/).waitFor();
    const text = await page.locator('.invitation').innerText();
    for (const value of ['Rated','classical','White (host) · b','Black (you) · w','10800 seconds',
      '60 seconds',terms.initialFen,terms.gameId]) assert.ok(text.includes(value),value);
    assert.deepEqual(await calls(),[preview]);
    await cancel.focus();
    await page.keyboard.press('Tab');
    assert.ok(await accept.evaluate(button => button === document.activeElement));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !!window.finishInvitation);
    assert.ok(await accept.isDisabled() && await cancel.isDisabled());
    await page.keyboard.press('Enter');
    assert.deepEqual(await calls(),[preview,confirm]);
    await page.evaluate(() => window.finishInvitation());
    await page.waitForFunction(() => !!window.socket);
    assert.deepEqual(await page.evaluate(() => window.gameReads),['invited']);
    assert.deepEqual(errors,[]);
    console.log('passed invitation consent');
  }

  async function signOutDuringInvitation(action, pause) {
    const page = pages.w;
    const snapshot = {gameId:'invited',version:1,status:action === 'create' ? 'waiting' : 'active',
      currentFen:new Chess().fen(),moves:[],whitePlayerId:'w',blackPlayerId:'b',
      whiteClockMs:600000,blackClockMs:600000};
    const params = new URLSearchParams({pause,terms:JSON.stringify(terms),
      snapshot:JSON.stringify(action === 'create' ? snapshot : invited)});
    await page.goto(origin + '/?' + params + (action === 'accept' ? '#invite=mock' : ''));
    const button = name => page.getByRole('button',{name,exact:true});
    await button('Sign out').waitFor();
    if (action === 'create') {
      await button('Game').click();
      await page.getByRole('menuitem',{name:'Online Game…'}).click();
      await page.selectOption('#queue-pool','classical');
      await button('Invite a friend').click();
      await page.waitForFunction(() => !!window.created);
      assert.deepEqual(await page.evaluate(() => window.created),
        {mode:'casual',initialClockMs:5400000,incrementMs:30000,expiresInHours:24});
    } else if (pause !== 'preview') await button('Accept and play').click();
    await page.waitForFunction(() => !!window.finishInvitation);
    await button('Sign out').click();
    await button('Sign out').waitFor({state:'hidden'});
    await page.evaluate(async () => {
      window.finishInvitation();
      // Flush fetch, JSON parsing and the Svelte update before checking for side effects.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    assert.equal(await page.locator('.game-status').innerText(),'White to move.',action + ' ' + pause);
    assert.equal(await page.locator('#invite-link').count(),0);
    assert.equal(await page.evaluate(() => !!window.socket),false);
    assert.deepEqual(await page.evaluate(() => window.gameReads),pause === 'snapshot' ? ['invited'] : []);
    assert.deepEqual(errors,[]);
    console.log('passed sign-out during',action,pause);
  }

  async function classicalSearch() {
    const page = pages.w;
    await page.goto(origin + '/?legacy');
    await page.getByRole('button',{name:'Sign out'}).waitFor();
    await page.evaluate(() => window.poll());
    await page.getByText(/Classical is now 90/).waitFor();
    assert.equal(await page.evaluate(() => window.join),undefined);
    await page.selectOption('#queue-pool',{label:'Classical · 90+30'});
    await page.getByRole('button',{name:'Find opponent'}).click();
    await page.getByText(/Searching for an opponent/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.join),
      {pool:'classical',mode:'casual',initialClockMs:5400000,incrementMs:30000});
    console.log('passed explicit classical search');
  }

  await classicalSearch();
  await invitationConsent();
  await signOutDuringInvitation('accept','preview');
  await scenario(undefined, 'e2e4', 'e7e5', 'e7e5');
  await scenario('4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1', 'd7d5', 'e5d6', 'e5d6');
  await scenario('4k3/P6p/8/8/8/8/8/4K3 b - - 0 1', 'h7h6', 'a7a8', 'a7a8q');
  await scenario('4k2r/8/8/8/8/8/P7/4K3 w k - 0 1', 'a2a3', 'e8g8', 'e8g8');
  await scenario('4k2r/8/8/8/8/8/8/R3K3 w k - 0 1', 'a1a8', 'e8g8', null);
  for (const action of ['cancel', 'disconnect', 'signout', 'completed']) {
    await scenario(undefined, 'e2e4', 'e7e5', null, action);
  }
  for (const action of ['create','accept']) {
    for (const pause of ['invitation','snapshot']) await signOutDuringInvitation(action,pause);
  }
} finally {
  await browser?.close();
  await server.close();
}
