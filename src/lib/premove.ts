import { Chess, type Square } from 'chess.js';

export interface QueuedPremove {
  gameId: string;
  playerId: string;
  color: 'w' | 'b';
  version: number;
  ply: number;
  from: Square;
  to: Square;
}

export interface PremovePosition {
  gameId: string;
  status: string;
  version: number;
  currentFen: string;
  moves: readonly unknown[];
}

/** Resolve only the immediate next authoritative opponent move. */
export function resolvePremove(queued: QueuedPremove, position: PremovePosition, playerId: string): string | null {
  if (queued.playerId !== playerId || queued.gameId !== position.gameId || position.status !== 'active'
      || position.version <= queued.version || position.moves.length !== queued.ply + 1) return null;
  try {
    const game = new Chess(position.currentFen);
    if (game.turn() !== queued.color || game.get(queued.from)?.color !== queued.color) return null;
    const move = game.move({ from: queued.from, to: queued.to, promotion: 'q' });
    return move.from + move.to + (move.promotion ?? '');
  } catch {
    return null;
  }
}
