import type { MatchView } from '../../src/sdk/sdk';
import type { AnyMatch, MatchGame } from '../../src/match/types';
import { band } from './band';
import { mountBoard } from './board';
import { LEVELS, choose } from './bot';
import { ballPicture, tablePicture } from './look';
import { left, rules, targetOf, type Last, type State } from './rules';
import { sound } from './sound';

const stateOf = (match: MatchView): State => match.view as unknown as State;

/** Partway through a game, for the first screen. */
const SAMPLE: ([number, number] | null)[] = [
  [49500, 150000], [21000, 38000], null, [70500, 61000], null, [36500, 24500], null, [83500, 88000],
  [50000, 49000], [64500, 27000], null, [12500, 71000], [40500, 73500], null, [88000, 40500], null,
];

/** What the last shot did: from the view, or on a list row from the recap. */
function lastShot(match: AnyMatch): Pick<Last, 'visit' | 'foul' | 'eight'> | null {
  if ('view' in match) return stateOf(match).last ?? null;
  return match.recap as unknown as Pick<Last, 'visit' | 'foul' | 'eight'> | null;
}

export const pool: MatchGame = {
  id: 'pool-8',
  name: 'Pool',
  minSeats: 2,
  maxSeats: 2,
  tagline: 'Pot your seven, then the 8.',
  steps: [
    ['Challenge someone.', 'Pick a person, send a link, or let us find you an opponent.'],
    ['Line it up.', 'Drag to aim, then pull back and let go.'],
    ['Keep the table.', 'You shoot until you miss, whenever it suits you.'],
  ],
  howTo:
    '<h3>The idea</h3><p>One of you pots the solids (1 to 7), the other the stripes (9 to 15). Clear yours, then pot the 8 to win. You keep shooting until you miss.</p>'
    + '<h3>Taking a shot</h3><p>Drag anywhere to turn the aim, or tap where you want it. Drag slowly for tiny changes. Then take hold of the cue, pull it back and let go. With little room behind the cue ball, pull the bar under the table instead. Push either one back to change your mind.</p>'
    + '<h3>Spin</h3><p>The white ball at the bottom left sets where the cue hits. High makes the cue ball run on, low brings it back, and left or right changes how it comes off a cushion.</p>'
    + '<h3>Solids or stripes</h3><p>Nobody has a kind until someone pots one after the break. If one shot pots both kinds, it stays open.</p>'
    + '<h3>Fouls</h3><p>Potting the cue ball, hitting nothing, hitting the wrong ball first, or potting nothing without any ball reaching a cushion. The other player then puts the cue ball anywhere.</p>'
    + '<h3>The 8</h3><p>Tap the pocket you’re sending it to. Potting it early, in another pocket or on a foul loses the game. On the break it just comes back.</p>'
    + '<h3>No clock</h3><p>Shoot when it suits you. You can nudge someone after a day, and end the game with a win after 14 days without a move. Forty shots in a row with nothing potted is a draw.</p>'
    + '<h3>The computer</h3><p>Pick a level and play any time. The aiming line is longer on the easier levels. These games stay on this device and don’t count toward your record.</p>',
  claimText: 'The game ends now and you win.',
  // No take-backs: the same shot would always do the same thing.
  computer: { rules, levels: LEVELS, choose, undo: false },
  art: (where) =>
    where === 'band' ? band()
      : where === 'hero' ? tablePicture(SAMPLE, 270, true)
        : where === 'quick' ? ballPicture(72, 60, 32, [[0, 20, 30], [8, 54, 30]])
          : where === 'friends' ? ballPicture(72, 60, 32, [[3, 20, 30], [10, 54, 30]])
            : ballPicture(72, 60, 38, [[8, 36, 30]]),
  preview: (match) => tablePicture(stateOf(match).balls, 124),
  facts(match) {
    const state = stateOf(match);
    const group = state.groups[match.mySeat];
    if (!group) return state.phase === 'break' ? 'Yours to break' : 'Open table';
    const n = left(state.balls, group).length;
    return targetOf(state, match.mySeat) === 'eight' ? 'Only the 8 left' : `You’re on ${group}, ${n} to go`;
  },
  playerDetail(match, player) {
    const state = stateOf(match);
    return state.groups?.[player.seat] ?? '';
  },
  moveText(match, who) {
    if (match.lastMove?.move.type !== 'shot') return null;
    const last = lastShot(match);
    if (!last) return `${who} took a shot`;
    if (last.eight === 'won') return `${who} potted the 8`;
    if (last.eight) return `${who} lost it on the 8`;
    const potted = last.visit ? `potted ${last.visit}` : '';
    if (last.foul) return `${who} ${potted ? `${potted}, then fouled` : 'fouled'}`;
    const again = match.status === 'active' && 'turnSeat' in match && match.turnSeat === match.lastMove.seat;
    return `${who} ${potted ? `${potted}${again ? '' : ', then missed'}` : 'potted nothing'}`;
  },
  endReason(match) {
    const last = stateOf(match).last;
    const mine = last?.seat === match.mySeat;
    const whose = mine ? 'You' : 'They';
    switch (last?.eight) {
      case 'won': return `${whose} cleared up and potted the 8.`;
      case 'early': return `${whose} potted the 8 too soon.`;
      case 'pocket': return `${whose} potted the 8 in the wrong pocket.`;
      case 'foul': return `${whose} fouled on the 8.`;
      default: return match.winnerSeat === null ? 'Forty shots without a pot.' : '';
    }
  },
  highlights(match) {
    const { shots, made } = stateOf(match);
    const n = shots?.[match.mySeat] ?? 0;
    return n ? [{ label: 'Your shots', value: String(n) }, { label: 'Balls potted', value: String(made[match.mySeat]) }] : [];
  },
  menu: () => [{ label: sound.muted ? 'Turn sound on' : 'Turn sound off', run: () => sound.setMuted(!sound.muted) }],
  mount: mountBoard,
};
