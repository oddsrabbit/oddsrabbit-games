// What's in a crowd. No drawing and no clock in here, so the tests can deal
// thousands of them. How they move, and what a tap hits, is motion.ts.

export const KINDS = ['cat', 'bear', 'mouse', 'fox', 'pig', 'dog', 'frog', 'chick', 'panda', 'donkey'] as const;
export const EARS = ['up', 'one', 'both'] as const;
export const WEARS = ['scarf', 'bow', 'hat'] as const;
export const PATTERNS = ['black', 'plain', 'striped', 'spotted'] as const;

export interface Looks {
  kind: 'rabbit' | (typeof KINDS)[number];
  /** Only a rabbit's say anything; the others keep their own. */
  ears: (typeof EARS)[number];
  wear: (typeof WEARS)[number] | null;
  pattern: (typeof PATTERNS)[number];
}
export interface Someone {
  /** Theirs alone in the crowd: what they do when follows from it. */
  id: number;
  looks: Looks;
  /** Where they stand, in world units: their feet. */
  x: number;
  y: number;
  row: number;
  /** 0 to 1, so they don't all move together. */
  phase: number;
  flip: boolean;
}
/** Staying put, hopping about, or trading places (motion.ts). */
export type Motion = 'fidget' | 'hops' | 'trades';
export interface Round {
  number: number;
  name: string;
  target: Someone;
  /** Everyone, the target included, back row first. */
  crowd: Someone[];
  motion: Motion;
}

/** The crowd is laid out in this space and scaled to the screen, so every phone gets the same one. */
export const WORLD = { w: 393, h: 620 };
/** How big an animal is drawn, in world units. */
export const SIZE = { w: 62, h: 77 };
/** Nobody stands nearer the sides or the top than this, so nobody is ever cut off, mid-hop included. */
const SIDE = 38;
const TOP = 28;

export const WRONG_SECONDS = 3;

/** After a find: the photo is taken and flies to its frame, the crowd runs off, and the next runs on. */
export const PHOTO_MS = 1500;
export const RUN_OFF_MS = 1000;
export const RUN_ON_MS = 1100;
/** The clock stands still for all of that. The server's own timing of a day counts on it. */
export const CHEER_MS = PHOTO_MS + RUN_OFF_MS + RUN_ON_MS;

const NAMES = [
  'Clover', 'Biscuit', 'Pepper', 'Maple', 'Hazel', 'Dot', 'Juniper', 'Mochi', 'Pip', 'Olive', 'Button', 'Fern',
  'Waffles', 'Poppy', 'Nutmeg', 'Bramble', 'Pebble', 'Tansy', 'Oats', 'Marble', 'Thistle', 'Pudding', 'Sorrel', 'Cricket',
];

export const keyOf = (l: Looks): string =>
  `${l.kind}|${l.kind === 'rabbit' ? l.ears : '-'}|${l.wear ?? '-'}|${l.wear ? l.pattern : '-'}`;

const EAR_WORDS = { up: 'Ears up', one: 'One ear down', both: 'Both ears down' };
export const clueFor = (l: Looks): string => `${EAR_WORDS[l.ears]}, ${l.pattern} ${l.wear}`;

/** Why a tap was wrong, the most obvious reason first. */
export function whyNot(tapped: Looks, target: Looks): string {
  if (tapped.kind !== 'rabbit') return 'Not a rabbit';
  if (tapped.wear !== target.wear) return `No ${target.wear}`;
  if (tapped.pattern !== target.pattern) return `Not ${target.pattern}`;
  return 'Wrong ears';
}

/** How hard a round is. */
export function plan(round: number) {
  const r = Math.max(1, round);
  return {
    gap: Math.max(46, 76 - 2.4 * (r - 1)),
    /** Right in every way but one. */
    twins: Math.min(16, Math.round(1 + r * 0.9)),
    rabbits: Math.min(0.4, 0.08 + r * 0.025),
    bare: Math.max(0.1, 0.32 - r * 0.02),
    /** Now and then, nobody but rabbits. */
    onlyRabbits: r >= 9 && r % 4 === 1,
    motion: (r < 7 ? 'fidget' : r < 12 ? 'hops' : 'trades') as Motion,
  };
}

export type Random = () => number;
const any = <T>(list: readonly T[], random: Random): T => list[Math.floor(random() * list.length)]!;
const other = <T>(list: readonly T[], not: T, random: Random): T => any(list.filter((x) => x !== not), random);

/** `third`: which third of the crowd the rabbit hides in, 0 at the top. Anywhere if left out. */
export function deal(number: number, random: Random, lastName = '', third?: number): Round {
  const p = plan(number);
  const target: Looks = { kind: 'rabbit', ears: any(EARS, random), wear: any(WEARS, random), pattern: any(PATTERNS, random) };
  const key = keyOf(target);

  const passerby = (): Looks => {
    for (;;) {
      const rabbit = p.onlyRabbits || random() < p.rabbits;
      const looks: Looks = {
        kind: rabbit ? 'rabbit' : any(KINDS, random), ears: any(EARS, random),
        wear: random() < p.bare ? null : any(WEARS, random), pattern: any(PATTERNS, random),
      };
      if (keyOf(looks) !== key) return looks;
    }
  };
  const twin = (): Looks => {
    switch (Math.floor(random() * (p.onlyRabbits ? 3 : 4))) {
      case 0: return { ...target, ears: other(EARS, target.ears, random) };
      case 1: return { ...target, wear: other(WEARS, target.wear!, random) };
      case 2: return { ...target, pattern: other(PATTERNS, target.pattern, random) };
      default: return { ...target, kind: any(KINDS, random) };
    }
  };

  const crowd: Someone[] = [];
  // As many as fit from side to side, and one fewer in every other row, standing in the gaps.
  // Nobody but rabbits is hard enough with a few less of them.
  const across = Math.floor((WORLD.w - SIDE * 2) / p.gap) + (p.onlyRabbits ? 0 : 1);
  const gap = (WORLD.w - SIDE * 2) / (across - 1);
  const deep = WORLD.h - SIZE.h - TOP - 8;
  const down = Math.floor(deep / (p.gap * 0.94)) + 1;
  const rowGap = deep / (down - 1);
  const inside = (x: number): number => Math.max(SIDE, Math.min(WORLD.w - SIDE, x));
  for (let row = 0; row < down; row++) {
    for (let n = 0; n < across - (row % 2); n++) {
      crowd.push({
        id: crowd.length, looks: passerby(), row, phase: random(), flip: random() < 0.5,
        x: inside(SIDE + (n + (row % 2) / 2) * gap + (random() - 0.5) * gap * 0.24), y: SIZE.h + TOP + row * rowGap + (random() - 0.5) * 7,
      });
    }
  }

  // Not in the first row or the last, nor against a side.
  const seen = crowd.filter((c) => c.row > 0 && c.row < down - 1
    && (third === undefined || Math.floor(((c.row - 1) / (down - 2)) * 3) === third) && c.x > SIDE + 14 && c.x < WORLD.w - SIDE - 14);
  const who = any(seen, random);
  who.looks = target;
  who.flip = false;
  const near = crowd.filter((c) => c !== who);
  for (let i = 0; i < p.twins && near.length; i++) near.splice(Math.floor(random() * near.length), 1)[0]!.looks = twin();
  // Nobody stands right in front of them.
  for (const c of crowd) {
    const dx = c.x - who.x;
    if (c === who || c.y <= who.y || c.y >= who.y + 60 || Math.abs(dx) >= SIZE.w * 0.52) continue;
    const aside = who.x + (dx < 0 ? -1 : 1) * SIZE.w * 0.52;
    c.x = aside === inside(aside) ? aside : who.x - (aside - who.x);
  }
  crowd.sort((a, b) => a.y - b.y);
  return { number, name: other(NAMES, lastName, random), target: who, crowd, motion: p.motion };
}
