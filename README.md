# Epsilon Chess Web

The browser client for Epsilon Chess, built with **SvelteKit, Svelte 5, and TypeScript**.

## Architecture

- **Web client:** SvelteKit. Owns presentation, interaction, and transport to the online service.
- **Online authority:** [epsilon-chess-online](https://github.com/epsilon-records/epsilon-chess-online), a Rust/Axum service backed by PostgreSQL.
- **Chess rules:** Epsilon Engine on the server. The browser may use `chess.js` for local interaction and previews, but server responses remain authoritative for online games.
- **Deployment target:** `play.epsilonchess.org`.

Clerk authenticates Epsilon Chess accounts. The browser requests short-lived session JWTs from Clerk using the `epsilon-chess-online` JWT template and sends them as bearer tokens to the Rust API. Tokens remain in Clerk-managed in-memory/session handling; the app does not write tokens to localStorage.

## Current status

The browser client includes Clerk sign-in, Epsilon federation profile editing and privacy controls, Glicko-2 rating summaries, a local preview board, Epsilon matchmaking, authenticated WebSocket updates with polling fallback, a tournament listing/hosting page, and a read-only PGN/FEN replay page at `/share`. Matchmaking, authoritative games, ratings, pairings, and standings are served by the Rust backend. The backend must be deployed and configured before online play is available.

## Development

Requirements: Node.js 22.17+ and npm.

```sh
npm install
cp .env.example .env
npm run dev
```

Validation:

```sh
npm run check
npm run build
```

Set `PUBLIC_API_BASE_URL` and `PUBLIC_CLERK_PUBLISHABLE_KEY` in the local environment and Netlify deployment. Configure a Clerk JWT template named `epsilon-chess-online` with `aud: "epsilon-chess-online"`. Configure the backend's Clerk issuer, JWKS URL, audience, allowed `azp` origins, and CORS origins. The Clerk secret key is not required in the browser and must never be exposed as a public environment variable.

## API boundary

The typed client targets these authenticated endpoints:

- `GET /v1/me`
- `POST /v1/games`
- `GET /v1/games/{gameId}`
- `POST /v1/games/{gameId}/moves`

Game creation and move submission follow the contract documented in the online service. Move commands carry a UUID command ID and expected game version; retries must reuse the same command ID. The server validates moves, clocks, and results.

## Federation behavior

- Clerk owns authentication and session management only.
- Epsilon's Rust API owns player profiles, usernames, matchmaking, games, and ratings.
- The web app never contacts Lichess or Chess.com.
- Matchmaking queues by pool and casual/rated mode; new joins request bullet 1+0, blitz 5+0, rapid 10+0, or classical 90+30. New 30+0 invitations remain rapid.


Ranked games update Glicko-2 ratings; casual games do not. Online games disable takebacks and hints. Disconnects do not pause clocks: remaining time is calculated by the server, and the connected opponent can claim a timeout after the active clock expires.

The player panel shows separate Glicko-2 ratings by time-control pool, including provisional status and rating deviation (RD). The rating-history chart plots immutable per-game rating changes for the selected pool. These federation ratings are distinct from Epsilon Engine strength/Elo benchmarks.

### Optional move quality

Enable **Live move quality** on the local board or after an online game completes.
Select a move to review its position and comparison. Return to the latest move to play.
One browser worker compares all legal moves at depth 5 from the mover's perspective.
These shallow comparisons can miss tactics. They never select moves or send positions
to a service. Forced moves, incomplete searches and timeouts show no badge.
Book stays hidden until verified opening data is available. Great requires a
non-losing best move with forced mate against every alternative. Brilliant requires
a best non-capturing queen sacrifice scored as mate in two. Every legal reply must
take the queen and allow mate in one.

The comparison worker is the unmodified stockfish.js 10.0.2 JavaScript build,
copyright the Stockfish authors and contributors, distributed under GPLv3.
[Corresponding source and build instructions](https://github.com/niklasf/stockfish.js/tree/e105072e84cf8ee5dd5219e2c5be29c3b8bf8a5a)
and [license](https://github.com/niklasf/stockfish.js/blob/e105072e84cf8ee5dd5219e2c5be29c3b8bf8a5a/Copying.txt).
