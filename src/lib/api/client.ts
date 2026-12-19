export interface PlayerProfile {
  id: string;
  username: string;
  displayName: string;
  countryCode: string | null;
  bio: string;
  profileVisibility: 'public' | 'private';
}

export interface PlayerRating {
  pool: 'bullet' | 'blitz' | 'rapid' | 'classical';
  ratingSystem: string;
  rating: number;
  deviation: number;
  volatility: number;
  ratedGames: number;
  provisional: boolean;
  lastRatedAt: string | null;
}

export interface RatingHistoryEvent {
  gameId: string;
  pool: 'bullet' | 'blitz' | 'rapid' | 'classical';
  ratingSystem: string;
  ratingBefore: number;
  ratingAfter: number;
  delta: number;
  createdAt: string;
}

export interface PublicPlayerProfile {
  username: string;
  displayName: string;
  countryCode: string | null;
  bio: string;
  createdAt: string;
}

export const onlineClocks = {
  bullet: { initialClockMs: 60_000, incrementMs: 0 },
  blitz: { initialClockMs: 300_000, incrementMs: 0 },
  rapid: { initialClockMs: 600_000, incrementMs: 0 },
  classical: { initialClockMs: 5_400_000, incrementMs: 30_000 }
};

export interface QueueStatus {
  initialClockMs: number | null;
  incrementMs: number | null;
  queued: boolean;
  pool: string | null;
  mode: string | null;
  queuedAt: string | null;
  gameId: string | null;
}

export interface GameInvitation {
  gameId: string;
  token: string;
  expiresAt: string;
}

export interface InvitationTerms {
  gameId: string;
  whitePlayerId: string;
  blackPlayerId: string;
  mode: 'casual' | 'rated';
  ratingPool: string;
  initialFen: string;
  initialClockMs: number;
  incrementMs: number;
}

export interface WebSocketTicket {
  ticket: string;
  expiresAt: string;
}

export interface Tournament {
  id: string;
  slug: string;
  name: string;
  description: string;
  format: 'swiss' | 'round_robin';
  pool: 'bullet' | 'blitz' | 'rapid' | 'classical';
  mode: 'casual' | 'rated';
  initialClockMs: number;
  incrementMs: number;
  maxPlayers: number;
  status: string;
  roundsTotal: number;
  currentRound: number;
  startsAt: string | null;
  createdBy: string;
  createdAt: string;
}

export interface TournamentEntry {
  playerId: string;
  username: string;
  displayName: string;
  score: number;
  seed: number | null;
  status: string;
}

export interface TournamentPairing {
  id: string;
  roundNumber: number;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  gameId: string | null;
  result: string | null;
}

export interface GameMove {
  ply: number;
  playerId: string;
  uci: string;
  san: string;
  fenAfter: string;
  clockRemainingMs: number;
  gameVersion: number;
}

export interface GameSnapshot {
  gameId: string;
  status: string;
  mode: string;
  version: number;
  initialFen: string;
  currentFen: string;
  whitePlayerId: string;
  blackPlayerId: string | null;
  whiteClockMs: number;
  blackClockMs: number;
  incrementMs: number;
  result: string | null;
  moves: GameMove[];
}

export interface CreateGameInput {
  opponentPlayerId: string;
  mode: 'casual' | 'rated';
  initialClockMs: number;
  incrementMs?: number;
  startFen?: string;
}

export interface SubmitMoveInput {
  commandId: string;
  expectedVersion: number;
  uci: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Thin typed client for Epsilon Chess Online.
 * The caller supplies a short-lived OIDC access token; this module never
 * persists credentials or decides game state.
 */
export class EpsilonChessApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string | null>
  ) {}

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await this.getAccessToken();
    const response = await fetch(new URL(path, this.baseUrl), {
      ...init,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers
      }
    });

    if (!response.ok) {
      let code: string | undefined;
      try {
        code = (await response.json() as { error?: string }).error;
      } catch {
        // Preserve the HTTP status when the server does not return JSON.
      }
      throw new ApiError(code ?? `Request failed (${response.status})`, response.status, code);
    }

    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
  }

  listTournaments(): Promise<Tournament[]> {
    return this.request('/v1/tournaments');
  }

  createTournament(input: {
    slug: string;
    name: string;
    description?: string;
    format: 'swiss' | 'round_robin';
    pool: 'bullet' | 'blitz' | 'rapid' | 'classical';
    mode: 'casual' | 'rated';
    initialClockMs: number;
    incrementMs?: number;
    maxPlayers: number;
    roundsTotal: number;
  }): Promise<Tournament> {
    return this.request('/v1/tournaments', { method: 'POST', body: JSON.stringify(input) });
  }

  joinTournament(tournamentId: string): Promise<void> {
    return this.request(`/v1/tournaments/${encodeURIComponent(tournamentId)}/join`, { method: 'POST' });
  }

  startTournament(tournamentId: string): Promise<Tournament> {
    return this.request(`/v1/tournaments/${encodeURIComponent(tournamentId)}/start`, { method: 'POST' });
  }

  nextTournamentRound(tournamentId: string): Promise<Tournament> {
    return this.request(`/v1/tournaments/${encodeURIComponent(tournamentId)}/next-round`, { method: 'POST' });
  }

  getTournamentEntries(slug: string): Promise<TournamentEntry[]> {
    return this.request(`/v1/tournaments/${encodeURIComponent(slug)}/entries`);
  }

  getTournamentPairings(slug: string): Promise<TournamentPairing[]> {
    return this.request(`/v1/tournaments/${encodeURIComponent(slug)}/pairings`);
  }

  getMyRatings(): Promise<PlayerRating[]> {
    return this.request('/v1/me/ratings');
  }

  getMyRatingHistory(): Promise<RatingHistoryEvent[]> {
    return this.request('/v1/me/ratings/history');
  }

  getPlayerRatingHistory(username: string): Promise<RatingHistoryEvent[]> {
    return this.request(`/v1/players/${encodeURIComponent(username)}/ratings/history`);
  }

  getCurrentPlayer(): Promise<PlayerProfile> {
    return this.request('/v1/me');
  }

  updateProfile(input: {
    username?: string;
    displayName?: string;
    countryCode?: string;
    bio?: string;
    profileVisibility?: 'public' | 'private';
  }): Promise<PlayerProfile> {
    return this.request('/v1/me/profile', {
      method: 'PATCH',
      body: JSON.stringify(input)
    });
  }

  getPlayer(username: string): Promise<PublicPlayerProfile> {
    return this.request(`/v1/players/${encodeURIComponent(username)}`);
  }

  createWebSocketTicket(): Promise<WebSocketTicket> {
    return this.request('/v1/ws-ticket', { method: 'POST' });
  }

  getQueueStatus(): Promise<QueueStatus> {
    return this.request('/v1/matchmaking/queue');
  }

  joinQueue(pool: 'bullet' | 'blitz' | 'rapid' | 'classical', mode: 'casual' | 'rated'): Promise<QueueStatus> {
    return this.request('/v1/matchmaking/queue', {
      method: 'POST',
      body: JSON.stringify({ pool, mode, ...onlineClocks[pool] })
    });
  }

  async leaveQueue(): Promise<void> {
    await this.request<void>('/v1/matchmaking/queue', { method: 'DELETE' });
  }

  createInvitation(input: {
    mode: 'casual' | 'rated';
    initialClockMs: number;
    incrementMs?: number;
    expiresInHours?: number;
  }): Promise<GameInvitation> {
    return this.request('/v1/invitations', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  }

  previewInvitation(token: string): Promise<InvitationTerms> {
    return this.request('/v1/invitations/preview', {
      method: 'POST',
      body: JSON.stringify({ token })
    });
  }

  acceptInvitation(token: string, terms: InvitationTerms): Promise<{ gameId: string }> {
    return this.request('/v1/invitations/accept', {
      method: 'POST',
      body: JSON.stringify({ token, terms })
    });
  }

  revokeInvitation(gameId: string): Promise<void> {
    return this.request<void>(`/v1/invitations/${encodeURIComponent(gameId)}`, { method: 'DELETE' });
  }

  async createGame(input: CreateGameInput): Promise<{ gameId: string }> {
    return this.request('/v1/games', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  }

  getGame(gameId: string): Promise<GameSnapshot> {
    return this.request(`/v1/games/${encodeURIComponent(gameId)}`);
  }

  submitMove(gameId: string, input: SubmitMoveInput): Promise<unknown> {
    return this.request(`/v1/games/${encodeURIComponent(gameId)}/moves`, {
      method: 'POST',
      body: JSON.stringify(input)
    });
  }

  claimTimeout(gameId: string): Promise<unknown> {
    return this.request(`/v1/games/${encodeURIComponent(gameId)}/claim-timeout`, {
      method: 'POST'
    });
  }
}
