import type { MatchView } from '../../src/sdk/sdk';
import type { MatchGame } from '../../src/match/types';
import { LEVELS, choose } from './bot';
import { SEAT_NAMES, band, counters, miniature, mountBoard } from './board';
import { rules, winningLine, type State } from './rules';

const stateOf = (view: MatchView): State => view.view as unknown as State;

/** Won on the slant, for the first screen. */
const sample = (): State =>
  [3, 4, 4, 5, 2, 5, 5, 6, 1, 6, 6, 3, 6].reduce((s, col, i) => rules.apply(s, i % 2, { col }).state, rules.initial(2));

export const fourInARow: MatchGame = {
  // The rules class on the server, not a name anyone sees.
  id: 'connect4',
  name: 'Four in a Row',
  minSeats: 2,
  maxSeats: 2,
  tagline: 'Drop your rabbits. Line up four.',
  steps: [
    ['Challenge someone.', 'Pick a person, send a link, or let us find you an opponent.'],
    ['Move whenever.', 'No clock. You get a notification when it’s your turn.'],
    ['Line up four.', 'Across, up or on a slant, before they do.'],
  ],
  howTo:
    '<h3>The idea</h3><p>Take turns dropping a counter into one of the seven columns. It falls to the lowest free place. The first to line up four of their own, across, up or on a slant, wins.</p>'
    + '<h3>Your move</h3><p>Tap a column to see where your counter would land, then press <strong>Send</strong>, or tap the same column again. Until then you can take it back.</p>'
    + '<h3>If nobody does</h3><p>When the board is full with no four in a row, it’s a draw.</p>'
    + '<h3>No clock</h3><p>Move when it suits you. You can nudge someone after a day, and end the game with a win after 14 days without a move.</p>'
    + '<h3>The computer</h3><p>Pick a level and play any time. You can take back a move from the ⋯ menu. These games stay on this device and don’t count toward your record.</p>',
  claimText: 'The game ends now and you win.',
  computer: { rules, levels: LEVELS, choose },
  art: (where) =>
    where === 'band' ? band() : where === 'hero' ? miniature(sample()) : counters(where === 'quick' ? [0, 1] : where === 'friends' ? [1, 0] : [1]),
  preview: (view) => miniature(stateOf(view)),
  facts: (view) => `You’re ${SEAT_NAMES[view.mySeat]}`,
  playerDetail: (_view, player) => SEAT_NAMES[player.seat] ?? '',
  moveText(match, who) {
    const col = match.lastMove?.move.col;
    return typeof col === 'number' ? `${who} played column ${col + 1}` : null;
  },
  endReason(view) {
    if (winningLine(stateOf(view))) return 'Four in a row.';
    return view.winnerSeat === null ? 'The board is full.' : '';
  },
  highlights: (view) => [{ label: 'Moves', value: String(stateOf(view).moves) }],
  mount: mountBoard,
};
