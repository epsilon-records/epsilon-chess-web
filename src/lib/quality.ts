import { Chess } from 'chess.js';

export const symbols = {
  Brilliant: '!!', Great: '!', Best: '★', Excellent: '✓✓', Good: '✓', Inaccuracy: '?!', Mistake: '?', Blunder: '??'
};

export type Badge = { label: keyof typeof symbols; explanation: string };
export type Frame = { before: string; after: string; uci: string; badge?: Badge };

export function reviewAllowed(id: string | null, snapshot: { gameId: string; status: string } | null) {
  return id === null ? snapshot === null : snapshot?.gameId === id && snapshot.status === 'completed';
}

type VersionedGame = { gameId: string; version: number; status: string };

// Socket and polling responses can deliver the same terminal version twice.
export function duplicateReview(previous: VersionedGame | null, next: VersionedGame) {
  return previous?.status === 'completed' && next.status === 'completed' &&
    previous.gameId === next.gameId && previous.version === next.version;
}

type Score = { kind: 'cp' | 'mate'; value: number };

// UCI MultiPV scores already use the root mover's perspective, including Black.
export function points(score: Score) {
  if (!Number.isSafeInteger(score.value)) return NaN;
  if (score.kind === 'mate') return Math.sign(score.value) * 1300 || NaN;
  return Math.max(-1000, Math.min(1000, score.value));
}

// Validate the root ordering before clipping scores for the loss calculation.
// Shorter wins and longer forced losses are better for the mover.
function noBetterThan(score: Score, best: Score) {
  if (!Number.isFinite(points(score)) || !Number.isFinite(points(best))) return false;
  if (score.kind !== best.kind) return points(score) < points(best);
  if (score.kind === 'cp') return score.value <= best.value;
  if (Math.sign(score.value) !== Math.sign(best.value)) return score.value < best.value;
  return score.value >= best.value;
}

export function classify(best: Score, played: Score, exact: boolean, depth: number): Badge | undefined {
  const loss = points(best) - points(played);
  if (!Number.isInteger(depth) || depth < 3 || !noBetterThan(played, best) ||
      exact !== (best.kind === played.kind && best.value === played.value)) return;
  const label = exact ? 'Best' : loss <= 10 ? 'Excellent' : loss <= 30 ? 'Good'
    : loss < 80 ? 'Inaccuracy' : loss < 200 ? 'Mistake' : 'Blunder';
  const describe = ({ kind, value }: Score) => kind === 'cp' ? (value / 100).toFixed(2)
    : value > 0 ? 'mate in ' + value : 'mated in ' + -value;
  return { label, explanation: label + ' · Stockfish comparison at depth ' + depth +
    ' from the mover’s side. Played ' + describe(played) + ', best ' + describe(best) + '.' };
}

const depth = 5;

// Validate the full sacrifice line with legal moves, independently of evaluation.
export function forcedQueenSacrifice(frame: Frame) {
  const board = new Chess(frame.before);
  const move = board.move(frame.uci);
  if (move.piece !== 'q' || move.captured) return false;
  const replies = board.moves({ verbose: true });
  return replies.length > 0 && replies.every(reply => {
    if (reply.to !== move.to || reply.captured !== 'q') return false;
    board.move(reply);
    const mate = board.moves().some(san => san.endsWith('#'));
    board.undo();
    return mate;
  });
}

// Accept one complete iteration from a single search, never bounds or mixed depths.
export function comparison(frame: Frame) {
  const root = new Chess(frame.before);
  const legal = new Set(root.moves({ verbose: true }).map(move => move.lan));
  if (legal.size < 2 || !legal.has(frame.uci)) return;
  const scores = new Map<string, Score>();
  let first = '';
  return {
    count: legal.size,
    depth,
    read(line: string) {
      if (!line.startsWith('info depth ' + depth + ' ') || /upperbound|lowerbound/.test(line)) return;
      const match = line.match(/ multipv (\d+) score (cp|mate) (-?\d+) .*?\bpv (\w+)/);
      if (!match || !legal.has(match[4])) return;
      if (match[1] === '1') first = match[4];
      scores.set(match[4], { kind: match[2] as Score['kind'], value: Number(match[3]) });
    },
    finish(best: string) {
      if (best !== first || scores.size !== legal.size) return;
      const top = scores.get(best);
      const played = scores.get(frame.uci);
      if (!top || !played || [...scores.values()].some(score => !noBetterThan(score, top))) return;
      const tied = top.kind === played.kind && top.value === played.value;
      if (tied && played.kind === 'mate' && played.value === 2 && forcedQueenSacrifice(frame)) {
        return { label: 'Brilliant' as const, explanation: 'Brilliant · Every reply takes the queen and allows mate in one.' };
      }
      const alternatives = [...scores].filter(([uci]) => uci !== frame.uci);
      if (tied && points(played) >= 0 && alternatives.length &&
          alternatives.every(([, score]) => score.kind === 'mate' && score.value < 0)) {
        return { label: 'Great' as const, explanation: 'Great · Stockfish found forced mate against every other move.' };
      }
      return classify(top, played, tied, depth);
    }
  };
}

export function analyze(frame: Frame, create: () => Worker, publish: (badge: Badge | undefined) => void) {
  let worker: Worker | undefined;
  let closed = false;
  function cancel() {
    closed = true;
    clearTimeout(timer);
    worker?.terminate();
  }
  function finish(badge?: Badge) {
    if (closed) return;
    cancel();
    publish(badge);
  }
  const timer = setTimeout(() => finish(), 15000);
  try {
    const search = comparison(frame);
    if (!search) {
      finish();
      return cancel;
    }
    worker = create();
    worker.onerror = () => finish();
    worker.onmessage = ({ data }) => {
      if (closed || typeof data !== 'string') return;
      if (data === 'uciok') {
        worker?.postMessage('setoption name MultiPV value ' + search.count);
        worker?.postMessage('isready');
      } else if (data === 'readyok') {
        worker?.postMessage('position fen ' + frame.before);
        worker?.postMessage('go depth ' + search.depth);
      } else if (data.startsWith('bestmove ')) {
        finish(search.finish(data.split(' ')[1]));
      } else search.read(data);
    };
    worker.postMessage('uci');
  } catch {
    finish();
  }
  return cancel;
}
