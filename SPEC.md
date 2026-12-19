# Epsilon Chess Web

This reconstruction spec describes the tracked browser client at local `origin/main` **b5ef653c8d30cf763fb36d51f8ae8f6aceab588e**. The baseline has no separate SPEC.md. Use `AGENTS.md` for project decisions, `README.md` for integration intent and the implementation and tests below for observable behavior. Deployment, provider settings, service availability and CI results are external and unverified.

## Scope and ownership

The SvelteKit client renders a two-sided local chessboard, connects players to the Epsilon federation, hosts tournament controls and replays shared chess data. Clerk manages identity. The separate epsilon-chess-online Rust/Axum service and PostgreSQL own player data, authorization, matchmaking, invitations, games, clocks, results, Glicko-2 ratings and competitions. The server's native GPLv3 Epsilon Engine decides online chess legality. Preserve its explainable design. Use chess.js for local rules, replay and previews and Stockfish only for optional comparisons. There are no calls to Lichess or Chess.com.

Only three page routes exist. No browser backend, database, standalone public profile, share-link generator, single-player AI opponent or native mobile app ships here. Coaching, reasoning traces, MCP, engine strength benchmarks and automated versioned releases are project priorities outside this implementation. Mobile development is deferred. Federation ratings and engine Elo are separate measures.

## Shell, assets and access

`src/app.html` sets English, UTF-8, device viewport, dark theme color, the description “Epsilon Chess — thoughtful chess, beautifully played.” and hover preloading. `src/routes/+layout.svelte` imports `src/routes/styles.css` globally. Tournament and replay pages add scoped styles. Keep the following visual and interaction cues.

- Play and Tournaments use the ε EPSILON CHESS home link, labelled main navigation with active underline, Play, Tournaments, external About at https://epsilonchess.org and account controls. Titles use “Epsilon Chess — Play” and “Epsilon Chess — Tournaments”. Replay uses its own header and title.
- Use dark green-black surfaces (#171a17, #202420), light text, muted sage borders and accents, rounded panels, small uppercase section labels, Inter with system fallbacks, Georgia for the mark, Unicode chess pieces and Lucide Svelte icons. No tracked static image or font pack is required. Preserve glyph fallback, white/black contrast, selection and last-move highlights. Rank labels follow file a and file labels follow rank 1.
- Play has a 68px desktop bar and centered 1200px main area. Lead directly with the board and side panel, up to 680px and at least 260px respectively, with a 30px gap. Use a framed square 8×8 grid (#e7e6d9 and #78906f). At ≤820px stack board above panel. At ≤640px wrap header and actions, give account controls a row and Copy FEN full width. At ≤520px reduce padding, scale pieces and hide the account name. Global body minimum width is 320px.
- Tournament list and host form sit side by side above a two-column detail section. Both grids stack at ≤820px. At ≤520px compact navigation and pairings, hide account text and wrap cards. Replay uses a darker 1180px shell, up to 700px board (#dce4d0 and #718667) and 300px sidebar. At ≤850px stack and use 16px shell padding.
- Preserve native keyboard-operable buttons, labelled inputs, disabled states, 2px focus-visible outlines on controls, wrapping actions and dark select menus. Play squares are individual buttons named by algebraic coordinate and glyph or “empty”, with badge label when applicable. Replay squares are noninteractive divs with similar labels. No arrow-key board navigation is implemented.
- Use status regions for account, queue and tournament messages, polite live regions for comparison and premove, current-step semantics for review, labelled replay navigation and a named SVG chart backed by textual results. Hide redundant badge art from assistive technology. Animate its entrance for 160ms only with no motion preference. These are implementation details, without a claim of accessibility certification.

## Play at `/`

Source is `src/routes/+page.svelte`. State belongs to the mounted page. Black's strip and clock stay above the board and White's below, even when the signed-in Black player's board rotates 180°. Mark the player's strip “You” and the other “Opponent”. The side panel contains Current game, status, Find an opponent, Move history, federation ownership text and signed-in ratings. End with © 2026 EPSILON CHESS and “BUILT FOR THE LOVE OF THE GAME”.

### Local play and review

Start at the standard position, White at bottom, White to move, zero plies, “Your moves will appear here.” and two static 10:00 clocks. Click or activate a side-to-move piece then a destination. Another friendly target selects it. An illegal destination leaves the board unchanged. Auto-promote to queen. On success retain before/after FEN and coordinate move, highlight endpoints, append standard algebraic notation (SAN) in numbered White/Black pairs and update ply count. Status prioritizes review, checkmate, draw, check, then side to move. Stop local moves at game over.

Take back removes one ply when history exists and review is inactive. New game restores local starting state and clears history and review. Copy FEN writes the displayed position to the browser clipboard without confirmation. Selecting an earlier SAN button shows the position after that ply and blocks board moves. Selecting the last ply or Return to latest move resumes. Review works even with comparison off.

### Account and ratings

On mount, dynamically load Clerk JS with bundled Clerk UI. When decodable, use the public key's frontend host for preconnect and DNS prefetch. Show Loading account, Join / Sign in or the username and account actions. Join / Sign in opens Clerk's sign-up modal with current URL as fallback. Account opens Clerk's profile UI. Missing configuration, initialization failures, early modal requests and expired sessions surface messages. Local play remains usable.

On sign-in load profile, ratings and history together. Show connecting, connected with federation username, or an account error. Edit profile opens an inline editor. Username declares 3–24 lowercase letters, digits or underscores, display name up to 40 characters, optional country code up to two, bio up to 160 and public/private visibility. Save sends the fields, omitting empty country, adopts the returned profile and closes on success. Close hides without submitting. Save is a click handler, so the declared HTML constraints do not guarantee validation. The service enforces privacy and validity.

Show rounded rating and deviation (RD ±), provisional/established status per pool or an empty state. History defaults to blitz, falling back to the first returned rating pool if absent. Filter events by selected pool, plot ratingAfter in service order with equal horizontal spacing, center one point and connect multiple points. Bound the vertical axis using before and after values with the larger of 25 or 15% range as padding, rounded outward to tens. List the last five in reverse order with localized dates and signed changes, or show the pool-specific empty state. A poll observing active → completed refreshes ratings and history. Completion first applied by another path can miss that refresh.

Sign out clears profile, ratings, history, federation connection flag, selection and premove. It does not fully reset game, invitation or socket state. Unmount cancels comparison, unsubscribes, clears timers and closes the socket. Do not assume all outstanding async callbacks are isolated across sessions.

### Matchmaking, invitations and deep links

| Pool | Display | Initial milliseconds |
| --- | --- | ---: |
| bullet | 1+0 | 60000 |
| blitz | 5+0 | 300000 |
| rapid | 10+0 | 600000 |
| classical | 90+30 | 5400000 |

Default to blitz and casual. Explain that rated games affect Glicko-2, casual games leave ratings unchanged, online hints and takebacks are disabled and clocks continue through disconnects. Find opponent and Invite a friend prompt guests to authenticate. Disable both and Cancel during queue or invitation operations. An online game ID locks pool, mode, Find, Invite, New game and Take back, including after completion. Cancel targets the queue only. There is no dedicated resign or exit-completed-game action.

- Find sends pool, mode, initialClockMs and incrementMs. Legacy classical searches need an explicit new join. Preserve previously matched games. Show searching until a game ID arrives immediately or via polling, then fetch the game and connect live. Cancel leaves matchmaking and reports cancellation. Idle queue polling clears an obsolete searching message.
- Invite requests the selected mode and preset clocks (30000 ms increment for classical, zero otherwise) and 24 hours to expiry. Preview accepts 1–10800000 ms per side and 0–60000 ms increment independently. New 30+0 invitations stay rapid. Load the waiting game, keep clocks stopped and expose a read-only, select-on-focus origin-relative `/#invite=<encoded token>` link. Copy reports success or manual-copy instructions. Revoke acts only while waiting, deletes the invitation and resets to local play on success. The link can remain visible after activation.
- After profile load, clear the invite fragment and request a read-only preview. Verify the signed-in guest is Black, show both seats, game ID, mode, pool, clocks and starting FEN. Only Accept and play submits the unchanged terms. Cancel discards the offer locally. Missing, invalid or rejected previews never trigger acceptance. Fetch the matching game and connect only on success. With no pending invite, process `/?game=<encoded id>` when no game is loaded, fetching and connecting directly and removing that query parameter after the attempt. Use history replacement. Surface failures in queue status. Preserve other query parameters. Treat invite links as sensitive.

### Authoritative game loop

1. Poll every 2 seconds when signed in with an API client and no queue operation pending, even with live updates. Poll the queue until a game ID exists, then poll that game. Obtain a socket ticket and connect to `/v1/ws` using wss for HTTPS and ws otherwise, with `ticket`, `gameId` and `afterVersion` query fields. Avoid duplicate open or connecting sockets. Send JSON `{"type":"ack","version":N}` on open and after handling snapshot or event notifications. Refetch the authoritative game on either notification and check current socket and game before applying. Ignore other message types.
2. Show waiting status or Online with board-derived status and Live/Reconnecting. The panel does not render the server result separately. Load currentFen, SAN history and last UCI endpoints. Ignore older versions of the same game. Poll/socket refreshes at identical game, version and status update only active clocks, preserving selection and premove. Repeated completed versions preserve review. On completion derive review frames from initialFen and successive fenAfter fields.
3. Only a signed-in participant with profile, active snapshot and no move in flight can play. On own turn select or toggle an owned piece and validate the destination on a chess.js copy. Submit legal UCI coordinates with queen suffix on promotion, a fresh UUID command ID and expected snapshot version. Wait for a refetch before changing the board. On error display the failure and refresh. No automatic move replay occurs. A retry of the same command must reuse its ID.
4. During the opponent's turn with a live connection, allow one replaceable source/destination premove. Display it with Cancel premove. Capture player, game, color, version and move count. Consume on a newer snapshot only once. Require the same player and game, active status, exactly one additional ply, own turn, owned source and legal move from the new FEN. Require sign-in, live connection and no pending command to submit at the new version. Drop invalid attempts. Clear on cancellation, game switch, non-active state, sign-out, reset or socket close/error. See `src/lib/premove.ts`.
5. Sync both millisecond clocks at receipt. Tick every 250ms, subtract elapsed time only from the active FEN side and display nonnegative seconds rounded up as m:ss. When the running player is someone else and time expires, claim automatically with a pending guard and at least 1500ms between attempts. Refresh on success or `game_not_active`, tolerate `clock_not_expired`, surface other errors. The service decides expiry.
6. On socket failure retain polling and attempt reconnection on later game refreshes. Socket message parsing or refresh failure can show a refreshing notice. Queue, game, invite and ticket errors use service or fallback messages. No offline command storage is provided.

### Optional move quality

`src/lib/quality.ts` and the Play page gate Live move quality and move review to local state with no snapshot or a matching completed online game. Default comparison off. For the selected or latest uncached frame, run one browser Worker from the Vite URL asset `stockfish.js/stockfish.js?url`. Keep positions local. Cancel previous work when changing frame, disabling or leaving, ignore late results and cache successful badges per frame. Show Analyzing, explanation or “No reliable comparison available.” Place the symbol at the destination's upper right and beside SAN, with text in the history and board note.

Use UCI initialization, MultiPV equal to all legal root choices, readiness handshake, pre-move FEN and depth 5. Skip forced moves and illegal candidates. Require complete unbounded depth-5 scores for legal moves, bestmove matching first PV and consistent raw ordering from the mover's perspective, including Black. Favor faster mates and longer survival. Missing scores, worker failure or 15s timeout produce no badge. Shallow results may miss tactics. No Book badge.

- For a raw best tie, award Brilliant (!!) first for positive mate in two by a noncapturing queen move with at least one reply, every reply capturing that queen and permitting immediate mate. Otherwise award Great (!) for a non-losing best move when every alternative loses by forced mate. Other raw ties are Best (★).
- For other moves clip centipawns to ±1000 and map signed nonzero mate to ±1300. Subtract played from best. Loss through 10 gives Excellent (✓✓), 11–30 Good (✓), 31–79 Inaccuracy (?!), 80–199 Mistake (?) and ≥200 Blunder (??). Clipping alone cannot create a raw tie.

Preserve the unmodified stockfish.js 10.0.2 GPLv3 distribution, attribution to Stockfish authors and contributors, [corresponding source and build instructions](https://github.com/niklasf/stockfish.js/tree/e105072e84cf8ee5dd5219e2c5be29c3b8bf8a5a) and [license](https://github.com/niklasf/stockfish.js/blob/e105072e84cf8ee5dd5219e2c5be29c3b8bf8a5a/Copying.txt) recorded in `README.md`.

## Tournaments at `/tournaments`

`src/routes/tournaments/+page.svelte` presents The Epsilon Federation, “Tournaments.”, network ownership copy, Open tournaments, Host an event and selected Event details. Initialize Clerk when configured, fetch the listing even without a key and load the signed-in profile. The API can receive anonymous reads. Show loading, empty or all returned cards in service order with status, name, format, pool, mode, current/total rounds and capacity. Refresh reloads the listing only. No tournament polling.

- Selecting a card highlights it and fetches standings and pairings together by slug. Display seed or dash, username and one-decimal score. Show round, board, White and Black usernames (first eight ID characters if unknown, BYE for absent player), result or Live. Provide empty states for no entries or pairings. Only a paired profile with game ID gets Play linking to `/?game=<encoded id>`.
- During registration the creator sees Start event and other viewers see Register. During in_progress the creator sees Next round. Guests attempting registration or creation enter Clerk sign-up. Registration refreshes details. Create, start and advance refresh list and details with creation, round or completion feedback. Disable mutation buttons while busy. Service authorization remains essential.
- Default form is “Epsilon Weekly Blitz”, slug `epsilon-weekly-blitz`, description “A friendly rated tournament on the Epsilon Chess network.”, Swiss, blitz, rated, 32 players and 5 rounds. Require name up to 100 and slug matching `^[a-z0-9-]+$`. Description up to 2000, capacity range 2–512, rounds 1–20. Allow casual and all four pools above, zero increment. Round robin disables the rounds input but still sends the bound roundsTotal.
- Initialization, profile and mutation failures use the page status message. Standalone Refresh and detail selection lack dedicated error catches. A failed or racing details request can leave stale entries under the selected slug.

## Read-only replay at `/share`

`src/routes/share/+page.svelte` reads URLSearchParams from the fragment on mount. Use percent-encoded `#pgn=…` or `#fen=…`. Nonempty PGN wins when both exist, with no fallback on parse failure. No login, federation fetch or editing. The header brand links to https://epsilonchess.org and shows READ-ONLY REPLAY. Include View only, Move history, read-only Current FEN, Copy FEN and the privacy note. The page adds no account data, but supplied PGN headers may themselves identify players. Clipboard denial has no dedicated FEN error UI.

Parse PGN with chess.js, use its FEN header or standard start, store SAN and replay to the last ply initially. If Event is truthy or both player headers are truthy, title the game White vs Black using header values and side-name fallbacks. Otherwise use Shared game. Append “— Epsilon Chess” to the document title. Render White at bottom. First, Previous, Next, Last and paired SAN buttons navigate between 0 and the ply count, clamp boundaries, disable unavailable directions, highlight the current row and update FEN and move number (ceiling of ply divided by two). A FEN alone yields Shared position, Position, zero moves and disabled navigation. Missing or invalid input replaces replay with “Unable to open shared game”, error detail and Open Epsilon Chess linking home.

## Service contract

`src/lib/api/client.ts` defines the camelCase wire types. Resolve absolute paths against the API base, encode each dynamic path segment and use JSON Accept and Content-Type. Request a short-lived Clerk session JWT using the `epsilon-chess-online` template for each call. Play rejects missing tokens. Tournaments omits Authorization when absent. Otherwise use Bearer authentication. Never write JWTs to localStorage or embed a Clerk secret. Treat 204 as void, parse other successful responses as JSON and map non-success to ApiError with HTTP status and JSON `error` code when available, otherwise “Request failed (status)”. Types are compile-time only.

All paths below start with `/v1`. IDs and tokens are strings, clocks are milliseconds, timestamps are strings and arrays retain server order.

| Request | Input and expected response |
| --- | --- |
| GET /me, PATCH /me/profile | Profile has id, username, displayName, nullable countryCode, bio, profileVisibility. PATCH accepts editable fields and returns profile. |
| GET /me/ratings, GET /me/ratings/history | Arrays of pool, ratingSystem, rating, deviation, volatility, ratedGames, provisional, nullable lastRatedAt, or events with gameId, pool, ratingSystem, ratingBefore, ratingAfter, delta, createdAt. |
| GET, POST, DELETE /matchmaking/queue | POST sends pool, mode, initialClockMs and incrementMs. GET and POST return queued plus nullable pool, mode, queuedAt, gameId, initialClockMs and incrementMs. DELETE leaves with no data needed. |
| POST /invitations, POST /invitations/preview, POST /invitations/accept, DELETE /invitations/{gameId} | Create with mode, initialClockMs, incrementMs, expiresInHours for gameId, token, expiresAt. Preview with token for gameId, whitePlayerId, blackPlayerId, mode, ratingPool, initialFen, initialClockMs and incrementMs. Accept with token and that object as terms for gameId. Delete revokes. |
| GET /games/{gameId} | gameId, status, mode, version, initialFen, currentFen, whitePlayerId, nullable blackPlayerId, whiteClockMs, blackClockMs, incrementMs, nullable result and moves. Each move has ply, playerId, uci, san, fenAfter, clockRemainingMs, gameVersion. |
| POST /games/{gameId}/moves, POST /games/{gameId}/claim-timeout | Move sends commandId, expectedVersion, uci. Claim has no body. Refetch for state. |
| POST /ws-ticket | Returns ticket and expiresAt for the socket described above. |
| GET, POST /tournaments | List or create. Send slug, name, description, format (swiss or round_robin), pool, mode, initialClockMs, incrementMs, maxPlayers, roundsTotal. Returned records add id, status, currentRound, nullable startsAt, createdBy, createdAt. |
| POST /tournaments/{id}/join, /start or /next-round under the same ID | Join needs no response data. Start and advance return tournament. |
| GET /tournaments/{slug}/entries, GET /tournaments/{slug}/pairings | Entries carry playerId, username, displayName, score, nullable seed, status. Pairings carry id, roundNumber, boardNumber, whitePlayerId, nullable blackPlayerId, gameId and result (last three nullable). |

Client-only helpers without page controls include GET /players/{username}, GET /players/{username}/ratings/history and POST /games (opponentPlayerId, mode, initialClockMs, optional incrementMs and startFen → gameId).

## Deterministic acceptance scenarios

Use isolated pages, fixed time, stubbed Clerk, HTTP and sockets for federation cases and synthetic scores for badge thresholds. These are expected results, not a run report.

| Given and action | Observable output |
| --- | --- |
| Fresh local page without Clerk key, activate e2 then e5 | Configuration message, unchanged 0 plies and White to move. |
| Play e2e4, e7e5, select e4 and copy | History “1. e4 e5”, reviewing move 1, FEN `rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1`. Return and take back gives one ply. Reset gives zero. |
| Active starting game v5, Black queues e7e5, receive White e2e4 at v6 twice | No early POST, then exactly one e7e5 with expectedVersion 6 and UUID. Cancel, disconnect, sign out, completion or a skipped ply instead yields none. |
| Same v5 active game with White running, correct White to 541000 and Black to 482000, then receive v4 | Black 8:02 above White 9:01, pending selection or premove retained. One second later White reads 9:00. |
| Black to move in `4k3/P6p/8/8/8/8/8/4K3 b - - 0 1`, White queues a7a8 before h7h6 | One a7a8q at the new version. |
| Matching completed game v42 arrives twice during review | Earlier selected ply remains selected. Active games show no quality toggle or badge. |
| Depth 5, best 0 cp, played −79 then −80 then −200 in independent complete comparisons | Inaccuracy, Mistake, Blunder. Missing one root score gives no badge. |
| Rated blitz invitation returns token containing a plus sign | Request includes 300000 ms, zero increment and 24 hours. Link encodes plus as %2B. Failed acceptance removes the fragment and shows an error. |
| Profile has only rapid rating 1520.6, deviation 74.6, provisional true and one +21 event | Rapid selected, 1521, Provisional, RD ±75, one centered point and +21. Selecting empty blitz shows no blitz history. |
| Registration event created by A, then in_progress with pairing A–B for game g | A sees Start event then Next round. B initially sees Register. A and B get Play to /?game=g. Unpaired C gets no Play. |
| Open `/share#pgn=1.%20e4%20e5`, press Previous then First | Starts at 2/2 plies, reaches e4 FEN above, then 0/2 with backward controls disabled. |
| Open `/share#fen=4k3/8/8/8/8/8/8/4K3%20w%20-%20-%200%201`, then separately `/share` | First shows just two kings and Position. Second shows missing-content error and home link. |

## Reconstruction and validation sequence

1. Recreate the ESM project from `package.json`, strict TypeScript settings in `tsconfig.json`, SvelteKit 3, Svelte 5, Vite 8, Netlify adapter and shared layout. Implement the responsive local board, SAN frames and fragment replay.
2. Add the typed API and Clerk lifecycle, profile and ratings, queue, invitations, deep links, game snapshots, clock sync, socket recovery and premove guards. Reuse those contracts for tournament actions and pairing links.
3. Add gated comparison and worker packaging. Verify unit fixtures, then mounted browser behavior, then preview and deployment compatibility.

For a normal build host use Node.js ≥22.17.0 and npm. No lockfile is tracked, so dependency resolution can vary. Copy `.env.example` to a new local `.env` only if needed. The only application configuration names are `PUBLIC_API_BASE_URL` and `PUBLIC_CLERK_PUBLISHABLE_KEY`. Supply them at build time for connected use. `vite.config.ts` exposes PUBLIC_ and VITE_ prefixes. Keep secrets outside both. External prerequisites include matching Clerk template and audience, backend issuer, JWKS, authorized parties and CORS origins, working WebSockets and a secure browser context for clipboard and UUIDs.

```sh
npm install
npm audit
npx svelte-kit sync
npm run dev
```

Stop the dev server before continuing. Use a clean test environment without live account configuration for the browser checks.

```sh
npm test
npm run check
npm run build
node tests/premove.browser.mjs
npm run preview -- --host 127.0.0.1
```

With preview ready on port 4173 run `node tests/quality.browser.mjs` in another terminal. Both browser scripts use playwright-core 1.66.0 and installed Chrome. See `.github/workflows/ci.yml` for PR and main/feat branch validation and `.github/workflows/premove.yml` for the separate PR browser job.

### Parity checklist

- [ ] Run `tests/premove.test.mjs` and `tests/quality.test.mjs` via npm test. Check both colors, stale versions, identity, terminal states, raw mate ordering, forced moves, queen proof, worker cancellation and duplicate completion.
- [ ] Run `tests/premove.browser.mjs` with `tests/premove-auth.mjs`. Its own Vite server on 5187 warms SSR, mocks auth and transport and disables 2s polling. Check en passant, promotion, castling through legal and illegal positions, clocks and cancellation.
- [ ] Run `tests/quality.browser.mjs` against built preview. At 390 and 1280px widths with reduced motion check badge placement, matching history, explanation, review, undo, toggle and reset.
- [ ] Manually check keyboard access, focus, wrapping, contrast, status announcements and direct reloads across all routes at narrow and desktop sizes. Check PGN headers and malformed links, denied clipboard, missing configuration, profile privacy, chart empty states and tournament roles.
- [ ] With mocks exercise queue cancellation, stale replies, session changes, invite cleanup, polling without sockets, reconnection, rejected commands, timeout claims and rating refresh. Existing browser tests do not establish end-to-end service compatibility.

## Deployment and recovery plan

`netlify.toml` specifies NODE_VERSION, Node 22.17.0, `npm run build` and publish directory `build`. `vite.config.ts` selects adapter-netlify. The documented target is play.epsilonchess.org. The workflows validate code. They do not establish which revision is live.

For an authorized migration, retain the previous deploy and its compatible configuration. Check API and provider compatibility before switching traffic. Build a preview with the intended public settings and verify direct requests to all three routes, query and fragment handoffs, generated assets including the worker, and authenticated HTTP and socket behavior using test accounts. Preserve paths and payloads across cutover. No client schema, persisted game store or database migration is present. Open tabs can retain old code and reloading loses local play.

For an authorized rollback restore the prior known-good Netlify deployment and compatible settings, then repeat route, asset and connection checks. If rebuilding, use the prior revision and its build-time settings and account for dependency drift. A web rollback leaves remote games, clocks, profiles and ratings intact. Coordinate incompatible service changes separately. Never replay mutations to reconstruct browser state.
