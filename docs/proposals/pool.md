# Pool (8-ball against friends, and the computer)

Status: **built, 2026-12-31, not launched.** `pool/` plays whole games against
the computer and on a pretend server, and `PoolRules.php` and `PoolPhysics.php`
are written, registered and admin-only. Not done: trying it on real phones,
running the server's shot test on production, and a match between two accounts.
Different from the plan below: the table is a 7-foot one, so the balls are bigger
on a phone; you shoot by pulling the cue itself or a bar under the table; and
slow drags aim finely instead of a wheel. Covers the `pool/` game in
this repo, a `PoolRules` class and small `MatchService` changes in
`oddsrabbit-wp-theme`, and a shared match client the next turn-based games can
use. The first release needs no new bridge verb and no app release.

## 0. The short version

- **8-ball for two**, on the matches system, plus games against the computer.
  You keep shooting until you miss, so one push usually means a few shots.
- **The server plays every shot.** The client sends the aim, power and spin. PHP
  simulates it and decides what was potted. JavaScript runs the same simulation
  to animate it.
- **That was the main risk, and a test says it works** (§2): 5,000 shots came
  out identical to the last bit in PHP and JavaScript, at about 2 ms each in PHP.
- **The table stands upright**, which suits a 2:1 table on a phone.
- **The screens come from a shared match client**, not a fourth copy of
  Chess's `application.js` (§5).

## 1. The game

### 1.1 Rules (casual 8-ball)

| Situation | Rule |
| --- | --- |
| Break | The first seat is random, as for every match. The cue ball goes anywhere behind the line. |
| 8 potted on the break | It goes back on the table and play continues. |
| Groups | Open after the break. Your first legal pot takes that group. If one shot pots both kinds, the table stays open. |
| Your turn continues | When you legally pot one of your own balls (any object ball while the table is open, or on the break). |
| Fouls | Cue ball potted, no ball hit, wrong ball hit first, or no ball potted and nothing touching a cushion after contact. |
| After a foul | The other player places the cue ball anywhere. |
| The 8 | Only the 8 needs a called pocket. Pot it there, legally, after clearing your group: you win. Potting it early, in another pocket or with a foul: you lose. |
| No progress | 40 shots in a row with nothing potted is a draw. |
| Leaving | No clock. Nudge after a day; after 14 days a claim wins (`MatchClaimWinner`, as in Chess). |

9-ball would be a second game id (`pool-9`) on the same physics, the way
`tiles-wild` sits beside `tiles`.

### 1.2 Taking a shot

- **Aim** by dragging anywhere on the table. The aim turns with your finger
  rather than jumping to it, and a slow drag moves it finely. A fine-tune wheel
  at the side makes tiny changes.
- **Guide:** a line to the first contact, a ghost ball there, and a short line
  showing where the object ball goes. Its length is the main difficulty setting.
- **Power:** pull back a slider and release to shoot. Slide it back to zero to
  cancel.
- **Spin:** tap the cue ball icon and move the dot (follow, draw, left, right).
  It's centred by default, so a beginner can ignore it.
- **Ball in hand:** drag the cue ball. Spots that overlap another ball are refused.

There's no Send button: releasing the cue is the move, and it can't be taken
back. The client sends the shot on release and starts the balls rolling when the
server accepts it. The cue's forward stroke covers the wait. If the balls moved
first, a player could watch a miss, close the game before it was sent, and try
again.

### 1.3 Watching

Opening the game replays everything since your last shot at 1.5×, and a tap
skips it. With both players there, shots arrive one at a time through
`matches.watch`; pool asks for a 2 s interval while it's the other player's turn.

### 1.4 Look

Match list, setup, lobby, chat and result follow Chess and Word Battle. The
match screen is the phone column: player strips with the balls each still needs,
the table, then the power, spin and fine-tune controls at 44 px or more. On a
393 px phone a ball is about 17 px wide, so stripes and solids must differ by
more than colour.

The table's look isn't decided. Mock several directions for the table, balls and
cue before building it.

## 2. Physics, and the test behind it

The server must be the one to say what a shot did, or a modified client could
report that everything went in. So PHP and JavaScript need the same answer for
the same shot. Pool is less forgiving than most games here: in the test, a change
of one part in a billion in cue speed changed the final layout in 69 of 1,000
shots. "Nearly the same" isn't good enough.

**It works with ordinary floating-point numbers**, if the simulation uses only
`+ − × ÷`, square root, floor and comparisons. Those are rounded the same way
everywhere. `sin`, `cos`, `atan2`, `pow` and `hypot` aren't, so they're banned.
The aim is sent as a whole-number direction (`dx`, `dy`), not an angle.

The test: a full simulator (sliding and rolling friction, follow, draw, side
spin, cushions, pocket jaws, six pockets) in JavaScript and PHP 8.5, on an
Apple Silicon Mac.

| | Result |
| --- | --- |
| Shots compared, 1,000 of them full-power breaks | 5,000 |
| Different results | 0 |
| Different in the last bit | 0 |
| The same with PHP's JIT on | 0 different |
| PHP time per shot | 2.4 ms median, 8.7 ms at worst |
| JavaScript time per shot | 0.13 ms median |

**Not yet tested:** the production server's CPU and PHP version, and iOS and
Android browsers. The first job of phase 1 is to run the test there. If one
disagrees, the fallback is whole-number arithmetic, which is slower and more work.

Rules that keep it true:

- **Whole numbers between shots.** Positions are stored in hundredths of a
  millimetre and every shot starts from them, so nothing builds up.
- **Shared test shots.** A file of recorded shots and results is checked by
  `npm test` here and by `tools/test-match-rules.php` there, as Chinese
  Checkers does.
- **A physics version in every match.** Changing friction changes every result,
  so a match finishes on the version it started with. The server gets a new
  version before the client does.
- **The server's layout always wins.** If the client's differs, it moves the
  balls to the server's positions and warns in the browser console. Nothing
  collects those warnings yet, so look for them when testing on phones.

**The rack needs tiny random gaps.** With exact physics, the same break would
always give the same result, and players would share the perfect one. The server
picks the gaps when the match starts.

**What this doesn't stop:** a modified client can still work out good shots,
because the layout is public. The same is true of Chess and an engine. It's fine
for unrated games, and a reason not to attach rewards to wins.

## 3. State and moves

Game id `pool-8`.

```
move   { type: "shot", dx, dy, power: 0..1000, side: -100..100, follow: -100..100,
         cue?: [x, y],      // break, or ball in hand
         pocket?: 0..5 }    // required when shooting at the 8

state  { physics: 1,
         balls: [[x, y] | null × 16],   // 0 is the cue ball, 8 is the 8
         phase: "break" | "open" | "groups",
         groups: [null | "solids" | "stripes" × 2],
         ballInHand: bool,
         dry: 0..40,                    // shots since a pot
         last: { foul, potted: [...], pocket },
         replay: { balls, shots: [...] } }   // the latest visit, from its first layout
```

`replay` lets the client animate the last visit without rebuilding the match.
Nothing is hidden, so `viewFor` returns the state unchanged. `recapFor` gives the
list row its line ("potted 3, then missed"). A 45-shot match has about 5 KB of
history.

## 4. Platform changes

### 4.1 Needed for pool (server only)

1. **Let a rules class keep the turn.** `MatchService::advance()` always passes
   to the next seat. `applyMove()` gets an optional `again: true`, which leaves
   `turn_seat` alone. Games that don't return it behave as they do now.
2. **Don't push the player who just moved.** `notifyAfterPlay()` tells whoever is
   on turn, which would now be the shooter. Skip it when that seat just moved.
3. **Count a visit as one quest turn.** `recordMoveQuests()` counts every move,
   so a three-ball visit would finish "take 3 turns". Count it when the turn
   passes or the match ends.
4. **Register the game:** `rulesFor()`, `PoolRules.php`, and an `admin_only` row
   in `setup-apps-platform.php`.

### 4.2 Fix first, whatever happens with pool (built)

**Any approved app could open any match game.** The routes checked that an app was
approved, but not that the game was its own, and the matches verbs had no scope.
That was fine while every game was ours. A community game could have:

- created a `connect4` match, which pushes an invite to someone;
- searched for players;
- once both players were seated, read their **whole DM history** through
  `matches.chat`, and sent as the player through `matches.chatSend`, since a
  two-player match uses their DM.

This came from reading the code; it was never tried.

**Now `MatchAccessPolicy` (server) decides, on every per-app matches route.** Our
games are listed there by their slug in the registry, each with the game ids it
may open: `pool` opens `pool-8`. Community games came later, on 2026-12-22, with a
permission of their own: see
[`community-multiplayer.md`](community-multiplayer.md).

| Calls | Our listed games | Community games with `bridge:matches` |
| --- | --- | --- |
| Playing, `quick`, `rematch`, `nudge`, `claim` | Yes | Yes, their own matches only |
| Invites, `invitable`, `searchPlayers` | Yes | Refused: `matches.invite` opens our window |
| `chat`, `chatSend` | Yes | Refused: `matches.openChat` opens our window |

A game can't get round it: the host page, not the game, says which app is
calling, and a game's session token isn't accepted as a login.

### 4.3 Worth doing alongside

| Change | Why | Where |
| --- | --- | --- |
| **Timeouts in the SDK** (built 2026-12-21) | A request waited forever if no answer came, and `matches.watch` won't poll while one is out, so one lost answer stopped updates until the match was reopened. Reads now give up after 15 s. A move gives up after 25 s, then checks whether it landed. `storage.*`, other writes and calls that wait on a person have no limit. | SDK |
| **Cheap polls** (built 2026-12-21) | Each poll locked the match row and sent the whole match with its move log, changed or not. `watch` now sends the version it holds (`ifVersion`) and gets `{ unchanged: true }`. An older host drops the field and sends the full match. No lock unless the game has a turn clock. | SDK, both hosts, server |
| **Near-live turns** (built 2026-12-21) | The site and the app already hear `games-turns-updated` when a turn passes to someone. They now pass it to the open game as the lifecycle event `match-changed`, and `watch` looks at once. Older SDKs ignore it. While a pool opponent keeps shooting, no turn passes, so those shots still arrive by poll. | Both hosts, SDK |
| **Fake match server** (built 2026-12-21, `src/match/fake-server.ts`) | Three games each carry their own (320–466 lines). This one takes a game's rules, and already lets a move keep the turn. | This repo |

### 4.4 Leave alone

The verb design holds up: moves rather than boards, per-viewer views, versions,
capability checks. Pool needs no new verb. Sockets, spectating and ratings
aren't needed for it.

## 5. A shared match client

Chess was copied from Word Battle, and Chinese Checkers from Chess. **84 % of
Chinese Checkers' `application.js` matches Chess's line for line**, as does 84 %
of its CSS. The copies have started to drift: Word Battle has the opt-in rematch
and series score (`matches.rematch`), while Chess and Chinese Checkers still use
the old rematch, which tells players they can only invite people they follow or
who follow them. The server dropped that rule.

Pool would be the fourth copy. Instead, **`src/match/` (built 2026-12-21)** is
bundled into each game. `npm run match:demo` runs it around a small Connect Four:

- **Shared:** match list, new game, invites and search, lobby, chat, nudge,
  claim, resign, rematch, result card, deep links, sign-in, sending moves with
  conflict handling, and the fake match server. It owns the HTML and CSS for
  these too.
- **Each game supplies** one object (`MatchGame` in `src/match/types.ts`):

```ts
startMatchGame({
  id: 'pool-8', name: 'Pool', minSeats: 2, maxSeats: 2,
  tagline, steps, howTo, claimText,
  mount(host, { play, controls }) {      // the board; play(move) sends a move
    return { show(view, { live, fresh }) {}, resize() {} };
  },
  preview, facts, playerDetail, moveText, endReason, highlights, menu, art,  // optional
});
```

Colours are CSS custom properties set after `match.css`. Games against
the computer are in it too (`computer.ts`, 2026-12-22), added for Four in a Row,
the first game on these screens. **Not in it yet:** Chess's stepping back
through moves, which is needed before Chess moves over.

It's code each game bundles when it builds, not a file loaded live like
`sdk-v1.js`. A change reaches a game when that game is rebuilt and tested, so
one edit can't break every live game at once.

Build it from Chess, with Word Battle's rematch, and make pool its first user.
Move Chinese Checkers and Chess over afterwards, one at a time. Word Battle goes
last, if at all, as it differs most. No live game changes while pool is built.

New code here is TypeScript bundled with esbuild, as in Rabbit Pets.

## 6. The computer

It runs on the device, as in Chess. For each ball and pocket it works out the
aim, simulates a few speeds and spins, and scores where the cue ball stops. At
0.13 ms a shot on a laptop, hundreds of tries fit in a moment.

Levels differ in **aim error** (small random misses), how far ahead they plan,
and whether they play safe. Beginners should miss the way people do: long shots
and thin cuts, not easy ones. Set the levels by playing them against each other,
as `chess/dev/calibrate.mjs` does.

## 7. Phases

| Phase | What | Done when |
| --- | --- | --- |
| **0. Groundwork** (built) | §4.2, §4.3 and §5 | Deployed, and a match played on web and in the app |
| **1. Feel** | Physics, table and controls in a local prototype, with the computer. Run the PHP test on production's setup and on real phones. | Aiming feels good on a phone, and the test shots match everywhere |
| **2. Look** | Mocks for the table, balls and cue | You pick one |
| **3. Matches** | `PoolRules.php`, §4.1, pool on `src/match/` | A full game between two accounts on web and in the app |
| **4. Release** | Icon, listing, `admin_only`, then open | — |
| **5. Later** | Moving Chess and Chinese Checkers over, 9-ball, a daily trick shot with a friends board | — |

Phase 1 comes before the server work because feel decides whether pool is worth
shipping, and a prototype against the computer answers that alone.

**Watch after release:** visits per match, matches finished against abandoned,
time between turns, and any physics mismatch logged by a client (it should be
zero).

## 8. Decisions

Agreed 2026-12-21:

1. It's called **Pool**, in the main catalogue, with a light rabbit touch.
2. **The guide is the same length for everyone** in matches between people, and
   longer at easier computer levels.
3. **Only the 8 needs a called pocket.**
4. SDK timeouts, and lighter and faster match updates (§4.3).
5. The shared match screens (§5), and who may use multiplayer (§4.2).
