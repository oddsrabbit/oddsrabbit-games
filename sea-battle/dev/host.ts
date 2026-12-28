import { startDevHost } from '../../src/match/dev/dev-host';
import { choose } from '../src/bot';
import { rules, type Boat } from '../src/rules';

const mine: Boat[] = [[9, false], [22, true], [32, true], [51, false], [27, true]];
const theirs: Boat[] = [[18, false], [38, true], [8, true], [60, false], [47, true]];
const shots = (list: number[]) => list.map((shot) => ({ shot }));

startDevHost({
  game: 'sea-battle',
  rules: { ...rules, choose: (state, seat) => choose(state, seat, 'steady', Math.random) },
  // Seat 1 hides second and shoots first, so the shots start with theirs.
  opening: [{ fleet: mine }, { fleet: theirs }, ...shots([42, 0, 5, 38, 63, 46, 30, 54, 7, 25, 56, 18, 44])],
  won: [{ fleet: mine }, { fleet: theirs }, ...shots([0, 18, 1, 19, 2, 20, 3, 21, 4, 38, 5, 46, 6, 54, 7, 8, 24, 16, 25, 24, 26, 60, 28, 61, 29, 47, 30, 55])],
});
document.querySelector('iframe')!.src = './sea-battle/index.html';
