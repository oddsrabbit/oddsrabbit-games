// Tells the host the player is really playing, for the daily "Play a game"
// quest. Many games report nothing the server can see (no score, no match
// turn), so the SDK counts the player's own taps, swipes and key presses and
// sends one `play.active` a day when they reach a handful. It runs by itself:
// a game has nothing to call. Only the fact is sent, never what was pressed.

/** Taps, swipes or key presses that count as playing. */
export const ACTIVE_INPUTS = 10;

/** Reports tried in a day before giving up until the next one. */
export const ACTIVE_TRIES = 3;

type Listen = Pick<Window, 'addEventListener'>;

/**
 * Watch `target` and call `report` once per UTC day, at the ACTIVE_INPUTS-th
 * input. `can` is asked on each input (signed in, and a host that listens).
 * A report that fails is tried again after as many inputs more, up to
 * ACTIVE_TRIES in all, so a host that always refuses isn't asked all day.
 */
export function watchActivity(
  target: Listen,
  can: () => boolean,
  report: () => Promise<unknown>,
  now: () => number = Date.now
): void {
  let count = 0;
  let tries = 0;
  let day = '';
  let done = false;
  const onInput = (event: Event): void => {
    // Only the player's own input, and a held key is one press.
    if (!event.isTrusted || (event as KeyboardEvent).repeat || !can()) return;
    const today = new Date(now()).toISOString().slice(0, 10);
    if (today !== day) {
      day = today;
      count = 0;
      tries = 0;
      done = false;
    }
    if (done || ++count < ACTIVE_INPUTS) return;
    done = true;
    count = 0;
    tries += 1;
    report().catch(() => {
      if (day === today && tries < ACTIVE_TRIES) done = false;
    });
  };
  // Capture on the window: a game that stops its events still gets counted.
  const options = { capture: true, passive: true };
  target.addEventListener('pointerdown', onInput, options);
  target.addEventListener('keydown', onInput, options);
}
