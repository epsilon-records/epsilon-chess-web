<script lang="ts">
  import { Chess, type Square } from 'chess.js';
  import { RotateCcw, Undo2, WifiOff } from '@lucide/svelte';

  const game = new Chess();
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
    <div class="connection"><WifiOff size={15} /> <span>Offline preview</span></div>
  </header>

  <main>
    <section class="intro">
      <div>
        <p class="eyebrow">THE GAME, WITHOUT THE NOISE</p>
        <h1>Play with purpose.</h1>
        <p class="subheading">A first look at Epsilon Chess on the web.</p>
      </div>
      <div class="version">WEB PREVIEW <span>·</span> 0.1.0</div>
    </section>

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
          <div class="engine-label"><span class="engine-dot"></span> RULES AUTHORITY</div>
          <p>Online games will be validated by Epsilon Engine on the server. This board currently runs as a local preview.</p>
        </div>
      </aside>
    </div>

    <footer><span>© 2026 EPSILON CHESS</span><span>BUILT FOR THE LOVE OF THE GAME</span></footer>
  </main>
</div>
