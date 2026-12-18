# Web game window · Orca item 34

[Mac reference and acceptance criteria](https://github.com/epsilon-records/epsilon-chess/pull/184). The original web layout put matchmaking before history, clocks above and below the board, and local actions under the bottom rank. The play page now keeps the two clocks above a scrollable sidebar, moves transport next to history and groups online features under Online Play.

## Interaction

- File offers local and online games, sign-in and Settings. Edit offers Take Back Move, Copy PGN for local games and Copy FEN for the displayed position.
- Game and New Game share Local Two-Player Game and Online Game… choices. The Time Control (next game) submenu selects Untimed or Blitz · 5+0. Blitz starts on the first move and runs through history review. Take Back Move is disabled during timed and online games. View offers Flip Board, perspective and review controls. Analysis exposes Live Move Quality · Stockfish comparison. Arrow Right opens the time submenu at the current selection. Arrow Left or Escape returns to its parent. Each toolbar command has a menu equivalent.
- Arrow keys move within and between menus. Escape restores the opener. Home, Left, Right and End navigate the game from the board and history. Browser shortcuts with modifiers and form controls retain their default behavior.
- Settings controls coordinates and sidebar width (280–400 CSS px, automatic by default) for this session. The layout stacks at 820 px and below. Body text uses the system font at 13 px. Clocks use 18 px tabular digits. Squares use #ede6d1 and #708f7a with monochrome chess symbols at 66% of cell width to compensate for the taller Linux glyphs.

## Visual checks

With the production preview on port 4173 and Chrome installed, run `EVIDENCE=web-game-window node tests/commands.browser.mjs`. CI uploads the same PNGs as `web-game-window`. The test plays 1. e4 e5 2. Nf3 Nc6 locally and captures play and Game menu views at 1240×820 light, 960×700 dark and 960×684 dark.

The native client has a system menu bar, SF Symbols, annotations, engine opponents, reasoning and timed local games. The browser uses in-page menus and Lucide icons, supports untimed and 5+0 local games alongside online clocks, and offers only existing comparison analysis. Stockfish remains an optional evaluator. Native-only commands are omitted. Account and federation controls remain web-specific. Glyph shape and menu metrics depend on the platform.

## Opening and comparison data

The lazy-loaded [CC0 opening index](https://github.com/epsilon-records/epsilon-chess/blob/19a48f0/engine/data/openings.tsv) is the same lichess-org/chess-openings snapshot used by the Mac app. The lookup uses the first four FEN fields, including castling rights and en passant. The heading keeps the last identified opening up to the displayed move. Only an exact match receives a book marker. A completed Stockfish comparison takes precedence when enabled. Live online positions expose neither opening nor quality data.

## Paired review

Use [Mac run 50268165742](https://github.com/epsilon-records/epsilon-chess/actions/runs/50268165742) at 19a48f0. Compare macos-game-window/{width}-{game,menu}.png against web-game-window/{width}x{height}-{game,menu}.png. Both use a local 5+0 game after 1. e4 e5 2. Nf3 Nc6. Playwright advances the monotonic timer between legal moves to produce Black 4:59 and White 4:57.

| Window | Mac board x, y, side | First clock y |
| --- | --- | --- |
| 1240×820 light | 99, 174, 636 | 67 |
| 960×700 dark | 43, 174, 516 | 67 |

Browser commands sit inside the page. Game opens below its button, with keyboard focus on the first available choice. Native Game includes computer, draw and engine tournament actions unavailable in this client. The row above the board matches the Mac annotation controls. Highlight squares, edit notes, clear marks or select two squares for an arrow. Select its origin twice to erase outgoing arrows. These marks stay in memory for the current game and never enter a shared link. Game → Online Game… reveals matchmaking and account access. Game → Federation Tournaments… opens the tournament page. File → Share Position… and Share Game… display a link with just the displayed FEN or local PGN in the fragment. Sharing and annotations are disabled during live play. Completed online games retain review until leaving for another game. Resign… becomes available after the first local move and asks for confirmation. Resignation and flag fall freeze the clock and result until a new game.

The web-signed-in artifact uses simulated accounts, both reference sizes and no live service. The layout subtracts measured header height when account controls wrap. Analysis and the pulse button toggle comparison. Keyboard equivalents for system and browser actions remain with the host.

Design references from Apple include [macOS](https://developer.apple.com/design/human-interface-guidelines/designing-for-macos), [menu bar](https://developer.apple.com/design/human-interface-guidelines/the-menu-bar), [toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars), [buttons](https://developer.apple.com/design/human-interface-guidelines/buttons), [pop-up buttons](https://developer.apple.com/design/human-interface-guidelines/pop-up-buttons) and [pull-down buttons](https://developer.apple.com/design/human-interface-guidelines/pull-down-buttons).

## Local results and match transitions

Copy PGN and Share Game use the same local game result. Both the header and final token reflect checkmate, draws, resignation, timeout or ongoing play. On flag fall the material test considers blockers on both sides, including helpmates. A bare king cannot win on time. This test does not search arbitrary locked positions for every possible continuation. Online results remain server-authoritative.

Queue polling ignores dismissed match IDs and stale replies. A new match clears annotations, drafts and dialogs when its snapshot arrives. Repeated updates for the same match preserve live selections and premoves. The mocked browser suite covers two retained queue replies, delayed queue and snapshot arrivals, a fresh active match and a subsequent clock refresh.
