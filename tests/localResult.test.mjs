import assert from 'node:assert/strict';
import test from 'node:test';
import { Chess } from 'chess.js';
import { localEnding, localPgn } from '../src/lib/localResult.ts';

function checkPgn(game, expected, ending = null) {
  const pgn = localPgn(game, ending);
  assert.ok(pgn.includes('[Result "' + expected + '"]'), pgn);
  assert.equal(pgn.trim().split(/\s+/).at(-1), expected);
}

test('PGN follows mate, undo, unfinished play and repetition', () => {
  const game = new Chess();
  for (const move of ['f3','e5','g4','Qh4#']) game.move(move);
  assert.match(localPgn(game, null), /Qh4# 0-1$/);
  checkPgn(game, '0-1');
  game.undo();
  checkPgn(game, '*');
  game.reset();
  for (const move of ['Nf3','Nf6','Ng1','Ng8','Nf3','Nf6','Ng1','Ng8']) game.move(move);
  checkPgn(game, '1/2-1/2');
  game.undo();
  checkPgn(game, '*');
});

test('PGN follows the losing side on resignation and flag fall', () => {
  const game = new Chess();
  game.move('e4');
  checkPgn(game, '1-0', localEnding(game, 'resign'));
  game.move('e5');
  checkPgn(game, '0-1', localEnding(game, 'timeout'));
});

test('flag fall draws against a bare king or an army unable to mate', () => {
  for (const fen of [
    '7k/8/8/8/8/8/P7/K7 w - - 0 1',
    '7k/8/8/8/8/8/7p/K7 b - - 0 1',
    '6nk/8/8/8/8/8/1Q6/K7 w - - 0 1',
    '6bk/8/8/8/8/8/1R6/K7 w - - 0 1',
    '6bk/8/8/8/8/8/B7/K7 w - - 0 1'
  ]) {
    const game = new Chess(fen);
    const ending = localEnding(game, 'timeout');
    assert.match(ending.message, /Draw/);
    checkPgn(game, '1/2-1/2', ending);
  }
});

test('helpmates count even when the attacking side cannot force mate', () => {
  for (const fen of [
    '6nk/8/8/8/8/8/1R6/K7 w - - 0 1',
    '6bk/8/8/8/8/8/1B6/K7 w - - 0 1',
    '6bk/8/8/8/8/8/1P6/K7 w - - 0 1',
    '5nnk/8/8/8/8/8/8/K7 w - - 0 1'
  ]) {
    const game = new Chess(fen);
    assert.equal(localEnding(game, 'timeout').result, '0-1', fen);
  }
});
