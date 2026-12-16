<script lang="ts">
  import { onMount } from 'svelte';
  const PUBLIC_API_BASE_URL = import.meta.env.PUBLIC_API_BASE_URL ?? '';
  const PUBLIC_CLERK_PUBLISHABLE_KEY = import.meta.env.PUBLIC_CLERK_PUBLISHABLE_KEY ?? '';
  const CLERK_FRONTEND_API = (() => {
    try {
      const encodedHost = PUBLIC_CLERK_PUBLISHABLE_KEY.split('_')[2];
      return encodedHost ? atob(encodedHost).replace(/\$$/, '') : '';
    } catch {
      return '';
    }
  })();
  import {
    EpsilonChessApi,
    type PlayerProfile,
    type Tournament,
    type TournamentEntry,
    type TournamentPairing
  } from '../../lib/api/client';
  import { ui } from '@clerk/ui';

  let clerk: any = null;
  let api: EpsilonChessApi | null = null;
  let profile: PlayerProfile | null = null;
  let signedIn = false;
  let loading = true;
  let busy = false;
  let message = '';
  let tournaments: Tournament[] = [];
  let selectedSlug: string | null = null;
  let entries: TournamentEntry[] = [];
  let pairings: TournamentPairing[] = [];

  let name = 'Epsilon Weekly Blitz';
  let slug = 'epsilon-weekly-blitz';
  let description = 'A friendly rated tournament on the Epsilon Chess network.';
  let format: 'swiss' | 'round_robin' = 'swiss';
  let pool: 'bullet' | 'blitz' | 'rapid' | 'classical' = 'blitz';
  let mode: 'casual' | 'rated' = 'rated';
  let maxPlayers = 32;
  let roundsTotal = 5;

  onMount(() => {
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    async function initialize() {
      try {
        if (PUBLIC_CLERK_PUBLISHABLE_KEY) {
          const { Clerk } = await import('@clerk/clerk-js');
          const instance = new Clerk(PUBLIC_CLERK_PUBLISHABLE_KEY);
          await instance.load({ ui });
          if (disposed) return;
          clerk = instance;
          signedIn = Boolean(instance.user);
          unsubscribe = instance.addListener(({ user }) => {
            signedIn = Boolean(user);
            if (user) void loadProfile();
            else profile = null;
          });
        }
        api = new EpsilonChessApi(PUBLIC_API_BASE_URL, async () => {
          const token = await clerk?.session?.getToken({ template: 'epsilon-chess-online' });
          return token ?? null;
        });
        await loadTournaments();
        if (signedIn) await loadProfile();
      } catch (error) {
        message = error instanceof Error ? error.message : 'Unable to initialize the federation page.';
      } finally {
        loading = false;
      }
    }
    void initialize();
    return () => { disposed = true; unsubscribe?.(); };
  });

  async function loadProfile() {
    if (!api) return;
    try {
      profile = await api.getCurrentPlayer();
    } catch (error) {
      message = error instanceof Error ? error.message : 'Unable to load your Epsilon profile.';
    }
  }

  async function loadTournaments() {
    if (!api) return;
    tournaments = await api.listTournaments();
  }

  async function signIn() {
    if (!clerk) {
      message = 'Sign-up is unavailable because Clerk did not initialize. Please reload the page.';
      return;
    }
    message = '';
    try {
      await clerk.openSignUp({
        fallbackRedirectUrl: window.location.href
      });
    } catch (error) {
      message = error instanceof Error ? error.message : 'Unable to open sign-up. Please check the Clerk production configuration and try again.';
    }
  }

  async function createTournament(event: SubmitEvent) {
    event.preventDefault();
    if (!api) return;
    if (!signedIn) { signIn(); return; }
    busy = true;
    message = '';
    try {
      const created = await api.createTournament({
        slug, name, description, format, pool, mode,
        initialClockMs: pool === 'bullet' ? 60_000 : pool === 'blitz' ? 300_000 : pool === 'rapid' ? 600_000 : 1_800_000,
        incrementMs: 0,
        maxPlayers,
        roundsTotal
      });
      message = `Created ${created.name}. Registration is open.`;
      await loadTournaments();
      selectedSlug = created.slug;
      await loadDetails(created.slug);
    } catch (error) {
      message = error instanceof Error ? error.message : 'Unable to create tournament.';
    } finally {
      busy = false;
    }
  }

  async function joinTournament(tournament: Tournament) {
    if (!api) return;
    if (!signedIn) { signIn(); return; }
    busy = true;
    message = '';
    try {
      await api.joinTournament(tournament.id);
      message = 'You are registered.';
      await loadDetails(tournament.slug);
    } catch (error) {
      message = error instanceof Error ? error.message : 'Unable to register.';
    } finally {
      busy = false;
    }
  }

  async function loadDetails(slugValue: string) {
    if (!api) return;
    selectedSlug = slugValue;
    const [nextEntries, nextPairings] = await Promise.all([
      api.getTournamentEntries(slugValue),
      api.getTournamentPairings(slugValue)
    ]);
    entries = nextEntries;
    pairings = nextPairings;
  }

  async function startTournament(tournament: Tournament) {
    if (!api) return;
    busy = true;
    try {
      await api.startTournament(tournament.id);
      message = 'Tournament started. Round 1 pairings are ready.';
      await loadTournaments();
      await loadDetails(tournament.slug);
    } catch (error) {
      message = error instanceof Error ? error.message : 'Unable to start tournament.';
    } finally {
      busy = false;
    }
  }

  async function nextRound(tournament: Tournament) {
    if (!api) return;
    busy = true;
    try {
      const updated = await api.nextTournamentRound(tournament.id);
      message = updated.status === 'completed' ? 'Tournament completed.' : `Round ${updated.currentRound} pairings are ready.`;
      await loadTournaments();
      await loadDetails(tournament.slug);
    } catch (error) {
      message = error instanceof Error ? error.message : 'Unable to advance tournament.';
    } finally {
      busy = false;
    }
  }

  function playerName(id: string | null) {
    if (!id) return 'BYE';
    return entries.find((entry) => entry.playerId === id)?.username ?? id.slice(0, 8);
  }
</script>

<svelte:head>
  {#if CLERK_FRONTEND_API}
    <link rel="preconnect" href={`https://${CLERK_FRONTEND_API}`} crossorigin="anonymous" />
    <link rel="dns-prefetch" href={`https://${CLERK_FRONTEND_API}`} />
  {/if}
  <title>Epsilon Chess — Tournaments</title>
  <meta name="description" content="Join tournaments in the independent Epsilon Chess federation." />
</svelte:head>

<div class="tournaments-shell">
  <header class="topbar">
    <a class="brand" href="/" aria-label="Epsilon Chess home">
      <span class="brand-mark">ε</span>
      <span>EPSILON <strong>CHESS</strong></span>
    </a>
    <nav aria-label="Main navigation">
      <a href="/">Play</a>
      <a class="active" href="/tournaments">Tournaments</a>
      <a href="https://epsilonchess.org">About</a>
    </nav>
    <div class="account">
      {#if signedIn}
        <span>{profile?.username ?? 'Signed in'}</span>
        <button onclick={() => clerk?.openUserProfile()}>Account</button>
        <button class="quiet" onclick={() => clerk?.signOut()}>Sign out</button>
      {:else}
        <button onclick={signIn}>Join / Sign in</button>
      {/if}
    </div>
  </header>

  <main>
    <section class="page-heading">
      <p class="eyebrow">THE EPSILON FEDERATION</p>
      <h1>Tournaments.</h1>
      <p>Compete on your own chess network. Epsilon profiles, Epsilon ratings, Epsilon games.</p>
    </section>

    {#if message}
      <p class="message" role="status">{message}</p>
    {/if}

    <div class="tournament-layout">
      <section class="tournament-list">
        <div class="section-heading">
          <div><p class="eyebrow">COMPETITION</p><h2>Open tournaments</h2></div>
          <button class="refresh" onclick={loadTournaments} disabled={loading || busy}>Refresh</button>
        </div>
        {#if loading}
          <p class="empty">Loading tournaments…</p>
        {:else if tournaments.length === 0}
          <p class="empty">No tournaments yet. Create the first Epsilon event.</p>
        {:else}
          {#each tournaments as tournament (tournament.id)}
            <article class:chosen={selectedSlug === tournament.slug} class="tournament-card">
              <button class="tournament-select" onclick={() => loadDetails(tournament.slug)}>
                <span class="tournament-status">{tournament.status.replace('_', ' ')}</span>
                <strong>{tournament.name}</strong>
                <span>{tournament.format.replace('_', ' ')} · {tournament.pool} · {tournament.mode}</span>
                <span>{tournament.currentRound}/{tournament.roundsTotal} rounds · max {tournament.maxPlayers} players</span>
              </button>
              {#if tournament.status === 'registration' && tournament.createdBy !== profile?.id}
                <button class="join" onclick={() => joinTournament(tournament)} disabled={busy}>Register</button>
              {:else if tournament.createdBy === profile?.id && tournament.status === 'in_progress'}
                <button class="join" onclick={() => nextRound(tournament)} disabled={busy}>Next round</button>
              {/if}
              {#if tournament.createdBy === profile?.id && tournament.status === 'registration'}
                <button class="start" onclick={() => startTournament(tournament)} disabled={busy}>Start event</button>
              {/if}
            </article>
          {/each}
        {/if}
      </section>

      <aside class="create-panel">
        <p class="eyebrow">HOST AN EVENT</p>
        <h2>Create tournament</h2>
        <form onsubmit={createTournament}>
          <label for="event-name">Name</label>
          <input id="event-name" bind:value={name} maxlength="100" required />
          <label for="event-slug">URL slug</label>
          <input id="event-slug" bind:value={slug} pattern="^[a-z0-9-]+$" required />
          <label for="event-description">Description</label>
          <textarea id="event-description" bind:value={description} maxlength="2000" rows="3"></textarea>
          <label for="event-format">Format</label>
          <select id="event-format" bind:value={format}>
            <option value="swiss">Swiss</option>
            <option value="round_robin">Round robin</option>
          </select>
          <label for="event-pool">Time control</label>
          <select id="event-pool" bind:value={pool}>
            <option value="bullet">Bullet · 1+0</option>
            <option value="blitz">Blitz · 5+0</option>
            <option value="rapid">Rapid · 10+0</option>
            <option value="classical">Classical · 30+0</option>
          </select>
          <label for="event-mode">Rating mode</label>
          <select id="event-mode" bind:value={mode}>
            <option value="rated">Rated</option>
            <option value="casual">Casual</option>
          </select>
          <div class="form-grid">
            <div><label for="event-capacity">Max players</label><input id="event-capacity" type="number" min="2" max="512" bind:value={maxPlayers} /></div>
            <div><label for="event-rounds">Rounds</label><input id="event-rounds" type="number" min="1" max="20" bind:value={roundsTotal} disabled={format === 'round_robin'} /></div>
          </div>
          <button class="create" type="submit" disabled={busy}>{busy ? 'Working…' : 'Create event'}</button>
        </form>
        <p class="note">Clerk handles sign-in. Tournament registration, pairings, standings, and game results belong to Epsilon Chess.</p>
      </aside>
    </div>

    {#if selectedSlug}
      <section class="details">
        <div class="section-heading"><div><p class="eyebrow">EVENT DETAILS</p><h2>{selectedSlug}</h2></div></div>
        <div class="details-grid">
          <div>
            <h3>Standings</h3>
            {#if entries.length === 0}<p class="empty">No registered players yet.</p>{:else}
              <ol class="standings">
                {#each entries as entry (entry.playerId)}
                  <li><span>{entry.seed ?? '—'}</span><strong>{entry.username}</strong><b>{entry.score.toFixed(1)}</b></li>
                {/each}
              </ol>
            {/if}
          </div>
          <div>
            <h3>Pairings</h3>
            {#if pairings.length === 0}<p class="empty">Pairings appear when the tournament starts.</p>{:else}
              <ol class="pairings">
                {#each pairings as pairing (pairing.id)}
                  <li><span>R{pairing.roundNumber} · B{pairing.boardNumber}</span><strong>{playerName(pairing.whitePlayerId)}</strong><span>–</span><strong>{playerName(pairing.blackPlayerId)}</strong><b>{pairing.result ?? 'Live'}</b>{#if pairing.gameId && (pairing.whitePlayerId === profile?.id || pairing.blackPlayerId === profile?.id)}<a class="play-game" href={`/?game=${encodeURIComponent(pairing.gameId)}`}>Play</a>{/if}</li>
                {/each}
              </ol>
            {/if}
          </div>
        </div>
      </section>
    {/if}
  </main>
</div>

<style>
  :global(body) { margin: 0; background: #171a17; color: #e8e9e4; font-family: Inter, ui-sans-serif, system-ui, sans-serif; }
  :global(button), :global(input), :global(select), :global(textarea) { font: inherit; }
  .tournaments-shell { min-height: 100vh; }
  .topbar { height: 68px; padding: 0 max(28px, calc((100vw - 1200px) / 2)); display: flex; align-items: center; gap: 48px; border-bottom: 1px solid #343b34; }
  .brand { display: flex; align-items: center; gap: 11px; color: #d7dbd2; font-size: 12px; letter-spacing: .14em; text-decoration: none; }
  .brand strong { color: white; }
  .brand-mark { display: grid; place-items: center; width: 30px; height: 30px; border: 1px solid #6f8268; border-radius: 8px; color: #b6c8a9; font: 23px Georgia, serif; }
  nav { display: flex; height: 100%; gap: 26px; align-items: center; }
  nav a { height: 100%; display: flex; align-items: center; color: #9da59a; font-size: 13px; text-decoration: none; border-bottom: 2px solid transparent; }
  nav a.active { color: #f0f2ec; border-color: #9caf8e; }
  .account { margin-left: auto; display: flex; align-items: center; gap: 8px; color: #a4ada0; font-size: 11px; }
  button { border: 1px solid #53634f; background: #2a3429; color: #e6ecdf; border-radius: 6px; padding: 8px 11px; font-size: 11px; cursor: pointer; }
  button:disabled { opacity: .45; cursor: default; }
  button.quiet, .refresh { border-color: transparent; background: transparent; color: #a4ada0; }
  main { max-width: 1200px; margin: auto; padding: 56px 28px 48px; }
  .page-heading { margin-bottom: 32px; }
  .eyebrow { margin: 0 0 9px; color: #9daf91; font-size: 10px; font-weight: 700; letter-spacing: .17em; }
  h1 { margin: 0; font-size: clamp(32px, 4vw, 44px); font-weight: 570; letter-spacing: -.045em; }
  .page-heading > p:last-child { color: #a0a89e; font-size: 14px; }
  .message { border: 1px solid #3c513a; background: #222c22; color: #b7c9ae; padding: 11px 13px; border-radius: 6px; font-size: 12px; }
  .tournament-layout { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(300px, .8fr); gap: 26px; align-items: start; }
  .tournament-list, .create-panel, .details { border: 1px solid #343b34; border-radius: 9px; background: #202420; padding: 21px; }
  .section-heading { display: flex; align-items: center; justify-content: space-between; margin-bottom: 15px; }
  .section-heading .eyebrow { margin-bottom: 6px; }
  h2 { margin: 0; font-size: 19px; font-weight: 580; }
  .tournament-card { display: flex; align-items: center; gap: 10px; padding: 12px; border: 1px solid #343b34; border-radius: 7px; margin-top: 9px; }
  .tournament-card.chosen { border-color: #778b6e; background: #252d25; }
  .tournament-select { display: grid; gap: 5px; flex: 1; text-align: left; border: 0; padding: 0; background: transparent; }
  .tournament-select strong { color: #e8e9e4; font-size: 13px; }
  .tournament-select span { color: #929b90; font-size: 10px; }
  .tournament-status { text-transform: uppercase; letter-spacing: .1em; color: #9daf91 !important; }
  .join, .start { white-space: nowrap; }
  .start { border-color: #53634f; background: transparent; }
  .create-panel form { display: grid; gap: 8px; margin-top: 16px; }
  label { color: #a0a99c; font-size: 10px; }
  input, select, textarea { width: 100%; box-sizing: border-box; border: 1px solid #3a4439; border-radius: 5px; padding: 9px 10px; color: #e2e8dd; background: #252c25; font-size: 12px; }
  textarea { resize: vertical; }
  .form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .form-grid > div { display: grid; gap: 8px; }
  .create { margin-top: 7px; }
  .note, .empty { color: #899187; font-size: 11px; line-height: 1.6; }
  .details { margin-top: 25px; }
  .details-grid { display: grid; grid-template-columns: 1fr 1.4fr; gap: 24px; }
  h3 { margin: 8px 0 12px; font-size: 13px; font-weight: 600; }
  .standings, .pairings { list-style: none; padding: 0; margin: 0; display: grid; gap: 4px; }
  .standings li { display: grid; grid-template-columns: 28px 1fr 32px; align-items: center; gap: 8px; padding: 8px; background: #282e28; border-radius: 4px; font-size: 11px; }
  .standings span { color: #899286; }
  .standings b { text-align: right; color: #b7c9ae; }
  .pairings li { display: grid; grid-template-columns: 55px 1fr 12px 1fr 58px auto; align-items: center; gap: 6px; padding: 8px; background: #282e28; border-radius: 4px; font-size: 10px; }\n  .play-game { color: #b7c9ae; text-decoration: none; font-weight: 700; }\n  .play-game:hover { text-decoration: underline; }
  .pairings span { color: #899286; }
  .pairings b { text-align: right; color: #b7c9ae; }
  @media (max-width: 820px) { .tournament-layout, .details-grid { grid-template-columns: 1fr; } }
  @media (max-width: 520px) { .topbar { padding: 0 14px; gap: 16px; } nav { gap: 12px; } nav a { font-size: 11px; } .account span { display: none; } main { padding: 34px 14px; } .tournament-card { flex-wrap: wrap; } .pairings li { grid-template-columns: 42px 1fr 8px 1fr 42px auto; } }
</style>
