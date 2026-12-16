<script lang="ts">
  import { onMount } from 'svelte';
  import { Chess, type Square } from 'chess.js';

  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const glyphs: Record<string, string> = {
    wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙',
    bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟'
  };

  let game = new Chess();
  let fen = game.fen();
  let cells: Array<{ square: Square; piece: string; color: string; dark: boolean }> = [];
  let pgn = '';
  let moves: string[] = [];
  let positions: string[] = [game.fen()];
  let moveIndex = 0;
  let title = 'Shared game';
  let error = '';
  let sourceType: 'pgn' | 'fen' = 'pgn';

  function buildBoard() {
    const rows = fen.split(' ')[0].split('/');
    const next: typeof cells = [];
    rows.forEach((row, rowIndex) => {
      let fileIndex = 0;
      for (const char of row) {
        if (/^[1-8]$/.test(char)) {
          fileIndex += Number(char);
          continue;
        }
        const file = files[fileIndex];
        const square = `${file}${8 - rowIndex}` as Square;
        const color = char === char.toUpperCase() ? 'w' : 'b';
        const type = char.toLowerCase();
        next.push({ square, piece: glyphs[color + type], color, dark: (rowIndex + fileIndex) % 2 === 1 });
        fileIndex += 1;
      }
    });
    const occupied = new Map(next.map(cell => [cell.square, cell]));
    cells = [];
    for (let rank = 8; rank >= 1; rank--) {
      for (const file of files) {
        const square = `${file}${rank}` as Square;
        cells.push(occupied.get(square) ?? {
          square, piece: '', color: '', dark: (files.indexOf(file) + (8 - rank)) % 2 === 1
        });
      }
    }
  }

  function showPosition(index: number) {
    moveIndex = Math.max(0, Math.min(index, moves.length));
    const replay = new Chess();
    if (sourceType === 'pgn' && pgn) {
      const parsed = new Chess();
      parsed.loadPgn(pgn);
      const startFen = parsed.getHeaders().FEN;
      const start = new Chess(startFen || undefined);
      replay.load(start.fen());
      for (let i = 0; i < moveIndex; i++) replay.move(moves[i]);
    } else if (positions[0]) {
      replay.load(positions[moveIndex]);
    }
    game = replay;
    fen = game.fen();
    buildBoard();
  }

  onMount(() => {
    try {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const encodedPgn = params.get('pgn');
      const encodedFen = params.get('fen');
      if (encodedPgn) {
        pgn = encodedPgn;
        const parsed = new Chess();
        parsed.loadPgn(pgn);
        moves = parsed.history();
        const headers = parsed.getHeaders();
        title = headers.Event || headers.White && headers.Black
          ? `${headers.White || 'White'} vs ${headers.Black || 'Black'}`
          : 'Shared game';
        const startFen = headers.FEN || new Chess().fen();
        const replay = new Chess(startFen);
        positions = [replay.fen()];
        for (const san of moves) {
          replay.move(san);
          positions.push(replay.fen());
        }
        sourceType = 'pgn';
        showPosition(moves.length);
      } else if (encodedFen) {
        const parsed = new Chess(encodedFen);
        sourceType = 'fen';
        positions = [parsed.fen()];
        moves = [];
        title = 'Shared position';
        showPosition(0);
      } else {
        throw new Error('This link does not contain a shared game or position.');
      }
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'This shared chess content is invalid.';
    }
  });
</script>

<svelte:head>
  <title>{title} — Epsilon Chess</title>
  <meta name="description" content="Read-only chess game replay powered by Epsilon Chess." />
</svelte:head>

<main class="shell">
  <header>
    <a class="brand" href="https://epsilonchess.org"><span>ε</span> EPSILON CHESS</a>
    <span class="readonly">READ-ONLY REPLAY</span>
  </header>
  {#if error}
    <section class="error"><h1>Unable to open shared game</h1><p>{error}</p><a href="/">Open Epsilon Chess</a></section>
  {:else}
    <section class="layout">
      <div class="main">
        <div class="heading"><div><p>SHARED GAME</p><h1>{title}</h1></div><span>View only</span></div>
        <div class="board">
          {#each cells as cell (cell.square)}
            <div class:dark={cell.dark} class:light={!cell.dark} class="square" aria-label={`${cell.square} ${cell.piece || 'empty'}`}>
              {#if cell.piece}<span class:light-piece={cell.color === 'w'} class:dark-piece={cell.color === 'b'}>{cell.piece}</span>{/if}
              {#if cell.square[0] === 'a'}<small>{cell.square[1]}</small>{/if}
              {#if cell.square[1] === '1'}<i>{cell.square[0]}</i>{/if}
            </div>
          {/each}
        </div>
        <div class="controls">
          <button onclick={() => showPosition(0)} disabled={moveIndex === 0} aria-label="First move">|◀</button>
          <button onclick={() => showPosition(moveIndex - 1)} disabled={moveIndex === 0} aria-label="Previous move">←</button>
          <span>{sourceType === 'fen' ? 'Position' : `Move ${Math.ceil(moveIndex / 2)} · ${moveIndex} / ${moves.length} plies`}</span>
          <button onclick={() => showPosition(moveIndex + 1)} disabled={moveIndex >= moves.length} aria-label="Next move">→</button>
          <button onclick={() => showPosition(moves.length)} disabled={moveIndex >= moves.length} aria-label="Last move">▶|</button>
        </div>
      </div>
      <aside>
        <h2>Move history</h2>
        {#if moves.length === 0}
          <p class="muted">This link shares a single position.</p>
        {:else}
          <ol>
            {#each Array.from({ length: Math.ceil(moves.length / 2) }) as _, i}
              <li class:active={moveIndex === i * 2 + 1 || moveIndex === i * 2 + 2}>
                <span>{i + 1}.</span>
                <button onclick={() => showPosition(i * 2 + 1)}>{moves[i * 2] || ''}</button>
                <button onclick={() => showPosition(i * 2 + 2)}>{moves[i * 2 + 1] || ''}</button>
              </li>
            {/each}
          </ol>
        {/if}
        <label for="fen">Current FEN</label>
        <textarea id="fen" readonly value={fen}></textarea>
        <button class="copy" onclick={() => navigator.clipboard.writeText(fen)}>Copy FEN</button>
        <p class="muted">This replay is read-only. The link contains only the shared chess position or moves; no account or profile information is included.</p>
      </aside>
    </section>
  {/if}
</main>

<style>
  :global(*) { box-sizing: border-box; }
  :global(body) { margin: 0; background: #101210; color: #f0f1ed; font-family: Inter, ui-sans-serif, system-ui, sans-serif; }
  .shell { max-width: 1180px; margin: 0 auto; padding: 22px 28px 48px; }
  header { display:flex; justify-content:space-between; align-items:center; padding-bottom:20px; border-bottom:1px solid #303530; }
  .brand { color:inherit; text-decoration:none; font-size:13px; font-weight:800; letter-spacing:1.6px; }
  .brand span { color:#b5c89c; font-size:24px; vertical-align:middle; margin-right:8px; }
  .readonly,.heading p { color:#9da79b; font-size:10px; letter-spacing:1.5px; font-weight:700; }
  .layout { display:grid; grid-template-columns:minmax(0, 1fr) 300px; gap:30px; padding-top:28px; }
  .heading { display:flex; align-items:center; justify-content:space-between; margin-bottom:18px; }
  .heading p { margin:0 0 7px; }
  h1 { margin:0; font-size:24px; font-weight:650; }
  .heading>span { font-size:12px; color:#aeb6aa; }
  .board { width:min(100%, 700px); aspect-ratio:1; display:grid; grid-template-columns:repeat(8,1fr); overflow:hidden; border:1px solid #4a5447; border-radius:4px; }
  .square { position:relative; display:grid; place-items:center; min-width:0; }
  .square.light { background:#dce4d0; color:#56614f; }
  .square.dark { background:#718667; color:#e7eddf; }
  .square span { font-family: Georgia,serif; font-size:clamp(22px,6.6vw,66px); line-height:1; text-shadow:0 1px 1px #0005; }
  .light-piece { color:#fff; -webkit-text-stroke:1px #4c554a; }
  .dark-piece { color:#20251f; }
  .square small,.square i { position:absolute; font-size:10px; font-style:normal; opacity:.8; }
  .square small { top:3px; left:4px; }
  .square i { bottom:3px; right:5px; }
  .controls { display:flex; align-items:center; justify-content:center; gap:12px; max-width:700px; padding:16px 0; }
  button { border:1px solid #414a40; border-radius:6px; background:#1b211b; color:#eef0e9; padding:9px 12px; cursor:pointer; }
  button:disabled { opacity:.35; cursor:default; }
  .controls span { min-width:145px; text-align:center; font-size:12px; color:#b8c0b3; }
  aside { background:#171c17; border:1px solid #303930; border-radius:8px; padding:18px; align-self:start; }
  aside h2 { font-size:16px; margin:0 0 16px; }
  ol { list-style:none; margin:0 0 22px; padding:0; max-height:360px; overflow:auto; }
  li { display:grid; grid-template-columns:30px 1fr 1fr; gap:4px; padding:4px 2px; align-items:center; border-radius:4px; }
  li.active { background:#303a2d; }
  li span { color:#8e998a; font-size:12px; }
  li button { text-align:left; border:0; background:transparent; padding:5px; }
  label { display:block; font-size:11px; color:#aab3a5; margin:12px 0 6px; }
  textarea { width:100%; min-height:84px; resize:vertical; border:1px solid #394239; border-radius:5px; background:#0f130f; color:#dce4d6; padding:9px; font:11px ui-monospace,monospace; }
  .copy { width:100%; margin-top:7px; }
  .muted { color:#929c90; font-size:12px; line-height:1.6; }
  .error { margin:80px auto; max-width:520px; text-align:center; }
  .error p { color:#aab3a5; line-height:1.6; }
  .error a { color:#c0d3a7; }
  @media(max-width:850px) { .layout { grid-template-columns:1fr; } aside { max-width:700px; } .shell { padding:16px; } }
</style>
