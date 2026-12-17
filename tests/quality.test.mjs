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
    [1500,1100,'Excellent'], ['M3',900,'Blunder'], [0,'-M2','Blunder'], [0,1,null],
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

test('raw ties, only saves and verified queen sacrifice match macOS criteria', () => {
  function evaluate(root, uci, alternative) {
    const search = comparison({before:root.fen(), uci});
    const others = root.moves({verbose:true}).map(m => m.lan).filter(m => m !== uci);
    const moves = alternative === 'cp 0' ? [...others, uci] : [uci, ...others];
    moves.forEach((move,i) => search.read('info depth 5 multipv ' + (i+1) +
      ' score ' + (move === uci ? 'cp 0' : alternative) + ' nodes 10 pv ' + move));
    return search.finish(moves[0]).label;
  }
  assert.equal(evaluate(new Chess(), 'e2e4', 'cp 0'), 'Best');
  assert.equal(evaluate(new Chess(), 'e2e4', 'mate -2'), 'Great');
  assert.equal(evaluate(new Chess('5r1k/6pp/7N/3Q4/8/8/8/K7 w - - 0 1'), 'd5g8', 'cp -1'), 'Brilliant');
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
