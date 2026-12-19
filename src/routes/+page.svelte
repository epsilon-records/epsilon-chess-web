<script lang="ts">
  import stockfishUrl from 'stockfish.js/stockfish.js?url';
  import { analyze, duplicateReview, reviewAllowed, symbols, type Frame } from '../lib/quality';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import { Chess, type Square } from 'chess.js';
  import { localEnding, localPgn, type LocalEnding } from '../lib/localResult';
  import { resolvePremove, type QueuedPremove } from '../lib/premove';
  import Commands from '../lib/Commands.svelte';
  import First from '@lucide/svelte/icons/skip-back';
  import Eraser from '@lucide/svelte/icons/eraser';
  import { arrowLine, drawArrow, emptyMarks, toggleSquare, type Marks, type Mode } from '../lib/annotations';
  import Notes from '@lucide/svelte/icons/clipboard-list';
  import Grid from '@lucide/svelte/icons/square-dashed';
  import Arrow from '@lucide/svelte/icons/arrow-up-right';
  import Previous from '@lucide/svelte/icons/chevron-left';
  import Next from '@lucide/svelte/icons/chevron-right';
  import Latest from '@lucide/svelte/icons/skip-forward';
  import './play.css';
  import WifiOff from '@lucide/svelte/icons/wifi-off';
  import UserRound from '@lucide/svelte/icons/user-round';
  import ShieldCheck from '@lucide/svelte/icons/shield-check';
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
  import { validInvitation, invitationError } from '../lib/invitation';
  import { EpsilonChessApi, onlineClocks, type InvitationTerms, type PlayerProfile, type GameSnapshot, type PlayerRating, type RatingHistoryEvent } from '../lib/api/client';
  import { ui } from '@clerk/ui';

  let game = new Chess();
  let clerk: any = null;
  let api: EpsilonChessApi | null = null;
  let signedIn = false;
  let authLoading = true;
  let accountName = '';
  let profile: PlayerProfile | null = null;
  let ratings: PlayerRating[] = [];
  let ratingHistory: RatingHistoryEvent[] = [];
  let selectedRatingPool: 'bullet' | 'blitz' | 'rapid' | 'classical' = 'blitz';
  let editingProfile = false;
  let profileUsername = '';
  let profileDisplayName = '';
  let profileCountryCode = '';
  let profileBio = '';
  let profileVisibility: 'public' | 'private' = 'public';
  let accountError = '';
  let apiConnected = false;
  let queuePool: 'bullet' | 'blitz' | 'rapid' | 'classical' = 'blitz';
  let queueMode: 'casual' | 'rated' = 'casual';
  let queueMessage = '';
  let queueBusy = false;
  let inviteBusy = false;
  let inviteLink = '';
  type Invitation = { token: string; terms?: InvitationTerms; accepting: boolean };
  let invitation: Invitation | null = null;
  let onlineGameId: string | null = null;
  // The queue may keep returning matched_game_id after the match has ended.
  const dismissedMatches = new Set<string>();
  let sessionVersion = 0;
  let nextPoll = 0;
  let lastQueueReply = 0;
  let queueCandidate: string | null = null;
  let onlineVersion = 0;
  let onlineSnapshot: GameSnapshot | null = null;
  const controls = ['Untimed', 'Blitz · 5+0'] as const;
  let nextControl: typeof controls[number] = 'Untimed';
  let localControl: typeof controls[number] = 'Untimed';
  let openings = new Map<string, {name:string; eco:string}>();
  $: bookMoves = allowed ? frames.map(frame => openings.get(frame.after.split(' ').slice(0,4).join(' '))) : [];
  $: opening = index >= 0 ? bookMoves.slice(0,index + 1).findLast(Boolean) : undefined;
  $: book = bookMoves[index];
  let whiteClockMs = 600_000;
  let blackClockMs = 600_000;
  let clockSyncedAt = Date.now();
  let clockNow = Date.now();
  let localOutcome: LocalEnding | null = null;
  let confirmResign: HTMLDialogElement;
  let shareDialog: HTMLDialogElement;
  let shareUrl = '';
  let topHeight = 53;
  let timeoutClaimPending = false;
  let lastTimeoutClaimAt = 0;
  let liveSocket: WebSocket | null = null;
  let liveConnecting = false;
  let liveConnected = false;
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const glyphs: Record<string, string> = {
    wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙',
    bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟'
  };

  type BoardCell = {
    square: string;
    piece: string;
    symbol: string;
    color: 'w' | 'b' | undefined;
    dark: boolean;
    active: boolean;
    recent: boolean;
  };

  let fen = game.fen();
  let selected: string | null = null;
  let premove: QueuedPremove | null = null;
  let moveSubmission: string | null = null;
  let history: string[] = [];
  let lastMove: { from: string; to: string } | null = null;
  let board: BoardCell[] = [];

  let frames: Frame[] = [];
  let review: number | null = null;
  let enabled = false;
  let pending = false;
  let cancelSearch: (() => void) | undefined;

  $: allowed = reviewAllowed(onlineGameId, onlineSnapshot);
  $: index = allowed && review !== null ? review : frames.length - 1;
  $: current = allowed ? frames[index] : undefined;
  $: badge = enabled ? current?.badge : undefined;
  $: reviewing = allowed && review !== null;
  $: position = reviewing ? new Chess(current?.after ?? frames[0]?.before) : game;
  $: highlight = current ? { from: current.uci.slice(0, 2), to: current.uci.slice(2, 4) } : reviewing ? null : lastMove;
  $: startSearch(enabled && allowed ? current : undefined);

  function startSearch(frame?: Frame) {
    cancelSearch?.();
    pending = Boolean(frame && !frame.badge);
    if (!frame || frame.badge) return;
    cancelSearch = analyze(frame, () => new Worker(stockfishUrl), result => {
      pending = false;
      if (result) {
        frame.badge = result;
        frames = [...frames];
      }
    });
  }

  function showMove(i: number) {
    if (!allowed || i < -1 || i >= frames.length) return;
    selected = null;
    setMode(null);
    review = i === frames.length - 1 ? null : i;
  }

  onMount(() => {
    void import('../lib/openings.tsv?raw').then(({default: data}) => {
      const entries = new Map<string, {name:string; eco:string}>();
      for (const row of data.split('\n')) {
        const [position, eco, name] = row.split('\t');
        if (name) entries.set(position, {eco, name});
      }
      openings = entries;
    }).catch(() => { /* Keep play available when the optional opening index is offline. */ });
    let disposed = false;
    let userId: string | undefined;
    let unsubscribe: (() => void) | undefined;
    const pollTimer = window.setInterval(refreshOnlineState, 2000);
    const clockTimer = window.setInterval(() => {
      if (onlineGameId) clockNow = Date.now();
      else updateBlitz();
      void maybeClaimTimeout();
    }, 250);

    async function initializeAuth() {
      if (!PUBLIC_CLERK_PUBLISHABLE_KEY) {
        accountError = 'Clerk is not configured. Add PUBLIC_CLERK_PUBLISHABLE_KEY to the deployment environment.';
        authLoading = false;
        return;
      }

      try {
        const { Clerk } = await import('@clerk/clerk-js');
        const instance = new Clerk(PUBLIC_CLERK_PUBLISHABLE_KEY);
        await instance.load({ ui });
        if (disposed) return;
        clerk = instance;
        signedIn = Boolean(instance.user);
        accountName = instance.user?.fullName || instance.user?.username || 'Epsilon player';
        authLoading = false;

        api = new EpsilonChessApi(PUBLIC_API_BASE_URL, async () => {
          const token = await instance.session?.getToken({ template: 'epsilon-chess-online' });
          if (!token) throw new Error('Your Epsilon Chess session has expired. Please sign in again.');
          return token;
        });

        userId = instance.user?.id;
        unsubscribe = instance.addListener(({ user }) => {
          if (userId !== user?.id) {
            userId = user?.id;
            sessionVersion++;
            invitation = null;
            profile = null;
          }
          signedIn = Boolean(user);
          accountName = user?.fullName || user?.username || 'Epsilon player';
          if (user) {
            void loadFederationProfile();
          } else {
            inviteLink = '';
            profile = null;
            premove = null;
            selected = null;
            ratings = [];
            ratingHistory = [];
            apiConnected = false;
          }
          authLoading = false;
        });
        if (instance.user) void loadFederationProfile();
      } catch (error) {
        accountError = error instanceof Error ? error.message : 'Unable to initialize Clerk.';
        authLoading = false;
      }
    }

    async function loadFederationProfile() {
      if (!api) return;
      try {
        const accountId = userId;
        const account = await Promise.all([api.getCurrentPlayer(), api.getMyRatings(), api.getMyRatingHistory()]);
        if (disposed || !signedIn || accountId !== userId) return;
        [profile, ratings, ratingHistory] = account;
        if (ratings.length && !ratings.some((rating) => rating.pool === selectedRatingPool)) selectedRatingPool = ratings[0].pool;
        profileUsername = profile.username;
        profileDisplayName = profile.displayName;
        profileCountryCode = profile.countryCode ?? '';
        profileBio = profile.bio;
        profileVisibility = profile.profileVisibility;
        apiConnected = true;
        accountError = '';
        const inviteToken = new URLSearchParams(window.location.hash.slice(1)).get('invite');
        if (inviteToken && !invitation && !onlineGameId) {
          void previewInvitation(inviteToken, profile.id);
        }
        if (invitation) return;
        const gameId = new URLSearchParams(window.location.search).get('game');
        if (gameId && !onlineGameId) {
          const version = sessionVersion;
          try {
            const snapshot = await api.getGame(gameId);
            if (!signedIn || version !== sessionVersion || snapshot.gameId !== gameId) return;
            applyOnlineSnapshot(snapshot);
            void connectLive(gameId);
            queueMessage = 'Tournament game loaded.';
          } catch (error) {
            queueMessage = error instanceof Error ? error.message : 'Unable to open this tournament game.';
          } finally {
            const url = new URL(window.location.href);
            url.searchParams.delete('game');
            window.history.replaceState({}, '', url.toString());
          }
        }
      } catch (error) {
        apiConnected = false;
        accountError = error instanceof Error ? error.message : 'Unable to connect to Epsilon Chess Online.';
      }
    }

    void initializeAuth();
    return () => {
      cancelSearch?.();
      disposed = true;
      invitation = null;
      sessionVersion++;
      unsubscribe?.();
      window.clearInterval(pollTimer);
      window.clearInterval(clockTimer);
      liveSocket?.close();
      liveSocket = null;
    };
  });

  async function connectLive(gameId: string) {
    if (!api || liveConnecting || liveSocket?.readyState === WebSocket.OPEN) return;
    if (liveSocket?.readyState === WebSocket.CONNECTING) return;
    liveConnecting = true;
    try {
      const ticket = await api.createWebSocketTicket();
      if (gameId !== onlineGameId || !signedIn) return;
      const endpoint = new URL('/v1/ws', PUBLIC_API_BASE_URL);
      endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
      endpoint.searchParams.set('ticket', ticket.ticket);
      endpoint.searchParams.set('gameId', gameId);
      endpoint.searchParams.set('afterVersion', String(onlineVersion));
      const socket = new WebSocket(endpoint);
      liveSocket = socket;
      socket.onopen = () => {
        if (liveSocket !== socket || gameId !== onlineGameId) return;
        liveConnected = true;
        socket.send(JSON.stringify({ type: 'ack', version: onlineVersion }));
      };
      socket.onmessage = async (event) => {
        try {
          const message = JSON.parse(String(event.data)) as { type?: string; version?: number; fen?: string };
          if (message.type === 'snapshot' || message.type === 'event') {
            const snapshot = await api?.getGame(gameId);
            if (snapshot && liveSocket === socket && onlineGameId === gameId) {
              refreshOnlineSnapshot(snapshot);
              if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ack', version: onlineVersion }));
            }
          }
        } catch {
          queueMessage = 'Live update received; refreshing authoritative game state…';
        }
      };
      socket.onclose = () => {
        if (liveSocket === socket) {
          liveConnected = false;
          premove = null;
          selected = null;
          liveSocket = null;
        }
      };
      socket.onerror = () => {
        if (liveSocket === socket) {
          liveConnected = false;
          premove = null;
          selected = null;
        }
      };
    } catch (error) {
      liveConnected = false;
      queueMessage = error instanceof Error ? error.message : 'Live connection unavailable; polling remains active.';
    } finally {
      liveConnecting = false;
    }
  }

  async function refreshRatings() {
    if (!api || !signedIn) return;
    [ratings, ratingHistory] = await Promise.all([api.getMyRatings(), api.getMyRatingHistory()]);
    if (ratings.length && !ratings.some((rating) => rating.pool === selectedRatingPool)) {
      selectedRatingPool = ratings[0].pool;
    }
  }

  function currentSession(version: number) {
    return signedIn && version === sessionVersion;
  }

  async function refreshOnlineState() {
    if (!api || !signedIn || queueBusy || inviteBusy || invitation) return;
    const version = sessionVersion;
    const poll = ++nextPoll;
    const stale = () => !currentSession(version) || poll < lastQueueReply;
    try {
      if (onlineSnapshot?.status === 'completed') return;
      if (onlineGameId) {
        const previousStatus = onlineSnapshot?.status;
        const requestedGameId = onlineGameId;
        const snapshot = await api.getGame(requestedGameId);
        if (stale() || onlineGameId !== requestedGameId || snapshot.gameId !== requestedGameId) return;
        refreshOnlineSnapshot(snapshot);
        if (previousStatus === 'active' && snapshot.status === 'completed') {
          await refreshRatings();
        }
        if (!stale() && snapshot.status !== 'completed') void connectLive(requestedGameId);
        return;
      }
      const queue = await api.getQueueStatus();
      if (stale()) return;
      lastQueueReply = poll;
      queueCandidate = queue.gameId ?? null;
      if (queue.gameId) {
        if (dismissedMatches.has(queue.gameId)) return;
        const snapshot = await api.getGame(queue.gameId);
        // Another poll can confirm the same match while this request is in flight.
        // A faster reply for that same ID may already have dismissed a completed game.
        if (!currentSession(version) || queueCandidate !== queue.gameId ||
            snapshot.gameId !== queue.gameId || dismissedMatches.has(snapshot.gameId)) return;
        // Passive discovery must never replace a local board with a historical match.
        if (snapshot.status === 'completed') {
          dismissedMatches.add(snapshot.gameId);
          return;
        }
        applyOnlineSnapshot(snapshot);
        void connectLive(snapshot.gameId);
        queueMessage = 'Matched. Game in progress.';
      } else if (queue.pool === 'classical' && queue.initialClockMs == null) {
        queueMessage = 'Classical is now 90+30. Select Classical and choose Find opponent to start a new search.';
      } else if (queue.queued) {
        queueMessage = 'Searching for an opponent…';
      } else if (queueMessage.startsWith('Searching')) {
        queueMessage = '';
      }
    } catch (error) {
      if (!stale()) queueMessage = error instanceof Error ? error.message : 'Unable to refresh online status.';
    }
  }

  function syncClocks(snapshot: GameSnapshot) {
    whiteClockMs = snapshot.whiteClockMs;
    blackClockMs = snapshot.blackClockMs;
    clockSyncedAt = Date.now();
    clockNow = clockSyncedAt;
  }

  function refreshOnlineSnapshot(snapshot: GameSnapshot) {
    // Clocks can advance without a board change. Preserve selections and queued moves.
    if (snapshot.gameId === onlineGameId && snapshot.version === onlineVersion &&
        snapshot.status === onlineSnapshot?.status) {
      if (snapshot.status === 'active') syncClocks(snapshot);
      return;
    }
    applyOnlineSnapshot(snapshot);
  }

  function applyOnlineSnapshot(snapshot: GameSnapshot) {
    if (onlineGameId === snapshot.gameId &&
        (snapshot.version < onlineVersion || duplicateReview(onlineSnapshot, snapshot) ||
          (onlineSnapshot?.status === 'completed' && snapshot.status !== 'completed'))) return;
    if (onlineGameId !== snapshot.gameId) {
      clearSession();
      localOutcome = null;
      liveSocket?.close();
      liveSocket = null;
      liveConnected = false;
    }
    if (onlineGameId !== snapshot.gameId || snapshot.status !== 'active') premove = null;
    const queued = premove;
    onlineSnapshot = snapshot;
    onlineGameId = snapshot.gameId;
    onlineVersion = snapshot.version;
    syncClocks(snapshot);
    timeoutClaimPending = false;
    game.load(snapshot.currentFen);
    fen = game.fen();
    review = null;
    frames = snapshot.status === 'completed' ? snapshot.moves.map((move, i) => ({
      before: snapshot.moves[i - 1]?.fenAfter ?? snapshot.initialFen,
      after: move.fenAfter,
      uci: move.uci
    })) : [];
    history = snapshot.moves.map((move) => move.san);
    const last = snapshot.moves.at(-1);
    lastMove = last ? { from: last.uci.slice(0, 2), to: last.uci.slice(2, 4) } : null;
    selected = null;
    if (queued && snapshot.version > queued.version) {
      premove = null;
      const uci = profile && signedIn && liveConnected && !moveSubmission
        ? resolvePremove(queued, snapshot, profile.id) : null;
      if (uci) void submitOnlineMove(uci, snapshot.version);
    }
  }

  $: selectedRatingHistory = ratingHistory.filter((event) => event.pool === selectedRatingPool);
  $: ratingChartBounds = (() => {
    const values = selectedRatingHistory.flatMap((event) => [event.ratingBefore, event.ratingAfter]);
    if (values.length === 0) return { min: 1400, max: 1600 };
    const min = Math.min(...values);
    const max = Math.max(...values);
    const padding = Math.max(25, (max - min) * 0.15);
    return { min: Math.floor((min - padding) / 10) * 10, max: Math.ceil((max + padding) / 10) * 10 };
  })();
  $: ratingChartPoints = selectedRatingHistory.map((event, index) => ({
    x: selectedRatingHistory.length === 1 ? 320 : 18 + index * 604 / (selectedRatingHistory.length - 1),
    y: 180 - ((event.ratingAfter - ratingChartBounds.min) / Math.max(1, ratingChartBounds.max - ratingChartBounds.min)) * 150,
    rating: event.ratingAfter
  }));
  $: ratingChartLine = ratingChartPoints.map((point) => point.x + ',' + point.y).join(' ');

  function formatRatingDate(value: string): string {
    return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  $: completed = Boolean(onlineGameId && allowed);
  $: blocked = !allowed || queueBusy || inviteBusy;
  $: timed = !onlineGameId && localControl !== 'Untimed';
  $: runningColor = onlineSnapshot?.status === 'active' || (timed && history.length && !localOutcome && !game.isGameOver())
    ? fen.split(' ')[1] : null;
  $: remainingWhite = whiteClockMs - (runningColor === 'w' ? elapsedMs : 0);
  $: remainingBlack = blackClockMs - (runningColor === 'b' ? elapsedMs : 0);
  $: elapsedMs = Math.max(0, clockNow - clockSyncedAt);

  function finishLocal(reason: 'timeout' | 'resign') {
    localOutcome = localEnding(game, reason);
    selected = null;
    confirmResign.close();
  }

  // Local time is monotonic. Freeze the losing clock and result in the same tick.
  function updateBlitz() {
    if (!timed || !runningColor || localOutcome) return 0;
    clockNow = performance.now();
    const spent = Math.max(0, clockNow - clockSyncedAt);
    if (spent >= (runningColor === 'w' ? whiteClockMs : blackClockMs)) {
      if (runningColor === 'w') whiteClockMs = 0;
      else blackClockMs = 0;
      finishLocal('timeout');
    }
    return spent;
  }

  function resign() {
    if (!history.length || onlineGameId || reviewing || game.isGameOver() || localOutcome) return;
    const spent = updateBlitz();
    if (localOutcome) return;
    if (game.turn() === 'w') whiteClockMs -= spent;
    else blackClockMs -= spent;
    finishLocal('resign');
  }

  function formatClock(remainingMs: number): string {
    const seconds = Math.ceil(Math.max(0, remainingMs) / 1000);
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }

  async function maybeClaimTimeout() {
    if (!api || !onlineGameId || !onlineSnapshot || onlineSnapshot.status !== 'active' || !profile || timeoutClaimPending) return;
    const activeColor = game.fen().split(' ')[1];
    if (activeColor !== 'w' && activeColor !== 'b') return;
    const activePlayerId = activeColor === 'w' ? onlineSnapshot.whitePlayerId : onlineSnapshot.blackPlayerId;
    if (!activePlayerId || activePlayerId === profile.id) return;
    const base = activeColor === 'w' ? whiteClockMs : blackClockMs;
    if (base > clockNow - clockSyncedAt || Date.now() - lastTimeoutClaimAt < 1500) return;

    timeoutClaimPending = true;
    lastTimeoutClaimAt = Date.now();
    try {
      await api.claimTimeout(onlineGameId);
      await refreshOnlineState();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to claim the expired clock.';
      if (message.includes('game_not_active')) {
        await refreshOnlineState();
      } else if (!message.includes('clock_not_expired')) {
        queueMessage = message;
      }
    } finally {
      timeoutClaimPending = false;
    }
  }

  async function previewInvitation(token: string, playerId: string) {
    if (!api) return;
    // Invalidate any earlier matchmaking poll before showing this offer.
    sessionVersion++;
    const offer: Invitation = { token, accepting: false };
    invitation = offer;
    queueMessage = '';
    try {
      const url = new URL(window.location.href);
      url.hash = '';
      await goto(url, { shallow: true, replace: true, state: page.state });
      if (invitation !== offer) return;
      const terms = await api.previewInvitation(token);
      if (invitation !== offer) return;
      if (!validInvitation(terms, playerId)) throw new Error();
      invitation = { ...offer, terms };
    } catch (error) {
      if (invitation !== offer) return;
      invitation = null;
      queueMessage = invitationError(error);
    }
  }

  async function acceptInvitation() {
    if (!api || !signedIn || !invitation?.terms || invitation.accepting ||
        profile?.id !== invitation.terms.blackPlayerId) return;
    const { terms } = invitation;
    invitation.accepting = true;
    const offer = invitation;
    let accepted = false;
    try {
      const result = await api.acceptInvitation(offer.token, terms);
      if (invitation !== offer) return;
      if (result.gameId !== terms.gameId) throw new Error();
      accepted = true;
      const snapshot = await api.getGame(terms.gameId);
      if (invitation !== offer) return;
      if (snapshot.gameId !== terms.gameId || snapshot.blackPlayerId !== terms.blackPlayerId ||
          snapshot.whitePlayerId !== terms.whitePlayerId || snapshot.mode !== terms.mode ||
          snapshot.initialFen !== terms.initialFen || snapshot.incrementMs !== terms.incrementMs) throw new Error();
      applyOnlineSnapshot(snapshot);
      void connectLive(terms.gameId);
      queueMessage = 'Invitation accepted. Game started.';
    } catch (error) {
      if (invitation !== offer) return;
      queueMessage = accepted ? 'Invitation accepted, but the game could not be loaded.' : invitationError(error);
    } finally {
      if (invitation === offer) invitation = null;
    }
  }

  async function createInvitation() {
    if (!api || !signedIn) {
      openSignIn();
      return;
    }
    const version = ++sessionVersion;
    inviteBusy = true;
    try {
      const invitation = await api.createInvitation({
        mode: queueMode,
        ...onlineClocks[queuePool],
        expiresInHours: 24
      });
      if (!currentSession(version)) return;
      const snapshot = await api.getGame(invitation.gameId);
      if (!currentSession(version) || snapshot.gameId !== invitation.gameId) return;
      applyOnlineSnapshot(snapshot);
      inviteLink = `${window.location.origin}/#invite=${encodeURIComponent(invitation.token)}`;
      queueMessage = 'Private game created. Share the invitation link to start playing.';
    } catch (error) {
      if (currentSession(version)) queueMessage = error instanceof Error ? error.message : 'Unable to create a private game.';
    } finally {
      inviteBusy = false;
    }
  }

  async function revokeInvitation() {
    if (!api || !onlineGameId || onlineSnapshot?.status !== 'waiting') return;
    sessionVersion++;
    inviteBusy = true;
    try {
      await api.revokeInvitation(onlineGameId);
      resetGame(true);
      inviteLink = '';
      queueMessage = 'Invitation revoked.';
    } catch (error) {
      queueMessage = error instanceof Error ? error.message : 'Unable to revoke invitation.';
    } finally {
      inviteBusy = false;
    }
  }

  async function copyInvitationLink() {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      queueMessage = 'Invitation link copied.';
    } catch {
      queueMessage = 'Copy is unavailable. Select and copy the invitation link.';
    }
  }

  async function findOpponent() {
    if (!api || !signedIn) {
      openSignIn();
      return;
    }
    sessionVersion++;
    queueBusy = true;
    try {
      const version = sessionVersion;
      const result = await api.joinQueue(queuePool, queueMode);
      if (!signedIn || version !== sessionVersion) return;
      if (onlineSnapshot?.status === 'completed') resetGame();
      if (result.gameId && dismissedMatches.has(result.gameId)) {
        queueMessage = 'Searching for an opponent…';
        return;
      }
      queueMessage = result.gameId ? 'Opponent found. Loading game…' : 'Searching for an opponent…';
      if (result.gameId) {
        const matchVersion = sessionVersion;
        const snapshot = await api.getGame(result.gameId);
        if (!signedIn || matchVersion !== sessionVersion || snapshot.gameId !== result.gameId) return;
        applyOnlineSnapshot(snapshot);
        void connectLive(result.gameId);
        queueMessage = 'Matched. Game in progress.';
      }
    } catch (error) {
      queueMessage = error instanceof Error ? error.message : 'Unable to join matchmaking.';
    } finally {
      queueBusy = false;
    }
  }

  async function cancelQueue() {
    if (!api) return;
    sessionVersion++;
    queueBusy = true;
    try {
      await api.leaveQueue();
      queueMessage = 'Matchmaking cancelled.';
    } catch (error) {
      queueMessage = error instanceof Error ? error.message : 'Unable to cancel matchmaking.';
    } finally {
      queueBusy = false;
    }
  }

  async function submitOnlineMove(uci: string, expectedVersion: number) {
    if (!api || !onlineGameId || !signedIn || moveSubmission) return;
    const gameId = onlineGameId;
    const commandId = crypto.randomUUID();
    moveSubmission = commandId;
    try {
      await api.submitMove(gameId, { commandId, expectedVersion, uci });
      const snapshot = await api.getGame(gameId);
      if (onlineGameId === gameId && signedIn) applyOnlineSnapshot(snapshot);
    } catch (error) {
      if (onlineGameId === gameId) {
        queueMessage = error instanceof Error ? error.message : 'Move was not accepted by the server.';
        await refreshOnlineState();
      }
    } finally {
      if (moveSubmission === commandId) moveSubmission = null;
    }
  }

  async function saveProfile() {
    if (!api) return;
    try {
      profile = await api.updateProfile({
        username: profileUsername,
        displayName: profileDisplayName,
        countryCode: profileCountryCode || undefined,
        bio: profileBio,
        profileVisibility
      });
      editingProfile = false;
      accountError = '';
    } catch (error) {
      accountError = error instanceof Error ? error.message : 'Unable to save your profile.';
    }
  }

  async function openSignIn() {
    if (!clerk) {
      accountError = authLoading
        ? 'Authentication is still loading. Please try again in a moment.'
        : 'Sign-up is unavailable because Clerk did not initialize. Please reload the page.';
      return;
    }
    accountError = '';
    try {
      await clerk.openSignUp({
        fallbackRedirectUrl: window.location.href
      });
    } catch (error) {
      accountError = error instanceof Error ? error.message : 'Unable to open sign-up. Please check the Clerk production configuration and try again.';
    }
  }

  function openAccount() {
    clerk?.openUserProfile();
  }

  async function signOut() {
    await clerk?.signOut();
  }

  let perspective: 'white' | 'black' | 'auto' = 'auto';
  function setPerspective(value: typeof perspective) { perspective = value; }
  let sidebar: number | undefined;
  let settings: HTMLDialogElement;
  let noteEditor: HTMLDialogElement;
  let noteDraft = '';
  let mode: Mode = null;
  let arrowStart = '';
  let annotations = new Map<string, Marks>();
  $: displayedFen = reviewing ? position.fen() : fen;
  $: marks = (allowed ? annotations.get(displayedFen) : undefined) ?? emptyMarks();

  function clearSession() {
    invitation = null;
    sessionVersion++;
    if (onlineSnapshot?.status === 'completed') dismissedMatches.add(onlineSnapshot.gameId);
    annotations = new Map();
    mode = null;
    arrowStart = noteDraft = shareUrl = '';
    settings?.close();
    noteEditor?.close();
    shareDialog?.close();
    confirmResign?.close();
  }

  function storeMarks(value: Marks) {
    if (!allowed) return;
    annotations.set(displayedFen, value);
    annotations = annotations;
  }

  function setMode(value: Mode) {
    selected = null;
    arrowStart = '';
    mode = mode === value ? null : value;
  }

  function editNote() {
    noteDraft = marks.note;
    noteEditor.showModal();
  }

  $: annotationTools = [
    {label:'Highlight Squares', checked:mode === 'square', disabled:!allowed, run: () => setMode('square')},
    {label:'Edit Position Note', disabled:!allowed, run:editNote},
    {label:'Clear Position Annotations', disabled:!allowed || !(marks.note || marks.arrows.length || marks.squares.length),
      run: () => { storeMarks(emptyMarks()); setMode(null); }},
    {label:'Draw Move Arrows', checked:mode === 'arrow', disabled:!allowed, run: () => setMode('arrow')}
  ];
  let coordinates = true;
  $: blackPerspective = perspective === 'auto' ? Boolean(onlineSnapshot && onlineSnapshot.blackPlayerId === profile?.id) : perspective === 'black';
  $: undo = { label: 'Take Back Move', run: undoMove, disabled: Boolean(localOutcome) || timed || reviewing || !history.length || Boolean(onlineGameId) };
  function flipBoard() { perspective = blackPerspective ? 'white' : 'black'; }
  const flip = { label: 'Flip Board', run: flipBoard };
  function toggleAnalysis() { enabled = !enabled; }
  $: analysis = { label: 'Live Move Quality · Stockfish comparison', run: toggleAnalysis, disabled: !allowed, checked: allowed && enabled };
  $: local = { label: 'Local Two-Player Game', run: () => resetGame(), disabled: blocked };
  $: transport = [
    {label:'First Position', run: () => showMove(-1), disabled: !allowed || index < 0, shortcut:'Home'},
    {label:'Previous Move', run: () => showMove(index - 1), disabled: !allowed || index < 0, shortcut:'←'},
    {label:'Next Move', run: () => showMove(index + 1), disabled: !reviewing, shortcut:'→'},
    {label:'Latest Move', run: () => showMove(frames.length - 1), disabled: !reviewing, shortcut:'End'}
  ];
  $: online = {label:'Online Game…', run: () => {
    matchmaking.open = true;
    document.getElementById('queue-pool')?.focus();
  }, disabled:blocked};
  let matchmaking: HTMLDetailsElement;
  $: copyPgn = {label:'Copy PGN', run: () => void navigator.clipboard?.writeText(localPgn(game, localOutcome)), disabled:Boolean(onlineGameId) || !history.length};
  const copyPosition = {label:'Copy FEN', run:copyFen};
  $: showCoordinates = {label:'Show Coordinates', checked:coordinates, run: () => coordinates = !coordinates};
  function setControl(control: typeof nextControl) { nextControl = control; }
  $: timeControl = {
    label:'Time Control (next game)', disabled:blocked,
    choices: controls.map(control => ({label:control, checked:nextControl === control, run: () => setControl(control)}))
  };
  function share(key: 'pgn' | 'fen') {
    if (!allowed || (key === 'pgn' && onlineGameId)) return;
    const url = new URL('/share', window.location.origin);
    url.hash = new URLSearchParams({[key]: key === 'pgn' ? localPgn(game, localOutcome) : position.fen()}).toString();
    shareUrl = url.href;
    shareDialog.showModal();
  }

  $: resignCommand = {label:'Resign…', run: () => confirmResign.showModal(),
    disabled: Boolean(!history.length || onlineGameId || reviewing || localOutcome || (fen && game.isGameOver()))};
  $: menus = {
    File: [local, online, null,
      {label:'Share Game…', run: () => share('pgn'), disabled:copyPgn.disabled},
      {label:'Share Position…', run: () => share('fen'), disabled:!allowed}, null, ...(signedIn ? [] : [{label:'Join / Sign in…', run:openSignIn, disabled:authLoading}, null]), {label:'Settings…', run: () => settings.showModal()}],
    Edit: [undo, null, copyPgn, copyPosition],
    Game: [local, timeControl, null, undo, resignCommand, null, online,
      {label:'Federation Tournaments…', run: () => window.location.assign('/tournaments')}],
    View: [flip, showCoordinates, null, ...(['auto','white','black'] as const).map(value => ({
      label: value === 'auto' ? 'Automatic Perspective' : value === 'white' ? 'White at Bottom' : 'Black at Bottom',
      checked: perspective === value, run: () => setPerspective(value)
    })), null, ...transport],
    Analysis: [analysis, null, ...annotationTools],
    'New Game': [local, timeControl, null, online]
  };

  function navigate(event: KeyboardEvent) {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ||
        (event.target as Element)?.closest?.('input,textarea,select,dialog,[contenteditable],.commands,.cl-modalContent')) return;
    const action = transport[['Home','ArrowLeft','ArrowRight','End'].indexOf(event.key)];
    if (action && !action.disabled && (event.target === document.body || (event.target as Element)?.closest?.('.play-layout'))) {
      event.preventDefault();
      action.run();
    }
  }

  $: board = fen ? (() => {

    const ranks = position.board();
    const displayRanks = blackPerspective ? [...ranks].reverse() : ranks;
    return displayRanks.flatMap((rank, row) => {
      const displayFiles = blackPerspective ? [...rank].reverse() : rank;
      return displayFiles.map((piece, col) => {
        const square = blackPerspective
          ? `${files[7 - col]}${row + 1}`
          : `${files[col]}${8 - row}`;
        return {
          square,
          symbol: piece ? glyphs['b' + piece.type] : '',
          piece: piece ? glyphs[`${piece.color}${piece.type}`] : '',
          color: piece?.color,
          dark: (row + col) % 2 === 1,
          active: selected === square,
          recent: highlight?.from === square || highlight?.to === square
        };
      });
    });
  })() : [];

  $: status = fen ? (
    reviewing ? index < 0 ? 'Starting position' : 'Reviewing move ' + (index + 1) : completed
      ? 'Game over' + (onlineSnapshot?.result ? ' · ' + onlineSnapshot.result : '')
      : localOutcome ? localOutcome.message
      : game.isCheckmate()
      ? 'Checkmate'
      : game.isDraw()
        ? 'Draw'
        : game.isCheck()
          ? 'Check'
          : game.turn() === 'w' ? 'White to move.' : 'Black to move.'
  ) : 'White to move';

  function chooseSquare(square: string) {
    if (allowed && mode) {
      if (mode === 'square') storeMarks(toggleSquare(marks, square));
      else if (!arrowStart) arrowStart = square;
      else {
        storeMarks(drawArrow(marks, arrowStart, square));
        arrowStart = '';
      }
      return;
    }
    if (reviewing) return;
    if (onlineGameId) {
      if (!onlineSnapshot || onlineSnapshot.status !== 'active' || !profile || !signedIn || moveSubmission) return;
      const color = onlineSnapshot.whitePlayerId === profile.id ? 'w'
        : onlineSnapshot.blackPlayerId === profile.id ? 'b' : null;
      if (!color) return;
      const target = game.get(square as Square);
      if (game.turn() !== color) {
        if (!liveConnected) return;
        if (target?.color === color) {
          selected = selected === square ? null : square;
          return;
        }
        if (selected && game.get(selected as Square)?.color === color) {
          premove = { gameId: onlineGameId, playerId: profile.id, color, version: onlineVersion,
            ply: onlineSnapshot.moves.length, from: selected as Square, to: square as Square };
        }
        selected = null;
        return;
      }
      if (target?.color === color) {
        selected = selected === square ? null : square;
        return;
      }
      if (selected) {
        try {
          const preview = new Chess(game.fen());
          const move = preview.move({ from: selected, to: square, promotion: 'q' });
          void submitOnlineMove(move.from + move.to + (move.promotion ?? ''), onlineVersion);
        } catch { /* Illegal move: wait for a new selection. */ }
      }
      selected = null;
      return;
    }
    const spent = updateBlitz();
    if (game.isGameOver() || localOutcome) return;
    const target = game.get(square as Square);

    if (selected) {
      try {
        const move = game.move({ from: selected, to: square, promotion: 'q' });
        if (timed) {
          if (move.color === 'w') whiteClockMs -= spent;
          else blackClockMs -= spent;
          clockSyncedAt = clockNow = performance.now();
        }
        frames = [...frames, { before: move.before, after: move.after, uci: move.lan }];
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

  function resetGame(skipInvitationRevoke = false) {
    if (!skipInvitationRevoke && api && onlineGameId && onlineSnapshot?.status === 'waiting') {
      void api.revokeInvitation(onlineGameId).catch(() => {});
    }
    liveSocket?.close();
    liveSocket = null;
    liveConnected = false;
    premove = null;
    moveSubmission = null;
    clearSession();
    onlineGameId = null;
    onlineSnapshot = null;
    onlineVersion = 0;
    localOutcome = null;
    localControl = nextControl;
    whiteClockMs = blackClockMs = localControl === 'Untimed' ? 600_000 : 300_000;
    clockSyncedAt = Date.now();
    clockNow = clockSyncedAt;
    timeoutClaimPending = false;
    lastTimeoutClaimAt = 0;
    inviteLink = '';
    queueMessage = '';
    game.reset();
    selected = null;
    frames = [];
    review = null;
    history = [];
    lastMove = null;
    fen = game.fen();
  }

  function undoMove() {
    setMode(null);
    const move = game.undo();
    if (!move) return;
    frames = frames.slice(0, -1);
    history = history.slice(0, -1);
    lastMove = null;
    selected = null;
    fen = game.fen();
  }

  function copyFen() {
    void navigator.clipboard?.writeText(position.fen());
  }
</script>

<svelte:head>
  {#if CLERK_FRONTEND_API}
    <link rel="preconnect" href={`https://${CLERK_FRONTEND_API}`} crossorigin="anonymous" />
    <link rel="dns-prefetch" href={`https://${CLERK_FRONTEND_API}`} />
  {/if}
  <title>Epsilon Chess — Play</title>
</svelte:head>

<svelte:window onkeydown={navigate}/>
<div class="app-shell play" style:--top-height={topHeight + 'px'}>
  <dialog bind:this={confirmResign} aria-label="Resign this game?">
    <h2>Resign this game?</h2>
    <p>Resigning ends the game and cannot be undone.</p>
    <button class="account-button" onclick={() => confirmResign.close()}>Cancel</button>
    <button class="account-button destructive" onclick={resign}>Resign</button>
  </dialog>
  <dialog bind:this={shareDialog} aria-label="Share link">
    <label>Share link<input readonly value={shareUrl} onfocus={event => event.currentTarget.select()}/></label>
    <p>Anyone with this link can see the shared chess data. Private notes are excluded.</p>
    <button class="account-button" onclick={() => shareDialog.close()}>Done</button>
  </dialog>
  <dialog bind:this={noteEditor} aria-label="Edit Position Note">
    <label>Position note<textarea bind:value={noteDraft} rows="5" maxlength="4000"></textarea></label>
    <button class="account-button" onclick={() => noteEditor.close()}>Cancel</button>
    <button class="account-button" onclick={() => { storeMarks({...marks,note:noteDraft}); noteEditor.close(); }}>Save</button>
  </dialog>
  <dialog bind:this={settings} aria-label="Settings">
    <h2>Settings</h2>
    <label><input type="checkbox" bind:checked={coordinates}/> Board coordinates</label>
    <label>Sidebar width · {sidebar ? sidebar + " px" : "Automatic"} <input type="range" min="280" max="400" value={sidebar ?? 310} oninput={e => sidebar = e.currentTarget.valueAsNumber}/></label>
    <button class="account-button" onclick={() => sidebar = undefined}>Automatic Width</button>
    <button class="account-button" onclick={() => settings.close()}>Done</button>
  </dialog>
  <header class="topbar" bind:offsetHeight={topHeight}>
    <Commands {menus} toolbar={[undo, flip, analysis]}/>
    {#if authLoading || signedIn}<div class="account-area">
      {#if authLoading}
        <span class="account-loading">Loading account…</span>
      {:else if signedIn}
        <span class="account-name"><UserRound size={14} /> {profile?.username ?? accountName}</span>
        <button class="account-button" onclick={() => editingProfile = !editingProfile}>Edit profile</button>
        <button class="account-button quiet" onclick={openAccount}>Account</button>
        <button class="account-button quiet" onclick={signOut}>Sign out</button>
      {/if}
    </div>{/if}
  </header>

  <main>

    {#if signedIn && editingProfile}
      <section class="profile-editor">
        <div><strong>Edit federation profile</strong><button class="account-button quiet" onclick={() => editingProfile = false}>Close</button></div>
        <label for="profile-username">Username</label>
        <input id="profile-username" bind:value={profileUsername} minlength="3" maxlength="24" pattern="[a-z0-9_]+" />
        <label for="profile-display-name">Display name</label>
        <input id="profile-display-name" bind:value={profileDisplayName} maxlength="40" />
        <label for="profile-country">Country code (optional)</label>
        <input id="profile-country" bind:value={profileCountryCode} maxlength="2" placeholder="NL" />
        <label for="profile-bio">Bio</label>
        <textarea id="profile-bio" bind:value={profileBio} maxlength="160" rows="2"></textarea>
        <label for="profile-visibility">Profile visibility</label>
        <select id="profile-visibility" bind:value={profileVisibility}>
          <option value="public">Public — visible in the federation</option>
          <option value="private">Private — hidden from public profiles</option>
        </select>
        <button class="account-button" onclick={saveProfile}>Save profile</button>
      </section>
    {/if}
    <div class="play-layout" style:--sidebar={sidebar ? sidebar + "px" : undefined}>
      <section class="board-column" aria-label="Chess board">
        <div class="game-status">{onlineSnapshot?.status === 'waiting' ? 'Private game · Waiting for opponent' : onlineGameId ? 'Online · ' + status + (completed ? '' : liveConnected ? ' · Live' : ' · Reconnecting') : status}</div>
        <div class="players"><span><UserRound size={12}/> White</span>{onlineSnapshot?.mode === 'rated' ? 'Rated' : onlineSnapshot?.mode === 'casual' ? 'Casual' : 'vs'}<span><UserRound size={12}/> Black</span></div>
        <div class="notation">
          {#if opening}Opening: <strong>{opening.name}</strong> · {opening.eco}
          {:else if !onlineGameId}Local Two-Player Game · {localControl}
          {:else}Online Game{/if}
        </div>
        <div class="board-tools">
          {#each annotationTools as tool, i}
            <button title={tool.label} aria-label={tool.label} aria-pressed={tool.checked}
              disabled={tool.disabled} onclick={tool.run}>
              <svelte:component this={[Grid, Notes, Eraser, Arrow][i]} size={12}/>
            </button>
          {/each}
        </div>
        <div class="board-frame">
          <div class="board">
            {#each board as cell (cell.square)}
              <button
                class:light={!cell.dark}
                class:dark={cell.dark}
                class:selected={cell.active || arrowStart === cell.square}
                class:marked={marks.squares.includes(cell.square)}
                class:recent={cell.recent}
                class="square"
                aria-label={`${cell.square} ${cell.piece || 'empty'}${badge && highlight?.to === cell.square ? ', ' + badge.label : ''}`}
                title={highlight?.to === cell.square ? badge?.explanation ?? book?.name : undefined}
                onclick={() => chooseSquare(cell.square)}
              >
                {#if cell.piece}
                  <span class:light-piece={cell.color === 'w'} class:dark-piece={cell.color === 'b'} class="piece">{cell.symbol}</span>
                {/if}
                {#if badge && highlight?.to === cell.square && cell.piece}
                  {#key current}
                    <span class="quality" aria-hidden="true">{symbols[badge.label]}</span>
                  {/key}
                {:else if book && highlight?.to === cell.square && cell.piece}
                  <span class="book" aria-hidden="true">▤</span>
                {/if}
                {#if coordinates && cell.square[0] === (blackPerspective ? 'h' : 'a')}
                  <span class="rank-label">{cell.square[1]}</span>
                {/if}
                {#if coordinates && cell.square[1] === (blackPerspective ? '8' : '1')}
                  <span class="file-label">{cell.square[0]}</span>
                {/if}
              </button>
            {/each}
            {#if marks.arrows.length}
              <svg class="annotations" aria-hidden="true" viewBox="0 0 8 8">
                <defs>
                  <marker id="arrow-tip" markerWidth="4" markerHeight="4" refX="2" refY="2" orient="auto">
                    <path d="M0 0 L4 2 L0 4 Z" fill="currentColor"/>
                  </marker>
                </defs>
                {#each marks.arrows as arrow}
                  <line {...arrowLine(arrow,blackPerspective)} marker-end="url(#arrow-tip)" stroke="currentColor" stroke-width=".12"/>
                {/each}
              </svg>
            {/if}
          </div>
        </div>
      </section>

      <aside class="side-panel">
        <div class="player-strip opponent" class:turn={!localOutcome && !completed && !game.isGameOver() && fen.split(" ")[1] === "b"}>
          <div class="avatar black"></div>
          <div class="player-info"><strong>Black</strong>{#if onlineSnapshot}<span>{onlineSnapshot.blackPlayerId === profile?.id ? 'You · Epsilon player' : 'Opponent'}</span>{/if}</div>
          <span class="clock">{onlineGameId || timed ? formatClock(remainingBlack) : '—'}</span>
        </div>

        <div class="player-strip" class:turn={!localOutcome && !completed && !game.isGameOver() && fen.split(" ")[1] === "w"}>
          <div class="avatar white"></div>
          <div class="player-info"><strong>White</strong>{#if onlineSnapshot}<span>{onlineSnapshot.whitePlayerId === profile?.id ? 'You · Epsilon player' : 'Opponent'}</span>{/if}</div>
          <span class="clock">{onlineGameId || timed ? formatClock(remainingWhite) : '—'}</span>
        </div>
        <div class="control-caption">{onlineGameId ? 'Online' : localControl}</div>
        <div class="details">
        <div class="move-section">
          <div class="section-title"><span>Move History</span><span>{history.length} ply</span></div>
        <div class="transport">
          {#each transport as action, i}
            <button disabled={action.disabled} onclick={action.run} aria-label={action.label} title={action.label + ' (' + action.shortcut + ')'}>
              <svelte:component this={[First, Previous, Next, Latest][i]} size={12}/>
            </button>
          {/each}
        </div>
          {#if history.length === 0}
            <p class="empty-state">Your moves will appear here.</p>
          {:else}
            <ol class="move-list">
              {#each Array.from({ length: Math.ceil(history.length / 2) }) as _, i}
                <li>
                  <span>{String(i + 1).padStart(2, '0')}</span>
                  {#each [i * 2, i * 2 + 1] as ply}
                    {@const rating = allowed && enabled ? frames[ply]?.badge : undefined}
                    {#if history[ply] && allowed}
                      <button class="review-move" aria-current={index === ply ? 'step' : undefined}
                        title={rating?.explanation} aria-label={history[ply] + (rating ? ', ' + rating.explanation : bookMoves[ply] ? ', book move' : '')}
                        onclick={() => showMove(ply)}>
                        {history[ply]} {#if rating}{symbols[rating.label]}{:else if bookMoves[ply]}<small aria-hidden="true">▤</small>{/if}
                      </button>
                    {:else}
                      <strong>{history[ply] ?? ''}</strong>
                    {/if}
                  {/each}
                  {#if badge && Math.floor(index / 2) === i}
                    <div class="move-explanation">{history[index]} · {badge.explanation}</div>
                  {/if}
                </li>
              {/each}
            </ol>
          {/if}
        </div>
        {#if allowed}
          {#if reviewing}
            <button class="text-action" onclick={() => showMove(frames.length - 1)}>Resume Live Game</button>
          {/if}
          <div class="quality-note" aria-live="polite">
            {#if enabled && current}
              {badge?.explanation ?? (pending ? 'Analyzing…' : 'No reliable comparison available.')}
            {/if}
          </div>
        {/if}
        {#if premove}
          <div class="board-actions" aria-live="polite">
            <span>Premove: {premove.from} → {premove.to}</span>
            <button class="text-action" onclick={() => { premove = null; selected = null; }}>Cancel premove</button>
          </div>
        {/if}
        <details bind:this={matchmaking} open={Boolean(invitation || queueMessage || inviteLink || onlineGameId || (accountError && PUBLIC_CLERK_PUBLISHABLE_KEY))} class:active-online={Boolean(invitation || onlineGameId || queueMessage || inviteLink)}>
          <summary>Online Play</summary>
        <div class="matchmaking">
          {#if invitation}
            <section class="invitation" aria-label="Private game invitation">
              <strong>Private game invitation</strong>
              {#if invitation.terms}
                {@const terms = invitation.terms}
                <p>{terms.mode === 'rated' ? 'Rated · affects your Glicko-2 rating' : 'Casual · no rating change'} · {terms.ratingPool}</p>
                <p>White (host) · {terms.whitePlayerId}<br />Black (you) · {terms.blackPlayerId}</p>
                <p>Each player starts with {terms.initialClockMs / 1000} seconds and gains {terms.incrementMs / 1000} seconds per move.</p>
                <p>Starting FEN · <code>{terms.initialFen}</code></p>
                <p>Game · {terms.gameId}</p>
                <p role="status">{invitation.accepting ? 'Joining game…' : 'Accepting starts the game and clock. Disconnecting does not pause play.'}</p>
              {:else}
                <p role="status">Loading invitation terms…</p>
              {/if}
              <div class="queue-actions">
                <button class="account-button quiet" onclick={() => invitation = null} disabled={invitation.accepting}>Cancel invitation</button>
                <button class="account-button" onclick={acceptInvitation} disabled={!invitation.terms || invitation.accepting}>Accept and play</button>
              </div>
            </section>
          {:else}
            {#if !signedIn}<button class="account-button" onclick={openSignIn}>Join / Sign in</button>{/if}
            <div class="section-title"><span>FIND AN OPPONENT</span><span>EPSILON NETWORK</span></div>
            <label for="queue-pool">Time control</label>
            <select id="queue-pool" bind:value={queuePool} disabled={blocked}>
              <option value="bullet">Bullet · 1+0</option>
              <option value="blitz">Blitz · 5+0</option>
              <option value="rapid">Rapid · 10+0</option>
              <option value="classical">Classical · 90+30</option>
            </select>
            <label for="queue-mode">Game type</label>
            <select id="queue-mode" bind:value={queueMode} disabled={blocked}>
              <option value="casual">Casual</option>
              <option value="rated">Rated</option>
            </select>
            <p class="mode-note">
              {#if (onlineSnapshot?.mode ?? queueMode) === 'rated'}
                Rated games update your Glicko-2 rating. Online takebacks and hints are disabled. Disconnects do not pause clocks; the opponent can claim a timeout when your clock expires.
              {:else}
                Casual games do not change ratings. Online takebacks and hints are currently disabled. Disconnects do not pause clocks; the opponent can claim a timeout when your clock expires.
              {/if}
            </p>
            <div class="queue-actions">
              <button class="account-button" onclick={findOpponent} disabled={blocked}>Find opponent</button>
              <button class="account-button quiet" onclick={createInvitation} disabled={blocked}>Invite a friend</button>
              <button class="account-button quiet" onclick={cancelQueue} disabled={queueBusy || inviteBusy}>Cancel</button>
            </div>
            {#if inviteLink}
              <div class="invite-share">
                <label for="invite-link">Private invitation link</label>
                <input id="invite-link" readonly value={inviteLink} onfocus={(event) => event.currentTarget.select()} />
                <button class="account-button quiet" onclick={copyInvitationLink}>Copy link</button>
                <button class="account-button quiet" onclick={revokeInvitation} disabled={inviteBusy}>Revoke invitation</button>
              </div>
            {/if}
            {#if onlineSnapshot?.status === 'waiting'}<p class="queue-message">Waiting for your opponent to accept the invitation. Your clock has not started.</p>{/if}
          {/if}
          {#if queueMessage}<p class="queue-message" role="status">{queueMessage}</p>{/if}
        </div>
    {#if accountError}
      <p class="account-message" role="status">{accountError}</p>
    {:else if signedIn && apiConnected}
      <p class="account-message connected" role="status"><ShieldCheck size={14} /> Signed in to the Epsilon Chess federation as {profile?.username ?? accountName}.</p>
    {:else if signedIn}
      <p class="account-message" role="status">Signed in with Clerk. Connecting to Epsilon Chess Online…</p>
    {/if}

        <div class="panel-footer">
          <div class="engine-label"><span class="engine-dot"></span> EPSILON FEDERATION</div>
          <p>Clerk secures your account. Epsilon Chess owns your player profile, games, ratings, matchmaking, and tournaments. Online games are validated by Epsilon Engine on the server.</p>
          {#if signedIn}
            <div class="rating-list">
              <div class="section-title"><span>YOUR RATINGS</span><span>Glicko-2</span></div>
              {#if ratings.length === 0}
                <p class="empty-state">No rated games yet. Your separate time-control ratings will appear after your first rated result.</p>
              {:else}
                {#each ratings as rating (rating.pool)}
                  <div class="rating-row"><span>{rating.pool}</span><strong>{Math.round(rating.rating)}</strong><small>{rating.provisional ? 'Provisional' : 'Established'} · RD ±{Math.round(rating.deviation)}</small></div>
                {/each}
              {/if}
              <div class="rating-history">
                <div class="rating-history-heading">
                  <div><strong>Rating history</strong><small>Glicko-2 · separate from engine Elo</small></div>
                  <select aria-label="Rating history time control" bind:value={selectedRatingPool}>
                    <option value="bullet">Bullet</option>
                    <option value="blitz">Blitz</option>
                    <option value="rapid">Rapid</option>
                    <option value="classical">Classical</option>
                  </select>
                </div>
                {#if selectedRatingHistory.length === 0}
                  <p class="empty-state">No {selectedRatingPool} rating history yet.</p>
                {:else}
                  <svg class="rating-chart" viewBox="0 0 640 220" role="img" aria-label={selectedRatingPool + ' Glicko-2 rating history'}>
                    <line x1="18" y1="30" x2="622" y2="30" />
                    <line x1="18" y1="180" x2="622" y2="180" />
                    <text x="18" y="20">{ratingChartBounds.max}</text>
                    <text x="18" y="205">{ratingChartBounds.min}</text>
                    {#if ratingChartPoints.length > 1}
                      <polyline points={ratingChartLine} />
                    {/if}
                    {#each ratingChartPoints as point, i}
                      <circle cx={point.x} cy={point.y} r="4"><title>{point.rating}</title></circle>
                    {/each}
                  </svg>
                  <ol class="rating-history-events">
                    {#each [...selectedRatingHistory].reverse().slice(0, 5) as event (event.gameId)}
                      <li><span>{formatRatingDate(event.createdAt)}</span><strong>{event.ratingAfter}</strong><b class:positive={event.delta > 0} class:negative={event.delta < 0}>{event.delta > 0 ? '+' : ''}{event.delta}</b></li>
                    {/each}
                  </ol>
                {/if}
              </div>
            </div>
          {/if}
        </div>
        </details>
        </div>
      </aside>
    </div>

    <footer><a href="/tournaments">Tournaments</a><a href="https://epsilonchess.org">About Epsilon Chess</a></footer>
  </main>
</div>
