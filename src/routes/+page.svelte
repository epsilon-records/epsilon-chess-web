<script lang="ts">
  import { onMount } from 'svelte';
  import { Chess, type Square } from 'chess.js';
  import { RotateCcw, Undo2, WifiOff, UserRound, ShieldCheck } from '@lucide/svelte';
  import { PUBLIC_API_BASE_URL, PUBLIC_CLERK_PUBLISHABLE_KEY } from '$env/static/public';
  import { EpsilonChessApi, type PlayerProfile } from '$lib/api/client';

  let game = new Chess();
  let clerk: any = null;
  let api: EpsilonChessApi | null = null;
  let signedIn = false;
  let authLoading = true;
  let accountName = '';
  let profile: PlayerProfile | null = null;
  let accountError = '';
  let apiConnected = false;
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const glyphs: Record<string, string> = {
    wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙',
    bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟'
  };

  type BoardCell = {
    square: string;
    piece: string;
    color: 'w' | 'b' | undefined;
    dark: boolean;
    active: boolean;
    recent: boolean;
  };

  let fen = game.fen();
  let selected: string | null = null;
  let history: string[] = [];
  let lastMove: { from: string; to: string } | null = null;
  let board: BoardCell[] = [];

  onMount(() => {
    let disposed = false;
    let unsubscribe: (() => void) | undefined;

    async function initializeAuth() {
      if (!PUBLIC_CLERK_PUBLISHABLE_KEY) {
        accountError = 'Clerk is not configured. Add PUBLIC_CLERK_PUBLISHABLE_KEY to the deployment environment.';
        authLoading = false;
        return;
      }

      try {
        const { Clerk } = await import('@clerk/clerk-js');
        const instance = new Clerk(PUBLIC_CLERK_PUBLISHABLE_KEY);
        await instance.load();
        if (disposed) return;
        clerk = instance;

        api = new EpsilonChessApi(PUBLIC_API_BASE_URL, async () => {
          const token = await instance.session?.getToken({ template: 'epsilon-chess-online' });
          if (!token) throw new Error('Your Epsilon Chess session has expired. Please sign in again.');
          return token;
        });

        unsubscribe = instance.addListener(({ user }) => {
          signedIn = Boolean(user);
          accountName = user?.fullName || user?.username || 'Epsilon player';
          if (user) {
            void loadFederationProfile();
          } else {
            profile = null;
            apiConnected = false;
          }
          authLoading = false;
        });
      } catch (error) {
        accountError = error instanceof Error ? error.message : 'Unable to initialize Clerk.';
        authLoading = false;
      }
    }

    async function loadFederationProfile() {
      if (!api) return;
      try {
        profile = await api.getCurrentPlayer();
        apiConnected = true;
        accountError = '';
      } catch (error) {
        apiConnected = false;
        accountError = error instanceof Error ? error.message : 'Unable to connect to Epsilon Chess Online.';
      }
    }

    void initializeAuth();
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  });

  function openSignIn() {
    clerk?.openSignIn();
  }

  function openAccount() {
    clerk?.openUserProfile();
  }

  async function signOut() {
    await clerk?.signOut();
  }

  $: board = fen ? game.board().flatMap((rank, row) =>
    rank.map((piece, col) => {
      const square = `${files[col]}${8 - row}`;
      return {
        square,
        piece: piece ? glyphs[`${piece.color}${piece.type}`] : '',
        color: piece?.color,
        dark: (row + col) % 2 === 1,
        active: selected === square,
        recent: lastMove?.from === square || lastMove?.to === square
      };
    })
  ) : [];

  $: status = fen ? (
    game.isCheckmate()
      ? 'Checkmate'
      : game.isDraw()
        ? 'Draw'
        : game.isCheck()
          ? 'Check'
          : game.turn() === 'w' ? 'White to move' : 'Black to move'
  ) : 'White to move';

  function chooseSquare(square: string) {
    const target = game.get(square as Square);

    if (selected) {
      try {
        const move = game.move({ from: selected, to: square, promotion: 'q' });
        history = [...history, move.san];
        lastMove = { from: move.from, to: move.to };
        selected = null;
        fen = game.fen();
        return;
      } catch {
        if (target?.color === game.turn()) {
          selected = square;
          return;
        }
        selected = null;
        return;
      }
    }

    if (target?.color === game.turn()) selected = square;
  }

  function resetGame() {
    game.reset();
    selected = null;
    history = [];
    lastMove = null;
    fen = game.fen();
  }

  function undoMove() {
    const move = game.undo();
    if (!move) return;
    history = history.slice(0, -1);
    lastMove = null;
    selected = null;
    fen = game.fen();
  }

  function copyFen() {
    void navigator.clipboard?.writeText(fen);
  }
</script>

<svelte:head>
  <title>Epsilon Chess — Play</title>
</svelte:head>

<div class="app-shell">
  <header class="topbar">
    <a class="brand" href="/" aria-label="Epsilon Chess home">
      <span class="brand-mark">ε</span>
      <span>EPSILON <strong>CHESS</strong></span>
    </a>
    <nav aria-label="Main navigation">
      <a class="active" href="/">Play</a>
      <a href="https://epsilonchess.org">About</a>
    </nav>
    <div class="account-area">
      {#if authLoading}
        <span class="account-loading">Loading account…</span>
      {:else if signedIn}
        <span class="account-name"><UserRound size={14} /> {profile?.username ?? accountName}</span>
        <button class="account-button" onclick={openAccount}>Account</button>
        <button class="account-button quiet" onclick={signOut}>Sign out</button>
      {:else}
        <button class="account-button" onclick={openSignIn}>Join / Sign in</button>
      {/if}
    </div>
  </header>

  <main>
    <section class="intro">
      <div>
        <p class="eyebrow">THE GAME, WITHOUT THE NOISE</p>
        <h1>Play with purpose.</h1>
        <p class="subheading">A first look at Epsilon Chess on the web.</p>
      </div>
      <div class="version">EPSILON FEDERATION <span>·</span> WEB 0.1.0</div>
    </section>

    {#if accountError}
      <p class="account-message" role="status">{accountError}</p>
    {:else if signedIn && apiConnected}
      <p class="account-message connected" role="status"><ShieldCheck size={14} /> Signed in to the Epsilon Chess federation as {profile?.username ?? accountName}.</p>
    {:else if signedIn}
      <p class="account-message" role="status">Signed in with Clerk. Connecting to Epsilon Chess Online…</p>
    {/if}

    <div class="play-layout">
      <section class="board-column" aria-label="Chess board">
        <div class="player-strip opponent">
          <div class="avatar black">♟</div>
          <div class="player-info"><strong>Black</strong><span>Opponent</span></div>
          <span class="clock">10:00</span>
        </div>

        <div class="board-frame">
          <div class="board">
            {#each board as cell (cell.square)}
              <button
                class:light={!cell.dark}
                class:dark={cell.dark}
                class:selected={cell.active}
                class:recent={cell.recent}
                class="square"
                aria-label={`${cell.square} ${cell.piece || 'empty'}`}
                onclick={() => chooseSquare(cell.square)}
              >
                {#if cell.piece}
                  <span class:light-piece={cell.color === 'w'} class:dark-piece={cell.color === 'b'} class="piece">{cell.piece}</span>
                {/if}
                {#if cell.square[0] === 'a'}
                  <span class="rank-label">{cell.square[1]}</span>
                {/if}
                {#if cell.square[1] === '1'}
                  <span class="file-label">{cell.square[0]}</span>
                {/if}
              </button>
            {/each}
          </div>
        </div>

        <div class="player-strip">
          <div class="avatar white">♙</div>
          <div class="player-info"><strong>White</strong><span>You · Local board</span></div>
          <span class="clock">10:00</span>
        </div>
        <div class="board-actions">
          <button class="secondary" onclick={undoMove} disabled={history.length === 0}><Undo2 size={16} /> Take back</button>
          <button class="secondary" onclick={resetGame}><RotateCcw size={16} /> New game</button>
          <button class="text-action" onclick={copyFen}>Copy FEN</button>
        </div>
      </section>

      <aside class="side-panel">
        <div class="panel-heading">
          <div><p class="eyebrow">CURRENT GAME</p><h2>Casual</h2></div>
          <span class="status-dot"></span>
        </div>
        <div class="game-status">{status}</div>
        <div class="move-section">
          <div class="section-title"><span>MOVE HISTORY</span><span>{history.length} plies</span></div>
          {#if history.length === 0}
            <p class="empty-state">Your moves will appear here.</p>
          {:else}
            <ol class="move-list">
              {#each Array.from({ length: Math.ceil(history.length / 2) }) as _, i}
                <li><span>{i + 1}.</span><strong>{history[i * 2] ?? '—'}</strong><strong>{history[i * 2 + 1] ?? ''}</strong></li>
              {/each}
            </ol>
          {/if}
        </div>
        <div class="panel-footer">
          <div class="engine-label"><span class="engine-dot"></span> EPSILON FEDERATION</div>
          <p>Clerk secures your account. Epsilon Chess owns your player profile, games, ratings, matchmaking, and tournaments. Online games are validated by Epsilon Engine on the server.</p>
        </div>
      </aside>
    </div>

    <footer><span>© 2026 EPSILON CHESS</span><span>BUILT FOR THE LOVE OF THE GAME</span></footer>
  </main>
</div>
