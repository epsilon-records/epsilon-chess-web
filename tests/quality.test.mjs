import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { analyze, classify, comparison, duplicateReview, reviewAllowed } from '../src/lib/quality.ts';

function score(value) {
  return typeof value === 'number' ? { kind: 'cp', value }
    : { kind: 'mate', value: Number(value.replace('M', '')) };
}

test('EPSILON-348 v1 non-best fixtures shared with macOS', () => {
  for (const [best, played, expected] of [
    [0,-10,'Excellent'], [0,-11,'Good'], [0,-30,'Good'], [0,-31,'Inaccuracy'],
    [0,-79,'Inaccuracy'], [0,-80,'Mistake'], [0,-199,'Mistake'], [0,-200,'Blunder'],
    [1500,1100,'Excellent'], ['M3',900,'Blunder'], [0,'-M2','Blunder'], [0,1,null], [1100,1500,null], ['M3','M2',null], ['-M2','-M3',null],
    [-1100,-1500,'Excellent'], ['M3','M4','Excellent'], ['M0',0,null]
  ]) {
    assert.equal(classify(score(best), score(played), false, 3)?.label ?? null, expected);
  }
  assert.equal(classify(score(0), score(0), true, 2), undefined);
  assert.equal(classify(score(0), score(0), true, 3).label, 'Best');
});

test('black root uses mover scores and requires complete legal MultiPV', () => {
  const root = new Chess();
  root.move('e4');
  const search = comparison({ before: root.fen(), uci: 'a7a5' });
  const moves = root.moves({verbose:true}).map(m => m.lan).filter(m => m !== 'a7a5');
  moves.forEach((move,i) => search.read('info depth 5 seldepth 7 multipv ' + (i+1) +
    ' score cp 50 nodes 10 pv ' + move));
  search.read('info depth 4 multipv 20 score cp -30 nodes 10 pv a7a5');
  search.read('info depth 5 multipv 20 score cp -30 lowerbound nodes 10 pv a7a5');
  assert.equal(search.finish(moves[0]), undefined);
  search.read('info depth 5 multipv 20 score cp -30 nodes 10 pv a7a5');
  assert.equal(search.finish(moves[0]).label, 'Mistake');
  assert.equal(search.finish('a7a5'), undefined);
});

test('only local or confirmed matching completed online games allow review', () => {
  assert.equal(reviewAllowed(null, null), true);
  assert.equal(reviewAllowed('g', null), false);
  for (const status of ['active','waiting','unknown','aborted']) {
    assert.equal(reviewAllowed('g', {gameId:'g',status}), false);
  }
  const done = { gameId:'g', status:'completed' };
  assert.equal(reviewAllowed('g', done), true);
  assert.equal(reviewAllowed(null, done), false);
  assert.equal(reviewAllowed('other', done), false);
});

test('moving on terminates search and ignores late completion and errors', () => {
  let stopped = false;
  const worker = { postMessage() {}, terminate() { stopped = true; } };
  const cancel = analyze({ before:new Chess().fen(), uci:'e2e4' }, () => worker, () => assert.fail());
  cancel();
  assert.ok(stopped);
  worker.onmessage({data:'bestmove e2e4'});
  worker.onerror();
});

function evaluate(root, uci, played, alternative, first = uci) {
  const search = comparison({ before: root.fen(), uci });
  const moves = root.moves({ verbose: true }).map(m => m.lan).filter(m => m !== first);
  moves.unshift(first);
  moves.forEach((move, i) => search.read('info depth 5 multipv ' + (i + 1) +
    ' score ' + (move === uci ? played : alternative) + ' nodes 10 pv ' + move));
  return search.finish(first)?.label;
}

test('forced moves publish no badge and never start a worker, two choices allow comparison', () => {
  const frame = { before: '7k/8/5K2/8/8/8/8/7R b - - 0 1', uci: 'h8g8' };
  assert.deepEqual(new Chess(frame.before).moves(), ['Kg8']);
  assert.equal(comparison(frame), undefined);
  const events = [];
  analyze(frame, () => events.push('worker'), badge => events.push(badge));
  assert.deepEqual(events, [undefined]);
  const two = new Chess('7k/8/4K3/8/8/8/8/7R b - - 0 1');
  assert.equal(two.moves().length, 2);
  assert.equal(evaluate(two, frame.uci, 'cp 0', 'cp -1'), 'Best');
});

test('raw ties, only saves and unverified opening data', () => {
  const root = new Chess();
  assert.equal(evaluate(root, 'e2e4', 'cp 0', 'cp 0', 'd2d4'), 'Best');
  assert.equal(evaluate(root, 'e2e4', 'cp 0', 'mate -2'), 'Great');
  assert.equal(evaluate(root, 'e2e4', 'cp -1', 'mate -2'), 'Best');
  assert.equal(evaluate(root, 'e2e4', 'cp 0', 'cp -900'), 'Best');
  assert.equal(evaluate(root, 'e2e4', 'cp 1100', 'cp 1500'), undefined);
});

test('Brilliant requires a best positive mate in two and the complete queen sacrifice proof', () => {
  const root = new Chess('5r1k/6pp/7N/3Q4/8/8/8/K7 w - - 0 1');
  assert.equal(evaluate(root, 'd5g8', 'mate 2', 'cp -1'), 'Brilliant');
  for (const score of ['cp 0', 'mate 1', 'mate 3', 'mate -2']) {
    assert.equal(evaluate(root, 'd5g8', score, score === 'mate -2' ? 'mate -1' : 'cp -1'), 'Best');
  }
  assert.equal(evaluate(root, 'd5g8', 'mate 2', 'mate 1', 'd5d6'), 'Excellent');
  assert.equal(evaluate(new Chess(), 'e2e4', 'mate 2', 'cp 0'), 'Best');
});

test('repeat terminal snapshot preserves review without masking transitions', () => {
  const done = { gameId: 'game', status: 'completed', version: 42 };
  assert.equal(duplicateReview(done, { ...done }), true);
  assert.equal(duplicateReview(null, done), false);
  assert.equal(duplicateReview({ ...done, status: 'active' }, done), false);
  assert.equal(duplicateReview(done, { ...done, status: 'active' }), false);
  assert.equal(duplicateReview(done, { ...done, gameId: 'other' }), false);
  assert.equal(duplicateReview(done, { ...done, version: 43 }), false);
});
