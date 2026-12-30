# Find the Rabbit

One rabbit is hiding in a crowd of animals drawn in pen. The card at the top
says who: their ears, what they wear and its pattern. Tap them, and color runs
out from them over the whole crowd.

A player asked for a find-one-in-a-crowd game. The names, art and presentation
are our own: keep it that way (no "Wanted" posters).

## Today's search

- Five crowds a day, the same for everyone, dealt on the device from the day's
  number. They get bigger, then move, and the last is nothing but rabbits.
  Every day hides at least one rabbit in each third of the screen and never more
  than two in the same one.
- Ranked on time, fastest first. A wrong tap adds 3 seconds, and says what was
  wrong ("Wrong ears").
- **Home is five empty frames** (look 3, picked 2026-12-30) that fill as rabbits
  are found: the same page before, during and after the day's search. The rules
  open by themselves before the first search, and from the ? after that.
- **The finish screen has the day's board on it**: the leaders, and whoever is just
  ahead of and behind the player, for everyone or for friends. The full boards
  (Today, Friends, Season) open from *See all* and the trophy.
- **One go a day, on real time.** The clock runs on if the game is closed or the
  menu is open, and the crowd is hidden meanwhile. It stands still only
  while the photo is taken and one crowd runs off and the next runs on (`CHEER_MS`).
- Two writes to one row on `puzzle-N`: 0 at the start, then the score. The server
  times the finish from the start row, so a ranked day can't start offline. A day
  finished offline is sent when the game is next opened, but the server's own
  clock is what counts by then. `scores/already-submitted` means an earlier try
  got there, so it counts as sent.
- A search finished after midnight UTC still ends on its own day's finish screen,
  with a button to the new day.
- Saves are kept per account in the browser as well as on the platform. What was
  played signed out goes to the next account to sign in, once.
- The score is `round(600000 / (60 + seconds))`, so a month of days adds up on the
  season board. Players only ever see times.
- ⚠️ Changing how `deal` uses its random numbers deals a live day again.
  `daily.test.ts` pins one day's crowds to catch it.

## The crowds

- Exactly one animal ever matches the card, and it is always on screen
  (`rules.test.ts`). Lookalikes are right in every way but one.
- **Color never gives it away.** The first mock dressed only the rabbits, in
  color, which made it a game of spotting the color. While you search,
  everything is pen on paper.
- Each animal moves in its own time, slowly (`motion.ts`): the first two crowds
  fidget, the next two hop about, the last trades places. Rows once slid from side
  to side together, which looked like a conveyor belt.
- **A find is a photo**: a flash, the picture turns to color and flies into its
  frame, the crowd colors, runs off, and the next one runs on in pen.
- They are laid out in one fixed space and scaled to fit, so they're the same on
  every phone and on the web, and nobody is ever cut off at an edge.

## Third-party

- Bricolage Grotesque 800, SIL Open Font License 1.1: Word Battle's copy, with
  its `OFL.txt`, both copied into the build.

## Where things are

- `src/rules.ts`: dealing a crowd
- `src/motion.ts`: how everyone moves, and so what a tap hits
- `src/daily.ts`: the calendar, the day's crowds, its clock, score and streak
- `src/scores.ts`: the platform: saving, today's row, the boards
- `src/art.ts`: the animals, in pen and in color
- `src/main.ts`: the search, the drawing loop and the cards
- `src/sound.ts`: synthesised sounds

```sh
npm run build && npm run dev   # http://localhost:8794/, with a pretend host and boards
npm test
npm run type-check
node dev/icon.mjs              # redraw icon/ from the animals (needs Chrome)
```

Build the repo root first: the game reads its `dist/`. `dev/mock-host.js` lists
the harness's URL options (`?reset=1` plays the day again).

On the web side (`oddsrabbit-wp-theme`) the day lives in `DailyGameRegistry.php`
(epoch, season, results push), `AppScoreVerifier::verifyRabbitSearch` (timing),
`AppScoreBounds.php`, `GamesHomeService::searchLabel` and
`tools/setup-apps-platform.php`. The numbers in `daily.ts` are repeated there:
change both together.
