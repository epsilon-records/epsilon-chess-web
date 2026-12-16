# Epsilon Chess Web

The browser client for Epsilon Chess, built with **SvelteKit, Svelte 5, and TypeScript**.

## Architecture

- **Web client:** SvelteKit. Owns presentation, interaction, and transport to the online service.
- **Online authority:** [epsilon-chess-online](https://github.com/epsilon-records/epsilon-chess-online), a Rust/Axum service backed by PostgreSQL.
- **Chess rules:** Epsilon Engine on the server. The browser may use `chess.js` for local interaction and previews, but server responses remain authoritative for online games.
- **Deployment target:** `play.epsilonchess.org`.

The client does not persist access tokens. The API client accepts a short-lived OIDC access-token provider so the identity provider can be integrated without coupling the UI to a specific vendor.

## Current status

The initial UI is a responsive local-board preview. The typed HTTP client is prepared for the authenticated game-session API currently under development in the online repository. Online sign-in and live multiplayer are not enabled yet.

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

Set `PUBLIC_API_BASE_URL` to the Rust service URL when running against a local or deployed backend. The backend must allow the web origin through its CORS policy before browser requests can be made.

## API boundary

The typed client targets these authenticated endpoints:

- `GET /v1/me`
- `POST /v1/games`
- `GET /v1/games/{gameId}`
- `POST /v1/games/{gameId}/moves`

Game creation and move submission follow the contract documented in the online service. Move commands carry a UUID command ID and expected game version; retries must reuse the same command ID. The server validates moves, clocks, and results.
