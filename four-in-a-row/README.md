# Four in a Row

Drop rabbit counters into seven columns; the first to line up four wins. Two
players, one move at a time with no clock, or the computer at three levels.

The list, invites, chat, nudges and results are the shared match screens in
[`../src/match`](../src/match). This folder holds only what is the game's own:

- `src/rules.ts` — the rules, the same as the server's `ConnectFourRules.php`
  (game id `connect4`, which players never see)
- `src/bot.ts` — the computer: Easy, Steady, Sharp
- `src/board.ts` — the maple board and counters, and picking a column
- `src/game.ts` — the words, art and settings for the match screens

Games against the computer stay on the device (`../src/match/computer.ts`).

```sh
npm run build && npm run dev   # http://localhost:8791/, with a pretend server
npm test                       # rules, and that each level beats the one below
npm run type-check
node dev/icon.mjs              # redraw icon/ from the counters (needs Chrome)
```

`dev-host.ts` in `../src/match/dev` lists the harness's URL options. After
changing the rules, `dev/fixtures.mjs` writes the games the server's tests replay.
Build the repo root first: the game reads its `dist/`.

The headings use Bricolage Grotesque (SIL Open Font License 1.1), copied with its
licence from `../word-battle/fonts` at build time.
