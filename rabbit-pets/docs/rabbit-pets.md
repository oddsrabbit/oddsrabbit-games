# Rabbit Pets (cozy real-time virtual pet)

Status: **Phases 1–3 implemented 2026‑09‑24** in `rabbit-pets/`, not yet
deployed: the MVP, update 1 (depth) and update 2 (friends, gifts, the
home-screen widget). The platform pieces it depends on (`time.now`,
`notifications.*`, the Game reminders setting, and the new `showcase.*` /
`gifts.*` verbs under `bridge:social`) are built and waiting on deployment;
the widget's Swift code hasn't been compiled yet (no toolchain here).

**What landed:** `rabbit-pets/` (see its README): the pure simulation with
tests, the pixel art drawn in code, the burrow screen, adoption, the web
sign-in screen, care actions, nap and bake timers (a nap can be ended early),
the daily gift and streak, the away summary, decorating, sharing and
reminders. The
build copies it to `dist/rabbit-pets/`, and the app is registered admin-only in
`tools/setup-apps-platform.php` with `bridge:notifications`.

**Update 1 landed** (all of Phase 2, §7):

- **Personality [A6]**: removed. It was shy, greedy or playful, fixed at
  random by her id, each bending one or two numbers (petting, hunger or
  boredom). With one rabbit for life it was a permanent handicap you couldn't
  see or change, and it never showed in how she acted. Older snapshots still
  carry `trait`; nothing reads it.
- **Upbringing marking [B3]**: removed. It was a permanent mark on day 7
  (freckles, a heart or a tuft) chosen by which care she got most, but
  nearly every rabbit got the heart and it didn't earn its place. Older
  saves keep `marking` and `careCounts`; nothing reads them.
- **Journal [B4]** in `v1:journal`: firsts and milestones, capped at 200.
- **Garden [C5]**: three plots. Strawberries and golden carrots go to a
  pantry for the food tray; a bed of carrots (clover sprouts, before
  the money was renamed) pays carrots. A garden-ready
  reminder joins the others (5 pending at most).
- **Seasonal events [C7]**: Harvest moon, Spooky week, Winterfest, Spring
  bloom, by local date, each selling limited decor or outfits. Winterfest gives
  a free scarf once.
- **Weather by date [C8]**: rolled from the date alone, shown through the
  window with the season's hill colour.
- **Outfits [E2]**: head and neck slots, drawn onto her sprite.
- **Collectibles [E3]**: the old "shiny pebble" find became 12 collectibles
  (4 rare) for a shelf, still 2 carrots each.
- **Holiday mode [G4]**: 1–14 days; needs pause, finds stop, one
  welcome-home reminder.
- **Carrot catch [D3]**: one 30-second mini-game, 3 plays a day, at most
  10 carrots a play.
- The second row became five tools (Decor, Garden, Play, Bake, More); Share,
  Reminders, the journal, the wardrobe, the shelf and holidays live in
  **More**, under her profile.

**Update 2 landed** (Phase 3):

- **Friends [F1]**: a player publishes a small snapshot of her
  (`showcase.publish`, 8 KB max) and reads friends' snapshots
  (`showcase.friends`). Friends are people you follow or who follow you. A
  visit draws their burrow read-only from the snapshot; nothing reads another
  player's `OR.storage`.
- **Gifts [F2]**: `gifts.send/inbox/claim/sentToday`. The platform only
  carries a `kind`: one per friend per UTC day, 10 a day, gone after 7 days,
  and a claim succeeds once. The game pays out on claim (5 carrots, a
  strawberry or +10 joy), and the sender gets a carrot. That's small enough
  that pet state didn't need to become server-validated (§8 had feared it
  would).
- **Home-screen widget [H7]**, in `oddsrabbit-app`: it reads the same snapshot
  through `GET /widget/rabbit-pets` and works out her mood on the device.

**Changed while building:**

- **Storage is four keys, not five.** Carrots (the money), treats and the gift streak live
  in `v1:pet`, so one care action is one write; `v1:burrow` holds decor and
  `v1:settings` the reminder choice and sound; `v1:journal` came with
  update 1.
- **Decor is placed freely.** Drag a piece anywhere in its zone (floor, rug
  area, or upper wall for hanging pieces), flip it, or put it away. Pieces
  layer by depth, and she walks in front of or behind them. `v1:burrow`
  stores positions (`v: 2`); saves from the first build, which used fixed
  spots, are converted on load.
- **The daily visitor [C6] is replaced by wild visitors** (`src/wildlife.ts`):
  eight creatures, picked by the hour, season and weather and seeded like
  finds, so no server content is needed. Each leaves a few carrots and
  sometimes a keepsake for the Woodland keepsakes set. `content.daily` is
  no longer planned for this game.
- **Bond levels 2 and 3 unlock decor** (toadstool seat, dandelion jar, star
  garland).
- **Reminders can be switched off** on her page, after the first prompt.
- **Feeding is a choice**, from a tray that opens above the action row:
  carrot, greens, strawberry, a baked treat, and golden carrots from the
  garden. There's no fixed favourite. Each meal is rolled (seeded, so it can't
  be re-rolled): loves it, happy, or just okay. Treats and berries are loved
  far more often, and "loves it" adds a modest +6 joy.
- **She can be woken at any hour** with Wake (§4.2).
- **Sound**: short synthesised effects, with a mute button in the header.
- **The Friends tab has three views** under a switch pinned to its top.
  **Today**: her burrow, live, while friends are over or at the door;
  otherwise your friends' doors along a lane (lamp lit once visited, a parcel
  once gifted, "Visit back" and "zzz" badges, tap a door to visit, an Invite
  door at the end). Then anything new in the guest book, your visits today,
  and the six friends most worth visiting now as full cards (anyone who came
  by first), with "See all" for the rest. **Friends**: everyone as compact
  rows in the same order, with a search from 16 friends (the platform shares
  at most 100, the most recently active). **Guest book**: every signature,
  the new ones marked New. New signatures count on the Friends tab's badge
  and the Guest book switch until you open it (`guestbookSeenMs` in
  `v1:settings`; the first run with it counts what's there as read).
- **A tab bar replaced the tools row and More.** Along the bottom of every
  screen: **Home** (the burrow and care), **Garden**, **Shop**, **Friends** and
  **her own tab**, labelled with her name
  and drawn with her face as she's dressed. Friends is a page: who's visiting
  today, your friends with Visit and Gift and how close you are to best
  friends, the paid visits left today, the latest guest book entries, and
  Invite. The Shop is a screen of its own: Decor, Walls (walls, floors,
  windows), Wardrobe and Toys, as cards; tap one and a display case across
  the top shows it: an outfit on her, big, so you can try it on; a wall,
  floor or window in her own burrow, live; a toy with her playing with it;
  a piece of decor on her own wall and floor colours. Under it is what you
  can do: buy,
  save up for it, put it on, use it. Decor you buy waits in storage: whether
  it goes out is up to you. Put it out and it goes into the burrow to be
  dragged into place (Done comes back to the shop); put it away again from
  its card, or while arranging. Arranging has a storage strip under the
  room: drag a piece up out of it and it appears under your finger, or drag
  a piece in the room down onto it (it lights up) to put it away; tapping
  still works. "Arrange the burrow" moves what's already
  out. Putting a piece out is what counts for Getting started's decor goals. The wardrobe
  and toy box sheets are gone: the Shop has them. Her page has her portrait
  and bond (what her level adds to the carrot rate, and what the next level
  brings: more rate, its bonus in carrots and what it opens in the shop),
  Wardrobe (to the Shop), Collection and Journal
  as tiles, the carrot rate, and the settings (sound, reminders, holiday,
  share, start over). Her name in the header opens it too. Bake moved to the
  foot of the Feed tray (Feed opens while she sleeps or is out, just for
  that), with a Baking pill counting down over the burrow; Forage moved to the
  garden's row, in every area. The Garden tab carries the ripe-plot count and
  Friends the number of guests in now.
- **`?preview=1`** lets a signed-out player try it on web without an account.

Feature selection was done on a toggleable checklist
(<https://claude.ai/artifact/AP4iaMcY6qMiEBTpVNLrbR>). The IDs in brackets
below (`[A1]`, `[H4]`, …) refer to it; §7 maps every picked item to a phase.

**Decisions already taken** (2026‑09‑24):

- **Real time, not session-based.** The rabbit lives on the real clock while
  the game is closed. Retention comes from coming back often, not from long
  sessions.
- **Cozy. She cannot die**, get sick or run away. Neglect produces moods only.
- **No leaderboard.** This is not a score game; nothing here calls
  `OR.scores.*`.
- **Signed-in only.** No guest mode. The pet lives in `OR.storage` against the
  account.
- **Slow needs.** About 24h from full to "grumpy", so one visit a day is
  enough. Timers and the daily gift give reasons for extra visits.
- **Both loops.** Timers bring players back; decorating is what they work
  toward and spend on.
- **Name: Rabbit Pets.** The burrow is still the name of her room in the game.
- **One rabbit per account**, forever.
- **She keeps the Kit look for life.** No visual growth stages; the kit
  proportions (big head, big eyes) are the rabbit, drawn at full
  size. Days visited still count, and drive bond levels and unlocks (§4.3).
- **The original 2D pixel style** for the MVP, not the three.js diorama.
- **Sleep follows her energy, not the clock** (2026-09-25; replaced the fixed
  22:00–07:00 bedtime, which locked out players whose free time is at night).
  The sky still follows local time (§4.2).
- **Signed-out players can't reach games on mobile**, so the sign-in
  screen is web-only (§4.9).
- **Art and a visual mock come before any engineering**, to decide whether
  to continue.
- **Server-scheduled reminders** (`notifications.schedule`), not on-device
  ones. On-device scheduling [H2] is dropped (§8).

## 0. Goal and shape

A 30-second visit, several times a day. Open the game and see what happened
while you were away. Do one or two small things (feed, pet, collect a
finished nap, place a new rug). Leave with something to come back for (a
timer, tomorrow's gift) and, if the player opted in, a reminder already
scheduled for it.

The thing that cannot be retrofitted is **the time model** (§2). Where "now"
comes from, how elapsed time is replayed, and how two devices agree on the
result shape every feature above it. Everything else can change after launch.

## 1. What exists today, and what is missing

### 1.1 Reusable as-is

- **`OR.storage`** for the pet. It syncs across mobile and web and is
  server-backed for signed-in users. The SDK takes up to 16 KB a value
  (`STORAGE_VALUE_MAX_BYTES`), but the server caps **16 KB in bytes across
  all keys together** per player (`AppStorageService::TUPLE_MAX_BYTES`),
  refusing any write past it with `storage/tuple-size-exceeded`. Her save,
  burrow and settings come first; the journal gets what's left (§3).
- **`OR.content.daily`** for the daily visitor [C6]. It is server-authored and
  date-gated, so tomorrow's visitor isn't readable in the bundle.
- **`OR.actions.share`** for the pet card [F3]. It is **text only** (`title`,
  `text`); there is no image share (§8).
- **`OR.actions.requestSignIn`** for the sign-in screen on web. The mobile
  host doesn't implement it (see README).
- **Push, bell and opt-in plumbing on the backend.** Expo push through
  `PushNotificationService`, bell rows through
  `AppGameNotificationService::bulkInsertInAppNotifications`, and the
  `games_notifications_push` setting. Only the game-facing verb is missing.
- **Pixel-art pipeline**: the `SCALE`-blit approach from `solitaire/` and
  `flappy-rabbits/`.
- **Test runner**: `npm test` compiles `*.test.ts` with esbuild. This is why
  the simulation is written in TypeScript (§6).

### 1.2 Missing

| Need | Why nothing existing covered it | Status |
| --- | --- | --- |
| Server time | `Date.now()` is the device clock, which players can change. | Done: `OR.time.now()` |
| Game-requested reminders | Every game push was written by first-party server code (end-of-day results, match turns). A game couldn't ask for one. | Done: `OR.notifications.*` |
| Reading another user's pet [F1] / gifting [F2] | `OR.storage` is per-user only. | Out of scope for launch (§8) |

## 2. Time model

### 2.1 Two clocks, two jobs

| Question | Source | Why |
| --- | --- | --- |
| How much time has passed? | **Server clock** via `OR.time.now()` | Changing the phone's clock can't fast-forward her. It also removes clock differences between a player's phone and laptop, which share one pet. |
| What time of day is it for the player? | **Device time zone** (`Intl…timeZone`) | Drives the sky outside [A5], the daily reset and the 09:00 gift reminder. Faking the time zone only changes the sky and when the gift resets. |

If `time.now` is unavailable (a mobile build that predates it), fall back to
`Date.now()` and rely on the guards in §2.3. The game must not refuse to run.

### 2.2 Catch-up simulation

One pure function drives both the offline catch-up and the live game:

```ts
advance(state: PetState, toMs: number, tz: string): { state: PetState; events: PetEvent[] }
```

- It moves time forward from `state.lastSimMs` to `toMs` in fixed
  **10-minute steps**. On each step it applies need decay, finishes any
  timers that are due, and checks sleep. It stops at `toMs` and stores the
  leftover partial step.
- **It is deterministic.** Anything random during catch-up (she found a
  pebble) uses a seeded RNG keyed on `(petId, stepIndex)`. So the same gap
  replayed on a phone and on a laptop produces the same events, and a
  duplicate replay can't give a double reward.
- `events` feed the "while you were away" summary [C3]. Those events are
  shown and then dropped. Milestones go to the journal [B4] in update 1.
- While the game is open, `advance` runs on a 1-minute UI tick using the
  server-corrected clock, so no second code path is needed.

### 2.3 Guards [G3]

- `elapsed = clamp(now − lastSimMs, 0, 7 days)`. A clock that goes backwards
  produces zero elapsed time, never negative. Absences longer than 7 days are
  capped, since with no death there is nothing to lose after the first day.
- `lastSimMs` only ever moves forward.
- This stops the realistic cheat, changing the device clock. It does not stop
  someone writing fake state straight into storage. That is acceptable while
  nothing a player does affects other players. It stops being acceptable with
  gifting [F2] (§8).

### 2.4 Two devices at once

`OR.storage` is last-writer-wins with no compare-and-set. To keep a phone and
a laptop from overwriting each other:

- The game re-reads `pet` on `visibilitychange → visible` before simulating.
- Every write carries a `rev` counter. If a read finds a higher `rev`, the
  game adopts that copy and replays forward instead of writing over it.
- The simulation is deterministic (§2.2), so adopting and replaying can't
  change what already happened. The worst case is losing one tap-level action
  made on both devices within the same few seconds.

## 3. State and storage keys

Stored as JSON strings in `OR.storage` with a `v1:` prefix so a future schema
change can migrate by key. All of them together must stay under the 16 KB
total: the journal is cut to the room the others leave (journal.ts `fitJournal`).

| Key | Holds | Written when |
| --- | --- | --- |
| `v1:pet` | `petId`, name, coat colour, `bornAtMs`, `lastSimMs`, `rev`, needs, bond, stage, days visited, active timers, daily gift state, streak | Every action, and after catch-up |
| `v1:burrow` | Placed decor `[{ itemId, x, y, rot }]` | When decorating |
| `v1:inventory` | Carrots (the money), food counts, owned decor | When buying or collecting |
| `v1:settings` | Reminder opt-in and which reminder kinds, last known time zone | When settings change |
| `v1:journal` | Milestones, capped at 200 entries (oldest dropped) | Update 1 [B4] |

## 4. Systems (launch scope)

### 4.1 Needs and moods [A2, A4]

These four needs run from 0 to 100. The starting numbers live in one
`tuning.ts` file:

| Need | Awake decay | Asleep | Restored by |
| --- | --- | --- | --- |
| Hunger | −3/h | −1.5/h | Feed: +25 to +60 by food |
| Happiness | −3/h | 0 | Pet/tickle: +8, capped per hour; toys in update 1 |
| Energy | −4/h | **+12/h** | Sleep (§4.2) |
| Cleanliness | −2/h | 0 | Clean: to 100 |

About 23h from 100 to the grumpy threshold (30), matching the "slow" pace.
Mood is **derived, never stored**. It's the lowest need mapped to a mood
(peckish, lonely, sleepy, dusty), or grumpy when two or more needs are under
30, or content otherwise. There is no floor state beyond grumpy: at zero she
just stays grumpy and sleepy until someone visits. Any single care action
visibly improves her mood straight away.

### 4.2 Day and night [A5]

**The sky and her sleep are separate.** The window follows the player's
local time: dark from 20:00 to 06:00 (`DUSK_HOUR`, `DAWN_HOUR`). If she's
awake at night the lamps are on; asleep, the room is dim. Nothing is locked
by the clock, so a player whose free time is at night gets the whole game.

**She sleeps until she's rested.** Put down for a nap (the Nap button, once energy is
under 85), she sleeps until energy is full at +12/h: from 30 that's about 6
hours, from 80 under 2. Left alone, she dozes off by herself below 20 energy
and wakes when rested. Wake works at any hour; she keeps what she regained
and is left at 28 or more, drowsy, so she stays up a while before nodding off
again. While asleep, tapping her gets a sleepy reaction, feeding, cleaning
and play wait until she's up, and needs decay at the "asleep" rates above.
Sleep is the `nap` timer (the name is kept for saved games), so the server
doesn't need to know about it. The server has no quiet hours; the daily
gift is still announced at 09:00 because that's a good time to hear it.

### 4.3 Bond and growth [B1, B2]

- **Bond** rises with care actions, with a daily cap so it can't be farmed.
  **It never goes down.** Neglect only pauses it. Bond levels unlock decor
  and her reactions.
- **No visual growth.** She keeps the Kit look for life. **Days visited**
  (not calendar days) are shown as "N days together" and count towards bond,
  so a player who returns after a month doesn't find time skipped.

### 4.4 Timers [C1]

A timer is a `{ kind, startedAtMs, endsAtMs }` entry in `pet.timers`. The
simulation completes it and the player collects the result on their next
visit. At launch:

| Timer | Length | Result | Reminder key |
| --- | --- | --- | --- |
| Sleep | Until energy is full (§4.2) | Energy to 100 | `nap-done` |
| Bake a treat | 1h | One treat (a better food) | `treat-ready` |

Only one of each can run at a time. The garden [C5] in update 1 reuses this
structure.

### 4.5 Daily gift and streak [C2]

It resets at **05:00 local time**, so a late-night visit still counts as
"today". Claiming it gives carrots and sometimes food. The streak counts
consecutive days claimed. **A missed day pauses the streak; nothing ever
resets it.** The streak only ever affects the gift's contents.

### 4.6 Daily visitor [C6]

`OR.content.daily({ roundKey: 'YYYY-MM-DD' })` returns the day's visitor as a
UTC-day round. The shape is
`{ visitor: 'hedgehog', line: '…', gift: { itemId, qty } }`. It is written
server-side under `services/daily-content/`, the same place the other games'
daily content lives. If it returns `null`, there's no visitor that day and
the burrow still looks complete. The gift can be claimed once per round key.

### 4.7 Carrots, food and decor [E1, E4]

- **Carrots**, the money (called clover until 2026-11), come from care actions (capped per day), the daily gift and the
  visitor. They're spent on food and decor. They are never sold for money.
- **The burrow** is a fixed-size room with a small grid. Decor items have a
  size and snap to the grid. About 30 decor items at launch, some unlocked by
  bond level.

### 4.8 Coat colour [A7]

Chosen at adoption from about 6 colours. They are done as **palette swaps of
one sprite sheet**, so each colour costs nothing extra to draw. Breeds with
different ear or body shapes are out of scope for launch.

**Ears (added after launch).** Adoption also offers three ear shapes: short,
long (the original rabbit) and lop, whose ears hang down the sides of her face
with no pink showing. They're drawn by the same shape code, so every ear
works with every coat, mood and outfit. Rabbits adopted before the choice, and
friends' snapshots that lack the field, have long ears, so no existing rabbit
changes shape. A body-shape choice (slim) was tried and dropped: one build
keeps her recognisable.

### 4.9 Sign-in screen [G2]

Web only: signed-out players can't reach games on mobile. If `OR.user` is
null, the game shows a sleeping-rabbit illustration and "Sign in to adopt
your rabbit", and calls `OR.actions.requestSignIn()` (checked with
`capabilities.has`). Nothing is saved before sign-in.

### 4.10 Reminders [H1, H3–H6]

These use `OR.notifications.schedule/cancel`. All reminder
UI is **hidden unless `capabilities.has('notifications.schedule')`**.

- **Opt-in [H6]**: the first time a timer starts, the game asks
  "Want a nudge when her nap's over?" The answer is saved in `v1:settings`.
  The platform's Games push setting still applies on the server regardless.
- **Kinds [H4]**, one key each, so rescheduling replaces the old one:

  | Key | Scheduled at | Copy (draft) |
  | --- | --- | --- |
  | `nap-done` | Sleep `endsAtMs` | "{name} is awake and wants to play." |
  | `treat-ready` | Bake `endsAtMs` | "Something smells good in the burrow." |
  | `daily-gift` | Next local 05:00, only if today's gift was claimed | "{name} found you a gift." |
  | `misses-you` | `lastVisit + 24h`, moved later on every visit | "{name} keeps looking at the door." |

- Every visit reconciles: cancel what no longer applies, schedule what does.
- Limits [H5] (opt-in, 5 pending) are **enforced by the
  server**, not trusted from the game. The platform has **no daily cap**
  for first-party games, so this game keeps itself to the four keys above
  and at most one pending reminder of each kind.

### 4.11 Pet card [F3]

`OR.actions.share({ title, text })` with a line like
"Clover is 12 days old and loves dandelions 🥕" plus the game link. There is
no image (§8).

## 5. Art

This is the biggest non-engineering cost. The rule that keeps it manageable
is **one body, many layers**:

- One body sprite sheet per growth stage (3 at launch), with coat colours as
  palette swaps.
- Animations per stage: idle, blink, hop, eat, sleep, groom, happy, grumpy.
- Outfits [E2, update 1] are overlay layers anchored to each stage's head and
  neck points. They are drawn once per stage, not once per colour.
- Upbringing looks [B3, update 1] change details only (ear tuft, fluff,
  markings), again as overlays.
- Decor: about 30 static items at launch.

## 6. Code layout

This follows `rabbit-words/`: TypeScript source, built by
`build.config.mjs`.

```
rabbit-pets/
  index.html  styles.css  README.md  tsconfig.json
  src/
    main.ts          boot, sign-in screen, whenReady, visibility handling
    clock.ts         server-offset clock over OR.time.now(), Date.now() fallback
    sim.ts           advance(), pure — no DOM, no SDK
    sim.test.ts      decay, sleep windows, timers, clamp, determinism
    tuning.ts        every number in §4
    rng.ts           seeded RNG keyed on (petId, stepIndex)
    store.ts         OR.storage keys, rev handling, migrations
    reminders.ts     reconcile desired vs scheduled notifications
    render/          canvas renderer, sprites, burrow grid
    ui/              HUD, action bar, away summary, decor mode
```

`sim.ts` is pure so `npm test` covers the logic that matters most: a replay
across a 30-hour gap, a device clock that jumps backwards, and a gap replayed
on two devices with the same result.

## 7. Plan

**Phase 0 — contracts** (this document).
Settle §2 and the verb shapes. Everything else can move.

**Phase 1 — launch**
Picked items: A1, A2, A4, A5, A7 (colours only), B1, B2, C1, C2, C3, C6, D1,
E1, E4, F3, G1, G2 (as the sign-in screen), G3, H1, H3, H4, H5, H6.

1. `sim.ts`, `tuning.ts` and tests. The simulation, with no rendering.
2. Store and clock, running first on `Date.now()` behind `clock.ts`.
3. Renderer, rabbit, burrow, the four care actions, the away summary.
4. Timers, daily gift, carrots, decor shop and placement.
5. Daily visitor content and the `content.daily` wiring.
6. Deploy the notifications platform work (the migration has run): the
   crontab line for `cron/process-app-scheduled-notifications.php`, and the
   `bridge:notifications` scope for this game.
7. Reminders on web first. Mobile follows its App Store release, gated on the
   capability.

Exit criterion: a signed-in player on web and phone sees the same rabbit, in
the same state, after a 30-hour gap. Changing either device's clock moves
nothing forward. A nap reminder arrives on the phone, lands in the bell on
web. The daily-gift reminder arrives at 09:00 local, not at the 05:00 rollover.

**Phase 2 — update 1 (depth)** — implemented, see the top.
A6 personality, B3 upbringing looks, B4 journal, C5 garden, C7 seasonal
events, C8 weather by date, E2 outfits, E3 collectibles shelf, G4 vacation
mode. Also D3 as a **single** mini-game that earns carrots, limited to about 3
plays a day, so it can't turn into the whole game.

**Phase 3 — update 2 (platform)** — implemented, see the top.
F1 visiting friends' burrows, F2 daily gifts to friends, H7 home-screen
widget. The contracts are in the SDK README (`showcase.*`, `gifts.*`) and
`oddsrabbit-app/docs/proposals/home-screen-widgets.md` §13.

## 8. Deliberately out of scope, with what each would cost

- **On-device reminders [H2].** Duplicates H1, works on one device only,
  and does nothing on web. Dropped.
- **Visiting friends' burrows [F1], gifts to friends [F2], the home-screen
  widget [H7].** Built in update 2 (see the top). Gifts stayed cheap: the
  platform caps and deduplicates them and the payout is tiny, so pet state is
  still client-written.
- **Image pet card.** `actions.share` is text only. An image needs a new
  share payload on both hosts.
- **Email nudges [H8].** Not picked. The email queue could do it later.
- **More than one pet.** Decided against.

## 9. Open questions

1. **Tuning.** The numbers in §4.1 are a starting point. Plan a week of
   internal play before launch.
