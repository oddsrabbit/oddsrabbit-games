# Multiplayer for community games

Status: **agreed 2026-12-22. Steps 1 to 4 (server; playground, SDK, docs, example; windows; submissions)
are built, not
deployed.** Developers can ask for the permission as soon as the website is. Covers the match server and
submission form in `oddsrabbit-wp-theme`, both hosts, the SDK and playground in
this repo, and the app.

Community games are refused all of `matches.*` today (`MatchAccessPolicy`,
2026-12-21). That closed a privacy hole, but it also means nobody outside
OddsRabbit can make a turn-based game without running their own server. This
opens it up without reopening the hole.

## 0. The short version

- A developer ticks **Multiplayer** when submitting. It's a permission like any
  other (`bridge:matches`), and we review it.
- Their game gets turns, saved moves, notifications, join links, matchmaking and
  rematches, **with no server code from us or them**.
- **The player invites people, not the game.** The game asks, and OddsRabbit
  shows the window.
- The game never sees follow lists, search results or messages, and can't send
  an invite by itself.
- The server **doesn't know the game's rules**. So these matches are for playing
  with friends: no rankings, rewards or quest credit.

## 1. What a community game gets

| | Allowed | How |
| --- | --- | --- |
| Join links, joining | Yes | `matches.create` with `open`, `matches.join` |
| Find an opponent | Yes | `matches.quick`: pairs two players who both asked |
| Play, list, resign, nudge, claim, rematch | Yes | As our games, for its own matches only |
| Invite someone | Through our window | `matches.invite` (§3) |
| `create` with `invitees`, `invitable`, `searchPlayers` | No | `match/not-allowed` |
| Read or send chat | No | `match/not-allowed` |
| Open chat over the game | Through our window | `matches.openChat` (§3) |

The game sees the username and picture of **people seated at its table**. An
invited player shows as "invited", without a name, until they accept.

## 2. Matches without our rules

Our games have a rules class on the server. Community games share one,
`OpenRules` (game id `open`), which keeps the turns and the moves and knows
nothing else.

```js
// Take a turn. `data` is the game's own text, up to 1 KB.
OR.matches.move({ matchUuid, version, move: { data: JSON.stringify({ col: 3 }) } });

move: { data, next: 'again' }       // the same player goes again
move: { data, end: { winner: 0 } }  // the game is over; winner: null is a draw
```

`data` is text because the server's PHP would change an object: `{}` comes back as
`[]`.

- **The game rebuilds its board** by replaying `view.history`, which holds every
  move in order.
- **`view.seed`** is a random number fixed when the match starts, so both sides
  can shuffle the same deck.
- **The server checks** whose turn it is, the version, sizes, and that the match
  is still on. A match that reaches 500 moves or 128 KB of them ends as a draw.
- **2 to 4 players.** The game picks when it opens a table.
- **No clock.** Nudge after a day; a claim after 14 days ends it as a draw.

**What it can't do, and the docs must say so plainly:**

- **It can't stop cheating.** A changed client could send an illegal move or
  claim a win. The other player's game should replay each move and refuse to
  carry on from an illegal one.
- **It can't keep secrets.** Both players' devices get every move and the seed,
  so a hidden hand of cards isn't hidden.

A game that needs either can run its own server and check our sign-in token,
which developers can already do, or ask us for a rules class.

**So results count for nothing outside the game.** Quests pay clover for any
match turn or finish, and a community game could end matches by itself, so
`open` matches are left out of quests. The head-to-head score between two
players still shows.

## 3. Inviting

```js
const { match } = await OR.matches.invite({ seats: 2 });   // null if they closed it
```

1. The host opens its own window, based on the "Send in chat" picker both hosts
   already have: people the player follows, and search.
2. It names the game: "Invite someone to play *Star Hop*".
3. The player picks someone and taps **Invite**. The match is created, and the
   other person gets the usual challenge to accept or decline.
4. The game gets back its match, with the seat shown as invited.

**The windows need their own server routes** (`/matches/invite`,
`/matches/invite/people` and `/window-chat`), which no game request reaches. The server can't tell a request from the window apart from one the
host passed on for a game: both come from the same signed-in player. With
separate routes, `create` with `invitees` can stay refused for community games,
including in app versions already on people's phones.

The existing rules still apply: blocks, "Only People I Follow Can Challenge Me",
and ten unanswered invites to strangers.

**Chat works the same way.** `matches.openChat({ matchUuid })` opens a window with
the players' own conversation over the game. The window belongs to the platform:
it uses the site's and app's normal chat, so blocks, reports and limits all
apply. The game is told only when it closes, and never sees the messages or how
many are unread.

## 4. Keeping it safe

| Risk | What stops it |
| --- | --- |
| Reading DMs or follow lists | Refused by the server; the windows never hand them over |
| Invites the player didn't choose | Only the window can send one |
| Flooding with tables or pushes | At most 10 open tables per player per game. Push text is ours, naming the game. One nudge a day. Players can mute a game. |
| Players messaging through moves | Can't be blocked: moves are the game's own data. **Free text between players isn't allowed**, and review checks for it. Preset phrases are fine. |
| Harmful data in a move | The docs tell developers to treat the other player's moves as untrusted. Each community game has its own web address, so a bad one can't reach OddsRabbit or another game. |
| A game that turns bad | Remove its permission. Its matches stop at once, and nothing else about the game changes. |

## 5. What changes

**Website and server**
- `bridge:matches` in `DeveloperSubmissionPolicy`, the submission form, the admin
  review screen (with what to check) and the developer guide *(built)*.
- `MatchAccessPolicy`: a community app with the permission gets `open` and the
  playing calls. Routes ask what kind of access an app has, not just whether it
  has any.
- `OpenRules`, the `/matches/invite` route, the table limit, nameless invited
  seats, and no quest credit.
- **A turn that keeps going** (`again`). Pool needs the same change: `advance()`
  keeps the seat, and the shooter isn't sent their own "your move".
- Session start sends `matchVerbs`, the `matches.*` verbs the game may use, and
  both hosts offer exactly those. The yes/no `multiplayer` is still sent.
- The invite and chat windows in `games.js` *(built)*. A refusal, such as someone
  who doesn't take challenges, is shown to the player in the window. The game only
  learns that a match was made, or that the window closed.

**SDK and playground (this repo)**
- `matches.invite`, documented in the public README with a small example game.
- **Multiplayer in the playground** (built). It can't know a game's rules, so it
  can't play the other side. Instead a second tab opens as another player, and
  both share the match live. Its server is `src/playground/fake-matches.ts`, on
  its own because the playground is public and `src/match/` isn't.

**App**
- The invite and chat windows, as sheets like `SharePictureSheet`, and the verb
  list *(built)*. This needs an app release.

Until a player has that release, `matches.invite` and `matches.openChat` are
missing from `capabilities`, and the game offers a join link instead. So community multiplayer
works in today's app from the first day, with links and Find an opponent.

## 6. Order

| Step | What | Done when |
| --- | --- | --- |
| **1. Server** (built) | `OpenRules`, `again`, access, limits, quests | A test app with the permission plays a match; one without is refused everywhere |
| **2. Build and test** (built) | Playground multiplayer, SDK, docs, example game | The example works in the playground from the docs alone |
| **3. Windows** (built) | Invite and chat, on the website and then in the app | An invite and a message sent from each reach the other |
| **4. Open** (built) | Deploy and test for real (§8) | The first community match game is approved |
| **5. Later** | The shared match screens for developers | — |

The example game is `examples/match/` in the public repo: Connect Four in one file,
using only the public SDK.

## 7. Decisions

Agreed 2026-12-22:

1. **Community games get Find an opponent.**
2. **Their matches don't count toward quests.**
3. **Chat is in the first version**, through our window.

## 8. Going live

Developers can ask for Multiplayer as soon as the website is deployed (owner,
2026-12-26: no separate switch). Review is the gate, and an approved game starts
out visible only to admins.

1. Deploy this repo (SDK, host page, playground) and the website together, so the
   playground has multiplayer when the form offers it.
2. Publish the SDK: sync `apps-sdk`, commit the README and example, and release it.
   The developer guide links to both.
3. Submit `examples/match/` as a game with Multiplayer ticked, and approve it.
4. With two admin accounts, play it on the website: invite, accept, a full game,
   chat, a rematch, resign, a join link and Find an opponent. Check that no quest
   moves. **Do this before approving anyone else's multiplayer game.**
5. Release the app, and do the same between the app and the website, on an iPhone
   and an Android phone. On the older app, check that join links still work.
