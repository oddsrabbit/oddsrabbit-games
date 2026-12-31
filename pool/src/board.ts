// The match screen's board: aiming, the shot, and showing what it did.
//
// Drag anywhere to turn the aim, or tap where to aim. A slow drag turns it
// finely, so there's no wheel for it. To shoot, take hold of the cue and pull it
// back, or pull the bar under the table: near an edge there's little cue to
// hold (both picked 2026-12-31). The shot goes to the server first and the balls
// start when it answers: if they moved first, a player could see a miss, close
// the game before it was sent and try again.

import type { MatchView } from '../../src/sdk/sdk';
import type { BoardApi, MatchBoard } from '../../src/match/types';
import { button, reducedMotion } from '../../src/match/dom';
import { FACES, H, PHYSICS, POCKETS, R, TIPS, UNIT, W, simulate, speedOf, type Spot } from './physics';
import { CUE_START, HEAD, allowed, canPlace, groupOf, placed, settle, targetOf, type Group, type Move, type State } from './rules';
import { HOLE, HOLES, LOOK, RAIL, RIM, drawCue, drawTable, paintBall, rolled, tilt, type Turn } from './look';
import { sound } from './sound';

/** How far the line past the ball you hit reaches: the same for everyone in a game between people. */
const GUIDE = 150;
/** Longer against the easier levels, by the bot's name. */
const HELP: Record<string, number> = { Easy: 620, Steady: 330 };

interface Point { x: number; y: number }
interface Knock { time: number; kind: 'ball' | 'rail' | 'pot'; speed: number; ball: number; pocket: number }
interface Film { times: number[]; frames: Float32Array[]; on: boolean[][]; knocks: Knock[]; last: number }
interface Item { from: Spot[]; move: Move; after: Spot[]; mine: boolean; quick: boolean }
type Stage = 'aim' | 'stroke' | 'roll' | 'rest';

function film(balls: Spot[], move: Move): Film {
  const f: Film = { times: [], frames: [], on: [], knocks: [], last: 0 };
  simulate(balls, move, {
    step(time, x, y, on) {
      // Sixty a second is plenty to draw from, but keep every change of direction.
      if (f.times.length && time - f.times.at(-1)! < 0.004) return;
      const frame = new Float32Array(32);
      for (let i = 0; i < 16; i++) {
        frame[i * 2] = x[i]!;
        frame[i * 2 + 1] = y[i]!;
      }
      f.times.push(time);
      f.frames.push(frame);
      f.on.push([...on]);
    },
    knock(time, kind, speed, ball, pocket) {
      f.knocks.push({ time, kind, speed, ball, pocket });
      f.last = time;
    },
  });
  return f;
}

/** How much of a drag the aim follows, by how fast the finger is going in pixels a millisecond: all of it when quick, a fifth when slow. */
export function follows(speed: number): number {
  const u = Math.max(0, Math.min(1, (speed - 0.05) / 0.2));
  return 0.2 + 0.8 * u * u * (3 - 2 * u);
}

export function mountBoard(host: HTMLElement, api: BoardApi): MatchBoard {
  let state: State | null = null;
  let seat = 0;
  let match = '';
  let open = false;
  let over = false;
  let other = 'Your opponent';
  let guide = GUIDE;
  /** The last move shown or waiting to be. */
  let ply = -1;
  /** Balls as they're drawn, between shots. */
  let table: Spot[] = [];
  const turns: Turn[] = Array.from({ length: 16 }, (_, i) => tilt(i));

  let angle = -Math.PI / 2;
  let spin = { side: 0, follow: 0 };
  let power = 0;
  /** Where the cue ball is being put, with ball in hand. */
  let cue: Point | null = null;
  let cueOk = true;
  /** The pocket called for the 8, when it was tapped rather than guessed. */
  let called: number | null = null;
  /** Sent, and waiting for the server. */
  let sending: Move | null = null;

  const queue: Item[] = [];
  let now: { item: Item; film: Film; stage: Stage; since: number; at: number; index: number; heard: number } | null = null;
  let afterwards: (() => void) | null = null;
  const drops: { ball: number; x: number; y: number; pocket: number; since: number }[] = [];

  // ---- the page

  const root = document.createElement('div');
  root.className = 'pool-board';
  root.innerHTML = `
    <canvas class="pool-air" aria-hidden="true"></canvas>
    <div class="pool-trays"><div class="pool-tray"></div><div class="pool-tray is-theirs"></div></div>
    <div class="pool-main">
      <div class="pool-felt" tabindex="0" role="application" aria-label="Pool table. Left and right arrows turn the aim, up and down set the power, Enter shoots."><p class="pool-say" role="status" hidden></p></div>
      <div class="pool-side">
        <div class="pool-power" role="slider" tabindex="0" aria-label="Power. Pull right and let go to shoot" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span class="pool-fill"></span><span class="pool-stick"></span><b></b></div>
      </div>
    </div>`;
  host.appendChild(root);
  const $ = <T extends HTMLElement>(s: string): T => root.querySelector<T>(s)!;
  /** As big as the screen, so the cue is never cut off at the table's edge. The still table lies under it. */
  const canvas = $<HTMLCanvasElement>('.pool-air');
  const g = canvas.getContext('2d')!;
  const felt = $('.pool-felt');
  const say = $('.pool-say');
  const slider = $('.pool-power');
  const spinButton = button('pool-spin', '', () => openSpin());
  spinButton.setAttribute('aria-label', 'Spin');
  spinButton.innerHTML = '<i></i>';
  $('.pool-side').prepend(spinButton);

  // ---- the view: millimetres to pixels, on its side when that's bigger

  let view = { k: 0.25, x: 0, y: 0, turned: false, dpr: 1 };
  const layer = document.createElement('canvas');
  layer.className = 'pool-table';
  root.prepend(layer);
  /** Where the felt's corner is on the screen. */
  let corner = { x: 0, y: 0 };
  const sprites = Array.from({ length: 16 }, () => ({ canvas: document.createElement('canvas'), key: '' }));

  function resize(): void {
    const w = felt.clientWidth;
    const h = felt.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(3, devicePixelRatio || 1);
    const long = H + RAIL * 2;
    const wide = W + RAIL * 2;
    const upright = Math.min(w / wide, h / long);
    const lying = Math.min(w / long, h / wide);
    const turned = lying > upright * 1.25;
    const k = turned ? lying : upright;
    const next = { k, dpr, turned, x: (w - (turned ? long : wide) * k) / 2, y: (h - (turned ? wide : long) * k) / 2 };
    const box = felt.getBoundingClientRect();
    const page = root.getBoundingClientRect();
    const air = { w: Math.round(innerWidth * dpr), h: Math.round(innerHeight * dpr) };
    const same = layer.width === Math.round(w * dpr) && layer.height === Math.round(h * dpr) && next.k === view.k && next.turned === view.turned && dpr === view.dpr;
    if (same && canvas.width === air.w && canvas.height === air.h && corner.x === box.left && corner.y === box.top) return ask();
    view = next;
    corner = { x: box.left, y: box.top };
    canvas.width = air.w;
    canvas.height = air.h;
    // Exactly as big as its pixels, so nothing is stretched and blurred.
    canvas.style.cssText = `left:${-page.left}px;top:${-page.top}px;width:${air.w / dpr}px;height:${air.h / dpr}px`;
    if (!same) {
      layer.width = Math.round(w * dpr);
      layer.height = Math.round(h * dpr);
      const l = layer.getContext('2d')!;
      onTable(l, { x: 0, y: 0 });
      drawTable(l);
    }
    layer.style.cssText = `left:${box.left - page.left}px;top:${box.top - page.top}px;width:${layer.width / dpr}px;height:${layer.height / dpr}px`;
    ask();
  }
  /** From here on, draw in the table's millimetres. */
  function onTable(c: CanvasRenderingContext2D, from = corner): void {
    const k = view.k * view.dpr;
    const x = (from.x + view.x) * view.dpr;
    const y = (from.y + view.y) * view.dpr;
    if (view.turned) c.setTransform(0, -k, k, 0, x + RAIL * k, y + (W + RAIL) * k);
    else c.setTransform(k, 0, 0, k, x + RAIL * k, y + RAIL * k);
  }
  const toScreen = (p: Point): Point => (view.turned
    ? { x: view.x + (p.y + RAIL) * view.k, y: view.y + (W + RAIL - p.x) * view.k }
    : { x: view.x + (p.x + RAIL) * view.k, y: view.y + (p.y + RAIL) * view.k });
  const toTable = (x: number, y: number): Point => (view.turned
    ? { x: W + RAIL - (y - view.y) / view.k, y: (x - view.x) / view.k - RAIL }
    : { x: (x - view.x) / view.k - RAIL, y: (y - view.y) / view.k - RAIL });

  // ---- where things stand

  const busy = (): boolean => !!now || queue.length > 0 || !!sending;
  const live = (): boolean => open && !busy() && !!state && !over;
  const inHand = (): boolean => live() && state!.ballInHand;
  const target = () => targetOf(state!, seat);
  const cueAt = (): Point | null => cue ?? (table[0] ? { x: table[0][0] / UNIT, y: table[0][1] / UNIT } : null);
  const spotOf = (p: Point): [number, number] => [Math.round(p.x * UNIT), Math.round(p.y * UNIT)];

  /** The first thing a ball would meet, straight on. `skip`: itself, and the cue ball it was hit by. */
  function meet(from: Point, ux = Math.cos(angle), uy = Math.sin(angle), skip = 0): { at: Point; ball: number; far: number } {
    let best = 4000;
    let ball = -1;
    const disc = (cx: number, cy: number, r: number, i: number): void => {
      const dx = cx - from.x;
      const dy = cy - from.y;
      const along = dx * ux + dy * uy;
      const off = dx * dx + dy * dy - along * along;
      if (along <= 0 || off >= r * r) return;
      const t = along - Math.sqrt(r * r - off);
      if (t < best && t > -1) {
        best = t;
        ball = i;
      }
    };
    table.forEach((b, i) => { if (b && i && i !== skip) disc(b[0] / UNIT, b[1] / UNIT, R * 2, i); });
    for (const [x, y] of TIPS) disc(x!, y!, R, -1);
    for (const q of FACES) {
      const toward = ux * q[4]! + uy * q[5]!;
      if (toward >= 0) continue;
      const t = ((from.x - q[0]!) * q[4]! + (from.y - q[1]!) * q[5]! - R) / -toward;
      if (t < 0 || t >= best) continue;
      const along = (from.x + ux * t - q[0]!) * q[2]! + (from.y + uy * t - q[1]!) * q[3]!;
      if (along < 0 || along > q[6]!) continue;
      best = t;
      ball = -1;
    }
    POCKETS.forEach(([x, y, r]) => disc(x, y, r, -1));
    return { at: { x: from.x + ux * best, y: from.y + uy * best }, ball, far: best };
  }

  /** The pocket the 8 is heading for as aimed. */
  function guessPocket(): number {
    const from = cueAt();
    const hit = from && meet(from);
    const eight = table[8];
    if (!hit || !eight) return 0;
    const bx = eight[0] / UNIT;
    const by = eight[1] / UNIT;
    const dx = hit.ball === 8 ? bx - hit.at.x : Math.cos(angle);
    const dy = hit.ball === 8 ? by - hit.at.y : Math.sin(angle);
    const far = Math.hypot(dx, dy);
    let best = 0;
    let most = -2;
    POCKETS.forEach(([x, y], i) => {
      const px = x - bx;
      const py = y - by;
      const straight = (px * dx + py * dy) / (Math.hypot(px, py) * far);
      if (straight > most) {
        most = straight;
        best = i;
      }
    });
    return best;
  }
  const calling = (): number | null => (live() && target() === 'eight' ? called ?? guessPocket() : null);

  /** Ready for a new shot: the cue ball somewhere it fits, pointing at the nearest ball that may be hit. */
  function address(): void {
    spin = { side: 0, follow: 0 };
    called = null;
    power = 0;
    cue = null;
    if (!live()) return;
    if (state!.ballInHand) {
      const breaking = state!.phase === 'break';
      const at = table[0] ?? CUE_START;
      cue = { x: at[0] / UNIT, y: at[1] / UNIT };
      for (let i = 0; !canPlace(table, spotOf(cue), breaking) && i < 400; i++) {
        cue = { x: R + 5 + ((i * 97) % (W - R * 2 - 10)), y: HEAD + ((i * 41) % (H - HEAD - R - 5)) };
      }
      cueOk = true;
    }
    const from = cueAt();
    if (!from) return;
    let near = Infinity;
    if (state!.phase === 'break') angle = Math.atan2(H * 0.25 - from.y, W / 2 - from.x);
    else table.forEach((b, i) => {
      if (!b || !i || !allowed(target(), i)) return;
      const far = Math.hypot(b[0] / UNIT - from.x, b[1] / UNIT - from.y);
      if (far < near) {
        near = far;
        angle = Math.atan2(b[1] / UNIT - from.y, b[0] / UNIT - from.x);
      }
    });
  }

  async function shoot(): Promise<void> {
    const from = cueAt();
    if (!live() || !from || !cueOk || power < 0.03) {
      setPower(0);
      return;
    }
    sound.unlock();
    const move: Move = {
      type: 'shot', dx: Math.round(Math.cos(angle) * 1e6), dy: Math.round(Math.sin(angle) * 1e6),
      power: Math.max(1, Math.round(power * 1000)), side: spin.side, follow: spin.follow,
    };
    if (state!.ballInHand && cue) move.cue = spotOf(cue);
    const pocket = calling();
    if (pocket !== null) move.pocket = pocket;
    sending = move;
    struck = performance.now();
    hush();
    closeSpin();
    refresh();
    if (!(await api.play({ ...move }))) {
      sending = null;
      setPower(0);
      refresh();
    }
  }
  let struck = 0;

  // ---- showing shots

  function start(): void {
    const item = queue.shift();
    if (!item) {
      now = null;
      const then = afterwards;
      afterwards = null;
      then?.();
      return;
    }
    table = placed(item.from, item.move);
    now = { item, film: film(table, item.move), stage: item.mine ? 'stroke' : 'aim', since: performance.now(), at: 0, index: 0, heard: 0 };
    cue = null;
    refresh();
  }
  function enough(): void {
    const last = queue.at(-1) ?? now?.item;
    if (!last) return;
    queue.length = 0;
    table = last.after;
    now = null;
    start();
  }

  function advance(time: number, dt: number): void {
    if (!now) return;
    const { film: f, item } = now;
    const age = time - now.since;
    if (now.stage === 'aim' && age > (item.quick ? 420 : 800)) {
      now.stage = 'stroke';
      now.since = time;
    } else if (now.stage === 'stroke' && age > (item.mine ? 0 : 90)) {
      now.stage = 'roll';
      now.since = time;
      sound.cue(speedOf(item.move.power));
    } else if (now.stage === 'roll') {
      // A little quicker once the last knock is over and they're only rolling to a stop.
      const rate = (item.quick ? 1.5 : 1) * (now.at > f.last + 0.15 ? 1.6 : 1);
      now.at += (dt / 1000) * rate;
      while (now.heard < f.knocks.length && f.knocks[now.heard]!.time <= now.at) {
        const k = f.knocks[now.heard++]!;
        if (k.kind === 'ball') sound.ball(k.speed);
        else if (k.kind === 'rail') sound.rail(k.speed);
        else {
          sound.pot();
          api.haptic('light');
          const [x, y] = [f.frames[now.index]![k.ball * 2]!, f.frames[now.index]![k.ball * 2 + 1]!];
          drops.push({ ball: k.ball, x, y, pocket: k.pocket, since: time });
        }
      }
      const before = now.index;
      while (now.index < f.times.length - 2 && f.times[now.index + 1]! <= now.at) now.index++;
      const a = f.frames[now.index]!;
      const b = f.frames[now.index + 1] ?? a;
      const on = f.on[now.index]!;
      const span = (f.times[now.index + 1] ?? 0) - f.times[now.index]!;
      const part = span > 0 ? Math.max(0, Math.min(1, (now.at - f.times[now.index]!) / span)) : 1;
      const lost = f.on[before]!.some((o, i) => o && !on[i]);
      table = table.map((was, i) => {
        if (!on[i] || !was) return null;
        const x = a[i * 2]! + (b[i * 2]! - a[i * 2]!) * part;
        const y = a[i * 2 + 1]! + (b[i * 2 + 1]! - a[i * 2 + 1]!) * part;
        const dx = x - was[0] / UNIT;
        const dy = y - was[1] / UNIT;
        if (dx || dy) turns[i] = view.turned ? rolled(turns[i]!, dy, -dx) : rolled(turns[i]!, dx, dy);
        return [x * UNIT, y * UNIT];
      });
      if (lost) trays();
      if (now.at >= f.times.at(-1)!) {
        now.stage = 'rest';
        now.since = time;
        table = item.after;
        trays();
      }
    } else if (now.stage === 'rest' && age > (item.quick ? 200 : 320)) start();
  }

  // ---- drawing

  let asked = false;
  let drawn = 0;
  function ask(): void {
    if (asked) return;
    asked = true;
    requestAnimationFrame(frame);
  }
  function frame(time: number): void {
    asked = false;
    const dt = Math.min(50, time - drawn);
    drawn = time;
    if (reducedMotion() && now) enough();
    advance(time, dt);
    draw(time);
    if (now || drops.length || (sending && time - struck < 200) || inHand() || calling() !== null) ask();
  }

  function ballAt(i: number, x: number, y: number, size = 1): void {
    const px = Math.max(8, Math.round(R * 2 * view.k * view.dpr));
    const s = sprites[i]!;
    const key = `${px}|${turns[i]!.map((n) => n.toFixed(2)).join()}`;
    if (s.key !== key) {
      paintBall(s.canvas, px, i, turns[i]!);
      s.key = key;
    }
    const at = toScreen({ x, y });
    const wide = R * 2 * view.k * size;
    g.setTransform(view.dpr, 0, 0, view.dpr, corner.x * view.dpr, corner.y * view.dpr);
    g.drawImage(s.canvas, at.x - wide / 2, at.y - wide / 2, wide, wide);
  }

  function draw(time: number): void {
    if (!state) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    onTable(g);

    const pocket = calling() ?? (now && now.item.move.pocket !== undefined ? now.item.move.pocket : null);
    if (pocket !== null) {
      // On the rim itself, so it fits the hole.
      const [x, y] = HOLES[pocket]!;
      g.strokeStyle = LOOK.guide;
      g.lineWidth = RIM + 7;
      g.beginPath();
      g.arc(x, y, HOLE, 0, 7);
      g.stroke();
      if (live()) {
        const swell = 0.5 + 0.5 * Math.sin(time / 300);
        g.globalAlpha = 0.45 * (1 - swell);
        g.lineWidth = 6;
        g.beginPath();
        g.arc(x, y, HOLE + RIM + swell * 22, 0, 7);
        g.stroke();
        g.globalAlpha = 1;
      }
    }
    const from = cueAt();
    if (live() && from) aimLines(from);

    const placing = live() && cue;
    const shadow = view.turned ? [-7, 5] : [5, 8];
    g.fillStyle = LOOK.shadow;
    table.forEach((b, i) => {
      const p = i === 0 && placing ? cue! : b && { x: b[0] / UNIT, y: b[1] / UNIT };
      if (!p) return;
      g.beginPath();
      g.arc(p.x + shadow[0]!, p.y + shadow[1]!, R, 0, 7);
      g.fill();
    });
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i]!;
      const part = (time - d.since) / 190;
      if (part >= 1) {
        drops.splice(i, 1);
        continue;
      }
      const [px, py] = HOLES[d.pocket]!;
      g.globalAlpha = 1 - part * 0.6;
      ballAt(d.ball, d.x + (px - d.x) * part, d.y + (py - d.y) * part, 1 - part * 0.35);
      g.globalAlpha = 1;
    }
    table.forEach((b, i) => {
      const p = i === 0 && placing ? cue! : b && { x: b[0] / UNIT, y: b[1] / UNIT };
      if (!p) return;
      if (i === 0 && inHand()) {
        // Pick me up.
        onTable(g);
        g.strokeStyle = cueOk ? LOOK.guide : LOOK.bad;
        g.lineWidth = 6;
        g.globalAlpha = 0.55 + 0.35 * Math.sin(time / 260);
        g.beginPath();
        g.arc(p.x, p.y, R + 20, 0, 7);
        g.stroke();
        g.globalAlpha = 1;
      }
      ballAt(i, p.x, p.y);
    });

    // The cue: yours while you aim, theirs before their shot rolls.
    const theirs = now && now.stage !== 'roll' && now.stage !== 'rest' ? now : null;
    const shot = theirs?.item.move ?? sending;
    if ((live() && from) || (shot && from)) {
      const way = shot && !live() ? Math.atan2(shot.dy, shot.dx) : angle;
      const pull = theirs?.stage === 'aim' ? Math.min(1, (time - theirs.since) / 500) * (shot!.power / 1000)
        : theirs?.stage === 'stroke' ? (shot!.power / 1000) * (1 - Math.min(1, (time - theirs.since) / 90))
          : sending ? (sending.power / 1000) * Math.max(0, 1 - (time - struck) / 110) : power;
      onTable(g);
      // Against an edge it's drawn back less, so its tip never leaves the screen.
      const at = toScreen(from!);
      const [px, py] = [corner.x + at.x, corner.y + at.y];
      const lean = view.turned ? { x: -Math.sin(way), y: Math.cos(way) } : { x: -Math.cos(way), y: -Math.sin(way) };
      const across = Math.abs(lean.x) < 0.01 ? 9999 : ((lean.x > 0 ? innerWidth : 0) - px) / lean.x;
      const down = Math.abs(lean.y) < 0.01 ? 9999 : ((lean.y > 0 ? innerHeight : 0) - py) / lean.y;
      const most = Math.max(30, Math.min(240, (Math.min(across, down) - 26) / view.k - R - 22));
      const back = R + (sending || theirs?.stage === 'stroke' ? 4 : 22) + pull * most;
      // Its shadow falls the way the balls' do.
      for (const [dx, dy] of [view.turned ? [-10, 7] : [7, 11], [0, 0]] as const) {
        onTable(g);
        g.translate(from!.x + dx!, from!.y + dy!);
        g.rotate(way + Math.PI);
        g.translate(back, 0);
        drawCue(g, dx !== 0);
      }
    }
  }

  function aimLines(from: Point): void {
    const hit = meet(from);
    const good = hit.ball < 0 || state!.phase === 'break' || allowed(target(), hit.ball);
    const line = (a: Point, b: Point): void => {
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke();
    };
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    g.strokeStyle = good ? LOOK.guide : LOOK.bad;
    g.lineWidth = 5;
    g.globalAlpha = 0.85;
    line({ x: from.x + ux * R, y: from.y + uy * R }, { x: hit.at.x - ux * R, y: hit.at.y - uy * R });
    g.beginPath();
    g.arc(hit.at.x, hit.at.y, R - 2, 0, 7);
    g.stroke();
    if (hit.ball > 0 && good) {
      const [x, y] = [table[hit.ball]![0] / UNIT, table[hit.ball]![1] / UNIT];
      const nx = (x - hit.at.x) / (R * 2);
      const ny = (y - hit.at.y) / (R * 2);
      const full = nx * ux + ny * uy;
      g.lineWidth = 7;
      // Only as far as the next thing in its way.
      const reach = Math.min(guide, Math.max(0, meet({ x, y }, nx, ny, hit.ball).far));
      line({ x: x + nx * R, y: y + ny * R }, { x: x + nx * (R + reach), y: y + ny * (R + reach) });
      // Where the cue ball glances off to, shorter the fuller the hit.
      const gx = ux - nx * full;
      const gy = uy - ny * full;
      g.lineWidth = 4;
      g.globalAlpha = 0.6;
      const off = Math.hypot(gx, gy);
      const run = off > 0.01 ? Math.min(guide * 0.8 * off, Math.max(0, meet(hit.at, gx / off, gy / off, hit.ball).far)) : 0;
      line(hit.at, { x: hit.at.x + (gx / (off || 1)) * run, y: hit.at.y + (gy / (off || 1)) * run });
    }
    g.globalAlpha = 1;
  }

  // ---- the balls each still has to pot

  function trays(): void {
    if (!state) return;
    const px = Math.round(17 * Math.min(3, devicePixelRatio || 1));
    const boxes = root.querySelectorAll<HTMLElement>('.pool-tray');
    [seat, 1 - seat].forEach((who, n) => {
      const box = boxes[n]!;
      const group: Group | null = shownGroups[who] ?? null;
      const mine = group ? table.flatMap((b, i) => (b && groupOf(i) === group ? [i] : [])) : [];
      const need = !group ? [] : mine.length ? mine : [8];
      const key = `${group}|${need.join()}`;
      if (box.dataset.key === key) return;
      box.dataset.key = key;
      box.setAttribute('aria-label', `${who === seat ? 'You' : other}: ${!group ? 'no balls yet' : need[0] === 8 ? 'only the 8 left' : `${need.length} ${group} left`}`);
      box.replaceChildren(...(group ? need.map((i) => {
        const c = document.createElement('canvas');
        paintBall(c, px, i, tilt(i));
        return c;
      }) : [Object.assign(document.createElement('span'), { textContent: n ? '' : 'Open table: pot any ball but the 8' })]));
    });
  }
  let shownGroups: (Group | null)[] = [null, null];

  // ---- words

  let quiet: ReturnType<typeof setTimeout> | undefined;
  function tell(text: string, long = 3200): void {
    say.textContent = text;
    // At the end of the table the cue ball isn't, so it never covers the shot.
    const at = cueAt();
    say.classList.toggle('is-low', !!at && !view.turned && at.y < H / 2);
    say.hidden = false;
    clearTimeout(quiet);
    quiet = setTimeout(hush, long);
  }
  function hush(): void {
    clearTimeout(quiet);
    say.hidden = true;
  }
  function report(before: (Group | null)[]): void {
    const last = state?.last;
    if (!state) return;
    if (!last) return void (live() && tell('Your break. Pull the cue back and let go.', 5000));
    if (over) return;
    const mine = last.seat === seat;
    const why = { scratch: 'potted the cue ball', nothing: 'hit nothing', wrong: 'hit the wrong ball first', rail: 'didn’t reach a cushion' };
    if (last.foul) return tell(mine ? `Foul: you ${why[last.foul]}` : `${other} ${why[last.foul]}. Put the cue ball anywhere.`, 4500);
    if (!before[seat] && state.groups[seat]) return tell(`You’re on ${state.groups[seat]}`, 4000);
    if (live() && target() === 'eight') return tell('Now the 8. Tap a pocket to call it.', 4500);
    if (!mine && live()) return tell(last.visit ? `${other} potted ${last.visit}, then missed` : `${other} missed`);
  }

  // ---- the controls

  let sheet: HTMLElement | null = null;
  let barHeld = false;

  function setPower(p: number): void {
    power = Math.max(0, Math.min(1, p));
    slider.style.setProperty('--p', String(power));
    slider.setAttribute('aria-valuenow', String(Math.round(power * 100)));
    // Taken hold of and pushed back to nothing: letting go now doesn't shoot.
    slider.querySelector('b')!.textContent = power >= 0.03 ? `${Math.round(power * 100)}` : hold?.kind === 'pull' || barHeld ? 'Cancel' : '';
    ask();
  }
  function turnBy(by: number): void {
    angle += by;
    ask();
  }

  function refresh(): void {
    const mine = live();
    root.classList.toggle('is-live', mine);
    host.closest('.screen-match')?.classList.toggle('is-rolling', busy());
    spinButton.disabled = !mine;
    spinButton.style.setProperty('--sx', String(spin.side / 100));
    spinButton.style.setProperty('--sy', String(-spin.follow / 100));
    if (!mine) closeSpin();
    setPower(mine ? power : 0);
    trays();
    ask();
  }

  /** One finger at a time, wherever it started. */
  function drag(node: HTMLElement, down: (e: PointerEvent) => boolean, move: (e: PointerEvent) => void, up: (e: PointerEvent, kept: boolean) => void): void {
    let held: number | null = null;
    node.addEventListener('pointerdown', (e) => {
      sound.unlock();
      if (held !== null || !down(e)) return;
      held = e.pointerId;
      node.setPointerCapture(held);
      e.preventDefault();
    });
    node.addEventListener('pointermove', (e) => { if (e.pointerId === held) move(e); });
    const end = (kept: boolean) => (e: PointerEvent): void => {
      if (e.pointerId !== held) return;
      held = null;
      up(e, kept);
    };
    node.addEventListener('pointerup', end(true));
    node.addEventListener('pointercancel', end(false));
  }

  const place = (e: PointerEvent): Point => {
    const box = felt.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  /** Which way the cue lies on the screen, from the cue ball back. */
  function backward(): Point {
    const c = cueAt()!;
    const s = toScreen(c);
    const e = toScreen({ x: c.x - Math.cos(angle) * 100, y: c.y - Math.sin(angle) * 100 });
    const far = Math.hypot(e.x - s.x, e.y - s.y);
    return { x: (e.x - s.x) / far, y: (e.y - s.y) / far };
  }
  /** How far back along the cue a finger is from the cue ball, and how far off to its side, in pixels. */
  function alongCue(at: Point): { back: number; off: number } {
    const s = toScreen(cueAt()!);
    const u = backward();
    return { back: (at.x - s.x) * u.x + (at.y - s.y) * u.y, off: (at.x - s.x) * u.y - (at.y - s.y) * u.x };
  }
  /** The pull for full power: less where the screen ends sooner. */
  function roomFor(at: Point): number {
    const u = backward();
    for (let d = 36; d < 170; d += 4) {
      const x = corner.x + at.x + u.x * d;
      const y = corner.y + at.y + u.y * d;
      if (x < 8 || y < 8 || x > innerWidth - 8 || y > innerHeight - 8) return d;
    }
    return 170;
  }
  let pulled = { from: 0, room: 170 };
  /** `stick`: on the cue, and not yet clear whether it's being turned or pulled. */
  let hold: { kind: 'aim' | 'cue' | 'stick' | 'pull'; last: Point; time: number; speed: number; from: Point; moved: boolean; back: Point | null; off: Point } | null = null;
  // The whole board, so the cue can be held past the table's edge too.
  drag(root, (e) => {
    if (sheet || (e.target as Element).closest('.pool-side')) return false;
    if (now) {
      enough();
      return false;
    }
    if (!live()) return false;
    felt.focus({ preventScroll: true });
    hush();
    const at = place(e);
    const c = cueAt()!;
    const s = toScreen(c);
    const grab = inHand() && Math.hypot(at.x - s.x, at.y - s.y) < 26;
    const on = alongCue(at);
    const stick = !grab && on.back > -8 && on.back < 320 && Math.abs(on.off) < 32;
    hold = { kind: grab ? 'cue' : stick ? 'stick' : 'aim', last: at, time: e.timeStamp, speed: -1, from: at, moved: false, back: cue, off: { x: s.x - at.x, y: s.y - at.y } };
    return true;
  }, (e) => {
    if (!hold || !live()) return;
    const at = place(e);
    if (!hold.moved && Math.hypot(at.x - hold.from.x, at.y - hold.from.y) < 6) return;
    if (hold.kind === 'stick') {
      // Told apart by which way it first goes. After that it's one or the other until it's let go.
      const was = alongCue(hold.from);
      const is = alongCue(at);
      const back = is.back - was.back;
      const over = Math.abs(is.off - was.off);
      if (Math.hypot(back, over) < 10) return;
      if (back > over) {
        hold.kind = 'pull';
        pulled = { from: is.back, room: roomFor(at) };
        api.haptic('light');
      } else if (-back > over) hold.from = at;
      else hold.kind = 'aim';
    }
    hold.moved = true;
    if (hold.kind === 'pull') setPower((alongCue(at).back - pulled.from) / pulled.room);
    else if (hold.kind === 'cue') {
      const p = toTable(at.x + hold.off.x, at.y + hold.off.y);
      const top = state!.phase === 'break' ? HEAD : R;
      cue = { x: Math.max(R, Math.min(W - R, p.x)), y: Math.max(top, Math.min(H - R, p.y)) };
      cueOk = canPlace(table, spotOf(cue), state!.phase === 'break');
    } else {
      const s = toScreen(cueAt()!);
      const a = { x: hold.last.x - s.x, y: hold.last.y - s.y };
      const b = { x: at.x - s.x, y: at.y - s.y };
      // Too close to the cue ball to tell which way it's going.
      const speed = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1, e.timeStamp - hold.time);
      hold.speed = hold.speed < 0 ? speed : hold.speed * 0.6 + speed * 0.4;
      if (Math.hypot(b.x, b.y) > 22 && Math.hypot(a.x, a.y) > 22) turnBy(Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y) * follows(hold.speed));
    }
    hold.last = at;
    hold.time = e.timeStamp;
    ask();
  }, (e, kept) => {
    const h = hold;
    hold = null;
    if (!h || !live()) return;
    if (h.kind === 'pull') {
      // Pushed back to nothing, or taken by the phone: no shot.
      if (kept && power >= 0.03) void shoot();
      else setPower(0);
    } else if (h.kind === 'cue') {
      if (!cueOk || !kept) cue = h.back;
      cueOk = true;
    } else if (!h.moved && kept) {
      const at = place(e);
      if (at.x < 0 || at.y < 0 || at.x > felt.clientWidth || at.y > felt.clientHeight) return;
      if (target() === 'eight') {
        const near = HOLES.findIndex(([x, y]) => {
          const s = toScreen({ x, y });
          return Math.hypot(at.x - s.x, at.y - s.y) < 26;
        });
        if (near >= 0) {
          called = near;
          api.haptic('light');
          return ask();
        }
      }
      const p = toTable(at.x, at.y);
      const c = cueAt()!;
      if (Math.hypot(p.x - c.x, p.y - c.y) > R * 1.5) angle = Math.atan2(p.y - c.y, p.x - c.x);
    }
    ask();
  });

  let pull = 0;
  drag(slider, (e) => { pull = e.clientX; hush(); return barHeld = live(); }, (e) => {
    if (live()) setPower((e.clientX - pull) / Math.max(120, slider.clientWidth * 0.72));
  }, (_e, kept) => {
    barHeld = false;
    if (kept) void shoot();
    else setPower(0);
  });

  root.addEventListener('pointerdown', () => root.classList.remove('is-keys'), true);
  root.addEventListener('keydown', (e) => {
    root.classList.add('is-keys');
    if (!live() || !(e.target === felt || e.target === slider)) return;
    const fine = e.shiftKey ? 0.0008 : 0.008;
    if (e.key === 'ArrowLeft') turnBy(-fine);
    else if (e.key === 'ArrowRight') turnBy(fine);
    else if (e.key === 'ArrowUp') setPower(power + 0.05);
    else if (e.key === 'ArrowDown') setPower(power - 0.05);
    else if (e.key === 'Enter' || e.key === ' ') void shoot();
    else return;
    e.preventDefault();
  });

  // ---- spin

  function closeSpin(): void {
    sheet?.remove();
    sheet = null;
  }
  function openSpin(): void {
    if (sheet) return closeSpin();
    if (!live()) return;
    sheet = document.createElement('div');
    sheet.className = 'pool-sheet';
    sheet.innerHTML = '<div class="pool-spin-card"><p>Where the cue hits</p><div class="pool-big"><i></i></div><p class="pool-hint"></p><div class="pool-spin-buttons"></div></div>';
    const big = sheet.querySelector<HTMLElement>('.pool-big')!;
    const show = (): void => {
      big.style.setProperty('--sx', String(spin.side / 100));
      big.style.setProperty('--sy', String(-spin.follow / 100));
      const up = spin.follow > 25 ? 'The cue ball runs on' : spin.follow < -25 ? 'The cue ball comes back' : '';
      const across = Math.abs(spin.side) > 25 ? `turns ${spin.side > 0 ? 'right' : 'left'} off a cushion` : '';
      sheet!.querySelector('.pool-hint')!.textContent = up && across ? `${up} and ${across}` : up || (across ? `The cue ball ${across}` : 'Straight, with no spin');
      refresh();
    };
    const set = (e: PointerEvent): void => {
      const box = big.getBoundingClientRect();
      let x = (e.clientX - box.left - box.width / 2) / (box.width * 0.36);
      let y = (e.clientY - box.top - box.height / 2) / (box.width * 0.36);
      const far = Math.hypot(x, y);
      if (far > 1) {
        x /= far;
        y /= far;
      }
      spin = { side: Math.trunc(x * 100), follow: Math.trunc(-y * 100) };
      show();
    };
    drag(big, (e) => { set(e); return true; }, set, () => undefined);
    sheet.querySelector('.pool-spin-buttons')!.append(
      button('subtle', 'Center', () => { spin = { side: 0, follow: 0 }; show(); }),
      button('primary', 'Done', closeSpin),
    );
    sheet.addEventListener('pointerdown', (e) => { if (e.target === sheet) closeSpin(); });
    felt.appendChild(sheet);
    show();
  }

  // ---- views in

  function shotsSince(next: State, fresh: number, first: boolean): Item[] {
    const visit = next.replay;
    if (!visit || (first && (over || visit.seat === seat))) return [];
    const skip = first ? 0 : Math.max(0, visit.shots.length - fresh);
    const items: Item[] = [];
    let from = visit.balls;
    visit.shots.forEach((move, i) => {
      let after = settle(from, move, visit.breaking && i === 0);
      if (i === visit.shots.length - 1) {
        // The server's table, whatever we make of the shot. The two should never differ.
        if (JSON.stringify(after) !== JSON.stringify(next.balls)) {
          console.warn('[pool] The server played this shot differently', { match, server: next.physics, here: PHYSICS, from, move, theirs: next.balls, ours: after });
        }
        after = next.balls;
      }
      if (i >= skip) items.push({ from, move, after, mine: visit.seat === seat, quick: first && visit.shots.length > 1 });
      from = after;
    });
    return items;
  }

  return {
    show(m: MatchView, { live: canMove }) {
      const next = m.view as unknown as State;
      if (!next.balls) return;
      const first = m.matchUuid !== match;
      if (first) {
        match = m.matchUuid;
        queue.length = 0;
        drops.length = 0;
        now = null;
        sending = null;
        afterwards = null;
        ply = -1;
        state = null;
        hush();
        closeSpin();
      }
      seat = m.mySeat;
      over = m.status === 'finished';
      const them = m.players.find((p) => !p.isSelf);
      other = them ? (them.uuid === 'computer' ? them.username : `@${them.username}`) : other;
      guide = (them?.uuid === 'computer' && HELP[them.username.split(' ')[0]!]) || GUIDE;
      // Resigning and claims are moves too, but nothing rolls.
      const at = m.lastMove?.ply ?? -1;
      const shots = at !== ply && m.lastMove?.move.type === 'shot' ? shotsSince(next, at - ply, first) : [];
      const newTurn = first || at !== ply;
      ply = at;
      open = canMove;
      if (newTurn) {
        const before = first ? next.groups : shownGroups;
        const came = performance.now();
        const wrap = host.closest<HTMLElement>('.board-wrap');
        sending = null;
        queue.push(...shots);
        state = next;
        afterwards = () => {
          // The server's table, whatever was shown.
          table = next.balls;
          shownGroups = next.groups;
          address();
          refresh();
          report(before);
          // Skipped or not, the result follows the last ball.
          if (over && shots.length) wrap?.style.setProperty('--over-wait', `${Math.round(performance.now() - came + 500)}ms`);
        };
        if (first) {
          table = shots.length ? shots[0]!.from : next.balls;
          shownGroups = next.groups;
        }
        if (over && shots.length) {
          // The result waits for the balls to stop, however many shots are still to show: `afterwards` says when.
          wrap?.style.setProperty('--over-wait', '600s');
        } else wrap?.style.removeProperty('--over-wait');
        resize();
        if (!now) start();
      } else if (!busy()) {
        if (canMove && !cue && state?.ballInHand) address();
        state = next;
      }
      refresh();
    },
    resize,
  };
}
