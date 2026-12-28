# Sea Battle

Hide five tall ships on an 8 × 8 sea chart, then take turns hunting for the
other player's. Two players, one shot at a time with no clock, or the computer
at three levels.

The list, invites, chat, nudges and results are the shared match screens in
[`../src/match`](../src/match). This folder holds only what is the game's own:

- `src/rules.ts`: the rules and what each seat may see, the same as the
  server's `SeaBattleRules.php` (game id `sea-battle`)
- `src/bot.ts`: the computer. It only reads its own seat's view, so it can't peek
- `src/art.ts`: the chart, the ships and the marks
- `src/board.ts`: hiding a fleet, aiming, and how both maps fit the screen
- `src/game.ts`: the words, art and settings for the match screens

**Secrets.** In a game with a person, the other fleet never reaches the device
until the game is won: the server leaves it out of the view and out of the move
log. Games against the computer are kept whole on the device, so a player who
goes looking in browser storage can find that fleet.

```sh
npm run build && npm run dev   # http://localhost:8793/, with a pretend server
npm test                       # rules, secrets, and that each level is quicker than the one below
npm run type-check
node dev/icon.mjs              # redraw icon/ from the chart and ships (needs Chrome)
```

`dev-host.ts` in `../src/match/dev` lists the harness's URL options. After
changing the rules, `dev/fixtures.mjs` writes the games the server's tests replay.
Build the repo root first: the game reads its `dist/`.
