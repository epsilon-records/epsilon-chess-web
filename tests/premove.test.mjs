import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { resolvePremove } from '../src/lib/premove.ts';

const game = new Chess();
game.move('e4');
game.move('e5');
const queued = { gameId: 'game', playerId: 'player', color: 'w', version: 1, ply: 1, from: 'g1', to: 'f3' };
const snapshot = { gameId: 'game', status: 'active', version: 2, moves: ['e4', 'e5'], currentFen: game.fen() };

test('resolves a legal premove after exactly one opponent move', () => {
  assert.equal(resolvePremove(queued, snapshot, 'player'), 'g1f3');
});
test('rejects stale versions, skipped plies, other users and games', () => {
  assert.equal(resolvePremove(queued, { ...snapshot, version: 1 }, 'player'), null);
  assert.equal(resolvePremove(queued, { ...snapshot, moves: ['e4', 'e5', 'Nf3'] }, 'player'), null);
  assert.equal(resolvePremove(queued, snapshot, 'other'), null);
  assert.equal(resolvePremove(queued, { ...snapshot, gameId: 'other' }, 'player'), null);
});
test('rejects terminal games and illegal moves', () => {
  assert.equal(resolvePremove(queued, { ...snapshot, status: 'completed' }, 'player'), null);
  assert.equal(resolvePremove({ ...queued, to: 'g3' }, snapshot, 'player'), null);
});
test('black premove uses the same legal-position checks', () => {
  const black = new Chess();
  black.move('e4');
  assert.equal(resolvePremove({ ...queued, color: 'b', version: 0, ply: 0, from: 'e7', to: 'e5' },
    { ...snapshot, version: 1, moves: ['e4'], currentFen: black.fen() }, 'player'), 'e7e5');
});
