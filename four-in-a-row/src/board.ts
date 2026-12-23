// The maple board and its counters, drawn as SVG (look 2A, picked 2026-12-22).
// The empty places are soft dimples on purpose: a wall of small dark holes is
// unpleasant to look at.

import type { BoardApi, MatchBoard } from '../../src/match/types';
import { button } from '../../src/match/dom';
import { COLS, ROWS, landing, winningLine, type Cell, type Spot, type State } from './rules';

export const SEAT_NAMES = ['walnut', 'rust'];
const PIECES = [
  { rim: '#5f3720', face: '#7a4a2b', rabbit: '#f6e6c6' },
  { rim: '#a34a20', face: '#c9602f', rabbit: '#fdebd2' },
];
const CELL = 44;
const LEFT = 18;
const WIDTH = LEFT * 2 + CELL * COLS;
/** From the panel's top edge to the top row's. */
const TOP = 16;
const PANEL = TOP * 2 + CELL * ROWS;
/** Room above the panel for the piece about to drop. */
const HOVER = 54;

/** One counter, centred on 0,0, radius 19. */
export function piece(seat: number): string {
  const p = PIECES[seat] ?? PIECES[0]!;
  return `<circle r="19" fill="${p.rim}"/><circle r="15.5" fill="${p.face}"/>`
    + `<g transform="translate(0 2) scale(.72)" fill="${p.rabbit}"><ellipse cx="-6" cy="-10" rx="4.5" ry="10.5" transform="rotate(-11 -6 -6)"/>`
    + `<ellipse cx="6" cy="-10" rx="4.5" ry="10.5" transform="rotate(11 6 -6)"/><ellipse cy="7" rx="14" ry="11.5"/></g>`;
}

const x = (col: number): number => LEFT + col * CELL + CELL / 2;
const y = (row: number): number => TOP + (ROWS - 1 - row) * CELL + CELL / 2;

interface Drawing { last?: Spot | null; drop?: boolean; line?: Spot[] | null; ghost?: { col: number; row: number; seat: number } | null }

/** The panel and everything on it; 0,0 is its top left corner. */
function panel(board: Cell[][], { last, drop, line, ghost }: Drawing = {}): string {
  let s = `<rect y="6" width="${WIDTH}" height="${PANEL}" rx="18" fill="#8a6038"/><rect width="${WIDTH}" height="${PANEL}" rx="18" fill="#e9c98f"/>`
    + `<path d="M12 62q160-10 320 4M12 152q150 12 320-2M12 242q160-8 320 3" stroke="#dcb878" stroke-width="3" fill="none"/>`;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) s += `<circle cx="${x(c)}" cy="${y(r)}" r="19" fill="#dab57a"/>`;
  if (line) {
    const a = line[0]!;
    const b = line.at(-1)!;
    s += `<line class="win-line" x1="${x(a.col)}" y1="${y(a.row)}" x2="${x(b.col)}" y2="${y(b.row)}" stroke="#fffaf0" stroke-width="46" stroke-linecap="round"/>`;
  }
  board.forEach((row, r) => row.forEach((seat, c) => {
    if (seat === null) return;
    const isLast = last?.row === r && last.col === c;
    const falling = isLast && drop ? ` class="is-dropping" style="--from:${-(ROWS - r) * CELL}px;--time:${(0.22 + (ROWS - r) * 0.05).toFixed(2)}s"` : '';
    s += `<g transform="translate(${x(c)} ${y(r)})"><g${falling}>${piece(seat)}${isLast && !line ? '<circle r="17.2" fill="none" stroke="#fffaf0" stroke-width="2.4"/>' : ''}</g></g>`;
  }));
  if (ghost) s += `<g transform="translate(${x(ghost.col)} ${y(ghost.row)})" opacity=".42">${piece(ghost.seat)}</g>`;
  return s;
}

const parse = (markup: string): SVGSVGElement => {
  const holder = document.createElement('div');
  holder.innerHTML = markup; // built from numbers and our own shapes
  return holder.firstElementChild as SVGSVGElement;
};

/** The board on its own, for the first screen and the game waiting on you. */
export const miniature = (state: State): SVGSVGElement =>
  parse(`<svg viewBox="0 0 ${WIDTH} ${PANEL + 6}" aria-hidden="true">${panel(state.board, { line: winningLine(state) })}</svg>`);

/** One or two counters, for the New game cards. */
export const counters = (seats: number[]): SVGSVGElement =>
  parse(`<svg viewBox="0 0 70 56" aria-hidden="true">${seats.map((s, i) => `<g transform="translate(${seats.length === 1 ? 35 : 23 + i * 24} ${seats.length === 1 ? 28 : 22 + i * 12})">${piece(s)}</g>`).join('')}</svg>`);

/** The board running off every side, for the band above the list. */
export function band(): SVGSVGElement {
  const cols = 25;
  const rows = 6;
  // From the bottom row up; the middle column is 12. Half the bottom row is under the sheet.
  const at: Record<string, number> = {
    '0,8': 1, '0,9': 0, '0,10': 0, '0,11': 1, '0,12': 0, '0,13': 1, '0,14': 1, '0,15': 0, '0,16': 1,
    '1,9': 1, '1,10': 0, '1,11': 0, '1,13': 1, '1,14': 0, '2,10': 1,
  };
  let s = '';
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const seat = at[`${r},${c}`];
    s += `<g transform="translate(${c * CELL + CELL / 2} ${(rows - 1 - r) * CELL + CELL / 2})">${seat === undefined ? '<circle r="19" fill="#8a5a24" opacity=".16"/>' : piece(seat)}</g>`;
  }
  return parse(`<svg width="${cols * CELL}" height="${rows * CELL}" viewBox="0 0 ${cols * CELL} ${rows * CELL}" aria-hidden="true">${s}</svg>`);
}

export function mountBoard(host: HTMLElement, api: BoardApi): MatchBoard {
  let state: State | null = null;
  let seat = 0;
  let live = false;
  /** The column picked, until it's sent or taken back. */
  let picked: number | null = null;
  let matchUuid = '';

  const holder = document.createElement('div');
  holder.className = 'four-board';
  host.appendChild(holder);
  const back = button('subtle', 'Take back', () => pick(null));
  const send = button('primary', 'Send', () => void go());
  const bar = document.createElement('div');
  bar.className = 'four-actions';
  bar.append(back, send);
  api.controls.appendChild(bar);

  async function go(): Promise<void> {
    if (picked === null || !live) return;
    const col = picked;
    // Kept through the request, so the piece waits over its column.
    if (await api.play({ col })) return;
    pick(null);
  }

  function pick(col: number | null): void {
    picked = col;
    if (col !== null) api.haptic('light');
    draw(false);
  }

  /** What a screen reader hears for a column. */
  function columnLabel(board: Cell[][], col: number): string {
    const seats = board.map((r) => r[col]).filter((v): v is number => v !== null && v !== undefined);
    if (!seats.length) return `Column ${col + 1}, empty`;
    const from = seats.map((s) => (s === seat ? 'yours' : 'theirs')).join(', ');
    return `Column ${col + 1}, from the bottom: ${from}${seats.length === ROWS ? '. Full' : ''}`;
  }

  function draw(drop: boolean): void {
    if (!state) return;
    const { board, last } = state;
    const row = picked === null ? -1 : landing(board, picked);
    const ghost = picked !== null && row !== -1 ? { col: picked, row, seat } : null;
    const focused = holder.contains(document.activeElement) ? document.activeElement?.getAttribute('data-col') : null;
    let s = `<svg viewBox="0 0 ${WIDTH} ${HOVER + PANEL + 8}" role="group" aria-label="Board">`;
    if (ghost) s += `<g transform="translate(${x(ghost.col)} 28)"><g class="is-hovering">${piece(seat)}</g></g>`;
    s += `<g transform="translate(0 ${HOVER})">${panel(board, { last, drop, line: winningLine(state), ghost })}</g>`;
    for (let c = 0; c < COLS; c++) {
      const open = live && landing(board, c) !== -1;
      s += `<rect class="column" data-col="${c}" x="${LEFT + c * CELL}" y="0" width="${CELL}" height="${HOVER + PANEL}" rx="12" fill="transparent" role="button" tabindex="${open ? 0 : -1}" aria-disabled="${!open}" aria-pressed="${picked === c}" aria-label="${columnLabel(board, c)}"/>`;
    }
    holder.replaceChildren(parse(`${s}</svg>`));
    if (focused) holder.querySelector<SVGElement>(`[data-col="${focused}"]`)?.focus();
    back.disabled = send.disabled = !live || picked === null;
  }

  function choose(target: EventTarget | null): void {
    const col = Number((target as Element | null)?.closest('.column')?.getAttribute('data-col') ?? NaN);
    if (Number.isNaN(col) || !live || !state) return;
    if (landing(state.board, col) === -1) return api.toast('That column is full.');
    // A second tap on the same column sends it.
    if (picked === col) void go();
    else pick(col);
  }
  holder.addEventListener('click', (e) => choose(e.target));
  holder.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    choose(e.target);
  });

  return {
    show(view, now) {
      const next = view.view as unknown as State;
      // Any new position, another game, or somebody else's turn drops the pick.
      if (view.matchUuid !== matchUuid || !view.isMyTurn || next.moves !== state?.moves) picked = null;
      matchUuid = view.matchUuid;
      state = next;
      seat = view.mySeat;
      live = now.live;
      draw(now.fresh);
    },
  };
}
