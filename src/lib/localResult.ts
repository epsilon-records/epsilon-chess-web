import type { Chess, Color } from 'chess.js';

export type LocalEnding = { result: '1-0' | '0-1' | '1/2-1/2'; message: string };

// FIDE 6.9 asks whether *any* legal continuation can mate, including helpmates.
// Test both armies: a defender's own pieces may block the king's escape squares.
export function hasMatingMaterial(game: Chess, side: Color): boolean {
  const pieces = game.board().flat().filter(piece => piece !== null).filter(piece => piece.type !== 'k');
  const attackers = pieces.filter(piece => piece.color === side);
  if (!attackers.length) return false;
  if (attackers.some(piece => piece.type === 'n')) {
    // A lone knight needs a blocker. A defending queen can always take the knight.
    return attackers.length > 1 || pieces.some(piece => piece.color !== side && piece.type !== 'q');
  }
  if (attackers.some(piece => piece.type !== 'b')) return true;
  // Same-complex bishops cannot mate unless a pawn, knight or opposite bishop can help.
  const complex = game.squareColor(attackers[0].square);
  return pieces.some(piece => piece.type === 'p' || piece.type === 'n' ||
    (piece.type === 'b' && game.squareColor(piece.square) !== complex));
}

export function localEnding(game: Chess, reason: 'timeout' | 'resign'): LocalEnding {
  const white = game.turn() === 'w';
  const loser = white ? 'White' : 'Black';
  const winner = white ? 'Black' : 'White';
  if (!hasMatingMaterial(game, white ? 'b' : 'w')) {
    const event = reason === 'timeout' ? 'ran out of time' : 'resigned';
    return { result: '1/2-1/2', message: `${loser} ${event}. Draw — ${winner} cannot checkmate.` };
  }
  return {
    result: white ? '0-1' : '1-0',
    message: reason === 'timeout' ? loser + ' ran out of time' : loser + ' resigned. ' + winner + ' wins.'
  };
}

export function localPgn(game: Chess, ending: LocalEnding | null): string {
  // chess.js uses Result for both the header and the final movetext token.
  // Recompute after takebacks as well as after the final move.
  const result = ending?.result ?? (game.isCheckmate()
    ? game.turn() === 'w' ? '0-1' : '1-0'
    : game.isDraw() ? '1/2-1/2' : '*');
  game.setHeader('Result', result);
  return game.pgn();
}
