import { startDevHost } from '../../src/match/dev/dev-host';
import { choose } from '../src/bot';
import { rules } from '../src/rules';
import { seeded } from '../src/levels';

// Games already under way, played out by the computer against itself.
const pretend = { ...rules, initial: (seats: number) => rules.initial(seats, 8), choose: (state: Parameters<typeof choose>[0], seat: number) => choose(state, seat, 'steady', Math.random) };
function moves(seed: number, until: (turn: number, n: number, over: boolean) => boolean): { out: Record<string, unknown>[]; winner?: number | null } {
  const random = seeded(seed);
  const out: Record<string, unknown>[] = [];
  let state = pretend.initial(2);
  let turn = 0;
  for (let n = 0; !until(turn, n, !!rules.outcome(state)); n++) {
    const move = choose(state, turn, 'steady', random);
    out.push(move);
    const next = rules.apply(state, turn, move);
    state = next.state;
    if (!next.again) turn = 1 - turn;
  }
  return { out, winner: rules.outcome(state)?.winner };
}
let won = moves(1, (_turn, _n, over) => over);
for (let seed = 2; won.winner !== 0; seed++) won = moves(seed, (_turn, _n, over) => over);
let before = 1;
startDevHost({
  game: 'pool-8',
  rules: pretend,
  // Stops when the turn has just come back to the player.
  opening: moves(8, (turn, n) => { const back = turn === 0 && before === 1 && n > 4; before = turn; return back; }).out,
  won: won.out,
});
document.querySelector('iframe')!.src = './pool/index.html';
