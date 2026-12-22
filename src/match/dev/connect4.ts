// Connect Four, the smallest real match game: what startMatchGame() needs from
// one, and the way to try the shared screens on their own (serve.mjs). Its
// rules match ConnectFourRules.php. Not a game we ship.

import type { MatchView } from '../../sdk/sdk';
import type { FakeRules } from '../fake-server';
import type { AnyMatch, MatchGame } from '../types';

const COLS = 7;
const ROWS = 6;
type Cell = number | null;

export interface State {
  /** `board[row][col]`, row 0 at the bottom. */
  board: Cell[][];
  moves: number;
  last: { row: number; col: number } | null;
}

function fourThrough(board: Cell[][], row: number, col: number): boolean {
  const seat = board[row]?.[col];
  const run = (dr: number, dc: number): number => {
    let n = 0;
    while (board[row + dr * (n + 1)]?.[col + dc * (n + 1)] === seat) n++;
    return n;
  };
  return [[0, 1], [1, 0], [1, 1], [1, -1]].some(([dr = 0, dc = 0]) => 1 + run(dr, dc) + run(-dr, -dc) >= 4);
}

export const rules: FakeRules<State> = {
  initial: () => ({ board: Array.from({ length: ROWS }, () => Array<Cell>(COLS).fill(null)), moves: 0, last: null }),
  apply(state, seat, move) {
    const col = move.col;
    if (!Number.isInteger(col) || (col as number) < 0 || (col as number) >= COLS) throw new Error('A move is { col: 0..6 }.');
    const row = state.board.findIndex((r) => r[col as number] === null);
    if (row === -1) throw new Error('That column is full.');
    const board = state.board.map((r) => [...r]);
    board[row]![col as number] = seat;
    return { state: { board, moves: state.moves + 1, last: { row, col: col as number } } };
  },
  outcome({ board, last, moves }) {
    if (last && fourThrough(board, last.row, last.col)) return { winner: board[last.row]![last.col]! };
    return moves >= COLS * ROWS ? { winner: null } : null;
  },
  view: (state) => ({ ...state }),
  // The first open column from the middle out.
  choose: (state) => ({ col: [3, 2, 4, 1, 5, 0, 6].find((c) => state.board[ROWS - 1]![c] === null) }),
};

const COLOURS = ['#d8432b', '#e3ab17'];
const NAMES = ['red', 'yellow'];
const boardOf = (view: MatchView): Cell[][] => (view.view as unknown as State).board;

function svg(board: Cell[][], last: State['last'] = null): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const root = document.createElementNS(NS, 'svg');
  root.setAttribute('viewBox', `0 0 ${COLS * 10} ${ROWS * 10}`);
  const add = (tag: string, attrs: Record<string, string | number>): SVGElement => {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    root.appendChild(node);
    return node;
  };
  add('rect', { width: COLS * 10, height: ROWS * 10, rx: 4, fill: '#2f5fb3' });
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const seat = board[r]?.[c] ?? null;
      const disc = add('circle', {
        cx: c * 10 + 5, cy: (ROWS - 1 - r) * 10 + 5, r: 4, fill: seat === null ? '#dfe7f5' : COLOURS[seat]!,
      });
      if (last?.row === r && last.col === c) disc.classList.add('is-last');
    }
  }
  return root;
}

const sample = (): Cell[][] => {
  let s = rules.initial(2);
  [3, 3, 2, 4, 4, 2, 5].forEach((col, i) => { s = rules.apply(s, i % 2, { col }).state; });
  return s.board;
};

export const connectFour: MatchGame = {
  id: 'connect4',
  name: 'Connect Four',
  minSeats: 2,
  maxSeats: 2,
  tagline: 'Four in a row, one move at a time.',
  steps: [
    ['Challenge someone.', 'Pick a person, send a link, or let us find you an opponent.'],
    ['Move whenever.', 'No clock. You get a notification when it’s your turn.'],
    ['Line up four.', 'Across, up or on a slant.'],
  ],
  howTo: '<h3>The idea</h3><p>Take turns dropping a disc into a column. The first to line up four, in any direction, wins.</p>',
  claimText: 'The game is scored as it stands, so it’s a draw.',
  art: (where) => (where === 'hero' ? svg(sample()) : null),
  preview: (view) => svg(boardOf(view)),
  facts: (view) => `You’re ${NAMES[view.mySeat]}`,
  playerDetail: (_view, player) => NAMES[player.seat] ?? '',
  moveText(match: AnyMatch, who) {
    const col = match.lastMove?.move.col;
    return typeof col === 'number' ? `${who} played column ${col + 1}` : null;
  },
  endReason: (view) => (view.winnerSeat === null ? 'The board is full.' : 'Four in a row.'),
  highlights: (view) => [{ label: 'Moves', value: String((view.view as unknown as State).moves) }],
  mount(host, api) {
    const columns = document.createElement('div');
    columns.className = 'c4-columns';
    const holder = document.createElement('div');
    holder.className = 'c4-board';
    const buttons = Array.from({ length: COLS }, (_, col) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label', `Column ${col + 1}`);
      b.addEventListener('click', () => void api.play({ col }));
      columns.appendChild(b);
      return b;
    });
    host.appendChild(holder);
    return {
      show(view, { live, fresh }) {
        const { board, last } = view.view as unknown as State;
        const drawn = svg(board, last);
        drawn.classList.toggle('is-fresh', fresh);
        holder.replaceChildren(drawn, columns);
        buttons.forEach((b, col) => { b.disabled = !live || board[ROWS - 1]![col] !== null; });
      },
    };
  },
};
