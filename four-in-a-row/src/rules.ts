// The rules, for the board's own checks and games against the computer. The
// server has the last word in a game between people: ConnectFourRules.php
// (game id `connect4`) in the web repo. Change both together.

import type { GameRules } from '../../src/match/types';

export const COLS = 7;
export const ROWS = 6;
export type Cell = number | null;

export interface State {
  /** `board[row][col]`, row 0 at the bottom. */
  board: Cell[][];
  moves: number;
  last: { row: number; col: number } | null;
}
export interface Spot { row: number; col: number }

const DIRECTIONS = [[0, 1], [1, 0], [1, 1], [1, -1]] as const;

/** The four or more in a line through a square, end to end, or null. */
export function lineThrough(board: Cell[][], { row, col }: Spot): Spot[] | null {
  const seat = board[row]?.[col];
  if (seat === null || seat === undefined) return null;
  for (const [dr, dc] of DIRECTIONS) {
    const walk = (sign: number): Spot[] => {
      const out: Spot[] = [];
      for (let r = row + dr * sign, c = col + dc * sign; board[r]?.[c] === seat; r += dr * sign, c += dc * sign) out.push({ row: r, col: c });
      return out;
    };
    const line = [...walk(-1).reverse(), { row, col }, ...walk(1)];
    if (line.length >= 4) return line;
  }
  return null;
}

export const winningLine = ({ board, last }: State): Spot[] | null => (last ? lineThrough(board, last) : null);

/** The row a piece would land in, or -1 when the column is full. */
export const landing = (board: Cell[][], col: number): number => board.findIndex((r) => r[col] === null);

export const rules: GameRules<State> = {
  initial: () => ({ board: Array.from({ length: ROWS }, () => Array<Cell>(COLS).fill(null)), moves: 0, last: null }),
  apply(state, seat, { col }) {
    if (typeof col !== 'number' || !Number.isInteger(col)) throw new Error('A move is { col: 0..6 }.');
    if (col < 0 || col >= COLS) throw new Error('Column out of range.');
    const row = landing(state.board, col);
    if (row === -1) throw new Error('That column is full.');
    const board = state.board.map((r) => [...r]);
    board[row]![col] = seat;
    return { state: { board, moves: state.moves + 1, last: { row, col } } };
  },
  outcome(state) {
    if (winningLine(state)) return { winner: state.board[state.last!.row]![state.last!.col]! };
    return state.moves >= COLS * ROWS ? { winner: null } : null;
  },
  view: (state) => ({ ...state }),
};
