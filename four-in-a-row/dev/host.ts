import { startDevHost } from '../../src/match/dev/dev-host';
import { choose } from '../src/bot';
import { rules } from '../src/rules';

startDevHost({
  game: 'connect4',
  rules: { ...rules, choose: (state, seat) => choose(state, seat, 'easy', Math.random) },
  opening: [3, 2, 3, 2, 4, 4].map((col) => ({ col })),
  won: [3, 4, 4, 5, 2, 5, 5, 6, 1, 6, 6, 3, 6].map((col) => ({ col })),
});
document.querySelector('iframe')!.src = './four-in-a-row/index.html';
