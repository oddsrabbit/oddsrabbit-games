import type { MatchView } from '../../src/sdk/sdk';
import type { AnyMatch, MatchGame } from '../../src/match/types';
import { NAMES, band, mapSvg, ships, theirMap, yourMap } from './art';
import { mountBoard } from './board';
import { LEVELS, choose } from './bot';
import { FLEET, rules, type Boat, type Last, type State, type View } from './rules';

const viewOf = (match: MatchView): View => match.view as unknown as View;

/** Partway through a game, for the first screen. */
function sample(): View {
  const fleet: Boat[] = [[9, false], [38, true], [32, true], [51, false], [27, true]];
  let state: State = rules.initial(2);
  for (const seat of [0, 1]) state = rules.apply(state, seat, { fleet }).state;
  for (const shot of [0, 38, 22, 46, 5, 54, 43, 9, 57, 10]) state = rules.apply(state, 0, { shot }).state;
  return rules.view(state, 0) as unknown as View;
}

/** What the last shot did: from the view, or on a list row from the recap. */
function lastShot(match: AnyMatch): Pick<Last, 'result' | 'boat'> | null {
  if ('view' in match) return viewOf(match).last ?? null;
  return match.recap as unknown as Pick<Last, 'result' | 'boat'> | null;
}

export const seaBattle: MatchGame = {
  id: 'sea-battle',
  name: 'Sea Battle',
  minSeats: 2,
  maxSeats: 2,
  tagline: 'Hide your ships. Find theirs.',
  steps: [
    ['Challenge someone.', 'Pick a person, send a link, or let us find you an opponent.'],
    ['Hide your fleet.', 'Five ships on a map only you can see.'],
    ['Take turns shooting.', 'One shot each, whenever it suits you. Sink all five to win.'],
  ],
  howTo:
    '<h3>The idea</h3><p>You each hide five ships on your own map, then take turns shooting at squares on the other’s. The first to sink the whole fleet wins.</p>'
    + '<h3>Hiding</h3><p>Drag a ship to move it and tap it to turn it, or press <strong>Shuffle</strong>. Ships may touch but not overlap. Once you press <strong>Ready</strong> they stay put.</p>'
    + '<h3>Who shoots first</h3><p>One player hides first, and the other takes the first shot.</p>'
    + '<h3>Your shot</h3><p>Tap a square, then press <strong>Fire</strong> or tap it again. A cross is a miss and a red stamp is a hit. When every square of a ship is hit it sinks, and you’re told which one. It’s one shot each, even after a hit.</p>'
    + '<h3>Their shot</h3><p>Both maps stay in view, and the one lit up in orange is being shot at. Their latest shot on your fleet stays outlined. A screen too small for two maps shows one at a time, with a button to look at the other.</p>'
    + '<h3>The fleet</h3><p>One galleon of 4 squares, two frigates of 3 and two sloops of 2.</p>'
    + '<h3>No clock</h3><p>Move when it suits you. You can nudge someone after a day, and end the game with a win after 14 days without a move.</p>'
    + '<h3>The computer</h3><p>Pick a level and play any time. It can’t see your ships. These games stay on this device and don’t count toward your record.</p>',
  claimText: 'The game ends now and you win.',
  // No take-backs: a shot you could take back would be a free look.
  computer: { rules, levels: LEVELS, choose, undo: false },
  art: (where) =>
    where === 'band' ? band()
      : where === 'hero' ? mapSvg(theirMap(sample(), 0, 43), 43)
        : ships(where === 'quick' ? [3, 2] : where === 'friends' ? [2, 3] : [3]),
  preview(match) {
    const view = viewOf(match);
    return mapSvg(view.fleet ? theirMap(view, match.mySeat, 28) : yourMap(view, match.mySeat, 28), 28);
  },
  facts(match) {
    const view = viewOf(match);
    if (!view.fleet) return match.isMyTurn ? 'Hide your fleet' : 'They hide first';
    return `${view.sunk[1 - match.mySeat]!.length} of ${FLEET.length} found`;
  },
  playerDetail(match, player) {
    const view = viewOf(match);
    if (!view.hidden) return '';
    return view.hidden[player.seat] ? `${FLEET.length - view.sunk[player.seat]!.length} afloat` : 'hiding';
  },
  moveText(match, who) {
    const last = match.lastMove;
    if (!last) return null;
    const mine = last.seat === match.mySeat;
    // The server never sends where a fleet went, only that it was hidden.
    if (last.move.shot === undefined) return `${who} hid ${mine ? 'your' : 'their'} fleet`;
    const shot = lastShot(match);
    if (!shot) return `${who} took a shot`;
    if (shot.result === 'miss') return `${who} missed`;
    if (shot.result === 'hit') return mine ? `${who} hit a ship` : `${who} hit one of your ships`;
    return `${who} sank ${mine ? 'their' : 'your'} ${NAMES[shot.boat ?? 0]}`;
  },
  endReason(match) {
    const all = viewOf(match).sunk?.some((s) => s.length === FLEET.length);
    return all ? (match.winnerSeat === match.mySeat ? 'You sank the whole fleet.' : 'Your whole fleet was sunk.') : '';
  },
  highlights(match) {
    const shots = viewOf(match).shots?.[match.mySeat] ?? [];
    if (!shots.length) return [];
    return [
      { label: 'Your shots', value: String(shots.length) },
      { label: 'On target', value: `${Math.round((shots.filter(([, hit]) => hit).length / shots.length) * 100)}%` },
    ];
  },
  mount: mountBoard,
};
