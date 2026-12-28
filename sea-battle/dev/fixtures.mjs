// Whole games by this game's rules, with what each seat may see along the way,
// for the server's to replay (oddsrabbit-wp-theme, tools/test-match-rules.php):
//
//   node dev/fixtures.mjs > ../../oddsrabbit-wp-theme/tools/fixtures/sea-battle.json
import * as esbuild from 'esbuild';

const load = async (file) => {
  const { outputFiles } = await esbuild.build({ entryPoints: [file], bundle: true, format: 'esm', platform: 'node', write: false });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
};
const { rules } = await load('src/rules.ts');
const { choose } = await load('src/bot.ts');

let seed = 11;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

const games = Array.from({ length: 24 }, (_, i) => {
  let state = rules.initial(2);
  let seat = 0;
  const moves = [];
  const views = {};
  for (;;) {
    const move = choose(state, seat, ['easy', 'steady', 'sharp'][(i + seat) % 3], random);
    const next = rules.apply(state, seat, move);
    state = next.state;
    moves.push([seat, move]);
    const end = rules.outcome(state);
    if (end || moves.length % 15 === 1) views[moves.length] = [rules.view(state, 0), rules.view(state, 1)];
    if (end) return { moves, views, winner: end.winner };
    if (!next.again) seat = 1 - seat;
  }
});
console.log(`[\n${games.map((g) => JSON.stringify(g)).join(',\n')}\n]`);
