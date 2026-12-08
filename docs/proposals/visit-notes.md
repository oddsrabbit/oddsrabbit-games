# Rabbit Pets: notes in your own words on a visit

Status: **built 2026‑12‑06, not committed or deployed.** Replaces the phrase
builder in Rabbit Pets' guest book with notes visitors type themselves.
Covers new `visits.*` verbs (SDK, both hosts, the WordPress backend) and the
game changes in `rabbit-pets/`. Deploy order: wp-theme migrations
`20261206_016`–`018` before its code (the inbox reads the new columns), then
the web host and the game; the mobile host ships with the next app release
(until then app players sign with a stamp only). The backend's link check
also refuses email addresses and any `word.tld` without a space ("burrow.love
it" counts as a link). Still open: whether a writer's account erasure should
clear the copy of their note kept in a report row (today it stays as
evidence, like other reported content). Builds on
[`rabbit-pets-visits.md`](../../rabbit-pets/docs/rabbit-pets-visits.md).

A player asked to write their own visit notes instead of picking them. Until
now a note was three words picked from lists in `guestbook.ts` (opener,
subject, praise: "Wow, your fireplace is so cozy!"). It travels inside the
visit's `kind` as list positions (`snack-n` and four base-36 digits, then
the stamp), because `kind` only allows `[a-z0-9-]{1,32}`. That is also why notes have never needed
moderation.

## Decisions

- **Typed notes replace picked words** (2026‑12‑05). The phrase builder is
  no longer offered, on any host. A host without the new verbs (the mobile
  app until its next release) gets a stamp only (2026‑12‑06). Notes already
  sent keep reading, in guest books and on corkboards: `phraseOf` and
  `noteText` stay, and the lists are frozen.
- **Players are 13+** (16 where local law says so): the Terms of Service,
  the privacy page and the child-safety page all say this. Chat, community
  posts and gallery comments already carry free text between players. So
  notes are **on** by default, and the open age question is closed.
- **The guest book stays private; the corkboard is the public wall the host
  picks** (2026‑12‑06). A public guest book was considered and turned down:
  a letter to one friend reads warmer than a post for an audience, an empty
  public book looks sad on a small friend list, a long list of slips isn't
  read on a phone, and it would show every typed note to third parties
  before anyone looked at it. A pin means something because the board holds
  four.
- **No checkbox for the writer.** The note sheet says "{name} might pin it
  to their corkboard, where their friends can read it. Be kind!". The writer can delete their note at any time, and the
  host can unpin, delete or report it.
- **Pinning tells the writer.** The first time a host pins a note, its
  writer gets a bell line and push: "{username} pinned your note to their
  corkboard." The line is the platform's; the note's text is never in it.
- **The corkboard shows who's been by, without words.** Under the pins, a
  strip of the week's visitors' coats and stamps (no names) from the host's
  snapshot. Picked, not typed, so it needs no moderation and is never empty
  while friends visit.
- **A new verb, not a new field on `visits.record`.** An older host would
  drop an unknown field and the note would vanish without a word. A new verb
  gets a capability (`capabilities.has('visits.writeNote')`) for free, and
  if the text is refused the care and carrots still go through.
- **Moderated like gallery comments, plus no links.** The checks
  `AppGalleryService::comment` makes (`ChatSevereContentMatcher`,
  `ContentRiskScanner::containsSensitiveContent`, `detectScamLink`,
  `scanForSpam`), and any link at all is refused. Refusals come back as
  `visits/note-refused` with a `message` the player can read.
- **The text lives on the server, not in anyone's save or snapshot.** The
  guest book keeps a marker and fetches the words when it's opened; a typed
  pin in the snapshot carries the visit's uuid, never the text. Deletes,
  reports, blocks, takedowns and account erasure then reach every device
  with no extra work.
- **The host can turn notes off.** The server enforces this. Off means
  visitors sign with a stamp only, and notes already there (pinned ones
  included) are hidden until it's turned back on.
- **Stricter than visits.** To write a note, the visitor needs a mutual
  follow with the host and a verified email. Anyone else who can visit signs
  with a stamp only.
- **Never in a push or bell line**, apart from the fixed pinned line above.
  Visit pushes keep coming from the manifest's `social.visitLines`.
- **100 characters.** Fits the slip and the corkboard card at phone width.

## 1. What the player sees

**Visitor.** On a friend's burrow, "Write a note…" opens a sheet with one
text field (100 characters, with a counter) and the line "{name} might pin
it to their corkboard, where their friends can read it. Be kind!". The stamp
is picked beside the note button, as before.

The note button is replaced by a short line when the visitor can't write:

| Why (`canWriteNote` reason) | Line |
|---|---|
| `closed`: the host has notes off | "{name} isn't taking notes right now. Sign with your stamp." |
| `not-mutual`: they don't follow each other (or a block) | "Follow each other to leave notes." |
| `unverified`: the visitor's email isn't verified | "Verify your email to leave notes." |
| The host app doesn't have the verb | Nothing: stamp only, no line |

Tapping the care button records the visit, then sends the note. If the note
is refused, the visit still stands: a sheet shows the server's message with
the text kept, so the visitor can edit and send again. After a send, the
burrow shows "You left a note" with Edit and Delete for the rest of the UTC
day. Writing again that day replaces the note (and takes it off the host's
corkboard, since the host pinned other words). The writer can delete their
note at any time.

**Host.**

- **Where notes show:** the guest book, the arrival toast, and the moodline
  when you tap a guest. Plain text (`textContent`), in the readable body font.
  Never copied into the journal, the in-game notes list or the snapshot.
- **Each typed note has a "⋯" menu:** Delete and Report. Both hide it at
  once. (No Block: there is no bridge verb for it; blocking stays on the
  OddsRabbit profile, and a block hides notes both ways.)
- **Pin works as now.** The first pin of a note tells its writer.
- **Friends tab → guest book gains "Friends can leave notes: On / Off".**
- **Offline, or with the platform down:** a typed note shows as "{rabbit}
  left a note (can't load it right now)". A note the server leaves out
  (deleted, reported, removed, a block) simply isn't there.

**A friend looking at the corkboard.** Pinned typed notes load from the
server when the corkboard opens, in the snapshot's order, next to old-style
pins. Each typed slip has Report, which hides it for the reporter at once and
sends it to the admin queue. A note whose writer the viewer has blocked, or
who has blocked the viewer, isn't shown. Below the slips: "Visitors this
week", a row of coats and stamps.

## 2. Platform: new `visits.*` verbs

All signed in, `bridge:social` like the other `visits.*` verbs.

| Verb | Payload | Resolves | Who |
|---|---|---|---|
| `visits.canWriteNote` | `{ toUserUuid }` | `{ ok: boolean, reason?: 'closed' \| 'not-mutual' \| 'unverified' }` | The visitor, when a burrow opens |
| `visits.writeNote` | `{ visitUuid, text }` | `VisitNote` | The visitor, on a visit they recorded **today (UTC)**. Replaces a note already on it, unless that one was reported or removed |
| `visits.deleteNote` | `{ visitUuid }` | `{ deleted: boolean }` | The visitor or the host |
| `visits.reportNote` | `{ visitUuid, reason }` | `{ reported: true }` | The host, or anyone who can see it pinned. `reason`: `inappropriate`, `spam`, `other` |
| `visits.notes` | `{ visitUuids }` (1–60, `VISIT_NOTES_MAX`) | `{ notes: Record<visitUuid, VisitNote> }` | The host, for visits to them |
| `visits.setPinned` | `{ visitUuid, pinned }` | `{ pinned: visitUuid[] }` | The host. At most 4 (`VISIT_PINS_MAX`): pinning a fifth is refused, so unpin first |
| `visits.pinnedNotes` | `{ ownerUuid }` | `{ notes: PinnedNote[] }` | The owner, or anyone connected to them |
| `visits.noteSettings` | none | `{ open: boolean }` | The viewer |
| `visits.setNotesOpen` | `{ open }` | `{ open: boolean }` | The viewer |

```ts
VisitNote  = { visitUuid, text, writtenAt }
PinnedNote = { visitUuid, text, writtenAt, from: { uuid, username } }
// visits.inbox rows gain, so arrivals show it without a second call:
Visit.note: VisitNote | null
```

- **Clean-up before storing:** strip tags, drop control characters, collapse
  whitespace (line breaks included) to one space, trim; then 1–100
  characters (code points). Emoji are allowed.
- **Links are refused outright:** `http(s)://`, `www.`, or anything shaped
  like a domain (`name.tld`).
- **`canWriteNote` is a hint for the UI.** `writeNote` checks it all again:
  the host's setting, a follow both ways and no block, the writer's
  verified email. A block gives `not-mutual`, so a block isn't revealed.
- **Who sees a note.** A note is *shown* when its state is `shown`, the
  host's notes are open, and there's no block between writer and viewer.
  - `visits.notes` and `Visit.note`: shown notes on visits to the viewer.
  - `visits.pinnedNotes`: shown notes the owner pinned, oldest pin first,
    minus ones the viewer reported. The owner sees their own.
- **Reports.** The host's report sets the note `reported`: gone for
  everyone. Anyone else's report hides it for them only (a hides row); it
  leaves everyone's view only when an admin removes it. Both file an
  `oddsrabbit_reports` row of type `game_visit_note` with a copy of the text.
- **Errors**, under `VISIT_ERROR_CODES`:
  - `visits/note-refused`: moderation, with `message`;
  - `visits/notes-closed`: the host has notes off;
  - `visits/note-not-allowed`: not mutual, email unverified, a block, not
    today, not your visit, reported or removed, or (`setPinned`) no note or
    the board is full;
  - `visits/not-found`: no such visit for this viewer;
  - `visits/rate-limited`: also after 5 refused notes in a UTC day.

  None of these retire a verb.

**Backend** (WordPress, `oddsrabbit-wp-theme`):

- Migration: `oddsrabbit_app_visits` gains `note_text VARCHAR(100) NULL`,
  `note_at DATETIME NULL`,
  `note_state ENUM('shown','deleted','reported','removed') NULL`,
  `note_pinned_at DATETIME NULL`, `note_pin_told TINYINT NOT NULL DEFAULT 0`,
  and a key on `(app_uuid, to_user_id, note_pinned_at)`. New tables
  `oddsrabbit_app_visit_note_settings (user_id, app_uuid, open, updated_at)`
  (no row = open) and `oddsrabbit_app_visit_note_hides (user_id, visit_id,
  created_at)`.
- `AppVisitNotePolicy` (pure, PHPUnit): clean-up, the link check, who may
  write (and why not), the today rule, the refusal cap, the pin cap,
  report reasons.
- `AppVisitService` gains the verbs; `AppSocialController` the routes.
- The pinned line goes out through `AppSocialNotifier`, best-effort, once
  per note (`note_pin_told`).
- **Reports:** shown in `AdminReportController` like `game_comment`.
  Takedown: `POST /admin/app-visits/notes/{visitUuid}/remove` sets
  `removed` and unpins.
- **Erasure:** the note is a column on rows `AccountErasureManifest`
  already deletes by `from_user_id` and `to_user_id`. Add the settings and
  hides tables. Because the text was never copied into anyone's save or
  snapshot, erasure is complete.
- **Retention:** visit rows aren't pruned today. If that changes, keep any
  row with a pinned note.

**Hosts and SDK:** the verbs in `messages.ts` with `VisitNoteSchema`,
`PinnedNoteSchema`, the `note` field on `VisitSchema` and the error codes;
`OR.visits.*` in `sdk.ts`; tests; the playground's fake platform (a fake
refusal for any text containing `badword`); `games.js` and `AppHost.tsx`
(shape checks and pass-through, plus the capability list);
`../apps-sdk/README.md`.

## 3. Game changes (`rabbit-pets/`)

- **`guestbook.ts`:** the word lists become read-only history and
  `subjectsFor` goes; `phraseOf`, `noteText`, `isNote` and `readKind` stay.
  A typed pin in the snapshot is `{ v: visitUuid, r, s?, c? }`, no text;
  `readPins` accepts it next to `{ n }`. The snapshot gains `visitors`: up to
  8 of the week's visitors as `{ s?, c? }`, newest first, one per visitor.
- **`journal.ts`:** `GuestEntry` gains `typed?: true`. `signGuestbook` also
  marks an entry it already has as typed when the inbox now shows a note
  (the note can land after the visit was signed).
- **`main.ts`:** the note sheet (text field in place of the picker), record
  then `writeNote`, the refusal sheet, "You left a note" with Edit and
  Delete; guest book lookup via `visits.notes`, the "⋯" menu; pins through
  `visits.setPinned` (journal changes only after the server says yes;
  making room unpins the oldest typed pin on the server first, and puts it
  back if the new pin fails). Her typed pins are checked against
  `visits.pinnedNotes` when the guest book or corkboard opens: a pin the
  server dropped (a rewritten note) comes off, and one only the server has
  (lost in a journal merge) is unpinned there, then a refused pin is tried
  once more. Both
  corkboards via `visits.pinnedNotes`; the On/Off setting; the visitor
  strip.
- **The text field:** 16px or larger so iOS doesn't zoom,
  `enterkeyhint="send"`, `autocapitalize="sentences"`, `maxlength=100`.
- **Tests:** old notes and phrase codes still read in `readKind` and
  `readPins`; `{ v }` pins read and pins with neither `n` nor `v` drop;
  `signGuestbook` marks an existing entry typed; the visitor strip.

## 4. Plan

1. Platform: migration, policy with PHPUnit tests, service and routes,
   report type, takedown, erasure entries.
2. SDK and web host: schemas, `OR.visits.*`, tests, `games.js`, playground
   and harness fakes, apps-sdk README.
3. Game.
4. Mobile host: `AppHost.tsx`, shipping with the next app release. Until
   then app players sign with a stamp only.

Exit criteria:

1. A and B follow each other, and A has a verified email. A visits B, taps
   Snack, and writes "Saw your new lantern!!". B gets the usual push, with
   no text in it.
2. B opens the game: the toast and the guest book show the note. B pins it;
   A gets "B pinned your note to their corkboard."
3. C, a friend of B, opens B's corkboard, sees A's note, and reports it: it
   disappears for C and shows in the admin queue. It's still on B's
   corkboard until an admin removes it.
4. A writing "visit badword.com" is refused with the server's message, and
   the snack still landed.
5. B turns notes off: C sees only the stamp option on B's burrow, and B's
   corkboard stops showing typed notes.
6. Old picked-word notes in B's guest book and on the corkboard still read.
