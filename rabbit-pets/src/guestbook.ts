// The guest book: notes friends leave, the stamp they sign with, the notes
// she pins to her corkboard, and the book's cover. Pure; tested in
// guestbook.test.ts.
//
// Notes are typed now (docs/proposals/visit-notes.md): the visitor's own
// words, written with `visits.writeNote` after the visit and kept on the
// server, which moderates them. The text is never copied into her save or
// her snapshot: a guest-book entry only marks that there is one (`typed`),
// and a pinned one travels in the snapshot as its visit's uuid (`v`).
//
// Before that, a note was words picked from three lists (an opener, what
// it's about, and what they say about it), riding on the visit's kind as `n`
// and four base-36 digits, then the stamp as `s` and two:
// `snack-n1e34-s0b`. Those notes, and the six fixed ones from before the
// lists, still read, so the lists are frozen history: no longer offered, and
// never reordered (a visit names its words by their place).

import { byId } from './decor';
import { COATS, type Coat, type PetState } from './sim';

/** Longest typed note, in characters (the server's VISIT_NOTE_MAX_CHARS). */
export const NOTE_MAX = 100;

/** The fixed notes from before the phrase builder: still read, no longer offered. */
export const GUEST_NOTES = {
  cozy: 'Your burrow is so cozy!',
  sweet: '{name} is the sweetest.',
  decor: "Love what you've done with the place.",
  hello: 'Just popping in to say hello!',
  garden: 'Your garden is looking lovely.',
  again: "Can't wait to visit again!",
} as const;
export type GuestNote = keyof typeof GUEST_NOTES;

/** `{name}` is the host's rabbit. The first is no opener at all. Read-only history, like the rest of the word lists. */
export const OPENERS = ['', 'Wow,', 'Aww,', 'Hi!', 'Oh my,', 'Honestly,', 'Hooray!', 'Psst,', 'Ooh,', 'Dear {name},'] as const;

/**
 * What a note is about. `#id` is a piece of decor, named from the catalog
 * ("your fireplace"), offered when the host has it out.
 */
export const SUBJECTS = [
  'your burrow', '{name}', 'your garden', 'your decor', 'this place', 'your meadow', 'your yard', 'visiting you',
  'your style', 'your window', 'your wallpaper', 'your floor',
  '#cushion', '#plant', '#rug', '#lantern', '#mushroom', '#jar', '#garland', '#wallclock', '#flowerbox', '#herbs',
  '#kettle', '#patchcushion', '#bunting', '#lamp', '#bookshelf', '#hayloft', '#rocker', '#windowseat', '#fireplace',
  '#teatable', '#clock', '#seasontree', '#fireflies', '#wishingwell', '#sled', '#snowman', '#icicles', '#tulips',
  '#birdhouse', '#blossom', '#fan', '#fairlights', '#lemonade', '#pool', '#pumpkin', '#applecrate', '#scarecrow',
  '#candybasket', '#jackolantern', '#ghost', '#snowglobe', '#tinytree', '#stockings', '#corkboard',
] as const;

export const PRAISE = [
  'is so cozy!', 'is lovely!', 'made my day!', 'is the best!', 'is adorable!', 'is so pretty!', 'is perfect!',
  'is goals!', 'is so sweet!', 'is amazing!', 'is so you!', 'is magical!', 'is beautiful!', 'is the cutest!',
  'is so peaceful!', 'is very fancy!', 'makes me smile!', 'is my favourite!',
] as const;

export interface Phrase { o: number; s: number; p: number }

const inRange = (n: number, list: readonly unknown[]) => Number.isInteger(n) && n >= 0 && n < list.length;

/** A phrase as it travels: `n`, then the opener, subject (two digits) and praise in base 36. */
export function phraseCode(ph: Phrase): string {
  return `n${ph.o.toString(36)}${ph.s.toString(36).padStart(2, '0')}${ph.p.toString(36)}`;
}

export function phraseOf(code: unknown): Phrase | null {
  if (typeof code !== 'string' || !/^n[0-9a-z]{4}$/.test(code)) return null;
  const ph = { o: parseInt(code[1]!, 36), s: parseInt(code.slice(2, 4), 36), p: parseInt(code[4]!, 36) };
  return inRange(ph.o, OPENERS) && inRange(ph.s, SUBJECTS) && inRange(ph.p, PRAISE) && subjectText(ph.s, '') !== null ? ph : null;
}

/** A subject in words, for a host whose rabbit is `name`. Null for a piece this version doesn't know. */
export function subjectText(i: number, name: string): string | null {
  const s = SUBJECTS[i];
  if (!s) return null;
  if (!s.startsWith('#')) return s.replace('{name}', name);
  const d = byId(s.slice(1));
  return d ? `your ${d.name.toLowerCase()}` : null;
}

/** A note's code, a fixed note's key or a phrase, if it's one we can read. */
export function isNote(code: unknown): code is string {
  return typeof code === 'string' && (Object.prototype.hasOwnProperty.call(GUEST_NOTES, code) || phraseOf(code) !== null);
}

/** A note in words, for a host whose rabbit is `name`. */
export function noteText(code: string, name: string): string {
  if (Object.prototype.hasOwnProperty.call(GUEST_NOTES, code)) return GUEST_NOTES[code as GuestNote].replace('{name}', name);
  const ph = phraseOf(code);
  if (!ph) return '';
  const opener = OPENERS[ph.o]!.replace('{name}', name);
  let subject = subjectText(ph.s, name) ?? '';
  // a new sentence after no opener or an exclamation; otherwise it carries on
  if (!opener || opener.endsWith('!')) subject = subject.charAt(0).toUpperCase() + subject.slice(1);
  return [opener, subject, PRAISE[ph.p]].filter(Boolean).join(' ');
}

// ---------------------------------------------------------------- stamps
//
// Every signature carries a stamp, picked by the visitor from what they've
// collected (the first five anyone can use). Append-only, like the words.

export const STAMPS = [
  'heart', 'clover', 'carrot', 'sparkle', 'strawberry',
  'pebble', 'feather', 'acorn', 'flower', 'seaglass', 'shell', 'pinecone', 'button', 'marble', 'lucky', 'key', 'star',
  'snowflake', 'mitten', 'icicle', 'snowball', 'petal', 'bee', 'robinegg', 'ladybug', 'firefly', 'cherry', 'butterfly',
  'daisy', 'maple', 'conker', 'chestnut', 'wheat', 'candy', 'bat', 'cobweb', 'owlfeather', 'jingle', 'candycane',
  'gingerbread', 'holly', 'quill', 'rowan', 'thimble', 'lilypad', 'dewdrop', 'hazelnut', 'moonstone', 'goldleaf',
] as const;
const FREE_STAMPS = 5;

/**
 * The sprite a stamp is drawn with: its own id, except the clover, a plant
 * sticker whose old sprite id (`clover`) is the money's icon now (a carrot).
 */
export const stampArt = (id: string): string => (id === 'clover' ? 'cloverleaf' : id);

export function stampCode(id: string): string | null {
  const i = (STAMPS as readonly string[]).indexOf(id);
  return i < 0 ? null : `s${i.toString(36).padStart(2, '0')}`;
}

export function stampOf(code: unknown): string | null {
  if (typeof code !== 'string' || !/^s[0-9a-z]{2}$/.test(code)) return null;
  return STAMPS[parseInt(code.slice(1), 36)] ?? null;
}

export const isStamp = (id: unknown): id is string => typeof id === 'string' && (STAMPS as readonly string[]).includes(id);

/** The stamps she can sign with: the free ones, then each find or keepsake she has. */
export function stampsFor(s: PetState): string[] {
  return STAMPS.filter((id, i) => i < FREE_STAMPS || (s.collection?.[id] ?? 0) > 0);
}

// ---------------------------------------------------------------- a visit's kind

/** The kind to record for a visit: the care, then the note and the stamp if there are any. */
export function visitKind(care: string, note?: string | null, stamp?: string | null): string {
  const s = stamp ? stampCode(stamp) : null;
  return [care, note && isNote(note) ? note : null, s].filter(Boolean).join('-');
}

/** A visit's kind read back: its care, its note's code and its stamp, each if there. */
export function readKind(kind: unknown): { care: string; note: string | null; stamp: string | null } {
  const parts = typeof kind === 'string' ? kind.split('-') : [];
  const rest = parts.slice(1);
  return { care: parts[0] ?? '', note: rest.find((p) => isNote(p)) ?? null, stamp: rest.map(stampOf).find((s) => s) ?? null };
}

// ---------------------------------------------------------------- pins

/** Notes she can pin to her corkboard, for friends to see. */
export const MAX_PINS = 4;

/** Pin or unpin a signature. Pinning past MAX_PINS lets the oldest pin go. */
export function togglePin(pinned: string[] | undefined, visitUuid: string): string[] {
  const now = pinned ?? [];
  if (now.includes(visitUuid)) return now.filter((u) => u !== visitUuid);
  return [...now, visitUuid].slice(-MAX_PINS);
}

/**
 * A pinned note as friends see it in her snapshot: whose rabbit, the stamp
 * and their coat, and either an old picked note (`n`, its code) or a typed
 * one (`v`, its visit's uuid: the words load from the server).
 */
export type PinShow = { r: string; s?: string; c?: Coat } & ({ n: string; v?: never } | { v: string; n?: never });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Friends' pins, checked: notes we can read or typed ones, names cut short, unknown stamps and coats dropped. */
export function readPins(raw: unknown): PinShow[] {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_PINS).flatMap((x: unknown): PinShow[] => {
    const p = x as Record<string, unknown> | null;
    if (!p || typeof p.r !== 'string' || !p.r) return [];
    const which = isNote(p.n) ? { n: p.n } : typeof p.v === 'string' && UUID.test(p.v) ? { v: p.v.toLowerCase() } : null;
    if (!which) return [];
    return [{ r: p.r.slice(0, 16), ...which, ...(isStamp(p.s) ? { s: p.s } : {}), ...((COATS as readonly unknown[]).includes(p.c) ? { c: p.c as Coat } : {}) }];
  });
}

/**
 * Pinning or unpinning, worked out before asking the server: the new order,
 * and the pin that comes down to make room (its uuid), if one does.
 */
export function pinPlan(pinned: string[] | undefined, visitUuid: string): { next: string[]; evicted: string | null } {
  const before = pinned ?? [];
  const next = togglePin(before, visitUuid);
  const evicted = next.includes(visitUuid) ? (before.find((u) => !next.includes(u)) ?? null) : null;
  return { next, evicted };
}

// ---------------------------------------------------------------- the week's visitors

/** How many of the week's visitors her corkboard shows, as coats and stamps: never names or words. */
export const MAX_VISITORS = 8;

/** One of the week's visitors on her corkboard: the stamp they signed with and their coat. */
export interface VisitorShow { s?: string; c?: Coat }

/**
 * The week's visitors for her snapshot: one per visitor (their latest
 * signature), newest first, at most MAX_VISITORS. `book` is newest first.
 */
export function visitorsToShow(book: { atMs: number; from: string; stamp?: string; look?: { coat?: string } }[], nowMs: number): VisitorShow[] {
  const seen = new Set<string>();
  const out: VisitorShow[] = [];
  for (const g of book) {
    if (nowMs - g.atMs > 7 * 86_400_000 || g.atMs > nowMs + 60_000 || seen.has(g.from)) continue;
    seen.add(g.from);
    const c = (COATS as readonly unknown[]).includes(g.look?.coat) ? (g.look!.coat as Coat) : undefined;
    out.push({ ...(g.stamp && isStamp(g.stamp) ? { s: g.stamp } : {}), ...(c ? { c } : {}) });
    if (out.length >= MAX_VISITORS) break;
  }
  return out;
}

/** A friend's visitors strip, checked: known stamps and coats only. */
export function readVisitors(raw: unknown): VisitorShow[] {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_VISITORS).flatMap((x: unknown) => {
    const g = x as Record<string, unknown> | null;
    if (!g || typeof g !== 'object') return [];
    return [{ ...(isStamp(g.s) ? { s: g.s } : {}), ...((COATS as readonly unknown[]).includes(g.c) ? { c: g.c as Coat } : {}) }];
  });
}

// ---------------------------------------------------------------- covers

export interface Cover { id: string; name: string; price: number; art: string }

/** Covers for her guest book (and the corkboard's card): bought once with carrots, swapped freely. */
export const COVERS: Cover[] = [
  { id: 'classic', name: 'Classic', price: 0, art: 'book' },
  { id: 'meadow', name: 'Meadow', price: 300, art: 'cloverleaf' },
  { id: 'berry', name: 'Berry', price: 500, art: 'strawberry' },
  { id: 'starry', name: 'Starry night', price: 800, art: 'sparkle' },
  { id: 'autumn', name: 'Autumn leaves', price: 1200, art: 'maple' },
  { id: 'snowy', name: 'Snowfall', price: 1800, art: 'snowflake' },
];

export const coverById = (id: unknown): Cover | undefined => COVERS.find((c) => c.id === id);
export const ownsCover = (s: PetState, id: string): boolean => coverById(id)?.price === 0 || !!s.covers?.includes(id);
/** The cover on her book: one she owns, or the classic. */
export const coverOf = (s: PetState): string => (s.cover && ownsCover(s, s.cover) ? s.cover : 'classic');

export function buyCover(s: PetState, id: string): { ok: true; state: PetState } | { ok: false; reason: 'owned' | 'broke' | 'unknown' } {
  const c = coverById(id);
  if (!c) return { ok: false, reason: 'unknown' };
  if (ownsCover(s, id)) return { ok: false, reason: 'owned' };
  if (s.clover < c.price) return { ok: false, reason: 'broke' };
  const state = JSON.parse(JSON.stringify(s)) as PetState;
  state.clover -= c.price;
  state.covers = [...(state.covers ?? []), id];
  state.cover = id;
  return { ok: true, state };
}

export function useCover(s: PetState, id: string): PetState {
  if (!ownsCover(s, id)) return s;
  return { ...s, cover: id };
}
