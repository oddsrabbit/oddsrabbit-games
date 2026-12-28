// The match screen's board: first hiding your fleet, then both maps the same
// size (layout 2, picked 2026-12-28). The lit one is being shot at. Your shot
// lands, the light moves to your fleet, theirs comes in, and it moves back.
// Opening a game on your turn shows their last shot the same way.
//
// A screen too short for two maps shows one at a time, changing over with the
// light, and a button to look at the other.

import type { BoardApi, MatchBoard } from '../../src/match/types';
import { button } from '../../src/match/dom';
import { CELL, EDGE, LANDING_MS, MAP, NAMES, chart, muster, parse, shipAt, theirMap, xy, yourMap, type Landing } from './art';
import { randomFleet } from './bot';
import { FLEET, SIZE, inside, overlapping, type Boat, type View } from './rules';

/** The light round a map, and the room it needs outside the paper. */
const LIT = 7;
/** Beside each map: whose it is, and its ships. */
const SIDE = 136;
const ROW = MAP + LIT * 2;
/** Where the two maps' top left corners go. */
const LAYOUTS = {
  stacked: { w: ROW + SIDE, h: ROW * 2 + 14, maps: [[LIT, LIT], [LIT, ROW + 14 + LIT]] },
  beside: { w: (ROW + SIDE) * 2 + 14, h: ROW, maps: [[LIT, LIT], [ROW + SIDE + 14 + LIT, LIT]] },
  one: { w: MAP, h: MAP, maps: null },
  /** Hiding, or waiting for them to: a line of words under the map. */
  words: { w: MAP, h: MAP + 34, maps: null },
} as const;
/** The smallest square worth having two maps for, in CSS pixels. */
const MIN_SQUARE = 25;
type Layout = keyof typeof LAYOUTS;

/** How long your own shot has the light before theirs is shown, and theirs before it moves back. */
const HOLD_MINE = 1000;
const HOLD_THEIRS = { two: 1500, one: 2100 };

const squareName = (c: number): string => `row ${Math.floor(c / SIZE) + 1}, column ${(c % SIZE) + 1}`;

export function mountBoard(host: HTMLElement, api: BoardApi): MatchBoard {
  let view: View | null = null;
  let seat = 0;
  /** The client says the player may move. `live` also waits for their shot to be shown. */
  let open = false;
  let live = false;
  let over = false;
  let myTurn = false;
  let matchUuid = '';
  let other = 'Your opponent';
  /** The square aimed at, until it's fired on or taken back. */
  let aim: number | null = null;
  /** Where the fleet stands while it's being hidden. */
  let draft: Boat[] = [];
  let held: { boat: number; dx: number; dy: number; x: number; y: number; moved: boolean; from: Boat } | null = null;
  let chosen: number | null = null;
  /** With one map on show, it's your own. */
  let mine = false;
  /** The shot being shown coming in, and on whose map. */
  let shown: { mine: boolean; cell: number; hit: boolean; at: number } | null = null;
  /** Their shot, waiting to be shown or on show: the position with it in. */
  let replay: { view: View; started: boolean } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Their shots already shown, for this game. */
  let seen = -1;
  let ownShotAt = -HOLD_MINE;
  /** When the one map on show last changed, so it fades in. */
  let turnedAt = 0;
  /** Which map had the light at the last draw, and since when. */
  let lit = '';
  let litAt = 0;
  /** The square the keyboard is on. */
  let cursor = 27;

  const holder = document.createElement('div');
  holder.className = 'sea-board';
  host.appendChild(holder);
  const left = button('subtle', 'Take back', () => (hiding() ? shuffle() : setAim(null)));
  const right = button('primary', 'Fire', () => void (hiding() ? ready() : fire()));
  const bar = document.createElement('div');
  bar.className = 'sea-actions';
  bar.append(left, right);
  api.controls.appendChild(bar);
  const swap = button('subtle sea-swap', 'Your fleet', () => flip(!mine));
  api.strip.appendChild(swap);

  const hiding = (): boolean => !!view && !view.fleet && !over;

  function shuffle(): void {
    draft = randomFleet(Math.random);
    chosen = null;
    draw();
  }
  async function ready(): Promise<void> {
    if (!live || overlapping(draft).size) return;
    await api.play({ fleet: draft });
  }
  function setAim(square: number | null): void {
    aim = square;
    if (square !== null) api.haptic('light');
    draw();
  }
  async function fire(): Promise<void> {
    if (aim === null || !live) return;
    // Their shot may still be on show: done with, so this one gets its own landing.
    if (replay) endReplay();
    // Kept through the request, so the aim stays on its square.
    if (!(await api.play({ shot: aim }))) setAim(null);
  }

  /** Changes which map is on show, when there's only room for one. */
  function flip(toMine: boolean): void {
    if (mine !== toMine) turnedAt = performance.now();
    mine = toMine;
    draw();
  }

  // ---- showing their shot

  function startReplay(): void {
    if (!replay) return;
    replay.started = true;
    view = replay.view;
    const last = view.last!;
    shown = { mine: true, cell: last.cell, hit: last.result !== 'miss', at: performance.now() + 250 };
    const two = isTwo();
    // With both maps in view there's nothing to wait for: they may aim at once.
    live = open && two;
    flip(true);
    setTimeout(() => { if (shown?.mine) api.haptic(shown.hit ? 'medium' : 'light'); }, 600);
    timer = setTimeout(endReplay, over ? 3200 : HOLD_THEIRS[two ? 'two' : 'one']);
  }
  /** A tap: on to their shot, or past it. */
  function hurry(): void {
    clearTimeout(timer);
    if (replay?.started) endReplay();
    else startReplay();
  }
  function endReplay(): void {
    clearTimeout(timer);
    if (!replay) return;
    view = replay.view;
    replay = null;
    shown = null;
    live = open;
    flip(false);
  }

  const isTwo = (): boolean => LAYOUTS[layout()].maps !== null;

  function layout(): Layout {
    const w = holder.clientWidth || 360;
    const h = holder.clientHeight || 540;
    if (!view?.fleet || (!view.hidden.every(Boolean) && !over)) return 'words';
    const scale = (l: Layout): number => Math.min(w / LAYOUTS[l].w, h / LAYOUTS[l].h);
    const best = scale('beside') > scale('stacked') ? 'beside' : 'stacked';
    return scale(best) * CELL >= MIN_SQUARE ? best : 'one';
  }

  // ---- both maps at once

  /** Whose map has the light: the one being shot at. Neither, once it's over. */
  function light(): 'theirs' | 'mine' | '' {
    if (over && !replay) return '';
    if (replay?.started && aim === null) return 'mine';
    // On their turn it moves to your fleet once your own shot has landed.
    if (!replay && !myTurn && performance.now() - ownShotAt >= HOLD_MINE) return 'mine';
    return 'theirs';
  }

  /** One map with its frame, its name and its ships. `owner` is the seat whose waters these are. */
  function side([x, y]: readonly [number, number], name: string, map: string, owner: number): string {
    const on = lit === '' || lit === (owner === seat ? 'mine' : 'theirs');
    const changed = performance.now() - litAt;
    const fade = on && lit !== '' && changed < 350 ? ` class="is-lighting" style="--t:${-Math.round(changed)}ms"` : '';
    const down = new Set(view!.sunk[owner]!.map((b) => b.boat));
    return `<g opacity="${on ? 1 : 0.6}"><g${fade}><g transform="translate(${x} ${y})">`
      + (on && lit !== '' ? `<rect x="${-LIT + 1}" y="${-LIT + 1}" width="${MAP + LIT * 2 - 2}" height="${MAP + LIT * 2 - 2}" rx="9" fill="#e08a1e"/>` : '')
      + `<g transform="translate(${EDGE} ${EDGE})">${map}</g>`
      + `<g transform="translate(${MAP + LIT + 12} 0)"><text class="sea-name" y="20">${name}</text>`
      + `<g transform="translate(0 34) scale(1.18)" role="img" aria-label="${name}: ${down.size} of ${FLEET.length} sunk">${muster(down)}</g></g></g></g></g>`;
  }

  /** The arrow at the lit map. */
  function pointer(l: Layout): string {
    if (lit === '') return '';
    const toMine = lit === 'mine';
    const [x, y, turned] = l === 'stacked'
      ? [ROW + SIDE / 2 - 2, toMine ? ROW - 52 : ROW - 72, toMine ? 0 : 180]
      : [toMine ? ROW + SIDE / 2 : ROW + SIDE / 2 - 10, ROW - 66, toMine ? -90 : 90];
    return `<g transform="translate(${x} ${y}) rotate(${turned})"><path class="sea-pointer" d="M-11 -32H11V2H26L0 32L-26 2H-11Z"/></g>`;
  }

  function draw(): void {
    if (!view) return;
    const l = layout();
    const now = light();
    if (now !== lit) litAt = lit === '' ? 0 : performance.now();
    lit = now;
    const { w, h, maps } = LAYOUTS[l];
    const waiting = !!view.fleet && !view.hidden.every(Boolean) && !over;
    const showMine = waiting || (mine && !hiding());
    const since = shown ? performance.now() - shown.at : 0;
    const landing = (onMine: boolean): Landing | null =>
      (shown && shown.mine === onMine && since < LANDING_MS ? { cell: shown.cell, hit: shown.hit, since } : null);
    const turned = performance.now() - turnedAt;
    const turning = turned < 400 ? ` class="is-turning" style="--t:${-Math.round(turned)}ms"` : '';
    const shaken = (onMine: boolean, inner: string): string =>
      (landing(onMine)?.hit ? `<g class="is-struck" style="--t:${-Math.round(since)}ms">${inner}</g>` : inner);
    const yours = (): string => shaken(true, yourMap(view!, seat, CELL, landing(true)));
    const target = (): string => shaken(false, theirMap(view!, seat, CELL, landing(false)) + aiming() + squares());
    const label = hiding() ? (myTurn ? 'Hide your fleet' : 'Your map') : maps ? 'Both maps' : showMine ? 'Your fleet' : `${other}’s waters`;
    let s = `<svg viewBox="0 0 ${w} ${h}" role="group" aria-label="${escape(label)}">`;
    if (maps) s += side(maps[0], 'Their waters', target(), 1 - seat) + side(maps[1], 'Your fleet', yours(), seat) + pointer(l);
    else s += `<g transform="translate(${EDGE} ${EDGE})"><g${turning}>${hiding() ? hideMap() : showMine ? yours() : target()}</g></g>`;
    if (l === 'words') {
      const words = over ? ''
        : !hiding() ? `${other} hides next, then takes the first shot.`
        : !myTurn ? `${other} hides first, then it’s your turn.`
        : overlapping(draft).size ? 'Ships can’t overlap.'
          : 'Drag a ship to move it. Tap it to turn it.';
      s += `<text class="sea-label" x="${MAP / 2}" y="${MAP + 24}" text-anchor="middle">${escape(words)}</text>`;
    }
    const focused = holder.contains(document.activeElement) ? document.activeElement?.getAttribute('data-key') : null;
    holder.replaceChildren(parse(`${s}</svg>`));
    if (focused) holder.querySelector<SVGElement>(`[data-key="${focused}"]`)?.focus();

    swap.hidden = l !== 'one';
    // The words under whose turn it is would give their shot away.
    api.strip.classList.toggle('is-holding', !!replay && !replay.started);
    swap.textContent = mine ? 'Their map' : 'Your fleet';
    const clash = hiding() && overlapping(draft).size > 0;
    left.textContent = hiding() ? 'Shuffle' : 'Take back';
    right.textContent = hiding() ? 'Ready' : 'Fire';
    const away = !hiding() && (aim === null || (mine && !maps));
    left.disabled = !live || away;
    right.disabled = !live || clash || away;
  }

  // ---- hiding the fleet

  function hideMap(): string {
    // Not their turn to hide yet: no ships that wouldn't move.
    if (!myTurn) return chart(CELL);
    const clash = overlapping(draft);
    let s = chart(CELL);
    // The held one last, so it passes over the others.
    const order = draft.map((_, i) => i).sort((a, b) => Number(a === chosen) - Number(b === chosen));
    for (const i of order) {
      const [square, down] = draft[i]!;
      const [x, y] = xy(square, CELL);
      const long = FLEET[i]! * CELL;
      const box = `x="${x + 1}" y="${y + 1}" width="${(down ? CELL : long) - 2}" height="${(down ? long : CELL) - 2}" rx="11"`;
      s += `<g class="sea-boat" data-boat="${i}" data-key="b${i}" role="button" tabindex="${live ? 0 : -1}" aria-label="${NAMES[i]}, ${FLEET[i]} squares, ${squareName(square)}, pointing ${down ? 'down' : 'right'}${clash.has(i) ? ', overlapping another ship' : ''}">`
        + `<rect class="sea-box${clash.has(i) ? ' is-clash' : i === chosen ? ' is-chosen' : ''}" ${box}/>${shipAt(x, y, FLEET[i]!, down, CELL)}</g>`;
    }
    return s;
  }

  /** Moves or turns a boat, kept on the map. */
  function put(i: number, x: number, y: number, down: boolean): void {
    const reach = SIZE - FLEET[i]!;
    const col = Math.max(0, Math.min(down ? SIZE - 1 : reach, x));
    const row = Math.max(0, Math.min(down ? reach : SIZE - 1, y));
    const boat: Boat = [row * SIZE + col, down];
    if (inside(boat, FLEET[i]!)) draft = draft.map((b, n) => (n === i ? boat : b));
  }
  function turn(i: number): void {
    const [square, down] = draft[i]!;
    put(i, square % SIZE, Math.floor(square / SIZE), !down);
    api.haptic('light');
  }

  /** Where a pointer is on the big map, in squares. */
  function at(e: PointerEvent): [number, number] {
    const svg = holder.querySelector('svg')!;
    const box = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    const scale = Math.min(box.width / vb.width, box.height / vb.height);
    return [
      ((e.clientX - box.left - (box.width - vb.width * scale) / 2) / scale - EDGE) / CELL,
      ((e.clientY - box.top - (box.height - vb.height * scale) / 2) / scale - EDGE) / CELL,
    ];
  }

  holder.addEventListener('pointerdown', (e) => {
    const target = (e.target as Element).closest('[data-boat]');
    if (!target || !live || !hiding() || held) return;
    e.preventDefault();
    const boat = Number(target.getAttribute('data-boat'));
    const [x, y] = at(e);
    const [square] = draft[boat]!;
    held = { boat, dx: x - (square % SIZE), dy: y - Math.floor(square / SIZE), x: e.clientX, y: e.clientY, moved: false, from: draft[boat]! };
    chosen = boat;
    holder.setPointerCapture(e.pointerId);
    draw();
  });
  holder.addEventListener('pointermove', (e) => {
    if (!held) return;
    if (!held.moved && Math.hypot(e.clientX - held.x, e.clientY - held.y) < 8) return;
    held.moved = true;
    const [x, y] = at(e);
    const before = draft[held.boat]![0];
    put(held.boat, Math.round(x - held.dx), Math.round(y - held.dy), draft[held.boat]![1]);
    if (draft[held.boat]![0] !== before) draw();
  });
  const drop = (kept: boolean): void => {
    if (!held) return;
    if (!kept) draft = draft.map((b, i) => (i === held!.boat ? held!.from : b));
    else if (!held.moved) turn(held.boat);
    held = null;
    draw();
  };
  holder.addEventListener('pointerup', () => drop(true));
  holder.addEventListener('pointercancel', () => drop(false));

  // ---- shooting

  const tried = (square: number): boolean => view!.shots[seat]!.some(([c]) => c === square);

  function aiming(): string {
    if (aim === null) return '';
    const [x, y] = xy(aim, CELL);
    return `<g class="sea-aim"><rect x="${x + 2.5}" y="${y + 2.5}" width="${CELL - 5}" height="${CELL - 5}" rx="10"/><circle cx="${x + CELL / 2}" cy="${y + CELL / 2}" r="4"/></g>`;
  }
  function squares(): string {
    const shots = new Map(view!.shots[seat]!);
    let s = '';
    for (let c = 0; c < SIZE * SIZE; c++) {
      const [x, y] = xy(c, CELL);
      const known = shots.has(c) ? (shots.get(c) ? 'hit' : 'miss') : 'not tried';
      s += `<rect class="sea-square" data-square="${c}" data-key="s${c}" x="${x}" y="${y}" width="${CELL}" height="${CELL}" fill="transparent" role="button" tabindex="${live && c === cursor ? 0 : -1}" aria-pressed="${aim === c}" aria-disabled="${!live || shots.has(c)}" aria-label="${squareName(c)}, ${known}"/>`;
    }
    return s;
  }
  function choose(square: number): void {
    if (!live || hiding() || !view) return;
    if (tried(square)) return;
    cursor = square;
    // A second tap on the same square fires.
    if (aim === square) void fire();
    else setAim(square);
  }
  /** The tap that skipped their shot isn't also an aim. */
  let skipped = false;
  holder.addEventListener('pointerdown', () => {
    // With both maps in view their shot is in nobody's way: this is an aim.
    skipped = !!replay && !(replay.started && isTwo());
    if (skipped) hurry();
  });
  holder.addEventListener('click', (e) => {
    if (skipped) {
      skipped = false;
      return;
    }
    const square = (e.target as Element).closest('[data-square]')?.getAttribute('data-square');
    if (square !== null && square !== undefined) choose(Number(square));
  });

  const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  holder.addEventListener('keydown', (e) => {
    const target = e.target as Element;
    const boat = target.getAttribute('data-boat');
    const press = e.key === 'Enter' || e.key === ' ';
    const arrow = ARROWS[e.key];
    if (!live || (!press && !arrow)) return;
    e.preventDefault();
    if (boat !== null) {
      const i = Number(boat);
      chosen = i;
      const [square, down] = draft[i]!;
      if (arrow) put(i, (square % SIZE) + arrow[0], Math.floor(square / SIZE) + arrow[1], down);
      else turn(i);
      draw();
    } else if (target.hasAttribute('data-square')) {
      if (press) return choose(cursor);
      const x = Math.max(0, Math.min(SIZE - 1, (cursor % SIZE) + arrow![0]));
      const y = Math.max(0, Math.min(SIZE - 1, Math.floor(cursor / SIZE) + arrow![1]));
      cursor = y * SIZE + x;
      draw();
      holder.querySelector<SVGElement>(`[data-key="s${cursor}"]`)?.focus();
    }
  });

  return {
    show(match, now) {
      const next = match.view as unknown as View;
      const me = match.mySeat;
      const first = match.matchUuid !== matchUuid;
      if (first) {
        clearTimeout(timer);
        draft = randomFleet(Math.random);
        chosen = null;
        held = null;
        mine = false;
        aim = null;
        shown = null;
        replay = null;
        seen = -1;
        turnedAt = 0;
        ownShotAt = -HOLD_MINE;
        lit = '';
      }
      if (!match.isMyTurn || next.shots[me]!.length !== view?.shots[seat]?.length) aim = null;
      matchUuid = match.matchUuid;
      seat = me;
      open = now.live;
      if (!open) held = null;
      over = match.status === 'finished';
      myTurn = match.isMyTurn;
      other = match.players.find((p) => !p.isSelf)?.username ?? other;

      const theirs = next.shots[1 - me]!.length;
      const last = next.last;
      const landed = last && match.lastMove?.move.shot !== undefined ? last : null;
      if (replay) {
        // The same position again, or a later one: show it when this ends.
        replay.view = next;
        if (replay.started) view = next;
      } else if (landed && landed.seat !== me && theirs !== seen && (now.fresh || (first && !over))) {
        replay = { view: next, started: false };
        const wait = view && !first && !over ? Math.max(0, ownShotAt + HOLD_MINE - performance.now()) : 0;
        // Until then the board stays as it was, your own shot still landing.
        if (!wait) view = next;
        clearTimeout(timer);
        if (wait) timer = setTimeout(startReplay, wait);
        else {
          seen = theirs;
          return startReplay();
        }
      } else {
        view = next;
        if (now.fresh && landed?.seat === me) {
          mine = false;
          ownShotAt = performance.now();
          // The light moves on, if they haven't answered by then.
          clearTimeout(timer);
          timer = setTimeout(draw, HOLD_MINE + 20);
          shown = { mine: false, cell: landed.cell, hit: landed.result !== 'miss', at: ownShotAt };
          if (landed.result === 'sunk' && !over) {
            api.haptic('success');
            api.toast(`You sank their ${NAMES[landed.boat!]}!`);
          }
        }
      }
      seen = theirs;
      live = open && (!replay || (replay.started && isTwo()));
      draw();
    },
    resize: () => draw(),
  };
}

const escape = (t: string): string => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
