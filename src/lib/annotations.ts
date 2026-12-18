export type Mode = 'square' | 'arrow' | null;
export type Marks = { squares: string[]; arrows: string[]; note: string };

export function emptyMarks(): Marks {
  return { squares: [], arrows: [], note: '' };
}

export function toggleSquare(marks: Marks, square: string): Marks {
  const others = marks.squares.filter(s => s !== square);
  return { ...marks, squares: others.length === marks.squares.length ? [...others, square] : others };
}

export function drawArrow(marks: Marks, from: string, to: string): Marks {
  const arrows = from === to
    ? marks.arrows.filter(a => !a.startsWith(from))
    : [...new Set([...marks.arrows, from + to])];
  return { ...marks, arrows };
}

// The viewBox spans eight units in each direction. Keep arrowheads inside the target.
export function arrowLine(arrow: string, flipped: boolean) {
  const center = (v: number) => flipped ? 7.5 - v : v + 0.5;
  const x1 = center(arrow.charCodeAt(0) - 97);
  const y1 = center(8 - Number(arrow[1]));
  const dx = center(arrow.charCodeAt(2) - 97) - x1;
  const dy = center(8 - Number(arrow[3])) - y1;
  const scale = 1 - 0.2 / Math.hypot(dx, dy);
  return { x1, y1, x2: x1 + dx * scale, y2: y1 + dy * scale };
}
