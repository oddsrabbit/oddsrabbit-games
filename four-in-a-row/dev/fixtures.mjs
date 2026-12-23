// Random whole games by this game's rules, for the server's to replay
// (oddsrabbit-wp-theme, tools/test-match-rules.php):
//
//   node dev/fixtures.mjs > ../../oddsrabbit-wp-theme/tools/fixtures/four-in-a-row.json
import * as esbuild from 'esbuild';

const { outputFiles } = await esbuild.build({ entryPoints: ['src/rules.ts'], bundle: true, format: 'esm', platform: 'node', write: false });
const { rules } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

let seed = 4;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

/** Moves as a string of columns, the winning seat or null, and the board from the bottom row up. */
function play() {
  let state = rules.initial(2);
  let moves = '';
  for (let seat = 0; ; seat = 1 - seat) {
    const open = [0, 1, 2, 3, 4, 5, 6].filter((c) => state.board[5][c] === null);
    const col = open[Math.floor(random() * open.length)];
    state = rules.apply(state, seat, { col }).state;
    moves += col;
    const end = rules.outcome(state);
    if (end) return { moves, winner: end.winner, board: state.board.flat().map((v) => v ?? '.').join('') };
  }
}
const won = [];
const drawn = [];
while (won.length < 80 || drawn.length < 4) {
  const game = play();
  const list = game.winner === null ? drawn : won;
  if (list.length < (list === won ? 80 : 4)) list.push(game);
}
console.log(`[\n${[...won, ...drawn].map((g) => JSON.stringify(g)).join(',\n')}\n]`);
