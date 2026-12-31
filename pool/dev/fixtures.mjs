// Whole games by this game's rules, with the table after every shot, for the
// server's to replay (oddsrabbit-wp-theme, tools/test-match-rules.php). One
// hundredth of a millimetre out anywhere is a failure:
//
//   node dev/fixtures.mjs > ../../oddsrabbit-wp-theme/tools/fixtures/pool.json
import * as esbuild from 'esbuild';

const load = async (file) => {
  const { outputFiles } = await esbuild.build({ entryPoints: [file], bundle: true, format: 'esm', platform: 'node', write: false });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
};
const { rules, canPlace, targetOf } = await load('src/rules.ts');
const { choose } = await load('src/bot.ts');

let seed = 11;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const int = (a, b) => a + Math.floor(random() * (b - a + 1));

/** Any legal shot at all: hard, soft, spun and mostly pointless. */
function wild(state, seat) {
  const move = { type: 'shot', dx: int(-9999, 9999), dy: int(-9999, -1), power: int(1, 1000), side: int(-70, 70), follow: int(-70, 70) };
  if (state.ballInHand) do move.cue = [int(2850, 96150), int(state.phase === 'break' ? 148500 : 2850, 195150)]; while (!canPlace(state.balls, move.cue, state.phase === 'break'));
  if (targetOf(state, seat) === 'eight') move.pocket = int(0, 5);
  return move;
}

const games = Array.from({ length: 16 }, (_, i) => {
  let state = rules.initial(2, i + 1);
  const start = state;
  let seat = 0;
  const shots = [];
  for (;;) {
    const move = i % 2 ? wild(state, seat) : choose(state, seat, ['easy', 'steady', 'sharp'][(i / 2 + seat) % 3], random);
    const next = rules.apply(state, seat, move);
    state = next.state;
    shots.push([seat, move, state.balls, state.last]);
    const end = rules.outcome(state);
    if (end || shots.length === 40) return { start, shots, end, state };
    if (!next.again) seat = 1 - seat;
  }
});
console.log(`[\n${games.map((g) => JSON.stringify(g)).join(',\n')}\n]`);
