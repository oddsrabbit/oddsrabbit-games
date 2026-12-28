// The sea chart and its tall ships, as SVG (look B with boats B1, picked
// 2026-12-28). Everything is drawn from above, so a ship turns by rotating.

import { FLEET, SIZE, cellsOf, type View } from './rules';

/** A square's side in the big map's units, and the paper's edge round the squares. */
export const CELL = 43;
export const EDGE = 13;
/** The big map, edge to edge. */
export const MAP = CELL * SIZE + EDGE * 2;

const INK = '#2f4a63';
const RED = '#b0341f';
const PAPER = '#f3e6c8';
export const NAMES = ['galleon', 'frigate', 'frigate', 'sloop', 'sloop'];

export const parse = (markup: string): SVGSVGElement => {
  const holder = document.createElement('div');
  holder.innerHTML = markup; // built from numbers and our own shapes
  return holder.firstElementChild as SVGSVGElement;
};

/**
 * One ship lying down, bow to the right, 100 units to a square with its keel
 * at y = 50. `plain` leaves out what would blur at a small size.
 */
function ship(length: number, down: boolean, plain: boolean): string {
  const [line, wood, sail] = down ? ['#3b3a38', '#8b8275', '#d9d2c0'] : ['#4a3018', '#b9824c', '#fffaf0'];
  const w = plain ? 8 : 5;
  const x1 = length * 100 - 22;
  const stroke = `stroke="${line}" stroke-linecap="round" stroke-linejoin="round"`;
  let s = `<path d="M${x1 - 12} 50H${x1 + 19}" ${stroke} stroke-width="${w}"/>`
    + `<path d="M24 26H${x1 - 62}Q${x1 - 22} 29 ${x1} 50Q${x1 - 22} 71 ${x1 - 62} 74H24Q8 74 8 58V42Q8 26 24 26Z" fill="${wood}" ${stroke} stroke-width="${w}"/>`;
  if (!plain) {
    s += `<path d="M28 41H${x1 - 62}M28 59H${x1 - 62}" ${stroke} stroke-width="2.5" opacity=".55"/>`
      + `<rect x="16" y="37" width="22" height="26" rx="4" fill="${wood}" ${stroke} stroke-width="3"/>`;
  }
  for (let i = 0; i < length - 1; i++) {
    const x = 88 + i * 98;
    // The tallest mast stands in the middle.
    const h = i === Math.floor((length - 1) / 2) || length === 2 ? 44 : 39;
    const cloth = down
      ? `M${x} ${50 - h}Q${x + 26} ${50 - h / 2} ${x + 27} 40L${x + 17} 46L${x + 24} 53L${x + 12} 57L${x + 18} 68L${x} ${50 + h * 0.62}Q${x + 6} 50 ${x} ${50 - h}Z`
      : `M${x} ${50 - h}Q${x + 72} 50 ${x} ${50 + h}Q${x + 10} 50 ${x} ${50 - h}Z`;
    s += `<path d="${cloth}" fill="${sail}" ${stroke} stroke-width="${w - 0.5}"/>`
      + `<path d="M${x} ${50 - h}V${50 + h}" ${stroke} stroke-width="${w}"/>`;
  }
  return `${s}<path d="M${x1 - 28} 50L${x1 + 8} 33L${x1 + 13} 50Z" fill="${sail}" ${stroke} stroke-width="${plain ? 5 : 3.5}"/>`;
}

let wrecks = 0;
/** A sunk ship: gray, its sails torn, in two halves that have drifted apart (look 3, picked 2026-12-28). */
function wreck(length: number, plain: boolean): string {
  const m = length * 50;
  const crack = `H${m + 4}L${m - 10} 22L${m + 8} 40L${m - 8} 60L${m + 6} 80L${m - 4} 120H`;
  const whole = ship(length, true, plain);
  // An id each: the same ship is often on the page more than once.
  const id = `wreck${++wrecks}`;
  const half = (side: string, edge: number, move: string): string =>
    `<clipPath id="${id}${side}"><path d="M${edge} -20${crack}${edge}Z"/></clipPath><g transform="${move}"><g clip-path="url(#${id}${side})">${whole}</g></g>`;
  return half('a', -20, `translate(-3 3) rotate(-5 ${m / 2} 50)`) + half('b', length * 100 + 30, `translate(5 -2) rotate(6 ${m * 1.5} 50)`);
}

/** A ship on its squares; x, y is the top left corner of the first. */
export function shipAt(x: number, y: number, length: number, pointsDown: boolean, cell: number, sunk = false): string {
  return `<g transform="translate(${x} ${y})${pointsDown ? ` translate(${cell} 0) rotate(90)` : ''} scale(${cell / 100})">${sunk ? wreck(length, cell < 30) : ship(length, false, cell < 30)}</g>`;
}

const star = (r: number): string => Array.from({ length: 10 }, (_, k) => {
  const at = (k % 2 ? r * 0.45 : r);
  return `${(at * Math.sin((k * Math.PI) / 5)).toFixed(1)},${(-at * Math.cos((k * Math.PI) / 5)).toFixed(1)}`;
}).join(' ');
/** Centred on 0,0, 100 units to a square. */
const HIT = `<circle r="38" fill="${PAPER}"/><circle r="34" fill="none" stroke="${RED}" stroke-width="7"/><circle r="25" fill="${RED}"/><polygon points="${star(18)}" fill="${PAPER}"/>`;
const MISS = `<path d="M-17 -17L17 17M17 -17L-17 17" stroke="${INK}" stroke-width="8" stroke-linecap="round" opacity=".75"/>`;

/** The empty chart; 0,0 is the first square's corner. */
export function chart(cell: number): string {
  const c = cell;
  const e = (EDGE / CELL) * c;
  const n = SIZE * c;
  let lines = '';
  for (let k = 0; k <= SIZE; k++) lines += `M${k * c} 0V${n}M0 ${k * c}H${n}`;
  return `<rect x="${-e}" y="${-e}" width="${n + e * 2}" height="${n + e * 2}" rx="3" fill="${PAPER}"/>`
    + `<path d="M0 ${c * 1.2}q${c * 2} ${c * 0.7} ${c * 3.2} ${-c * 1.2}M${n} ${c * 5.2}q${-c * 2.2} ${c * 0.4} ${-c * 2.9} ${c * 2.8}" stroke="#c9b588" stroke-width="${c * 0.05}" fill="none"/>`
    + `<path d="${lines}" stroke="${INK}" stroke-opacity=".34" stroke-width="${Math.max(0.6, c * 0.025)}" fill="none"/>`
    + `<rect x="${-e / 2}" y="${-e / 2}" width="${n + e}" height="${n + e}" fill="none" stroke="${INK}" stroke-width="${c * 0.05}"/>`;
}

export const xy = (square: number, cell: number): [number, number] => [(square % SIZE) * cell, Math.floor(square / SIZE) * cell];

/** A shot being shown coming in. `since` is how many ms ago it started, so a redraw picks up where it was. */
export interface Landing { cell: number; hit: boolean; since: number }
export const LANDING_MS = 1300;

/** The ring closing on a square, then the splash or burst as it lands. */
function impact({ cell: square, hit, since }: Landing, cell: number): string {
  const [x, y] = xy(square, cell);
  const colour = hit ? RED : INK;
  return `<g class="sea-impact" style="--t:${-Math.round(since)}ms" transform="translate(${x + cell / 2} ${y + cell / 2}) scale(${cell / 100})">`
    + `<circle class="sea-incoming" r="46" fill="none" stroke="${colour}" stroke-width="9"/>`
    + `<circle class="sea-burst" r="50" fill="${hit ? RED : '#6f9fb4'}" fill-opacity=".35" stroke="${colour}" stroke-width="6"/>`
    + `<circle class="sea-burst is-late" r="50" fill="none" stroke="${colour}" stroke-width="5"/></g>`;
}

/** Round the other player's latest shot, so it can be found at a glance on either size of map. */
function latest(square: number, cell: number): string {
  const [x, y] = xy(square, cell);
  const w = cell < 30 ? 2.6 : 4;
  return `<rect x="${x - w / 2}" y="${y - w / 2}" width="${cell + w}" height="${cell + w}" rx="${cell * 0.24}" fill="#f0a62b" fill-opacity=".28" stroke="#d9820f" stroke-width="${w}"/>`;
}

/** Shots on a map. */
export function marks(shots: [number, boolean][], cell: number, landing: Landing | null = null): string {
  return shots.map(([square, hit]) => {
    const [x, y] = xy(square, cell);
    return `<g transform="translate(${x + cell / 2} ${y + cell / 2}) scale(${cell / 100})"><g${square === landing?.cell ? ` class="is-landing" style="--t:${-Math.round(landing.since)}ms"` : ''}>${hit ? HIT : MISS}</g></g>`;
  }).join('');
}

/** The other player's waters as far as you know them. */
export function theirMap(view: View, seat: number, cell: number, landing: Landing | null = null): string {
  const down = view.sunk[1 - seat]!;
  const downAt = new Set(down.flatMap(squaresOf));
  let s = chart(cell);
  // At the end of a game they won, what you never found.
  view.theirs?.forEach(([square, d], i) => {
    if (!down.some((b) => b.boat === i)) s += `<g opacity=".6">${shipAt(...xy(square, cell), FLEET[i]!, d, cell)}</g>`;
  });
  for (const b of down) s += sinking(b, landing, shipAt(...xy(b.cell, cell), FLEET[b.boat]!, b.down, cell, true), cell);
  return s + marks(view.shots[seat]!.filter(([c]) => !downAt.has(c)), cell, landing) + (landing ? impact(landing, cell) : '');
}
const squaresOf = (b: { boat: number; cell: number; down: boolean }): number[] => cellsOf([b.cell, b.down], FLEET[b.boat]!);
const holds = (b: { boat: number; cell: number; down: boolean }, square: number): boolean => squaresOf(b).includes(square);

/**
 * A wreck. When the shot that sank it is the one landing, what was there
 * before (`until`, and the earlier hits) stays until it does.
 */
function sinking(b: { boat: number; cell: number; down: boolean }, landing: Landing | null, wrecked: string, cell: number, until = ''): string {
  if (!landing || !holds(b, landing.cell)) return wrecked;
  const t = `style="--t:${-Math.round(landing.since)}ms"`;
  const hits = squaresOf(b).filter((c) => c !== landing.cell).map((c): [number, boolean] => [c, true]);
  return `<g class="is-leaving" ${t}>${until}${marks(hits, cell)}</g><g class="is-landing" ${t}>${wrecked}</g>`;
}

/** Your own waters, with their shots and the latest of them marked. */
export function yourMap(view: View, seat: number, cell: number, landing: Landing | null = null): string {
  let s = chart(cell);
  const sunk = view.sunk[seat]!;
  const down = new Set(sunk.map((b) => b.boat));
  view.fleet?.forEach(([square, d], i) => {
    const art = shipAt(...xy(square, cell), FLEET[i]!, d, cell, down.has(i));
    s += down.has(i) ? sinking({ boat: i, cell: square, down: d }, landing, art, cell, shipAt(...xy(square, cell), FLEET[i]!, d, cell)) : art;
  });
  const last = view.shots[1 - seat]!.at(-1);
  if (last) s += latest(last[0], cell);
  return s + marks(view.shots[1 - seat]!.filter(([c]) => !sunk.some((b) => holds(b, c))), cell, landing) + (landing ? impact(landing, cell) : '');
}

/** A fleet's five ships in a column, 100 × 174, wrecks where they've gone down. */
export function muster(sunk: Set<number>): string {
  return `<rect width="100" height="174" rx="8" fill="${PAPER}"/>`
    + FLEET.map((length, i) => shipAt(6, 9 + i * 32, length, false, 22, sunk.has(i))).join('');
}

export const mapSvg = (inner: string, cell: number, label = ''): SVGSVGElement => {
  const e = (EDGE / CELL) * cell;
  const n = SIZE * cell + e * 2;
  return parse(`<svg viewBox="${-e} ${-e} ${n} ${n}" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>${inner}</svg>`);
};

/** One or two ships, for the New game cards. */
export const ships = (lengths: number[]): SVGSVGElement =>
  parse(`<svg viewBox="0 0 96 76" aria-hidden="true"><rect width="96" height="76" rx="12" fill="${PAPER}"/>${lengths.map((l, i) => shipAt((96 - l * 28) / 2, lengths.length === 1 ? 24 : 8 + i * 32, l, false, 28)).join('')}</svg>`);

/** The chart running off every side, for the band above the list. */
export function band(): SVGSVGElement {
  const c = 46;
  const cols = 24;
  const rows = 6;
  let lines = '';
  for (let k = 0; k <= cols; k++) lines += `M${k * c} 0V${rows * c}`;
  for (let k = 0; k <= rows; k++) lines += `M0 ${k * c}H${cols * c}`;
  const s = `<rect width="${cols * c}" height="${rows * c}" fill="${PAPER}"/><path d="M${c * 7} ${c * 2.4}q${c * 3} ${c} ${c * 5} ${-c * 2.6}M${c * 17} ${c * 2.6}q${-c * 2.6} ${c * 0.2} ${-c * 3.4} ${c * 3}" stroke="#c9b588" stroke-width="2.4" fill="none"/>`
    + `<path d="${lines}" stroke="${INK}" stroke-opacity=".3" fill="none"/>`
    + shipAt(8 * c, 4 * c, 4, false, c) + shipAt(13 * c, 3 * c, 2, false, c) + shipAt(3 * c, 3 * c, 3, false, c) + shipAt(18 * c, 4 * c, 3, false, c)
    + marks([[0, false]], c).replace(/translate\([^)]*\)/, `translate(${9.5 * c} ${3.5 * c})`)
    + marks([[0, true]], c).replace(/translate\([^)]*\)/, `translate(${12.5 * c} ${4.5 * c})`);
  return parse(`<svg width="${cols * c}" height="${rows * c}" viewBox="0 0 ${cols * c} ${rows * c}" aria-hidden="true">${s}</svg>`);
}
