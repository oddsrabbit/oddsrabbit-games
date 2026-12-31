# Pool

Casual 8-ball for two, one visit at a time with no clock, or the computer at
three levels. You keep shooting until you miss. The plan and the decisions are
in [`../docs/proposals/pool.md`](../docs/proposals/pool.md).

The list, invites, chat, nudges and results are the shared match screens in
[`../src/match`](../src/match). This folder holds only what is the game's own:

- `src/physics.ts`: what a shot does to the balls, the same to the last bit as
  the server's `PoolPhysics.php`
- `src/rules.ts`: the rules, the same as the server's `PoolRules.php` (game id
  `pool-8`)
- `src/bot.ts`: the computer
- `src/look.ts`: the table, the balls and the cue
- `src/band.ts`: the banner above the list, five balls thrown anywhere on the cloth
- `src/board.ts`: aiming, the controls, and showing shots
- `src/game.ts`: the words, art and settings for the match screens

**The server plays every shot.** The game sends the aim, power and spin, never
the result. So PHP and JavaScript must agree exactly:

- `physics.ts` may use only `+ - * /`, `Math.sqrt`, `Math.floor` and
  comparisons, in the same order as the PHP. A test checks which ones it uses.
- Any change to it changes shots in games under way. Before launch, change both
  copies and write the fixtures again. After launch, add a new `PHYSICS` number,
  server first, and keep the old one for old games.
- `dev/fixtures.mjs` writes the games the server's tests replay
  (`tools/fixtures/pool.json` in the web repo).

**The table is a 7-foot one**, not the 9 feet of tournaments. A ball is the same
size on both, so on the smaller table it's about 23% bigger on a phone.

The balls start rolling only once the server has the shot. If they moved first,
a player could see a miss, close the game before it was sent, and try again.

```sh
npm run build && npm run dev   # http://localhost:8795/, with a pretend server
npm test                       # physics, rules, and that each level beats the one below
npm run type-check
node dev/icon.mjs              # redraw icon/ (needs Chrome)
```

`dev-host.ts` in `../src/match/dev` lists the harness's URL options.
Build the repo root first: the game reads its `dist/`.

The headings use Bricolage Grotesque (SIL Open Font License 1.1), copied with its
licence from `../word-battle/fonts` at build time.
