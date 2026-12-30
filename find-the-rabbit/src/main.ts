// The game: today's five crowds, against a clock that runs on real time
// (daily.ts), and the home screen the day starts and ends on.

import { COATS, PAPER, PEN, animal, stamp, uri } from './art';
import { PHOTO_MS, RUN_OFF_MS, RUN_ON_MS, SIZE, WORLD, WRONG_SECONDS, clueFor, keyOf, whyNot, type Looks, type Round, type Someone } from './rules';
import { CROWDS, begin as beginDay, dateOf, dayAt, dealDay, foundOne, formatTime, isDone, nearMe, nextDayAt, numberOf, scoreFor, settled, shareText, streakOf, timeOf, timeSoFar, type Row, type Search } from './daily';
import { hit, hop, luck, poseOf, running, smooth, type Pose } from './motion';
import * as platform from './scores';
import { sound } from './sound';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('crowd');
const g = canvas.getContext('2d')!;
const card = $('card');
const overlay = $('overlay');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

type Phase = 'menu' | 'dealing' | 'search' | 'found' | 'paused' | 'over';
let phase: Phase = 'menu';
let saved: platform.Saved = { search: null, days: [] };
/** The day on the screen, and its crowds once they're needed. */
let day = dayAt(Date.now());
let dayRounds: Round[] = [];
/** Today's search, begun or finished. */
const today = (): Search | null => (saved.search?.day === day ? saved.search : null);
let round: Round;
let next: Promise<Round> | null = null;
/** Goes up whenever the screen moves on, so work left over from before is dropped. */
let run = 0;
/** Seconds into the round. Below 0 while the crowd is still running on. */
let t = 0;
/** When the current phase began, and when the crowd came in. */
let since = 0;
let coat = COATS[0]!;
let oops: { who: Someone; words: string; at: number } | null = null;

// ---------------------------------------------------------------- the drawings

const pens = new Map<string, HTMLCanvasElement>();
const colors = new Map<string, HTMLCanvasElement>();
let view = { scale: 1, x: 0, y: 0, dpr: 1 };

/** Everyone in a round, in pen and in color, ready to stamp. */
async function prepare(r: Round): Promise<Round> {
  const width = SIZE.w * view.scale * view.dpr;
  const wanted = new Map(r.crowd.map((c) => [keyOf(c.looks), c.looks]));
  await Promise.all([...wanted].flatMap(([key, looks]) => [
    pens.has(key) ? null : stamp(animal(looks), width).then((s) => pens.set(key, s)),
    colors.has(key) ? null : stamp(animal(looks, true), width).then((s) => colors.set(key, s)),
  ]));
  return r;
}

function resize(): void {
  const box = canvas.getBoundingClientRect();
  const dpr = Math.min(3, devicePixelRatio || 1);
  if (!box.width || !box.height) return;
  const scale = Math.min(box.width / WORLD.w, box.height / WORLD.h);
  const grown = scale * dpr !== view.scale * view.dpr;
  view = { scale, dpr, x: (box.width - WORLD.w * scale) / 2, y: (box.height - WORLD.h * scale) / 2 };
  canvas.width = Math.round(box.width * dpr);
  canvas.height = Math.round(box.height * dpr);
  if (grown) {
    pens.clear();
    colors.clear();
    // `round` isn't there until the first deal.
    if (round) void prepare(round);
    if (next) void next.then(prepare);
  }
}

function paper(): void {
  g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  g.fillStyle = PAPER;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.strokeStyle = PEN;
  g.lineWidth = 1.4;
  g.lineCap = 'round';
  // The same tufts of grass each time.
  let n = 4;
  const random = (): number => ((n = (n * 1103515245 + 12345) % 2147483648) / 2147483648);
  g.beginPath();
  for (let i = 0; i < 60; i++) {
    const x = random() * (canvas.width / view.dpr);
    const y = random() * (canvas.height / view.dpr);
    for (const [dx, tx, ty] of [[0, -3, -8], [3, 4, -10], [6, 10, -7]] as const) {
      g.moveTo(x + dx, y);
      g.lineTo(x + tx, y + ty);
    }
  }
  g.stroke();
}

function world(): void {
  const k = view.scale * view.dpr;
  g.setTransform(k, 0, 0, k, view.x * view.dpr, view.y * view.dpr);
}

function person(image: HTMLCanvasElement | undefined, p: Pose, alpha = 1): void {
  if (!image || alpha <= 0) return;
  g.save();
  g.globalAlpha *= alpha;
  g.translate(p.x, p.y);
  g.rotate(p.lean);
  g.scale(p.flip ? -p.sx : p.sx, p.sy);
  g.drawImage(image, -SIZE.w / 2, -SIZE.h, SIZE.w, SIZE.h);
  g.restore();
}

/** Someone as they are now: at rest for players who've asked for less motion. */
function posed(c: Someone, now: number): Pose {
  const p = poseOf(round, c, Math.max(0, t), calm.matches);
  if (oops?.who === c && !calm.matches) {
    const a = Math.max(0, now - oops.at) / 400;
    if (a < 1) p.x += Math.sin(a * 24) * 5 * (1 - a);
  }
  return p;
}

function draw(now: number): void {
  paper();
  if (!round || (phase !== 'search' && phase !== 'found')) return;
  world();
  // A tap's clock can be a little ahead of the frame's.
  const age = Math.max(0, now - since);
  // How far the screen goes past the crowd's own space, for running off it.
  const out = view.x / view.scale;
  const people = round.crowd.map((c) => [c, posed(c, now)] as const);
  const [hx, hy] = [round.target.x, round.target.y];

  if (phase === 'search') {
    const coming = Math.min(1, (-t * 1000) / RUN_ON_MS);
    g.globalAlpha = calm.matches && coming > 0 ? 1 - coming : 1;
    if (!calm.matches) for (const [c, p] of people) running(p, c, coming, out, false);
    for (const [c, p] of people.sort((a, b) => a[1].depth - b[1].depth)) person(pens.get(keyOf(c.looks)), p);
    g.globalAlpha = 1;
    if (oops && now - oops.at < 1100) {
      const a = Math.max(0, now - oops.at) / 1100;
      const p = poseOf(round, oops.who, Math.max(0, t), calm.matches);
      label(`${oops.words}  +${WRONG_SECONDS}s`, p.x, p.y - SIZE.h - 6 - a * 10, 1 - Math.max(0, a - 0.6) / 0.4);
    }
    return;
  }

  // Found. Color spreads out from the rabbit with a small hop, then everyone runs off in it.
  const gone = (age - PHOTO_MS) / RUN_OFF_MS;
  const green = smooth((age - 450) / 600);
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = green * (1 - smooth((gone - 0.55) / 0.45));
  g.fillStyle = '#c8e2ac';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.restore();
  for (const [c, p] of people) {
    if (calm.matches) continue;
    hop(p, (age - 450 - Math.hypot(c.x - hx, c.y - hy) * 0.9 - luck(c.id, 3) * 60) / 520, 13);
    running(p, c, gone, out, true);
  }
  if (calm.matches) g.globalAlpha = 1 - smooth(gone);
  for (const [c, p] of people.sort((a, b) => a[1].depth - b[1].depth)) {
    const key = keyOf(c.looks);
    const dyed = c === round.target ? 1 : smooth((age - 480 - Math.hypot(c.x - hx, c.y - hy) * 0.9) / 220);
    if (dyed < 1) person(pens.get(key), p);
    person(c === round.target ? found ?? pens.get(key) : colors.get(key), p, dyed);
  }
  g.globalAlpha = 1;
  // The flash.
  const flash = calm.matches ? 0 : age < 50 ? age / 50 : 1 - (age - 50) / 280;
  if (flash > 0) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = `rgb(255 255 255 / ${flash * 0.85})`;
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
}

/** The photo: taken where the rabbit stands, developed into color, then flown up into its frame. */
let landed = true;
function photograph(seconds: number): void {
  const mine = run;
  const at = canvas.getBoundingClientRect();
  const p = poseOf(round, round.target, Math.max(0, t), calm.matches);
  const print = document.createElement('div');
  print.className = 'print';
  print.setAttribute('aria-hidden', 'true');
  print.innerHTML = `<div>${picture(round.target.looks)}${picture(round.target.looks, coat)}</div><b>${formatTime(seconds)}</b>`;
  document.body.append(print);
  const w = print.offsetWidth;
  const h = print.offsetHeight;
  // Beside nothing and over the rabbit, but never off the screen.
  const x = Math.max(w * 0.6, Math.min(innerWidth - w * 0.6, at.left + view.x + p.x * view.scale));
  const y = Math.max(at.top + h * 0.6, Math.min(innerHeight - h * 0.6, at.top + view.y + (p.y - SIZE.h * 0.5) * view.scale));
  const place = (cx: number, cy: number, k: number, turn: number): string => `translate(${cx - w / 2}px, ${cy - h / 2}px) scale(${k}) rotate(${turn}deg)`;
  const slot = $('steps').children[today()!.times.length - 1]?.getBoundingClientRect();
  const k = slot ? slot.height / h : 0.2;
  const [sx, sy] = slot ? [slot.left + slot.width / 2, slot.top + slot.height / 2] : [x, at.top];
  landed = false;
  const flight = print.animate(calm.matches ? [{ transform: place(x, y, 1, -4), opacity: 0 }, { transform: place(x, y, 1, -4), opacity: 1, offset: 0.2 }, { transform: place(x, y, 1, -4), opacity: 1, offset: 0.8 }, { transform: place(x, y, 1, -4), opacity: 0 }] : [
    { transform: place(x, y, 0.45, 2), easing: 'cubic-bezier(.2,.9,.4,1.3)' },
    { transform: place(x, y, 1, -5), offset: 0.2 },
    { transform: place(x, y, 1.04, -4), offset: 0.64, easing: 'cubic-bezier(.5,0,.3,1)' },
    { transform: place(x + (sx - x) * 0.45, y + (sy - y) * 0.62 - 12, 0.62, 3), offset: 0.84, easing: 'cubic-bezier(.3,0,.6,1)' },
    { transform: place(sx, sy, k, 0) },
  ], { duration: PHOTO_MS, fill: 'both' });
  const settle = (): void => {
    print.remove();
    if (mine !== run) return;
    landed = true;
    hud();
    $('steps').children[(today()?.times.length ?? 1) - 1]?.classList.add('is-new');
  };
  flight.finished.then(settle, settle);
}

/** Words on a pill, kept on the screen. */
function label(text: string, x: number, y: number, alpha: number): void {
  g.font = '700 15px system-ui, -apple-system, "Segoe UI", sans-serif';
  const w = g.measureText(text).width + 22;
  const left = Math.max(6, Math.min(WORLD.w - w - 6, x - w / 2));
  const top = Math.max(4, y - 26);
  g.globalAlpha = Math.max(0, alpha);
  g.fillStyle = '#a3281a';
  g.beginPath();
  g.roundRect(left, top, w, 28, 14);
  g.fill();
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  g.fillText(text, left + 11, top + 15);
  g.globalAlpha = 1;
}

// ---------------------------------------------------------------- playing

let found: HTMLCanvasElement | null = null;

/** Puts a round on the screen. */
function present(r: Round): void {
  const mine = run;
  round = r;
  oops = null;
  // The coat they'll have in their frame on the home screen.
  coat = COATS[(day + (today()?.times.length ?? 0)) % COATS.length]!;
  found = null;
  void stamp(animal(r.target.looks, coat), SIZE.w * view.scale * view.dpr).then((drawn) => { if (mine === run) found = drawn; });
  $<HTMLImageElement>('portrait').src = uri(animal(r.target.looks));
  $('name').textContent = `Find ${r.name}`;
  $('clue').textContent = clueFor(r.target.looks);
  phase = 'search';
  since = performance.now();
  hud();
}
/** Drops colors nobody is wearing any more. */
function tidy(): void {
  if (colors.size <= 160) return;
  colors.clear();
  void prepare(round);
  if (next) void next.then(prepare);
}

let starting = false;
/** The start goes to the server before the crowd shows: that's when its clock starts too. */
async function startDay(): Promise<void> {
  if (starting) return;
  starting = true;
  sound.unlock();
  newDay();
  const n = day;
  overlay.hidden = true;
  $('home-go').textContent = 'Starting…';
  try {
    dayRounds = dealDay(n);
    // Drawn first, so the clock doesn't run while the crowd is being drawn.
    await prepare(dayRounds[0]!);
    let search = beginDay(n, Date.now());
    if (platform.canRank()) {
      const place = await platform.placeOn(n);
      if (place && place.score > 0) return elsewhere(place.score);
      await platform.sendStart(n);
      // Already begun on another device: that clock is the one that counts.
      search = beginDay(n, place && Number.isFinite(place.startedAt) ? Math.min(Date.now(), place.startedAt) : Date.now());
    }
    keep(search);
    searchDay();
  } catch (error) {
    console.warn('find-the-rabbit: could not start the day', error);
    home();
    show('Couldn’t start', '<p>Today’s search needs a connection to start, so everyone is timed the same way. Check yours and try again.</p>', [['Try again', 'primary', () => void startDay()], ['Close', '', closeCard]]);
  } finally {
    starting = false;
  }
}
/** The day was finished on another device. */
function elsewhere(points: number): void {
  keep({ day, crowdAt: 0, times: [], wrong: 0, seconds: timeOf(points), sent: true });
  countDay();
  home();
}
function keep(search: Search): void {
  saved.search = search;
  platform.save('search', search);
}
function countDay(): void {
  if (saved.days.includes(day)) return;
  saved.days = [...saved.days, day];
  platform.save('days', saved.days);
}

/** Shows the crowd the day has got to. */
function searchDay(): void {
  sound.unlock();
  run++;
  document.body.classList.remove('is-paused');
  overlay.hidden = true;
  atHome(false);
  void dayRound();
}
async function dayRound(): Promise<void> {
  const mine = run;
  const s = today()!;
  phase = 'dealing';
  if (!dayRounds.length) dayRounds = dealDay(day);
  const n = s.times.length;
  await prepare(dayRounds[n]!);
  if (mine !== run) return;
  present(dayRounds[n]!);
  next = dayRounds[n + 1] ? prepare(dayRounds[n + 1]!) : null;
  tidy();
}

let sending = false;
/** Gets a finished day to the server: now, a few times over the next seconds, and whenever the game is opened again. */
async function sendDay(): Promise<void> {
  const s = saved.search;
  if (sending || !s || !isDone(s) || s.sent || s.refused || !platform.canRank()) return;
  sending = true;
  const answer = await platform.deliver(s);
  sending = false;
  // A new day may have begun meanwhile, and its search is the one to keep.
  const next = answer && settled(saved.search, s.day, answer);
  if (next) keep(next);
  // The frames may still be filling: only the words and the board change.
  const shown = today();
  if (phase === 'over' && shown) outcome(shown);
  // Finished while this one was on its way.
  if (saved.search?.day !== s.day) void sendDay();
}

// ---- a tap

function tap(clientX: number, clientY: number): void {
  if (phase !== 'search' || t < 0) return;
  const now = performance.now();
  const box = canvas.getBoundingClientRect();
  const who = hit(round, t, (clientX - box.left - view.x) / view.scale, (clientY - box.top - view.y) / view.scale, calm.matches);
  if (!who) return;
  if (who === round.target) {
    phase = 'found';
    since = now;
    sound.found();
    platform.haptic('success');
    const s = foundOne(today()!, Date.now());
    keep(s);
    $('announce').textContent = `Found ${round.name} in ${formatTime(s.times.at(-1)!)}.`;
    photograph(s.times.at(-1)!);
    if (isDone(s)) {
      countDay();
      void sendDay();
    }
    hud();
    return;
  }
  // One wrong tap at a time: a double tap isn't two mistakes.
  if (oops && now - oops.at < 450) return;
  oops = { who, words: whyNot(who.looks, round.target.looks), at: now };
  sound.wrong();
  platform.haptic('error');
  const s = today()!;
  keep({ ...s, wrong: s.wrong + 1 });
  $('announce').textContent = `${oops.words}. ${WRONG_SECONDS} seconds added.`;
  hud();
}

function frame(now: number): void {
  // First, so nothing that goes wrong in one frame can stop the game.
  requestAnimationFrame(frame);
  if (phase === 'search') {
    // Off the real clock, so it's the same time after a trip to another app.
    t = (Date.now() - today()!.crowdAt) / 1000;
    clock();
  } else if (phase === 'found' && now - since > PHOTO_MS + RUN_OFF_MS) {
    if (isDone(today()!)) home(true);
    else void dayRound();
  }
  draw(now);
}

// ---------------------------------------------------------------- around the crowd

function clock(): void {
  const s = today();
  const seconds = s ? timeSoFar(s, Date.now()) : 0;
  const text = s && isDone(s) ? formatTime(seconds) : `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  if ($('time').textContent !== text) $('time').textContent = text;
}
function hud(): void {
  $('number').textContent = `#${numberOf(day)}`;
  $('streak').textContent = String(streakOf(saved.days, day));
  const s = today();
  const n = s && isDone(s) ? CROWDS.length : s?.times.length ?? 0;
  // A frame each, filled once its photo has landed.
  const filled = landed ? n : n - 1;
  $('steps').setAttribute('aria-label', `${n} of ${CROWDS.length} found`);
  $('steps').innerHTML = CROWDS.map((_, i) => (i < filled && dayRounds[i]
    ? `<i class="is-done">${picture(dayRounds[i]!.target.looks, COATS[(day + i) % COATS.length])}</i>` : `<i${i === n ? ' class="is-now"' : ''}>?</i>`)).join('');
  clock();
}
let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(text: string, extra = ''): void {
  const node = $('toast');
  node.replaceChildren(text);
  if (extra) {
    const b = document.createElement('b');
    b.textContent = extra;
    node.append(b);
  }
  node.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('show'), 2000);
}

type Button = [label: string, className: string, run: () => void];
/** Fills the card. `body` is our own markup, never a player's text. */
function show(title: string, body: string, buttons: Button[]): void {
  card.innerHTML = `<h1 id="card-title"></h1><div class="card-body">${body}</div><div class="card-buttons"></div>`;
  card.querySelector('h1')!.textContent = title;
  const list = card.querySelector('.card-buttons')!;
  for (const [text, className, act] of buttons) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn ${className}`;
    b.textContent = text;
    b.addEventListener('click', act);
    list.append(b);
  }
  overlay.hidden = false;
  // The card, not a button: a stray key shouldn't start or end a game.
  card.focus({ preventScroll: true });
}
const closeCard = (): void => { overlay.hidden = true; };
const picture = (looks: Looks, color?: string): string => `<img src="${uri(animal(looks, color))}" alt="" width="50" height="62">`;

/** What to look at, in pictures: there's no practice to learn it from. */
function rules(buttons: Button[]): void {
  const plain = { kind: 'rabbit', ears: 'up', wear: null, pattern: 'plain' } as const;
  const kinds = (title: string, list: [Looks, string][]): string =>
    `<div class="trait"><b>${title}</b><div>${list.map(([l, words]) => `<span>${picture(l)}${words}</span>`).join('')}</div></div>`;
  show('How to play', `<p>The card at the top shows one rabbit. Find them in the crowd. Three things have to match:</p>${
    kinds('Ears', [[plain, 'Up'], [{ ...plain, ears: 'one' }, 'One down'], [{ ...plain, ears: 'both' }, 'Both down']])}${
    kinds('Wearing', [[{ ...plain, wear: 'scarf', pattern: 'black' }, 'Scarf'], [{ ...plain, wear: 'bow', pattern: 'black' }, 'Bow'], [{ ...plain, wear: 'hat', pattern: 'black' }, 'Hat']])}${
    kinds('Pattern', [[{ ...plain, wear: 'scarf', pattern: 'black' }, 'Black'], [{ ...plain, wear: 'scarf' }, 'Plain'], [{ ...plain, wear: 'scarf', pattern: 'striped' }, 'Striped'], [{ ...plain, wear: 'scarf', pattern: 'spotted' }, 'Spotted']])}`
    + `<p>Five crowds, the same for everyone. The fastest wins. A wrong tap adds ${WRONG_SECONDS} seconds.</p><p><b>You get one go a day, and the clock doesn’t stop.</b></p>`, buttons);
}

/** On to a new day, if one has begun and nothing is being searched. */
function newDay(): void {
  const n = dayAt(Date.now());
  if (n === day) return;
  day = n;
  dayRounds = [];
}

/** Shows or puts away the home screen. */
function atHome(there: boolean): void {
  $('home').hidden = !there;
  // Nothing behind it can be reached.
  $('app').inert = there;
}

/**
 * The home screen: five frames, empty until their rabbits are found. The same
 * page before the day's search, part way through and after it. `fresh`: all
 * five have just been found, so the frames fill one by one, and the day stays
 * the one they were found on even if the next has begun.
 */
function home(fresh = false): void {
  run++;
  document.body.classList.remove('is-paused');
  if (!fresh) newDay();
  const s = today();
  const done = !!s && isDone(s);
  phase = done ? 'over' : 'menu';
  hud();
  overlay.hidden = true;
  atHome(true);
  landed = true;
  $('home').classList.toggle('is-fresh', fresh);
  $('home-date').textContent = `#${numberOf(day)} · ${dateOf(day)}`;
  $('home-boards').hidden = !platform.boardsReady();
  if (s && !dayRounds.length) dayRounds = dealDay(day);
  $('wall').innerHTML = CROWDS.map((_, i) => {
    const has = !!s && (done || i < s.times.length);
    const words = s?.times[i] !== undefined ? formatTime(s.times[i]!) : String(i + 1);
    return `<li class="frame${has ? ' is-full' : ''}" style="--i:${i}"><div>${has ? picture(dayRounds[i]!.target.looks, COATS[(day + i) % COATS.length]) : '<i aria-hidden="true">?</i>'}</div><b>${words}</b></li>`;
  }).join('');

  const middle = $('home-middle');
  const go = $<HTMLButtonElement>('home-go');
  const foot = $('home-foot');
  foot.textContent = '';
  clearInterval(countdown);
  $('mini').hidden = true;
  $('home').classList.toggle('is-done', done);
  if (!s) {
    middle.innerHTML = '<p class="say">Five crowds, one rabbit hiding in each.<br>Find all five. Fastest wins.</p>';
    go.textContent = 'Start searching';
    // The rules come first the first time, before the clock does.
    go.onclick = () => (saved.days.length || known() ? void startDay() : rules([['Start the clock', 'primary', () => { learned(); void startDay(); }], ['Not yet', '', closeCard]]));
    if (platform.canSignIn()) {
      const link = document.createElement('button');
      link.type = 'button';
      link.className = 'link';
      link.textContent = 'Sign in to get on the leaderboard';
      link.addEventListener('click', platform.signIn);
      foot.append(link);
    } else {
      const mine = run;
      void platform.othersToday(day).then((words) => { if (mine === run) foot.textContent = words; });
    }
    return;
  }
  if (!done) {
    middle.innerHTML = '<p class="say">Your clock is still running!</p>';
    go.textContent = 'Keep searching';
    go.onclick = searchDay;
    return;
  }
  outcome(s!);
  go.textContent = 'Share';
  // As it stands then: the server may have put the time right.
  go.onclick = () => share(today() ?? s);
  const tick = (): void => {
    const left = Math.max(0, Math.ceil((nextDayAt(day) - Date.now()) / 1000));
    if (!left) {
      // Offered, not opened: they may have only just finished.
      clearInterval(countdown);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      b.textContent = 'Go to the next search';
      b.addEventListener('click', () => home());
      foot.replaceChildren(b);
      return;
    }
    foot.textContent = `Next search in ${[Math.floor(left / 3600), Math.floor(left / 60) % 60, left % 60].map((n) => String(n).padStart(2, '0')).join(':')}`;
  };
  countdown = setInterval(tick, 1000);
  tick();
}
let countdown: ReturnType<typeof setInterval> | undefined;

/** The time, where it came, and the board: everything on the finish screen that waits for the server. */
function outcome(s: Search): void {
  const streak = streakOf(saved.days, day);
  const days = streak > 1 ? `${streak} days in a row` : '';
  const note = s.refused ? 'This time couldn’t be counted on the leaderboard' : !platform.canRank() ? 'Not on the leaderboard: you weren’t signed in'
    // The server's clock runs until the finish reaches it, so a late one is a slower time.
    : s.sent ? '' : sending ? 'Sending your time…' : 'Your time hasn’t been sent, and the leaderboard’s clock is still running. Check your connection.';
  $('home-middle').innerHTML = `<p class="final" id="final">${formatTime(s.seconds!)}</p><p class="place"><span id="place">${note}</span>${days && note ? '<br>' : ''}<span id="days">${days}</span></p>`
    + (s.wrong ? `<p class="note">${s.wrong} wrong tap${s.wrong === 1 ? '' : 's'}, +${s.wrong * WRONG_SECONDS}s included</p>` : '');
  if (s.sent) void showPlace(s);
  if (platform.boardsReady() && (s.sent || !platform.canRank())) void showBoard(s);
}

let circle: 'everyone' | 'friends' = 'everyone';
async function showBoard(s: Search): Promise<void> {
  const mine = run;
  const mini = $('mini');
  mini.hidden = false;
  // The room it will take, so nothing jumps when it arrives.
  if (!mini.childElementCount) mini.innerHTML = `<ol>${'<li class="is-coming"></li>'.repeat(5)}</ol>`;
  let rows: Awaited<ReturnType<typeof platform.rowsToday>>;
  try {
    rows = await platform.rowsToday(s.day, scoreFor(s.seconds!));
  } catch {
    if (mine === run) mini.hidden = true;
    return;
  }
  if (mine !== run) return;
  if (!platform.canRank() && !s.refused) {
    const ahead = rows.everyone.filter((r) => r.score > scoreFor(s.seconds!)).length;
    $('place').textContent = `Signed in, you’d be #${ahead + 1} today`;
  }
  if (!rows.friends.length) circle = 'everyone';
  const paint = (): void => {
    const head = document.createElement('div');
    head.className = 'mini-head';
    const tab = (name: typeof circle, words: string): void => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = words;
      b.setAttribute('aria-pressed', String(circle === name));
      b.addEventListener('click', () => { circle = name; paint(); });
      head.append(b);
    };
    if (rows.friends.length) {
      tab('everyone', 'Everyone');
      tab('friends', 'Friends');
    } else head.append(Object.assign(document.createElement('b'), { textContent: 'Today' }));
    const all = document.createElement('button');
    all.type = 'button';
    all.className = 'mini-all';
    all.textContent = 'See all';
    all.addEventListener('click', () => platform.openBoards(day));
    head.append(all);
    const list = document.createElement('ol');
    list.append(...nearMe(rows[circle]).map(boardRow));
    mini.replaceChildren(head, list);
  };
  if (rows.everyone.length) paint();
  else mini.hidden = true;
}
/** One line of the board. Names are other players' own words: text only. */
function boardRow(r: Row | null): HTMLLIElement {
  const li = document.createElement('li');
  if (!r) {
    li.className = 'is-gap';
    li.textContent = '···';
    li.setAttribute('aria-hidden', 'true');
    return li;
  }
  if (r.me) li.className = 'is-me';
  const cell = (tag: string, words: string, className: string): HTMLElement => Object.assign(document.createElement(tag), { textContent: words, className });
  const face = cell('span', r.name.charAt(0).toUpperCase(), 'face');
  let hue = 0;
  for (const c of r.name) hue = (hue * 31 + c.charCodeAt(0)) % 360;
  face.style.background = `hsl(${hue} 48% 42%)`;
  if (r.avatar && /^https:/.test(r.avatar)) {
    const image = new Image(28, 28);
    image.alt = '';
    image.src = r.avatar;
    image.addEventListener('error', () => image.remove());
    face.append(image);
  }
  li.append(cell('span', ['🥇', '🥈', '🥉'][r.place - 1] ?? String(r.place), 'at'), face, cell('span', r.me ? 'You' : `@${r.name}`, 'name'), cell('b', formatTime(timeOf(r.score)), ''));
  return li;
}

const KNOWN = 'find-the-rabbit:rules';
/** Whether this player has been shown the rules. */
function known(): boolean {
  try {
    return localStorage.getItem(KNOWN) === '1';
  } catch {
    return false;
  }
}
function learned(): void {
  try {
    localStorage.setItem(KNOWN, '1');
  } catch {
    // Shown again next time.
  }
}

async function showPlace(s: Search): Promise<void> {
  const mine = run;
  const place = await platform.placeOn(s.day);
  if (mine !== run || !place || place.score <= 0) return;
  $('place').textContent = (place.total > 1 ? `#${place.rank} of ${place.total} today` : 'First on today’s board!') + ($('days').textContent ? ' · ' : '');
  // The server times it too. When it doesn't agree, its time is the one on the board.
  if (Math.abs(place.score - scoreFor(s.seconds!)) > 1) {
    keep({ ...s, seconds: timeOf(place.score) });
    $('final').textContent = formatTime(timeOf(place.score));
  }
}

function pause(): void {
  if (phase !== 'search') return;
  phase = 'paused';
  // The crowd is put away either way, or this would be the way to search.
  document.body.classList.add('is-paused');
  const soundButton: Button = [sound.muted ? 'Sound: off' : 'Sound: on', '', () => { sound.setMuted(!sound.muted); phase = 'search'; pause(); }];
  show('The clock is still running', '<p>Today’s search can’t be paused. The crowd is hidden until you go back.</p>', [['Keep searching', 'primary', resume], soundButton]);
}
function resume(): void {
  if (phase !== 'paused') return;
  phase = 'search';
  overlay.hidden = true;
  document.body.classList.remove('is-paused');
}

function share(s: Search): void {
  const title = `Find the Rabbit #${numberOf(s.day)}: ${formatTime(s.seconds!)}`;
  const text = `${shareText(s, streakOf(saved.days, day))}\n\nPlay at ${platform.LANDING_URL}`;
  const back = document.createElement('div');
  back.className = 'overlay share';
  back.setAttribute('role', 'dialog');
  back.setAttribute('aria-modal', 'true');
  back.setAttribute('aria-labelledby', 'share-title');
  back.innerHTML = '<div class="card"><h1 id="share-title">Share your result</h1><div class="preview"></div><div class="card-buttons"></div><p class="share-label">Share to social</p><div class="social"></div><div class="card-buttons end"></div></div>';
  back.querySelector('.preview')!.textContent = text;
  const close = (): void => { back.remove(); document.removeEventListener('keydown', key); };
  const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  const add = (into: Element, name: string, className: string, act: () => void): void => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn ${className}`;
    b.textContent = name;
    b.addEventListener('click', act);
    into.append(b);
  };
  const [top, end] = [...back.querySelectorAll('.card-buttons')] as [Element, Element];
  add(top, 'Copy result', 'primary', () => {
    (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => toast('Copied'), () => toast('Couldn’t copy'));
  });
  if (platform.canShareNatively()) add(top, 'Share via apps…', '', () => void platform.shareNatively(text).catch(() => toast('Couldn’t share')));
  const enc = encodeURIComponent;
  const url = enc(platform.LANDING_URL);
  for (const [name, link] of [
    ['X', `https://x.com/intent/post?text=${enc(text)}`], ['Threads', `https://www.threads.net/intent/post?text=${enc(text)}`],
    ['Bluesky', `https://bsky.app/intent/compose?text=${enc(text)}`], ['Reddit', `https://www.reddit.com/submit?url=${url}&title=${enc(title)}`],
    ['WhatsApp', `https://wa.me/?text=${enc(text)}`], ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${url}`],
  ] as const) add(back.querySelector('.social')!, name, 'small', () => window.open(link, '_blank', 'noopener,noreferrer'));
  add(end, 'Close', '', close);
  document.body.append(back);
  back.querySelector('button')!.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- start

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  tap(e.clientX, e.clientY);
});
$('pause').addEventListener('click', pause);
$('boards').addEventListener('click', () => { pause(); platform.openBoards(day); });
$('home-boards').addEventListener('click', () => platform.openBoards(day));
$('help').addEventListener('click', () => rules([['Got it', 'primary', closeCard]]));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return pause();
  void sendDay();
  // Left open overnight: the first card is for the new day.
  if ((phase === 'menu' || phase === 'over') && dayAt(Date.now()) !== day) home();
});
addEventListener('online', () => void sendDay());
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || document.querySelector('.share, [class*="lb-"][role="dialog"]')) return;
  if (phase === 'paused') resume();
  else if (phase === 'search') pause();
  else closeCard();
});
new ResizeObserver(resize).observe(canvas);
resize();
requestAnimationFrame(frame);
void platform.load().then((loaded) => {
  saved = loaded;
  $('boards').hidden = !platform.boardsReady();
  void sendDay();
  home();
});
