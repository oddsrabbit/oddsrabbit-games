/**
 * The playground page: a stand-in for oddsrabbit.com around the real sandbox
 * host, so a developer can run a game from their own machine without
 * registering it.
 *
 * It frames `../host/?app=<slug>&gameUrl=<their url>` and does everything the
 * games page (`inc/js/pages/games.js`) and the mobile app (`AppHost.tsx`) do
 * from the outside: answers `host-ready` with `init`, answers every bridge
 * request, sends lifecycle events. The answers come from FakePlatform, which
 * copies the server's rules; this file owns the parts that need a person
 * (share sheets, the sign-in prompt), persistence, and the controls.
 *
 * Served from the same origin as the host, which is what lets it set the
 * mobile app's inset properties on the host's <html> for the phone frames.
 *
 * Everything a game sends is rendered with textContent, never as HTML: this
 * page runs on apps.oddsrabbit.com.
 */

import {
  BRIDGE_REQUEST_TYPES,
  CHAT_ERROR_CODES,
  CONTENT_ERROR_CODES,
  GIFT_ERROR_CODES,
  MATCH_ERROR_CODES,
  NOTIFICATION_ERROR_CODES,
  SOCIAL_ERROR_CODES,
  VISIT_ERROR_CODES,
  WALLET_ERROR_CODES,
  WALLET_ITEM_PATTERN,
} from '../schemas/messages';
import {
  DEFAULT_PLAYER,
  FRIENDS,
  FakePlatform,
  PLAYGROUND_SCOPES,
  emptyState,
  visitLine,
  type DailyRound,
  type Outcome,
  type PlaygroundSettings,
  type PlaygroundState,
  type WalletCatalogItem,
  type Person,
  type PlaygroundUser,
  type Reminder,
} from './fake-platform';
import { FakeOpenMatches, OPEN_MATCH_VERBS, type MatchesState, type OpenMatch } from './fake-matches';
import {
  DEV_STORAGE_REPORT,
  isDevStorageReport,
  type DevStorageReportMessage,
  type StorageArea,
  type StorageReport,
} from '../sdk/dev-storage';

type Device = 'web' | 'iphone' | 'android';
type HostKind = 'web' | 'app';

interface Config {
  gameUrl: string;
  slug: string;
  device: Device;
  scheme: 'light' | 'dark';
  signedIn: boolean;
  username: string;
  supporter: boolean;
  host: HostKind;
  scopes: string[];
  /** The scopes there were when this was saved. */
  knownScopes: readonly string[];
  fillBoards: boolean;
  pushReachable: boolean;
  delay: number;
  initialState: string;
  dailyContent: string;
  visitLines: string;
  walletItems: string;
}

interface ErrorRule {
  verb: string;
  code: string;
  mode: 'once' | 'always';
}

interface LogEntry {
  at: number;
  direction: 'in' | 'out';
  verb: string;
  payload?: unknown;
  outcome?: Outcome;
  ms?: number;
}

/**
 * The phone frames: screen size, status bar and home-indicator insets in CSS
 * px. Approximate, and enough to see where the app's chrome lands. The 56px
 * row and the 12px/32px back button are the app's own numbers
 * (GamePlayScreen.tsx, docs/game-header-guidelines.md).
 */
const DEVICES: Record<Exclude<Device, 'web'>, { width: number; height: number; top: number; bottom: number }> = {
  iphone: { width: 393, height: 852, top: 59, bottom: 34 },
  android: { width: 412, height: 915, top: 28, bottom: 16 },
};
const CHROME_ROW_HEIGHT = 56;
const CHROME_ROW_START = 56;

const CONFIG_KEY = 'oddsrabbit:playground:v1';
const STATE_KEY = (slug: string) => `oddsrabbit:playground:v1:state:${slug}${asFriend ? `:${asFriend.username}` : ''}`;
/** Shared by every tab, whoever it plays as. */
const MATCHES_KEY = (slug: string) => `oddsrabbit:playground:v1:matches:${slug}`;
const ERRORS_KEY = 'oddsrabbit:playground:v1:errors';
/** Must match DEV_GUEST_STORAGE_PREFIX in src/host/host.ts. */
const GUEST_PREFIX = (slug: string) => `oddsrabbit:apps-dev:${slug}:`;
const LOG_LIMIT = 300;
/** Where uploaded builds are served (workers/game-builds in the website repo). */
const GAMES_DOMAIN = 'oddsrabbitgames.com';
/** How long a clear may take before the game is loaded anyway. */
const CLEAR_TIMEOUT_MS = 5000;

const DAILY_EXAMPLE = JSON.stringify(
  { '*': { content: { answer: 'CARROT' } }, '2026-10-22': { content: { answer: 'BUNNY' }, reveals: [{ hint: 'first' }] } },
  null,
  2
);

const WALLET_EXAMPLE = JSON.stringify(
  [
    { item: 'warp-8h', name: 'Time warp (8 hours)', kind: 'consumable', price: 40, limit: { count: 2, per: 'week' } },
    { item: 'hat-red', name: 'Red hat', kind: 'permanent', price: 120, limit: null },
  ],
  null,
  2
);
/** What the Earn button pays, about one Daily Quest. */
const CLOVER_PER_QUEST = 50;

/** Of the match verbs, the ones a game with `bridge:matches` has. */
const SIMULATED = BRIDGE_REQUEST_TYPES.filter(
  (v) => v !== 'ready' && (!v.startsWith('matches.') || OPEN_MATCH_VERBS.includes(v))
);
/**
 * The game info sheet is the app's: the games page has no such sheet, so the
 * web preset leaves it out, the same as the real web host.
 */
const APP_ONLY = new Set(['actions.showGameInfo']);
const CAPABILITIES: Record<HostKind, string[]> = {
  web: SIMULATED.filter((v) => !APP_ONLY.has(v)),
  app: SIMULATED.filter((v) => v !== 'actions.requestSignIn'),
};

const KNOWN_CODES = [
  'bridge/unknown-type',
  'scores/already-submitted',
  'scores/unauthorized',
  'storage/tuple-size-exceeded',
  'storage/unauthorized',
  ...Object.values(CONTENT_ERROR_CODES),
  ...Object.values(CHAT_ERROR_CODES),
  ...Object.values(NOTIFICATION_ERROR_CODES),
  ...Object.values(SOCIAL_ERROR_CODES),
  ...Object.values(GIFT_ERROR_CODES),
  ...Object.values(VISIT_ERROR_CODES),
  ...Object.values(WALLET_ERROR_CODES),
  ...Object.values(MATCH_ERROR_CODES),
];

// ---- small helpers ----------------------------------------------------------

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el;
}

function input(id: string): HTMLInputElement {
  return $(id) as HTMLInputElement;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: { className?: string; text?: string } = {},
  children: Node[] = []
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options.className) node.className = options.className;
  if (options.text !== undefined) node.textContent = options.text;
  for (const child of children) node.appendChild(child);
  return node;
}

function button(text: string, onClick: () => void, className = 'btn small'): HTMLButtonElement {
  const b = el('button', { className, text });
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function readStore<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeStore(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function base64url(value: unknown): string {
  return btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Long strings (picture data URLs) shortened for the log. */
function summarize(value: unknown): string {
  const text = JSON.stringify(
    value,
    (_key, v: unknown) => (typeof v === 'string' && v.length > 120 ? `${v.slice(0, 60)}… (${v.length} chars)` : v),
    2
  );
  return text ?? 'undefined';
}

function relative(iso: string): string {
  const diff = Date.parse(iso) - Date.now();
  const minutes = Math.round(Math.abs(diff) / 60_000);
  const span = minutes < 60 ? `${minutes} min` : minutes < 2880 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} d`;
  return diff >= 0 ? `in ${span}` : `${span} ago`;
}

function isPicture(url: unknown): url is string {
  return typeof url === 'string' && /^data:image\/(png|jpeg);base64,/.test(url);
}

// ---- state ------------------------------------------------------------------

const params = new URLSearchParams(location.search);
/**
 * `?as=mika`: this tab plays one of the player's friends, so a match can be
 * played from both sides. Saves and the rest are that friend's own; matches are
 * shared with the other tabs.
 */
const asFriend = FRIENDS.find((f) => f.username === params.get('as')) ?? null;
const saved = readStore<Partial<Config>>(CONFIG_KEY) ?? {};
const config: Config = {
  gameUrl: '',
  slug: 'my-game',
  device: 'web',
  scheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  signedIn: true,
  username: DEFAULT_PLAYER.username,
  supporter: false,
  host: 'web',
  scopes: [...PLAYGROUND_SCOPES],
  knownScopes: PLAYGROUND_SCOPES,
  fillBoards: true,
  pushReachable: true,
  delay: 0,
  initialState: '',
  dailyContent: DAILY_EXAMPLE,
  visitLines: '',
  walletItems: WALLET_EXAMPLE,
  ...saved,
};
// A scope added since this was saved starts ticked, as it does for someone new.
// One unticked by hand stays unticked.
const knownScopes = saved.knownScopes ?? ['bridge:notifications', 'bridge:social', 'bridge:submit', 'bridge:wallet'];
if (saved.scopes) config.scopes = [...saved.scopes, ...PLAYGROUND_SCOPES.filter((s) => !knownScopes.includes(s) && !saved.scopes!.includes(s))];
config.knownScopes = PLAYGROUND_SCOPES;
if (params.get('gameUrl')) config.gameUrl = params.get('gameUrl')!;
if (params.get('app')) config.slug = params.get('app')!;

let errorRules: ErrorRule[] = readStore<ErrorRule[]>(ERRORS_KEY) ?? [];
const log: LogEntry[] = [];
/** The last daily content that parsed, kept in use while the editor holds a typo. */
let lastGoodDaily: Record<string, DailyRound> = {};
/** The same for the clover catalog. */
let lastGoodWallet: WalletCatalogItem[] = [];
let platform = makePlatform();
let initialStateForNextLoad: Record<string, unknown> | null = null;
if (params.get('match')) initialStateForNextLoad = { target: 'match', matchUuid: params.get('match') };

function player(): PlaygroundUser | null {
  if (asFriend) return { ...DEFAULT_PLAYER, ...asFriend };
  if (!config.signedIn) return null;
  return { ...DEFAULT_PLAYER, username: config.username.trim() || DEFAULT_PLAYER.username, supporter: config.supporter };
}

function parseDaily(text: string): Record<string, DailyRound> {
  if (!text.trim()) return {};
  const parsed = JSON.parse(text) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Expected an object of round keys.');
  for (const [key, round] of Object.entries(parsed as Record<string, unknown>)) {
    const content = (round as { content?: unknown } | null)?.content;
    if (!content || typeof content !== 'object' || Array.isArray(content)) {
      throw new Error(`"${key}" needs a "content" object.`);
    }
  }
  return parsed as Record<string, DailyRound>;
}

/** The catalog's shape as the server keeps it; a row the SDK would drop is refused here instead. */
function parseWallet(text: string): WalletCatalogItem[] {
  if (!text.trim()) return [];
  const parsed = JSON.parse(text) as unknown;
  if (!Array.isArray(parsed)) throw new Error('Expected an array of items.');
  const seen = new Set<string>();
  return parsed.map((row, i) => {
    const r = (row ?? {}) as Record<string, unknown>;
    const where = `Item ${i + 1}`;
    if (typeof r.item !== 'string' || !WALLET_ITEM_PATTERN.test(r.item)) throw new Error(`${where}: "item" must match [a-z0-9-]{1,64}.`);
    if (seen.has(r.item)) throw new Error(`${where}: "${r.item}" is listed twice.`);
    seen.add(r.item);
    if (typeof r.name !== 'string' || !r.name) throw new Error(`${where}: needs a "name".`);
    if (r.kind !== 'permanent' && r.kind !== 'consumable') throw new Error(`${where}: "kind" is "permanent" or "consumable".`);
    if (!Number.isInteger(r.price) || (r.price as number) < 1) throw new Error(`${where}: "price" is a whole number of clover, 1 or more.`);
    const limit = r.limit as { count?: unknown; per?: unknown } | null | undefined;
    if (limit != null) {
      if (!Number.isInteger(limit.count) || (limit.count as number) < 1) throw new Error(`${where}: "limit.count" is 1 or more.`);
      if (limit.per !== 'day' && limit.per !== 'week' && limit.per !== 'ever') throw new Error(`${where}: "limit.per" is "day", "week" or "ever".`);
    }
    return {
      item: r.item,
      name: r.name,
      kind: r.kind,
      price: r.price as number,
      limit: limit == null ? null : { count: limit.count as number, per: limit.per as 'day' | 'week' | 'ever' },
    };
  });
}

function settings(): PlaygroundSettings {
  try {
    lastGoodDaily = parseDaily(config.dailyContent);
  } catch {
    // Shown next to the editor; the last good content stays in use.
  }
  try {
    lastGoodWallet = parseWallet(config.walletItems);
  } catch {
    // Same as daily content.
  }
  return {
    user: player(),
    scopes: config.scopes,
    fillBoards: config.fillBoards,
    pushReachable: config.pushReachable,
    dailyContent: lastGoodDaily,
    walletItems: lastGoodWallet,
  };
}

function makePlatform(): FakePlatform {
  const state = { ...emptyState(), ...(readStore<PlaygroundState>(STATE_KEY(config.slug)) ?? {}) };
  return new FakePlatform(state, settings());
}

function saveConfig(): void {
  writeStore(CONFIG_KEY, config);
}

function saveState(): void {
  if (writeStore(STATE_KEY(config.slug), platform.state)) return;
  // Pictures are what fill the quota. Keep everything else.
  writeStore(STATE_KEY(config.slug), { ...platform.state, submissions: [] });
}

function visitLines(): Record<string, string> {
  try {
    const parsed = JSON.parse(config.visitLines || '{}') as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

// ---- the host frame ---------------------------------------------------------

const hostFrame = $('host-frame') as HTMLIFrameElement;
const deviceFrame = $('device-frame');
const stage = $('stage');
let hostReady = false;

function hostWindow(): Window | null {
  return hostFrame.contentWindow;
}

function post(message: unknown): void {
  hostWindow()?.postMessage(message, location.origin);
}

function sessionToken(user: PlaygroundUser): string {
  // Shaped like the real token, signed by nothing: a backend that verifies it
  // against the JWKS, as it should, turns it away.
  const now = Math.floor(Date.now() / 1000);
  return [
    base64url({ alg: 'none', typ: 'JWT' }),
    base64url({ iss: 'https://oddsrabbit.com', aud: 'playground', sub: user.uuid, iat: now, exp: now + 3600, playground: true }),
    '',
  ].join('.');
}

function sendInit(): void {
  const user = player();
  const message: Record<string, unknown> = {
    type: 'init',
    user,
    sessionToken: user ? sessionToken(user) : null,
    expiresAt: user ? new Date(Date.now() + 3600_000).toISOString() : null,
    colorScheme: config.scheme,
    capabilities: CAPABILITIES[config.host].filter((v) => !v.startsWith('matches.') || config.scopes.includes('bridge:matches')),
  };
  if (initialStateForNextLoad) message.initialState = initialStateForNextLoad;
  initialStateForNextLoad = null;
  post(message);
  record({ at: Date.now(), direction: 'out', verb: 'init', payload: message });
}

function loadGame(): void {
  if (!config.gameUrl) return;
  hostReady = false;
  browserStorage = null;
  storageRequestId = null;
  platform = makePlatform();
  try {
    const typed = config.initialState.trim() ? (JSON.parse(config.initialState) as Record<string, unknown>) : null;
    if (typed && !initialStateForNextLoad) initialStateForNextLoad = typed;
  } catch {
    toast('initialState is not valid JSON, so it was left out.');
  }
  $('empty').hidden = true;
  deviceFrame.hidden = false;
  applyDevice();
  const url = new URL('../host/', location.href);
  url.searchParams.set('app', config.slug);
  url.searchParams.set('gameUrl', config.gameUrl);
  url.searchParams.set('colorScheme', config.scheme);
  let previous: Document | null = null;
  try {
    previous = hostFrame.contentDocument;
  } catch {
    // Not ours to read; any document after this one is new.
  }
  hostFrame.src = url.toString();
  watchHostDocument(previous);
  renderData();
  renderBrowserStorage();
}

/**
 * The address that wipes what an uploaded build saved in the browser without
 * the SDK (localStorage, sessionStorage, IndexedDB), or null for a game on the
 * developer's own server, which this page can't clear.
 */
function clearDataUrl(gameUrl: string): string | null {
  try {
    const url = new URL(gameUrl);
    if (url.protocol !== 'https:' || !url.hostname.endsWith(`.${GAMES_DOMAIN}`)) return null;
    return `${url.origin}/clear-data`;
  } catch {
    return null;
  }
}

/**
 * True when this page is inside another page's frame. The playground is only
 * ever opened in its own tab. Framed, it won't clear a game's own storage:
 * another site could put it in a frame and trick a click on Reset, and in
 * browsers that partition storage only by the top-level site, that copy is
 * the player's.
 */
const framed = window.top !== window.self;

/**
 * Loads that address in a hidden frame. It answers Clear-Site-Data, and since
 * the frame sits under this page like the game's does, the browser clears the
 * same copy of the game's storage the game reads here. The game is unloaded
 * first so it can't save again on its way out. Resolves once the frame loads,
 * or after CLEAR_TIMEOUT_MS; a cross-origin frame can't say whether it worked.
 */
function clearGameStorage(url: string): Promise<void> {
  hostFrame.src = 'about:blank';
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.hidden = true;
    let timer = 0;
    const finish = () => {
      clearTimeout(timer);
      frame.remove();
      resolve();
    };
    timer = window.setTimeout(finish, CLEAR_TIMEOUT_MS);
    frame.addEventListener('load', finish, { once: true });
    frame.src = url;
    document.body.appendChild(frame);
  });
}

/**
 * Hand the host the app's inset properties as soon as its document exists,
 * as the app does by injecting a script. Polls because the document is
 * replaced when the frame navigates and there is no event for that.
 */
function watchHostDocument(previous: Document | null): void {
  const started = Date.now();
  const tick = () => {
    let doc: Document | null = null;
    try {
      doc = hostFrame.contentDocument;
    } catch {
      return;
    }
    if (doc && doc !== previous && doc.URL.includes('/host/') && doc.documentElement) {
      applyInsets(doc);
      return;
    }
    if (Date.now() - started < 5000) requestAnimationFrame(tick);
  };
  tick();
}

function applyInsets(doc: Document): void {
  const style = doc.documentElement.style;
  const names = ['--oddsrabbit-inset-top', '--oddsrabbit-inset-right', '--oddsrabbit-inset-bottom', '--oddsrabbit-inset-left', '--oddsrabbit-chrome-height', '--oddsrabbit-chrome-start'];
  if (config.device === 'web') {
    for (const name of names) style.removeProperty(name);
    return;
  }
  const d = DEVICES[config.device];
  style.setProperty('--oddsrabbit-inset-top', `${d.top + CHROME_ROW_HEIGHT}px`);
  style.setProperty('--oddsrabbit-inset-right', '0px');
  style.setProperty('--oddsrabbit-inset-bottom', `${d.bottom}px`);
  style.setProperty('--oddsrabbit-inset-left', '0px');
  style.setProperty('--oddsrabbit-chrome-height', `${CHROME_ROW_HEIGHT}px`);
  style.setProperty('--oddsrabbit-chrome-start', `${CHROME_ROW_START}px`);
}

// Backstop for the poll above, should a slow frame outlast it.
hostFrame.addEventListener('load', () => {
  try {
    if (hostFrame.contentDocument) applyInsets(hostFrame.contentDocument);
  } catch {
    // Not same-origin: nothing to set.
  }
});

function applyDevice(): void {
  deviceFrame.dataset.device = config.device;
  const chrome = $('chrome');
  chrome.hidden = config.device === 'web';
  if (config.device === 'web') {
    deviceFrame.style.width = '';
    deviceFrame.style.height = '';
    deviceFrame.style.transform = '';
    return;
  }
  const d = DEVICES[config.device];
  deviceFrame.style.width = `${d.width}px`;
  deviceFrame.style.height = `${d.height}px`;
  chrome.style.setProperty('--status', `${d.top}px`);
  chrome.style.setProperty('--home', `${d.bottom}px`);
  fitDevice();
}

function fitDevice(): void {
  if (config.device === 'web') return;
  const d = DEVICES[config.device];
  const scale = Math.min(1, (stage.clientWidth - 32) / d.width, (stage.clientHeight - 32) / d.height);
  deviceFrame.style.transform = `scale(${Math.max(scale, 0.3)})`;
}

/** Match the status bar text to the game's colour, as the app does. */
function syncStatusBar(): void {
  if (config.device === 'web') return;
  let color = '';
  try {
    const doc = hostFrame.contentDocument;
    if (doc) color = getComputedStyle(doc.documentElement).getPropertyValue('--bg').trim();
  } catch {
    return;
  }
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!match) return;
  const [r, g, b] = match.slice(1).map((h) => parseInt(h, 16)) as [number, number, number];
  $('chrome').dataset.tone = 0.299 * r + 0.587 * g + 0.114 * b < 140 ? 'dark' : 'light';
}

// ---- bridge -----------------------------------------------------------------

window.addEventListener('message', (event) => {
  if (event.source !== hostWindow() || event.origin !== location.origin) return;
  const data = event.data as { type?: unknown; correlationId?: unknown; payload?: unknown } | null;
  if (!data || typeof data.type !== 'string') return;
  if (data.type === 'host-ready') {
    hostReady = true;
    sendInit();
    // Let the game start up and write what it writes, then look.
    setTimeout(checkBrowserStorage, STORAGE_CHECK_DELAY_MS);
    return;
  }
  if (data.type === 'host-dev-storage-report') {
    const report = { ...data, type: DEV_STORAGE_REPORT };
    if (isDevStorageReport(report)) onStorageReport(report);
    return;
  }
  if (typeof data.correlationId !== 'string') return;
  void answer(data.type, data.correlationId, data.payload);
});

async function answer(verb: string, correlationId: string, payload: unknown): Promise<void> {
  const started = Date.now();
  platform.settings = settings();
  const outcome = forced(verb) ?? platform.handle(verb, payload) ?? (await pageOutcome(verb, payload));
  if (config.delay) await new Promise((resolve) => setTimeout(resolve, config.delay));
  post({ type: 'response', correlationId, ...outcome });
  record({ at: started, direction: 'in', verb, payload, outcome, ms: Date.now() - started });
  afterOutcome(verb, payload, outcome);
}

function forced(verb: string): Outcome | null {
  const rule = errorRules.find((r) => r.verb === verb);
  if (!rule) return null;
  if (rule.mode === 'once') {
    errorRules = errorRules.filter((r) => r !== rule);
    writeStore(ERRORS_KEY, errorRules);
    renderErrorRules();
  }
  return { ok: false, error: { code: rule.code, message: 'Forced by the playground.' } };
}

/** The verbs that need a person, and the ones the playground doesn't model. */
async function pageOutcome(verb: string, payload: unknown): Promise<Outcome> {
  const p = (payload ?? {}) as Record<string, unknown>;
  if (verb.startsWith('matches.')) return matchOutcome(verb, p);
  switch (verb) {
    case 'actions.share': {
      const parts = [p.title, p.text].filter((s): s is string => typeof s === 'string' && s !== '');
      toast(`Share sheet opened: ${parts.join(' — ') || '(nothing to share)'}`);
      return { ok: true };
    }
    case 'actions.showGameInfo':
      showGameInfoSheet(typeof p.section === 'string' ? p.section : 'about');
      return { ok: true };
    case 'chat.sharePicture': {
      if (!player()) return { ok: false, error: { code: CHAT_ERROR_CODES.unauthorized, message: 'Not authenticated.' } };
      const choice = await pickChat(p.image, typeof p.caption === 'string' ? p.caption : '');
      if (choice) toast(`Picture sent to ${choice}.`);
      return { ok: true, result: { sent: choice !== null } };
    }
    case 'actions.requestSignIn':
      if (!player()) promptSignIn(typeof p.reason === 'string' ? p.reason : 'Sign in to save your progress.');
      return { ok: true };
    // Sent by the SDK itself (sdk/activity.ts); the real hosts count it for a quest.
    case 'play.active':
      return { ok: true };
    case 'session.refresh': {
      const user = player();
      if (!user) return { ok: false, error: { code: 'session/no-active', message: 'No active session to refresh.' } };
      setTimeout(sendInit, 0);
      return { ok: true, result: { sessionToken: sessionToken(user), expiresAt: new Date(Date.now() + 3600_000).toISOString() } };
    }
    default:
      return { ok: false, error: { code: 'bridge/unknown-type', message: `The playground doesn't simulate ${verb}.` } };
  }
}

// ---- matches ------------------------------------------------------------------
//
// Every tab reads and writes one shared state, so two tabs playing as different
// people are in the same match. Read fresh for each call: another tab may have
// moved since.

function loadMatches(): FakeOpenMatches {
  return new FakeOpenMatches(readStore<MatchesState>(MATCHES_KEY(config.slug)) ?? { matches: [] });
}

function saveMatches(server: FakeOpenMatches): void {
  writeStore(MATCHES_KEY(config.slug), server.state);
  renderMatches();
}

async function matchOutcome(verb: string, p: Record<string, unknown>): Promise<Outcome> {
  const refuse = (code: string, message: string): Outcome => ({ ok: false, error: { code, message } });
  const me = player();
  if (!me) return refuse(MATCH_ERROR_CODES.unauthorized, 'Not authenticated.');
  if (!config.scopes.includes('bridge:matches') || !OPEN_MATCH_VERBS.includes(verb)) {
    return refuse(MATCH_ERROR_CODES.notAllowed, 'This game can’t use that multiplayer feature.');
  }
  try {
    if (verb === 'matches.invite') {
      const seats = Number(p.seats ?? 2);
      const picked = await pickOpponents(me, seats);
      if (!picked.length) return { ok: true, result: { match: null } };
      const server = loadMatches();
      let m: OpenMatch;
      try {
        m = server.invite(me, picked, seats);
      } catch (error) {
        // The window tells the player. The game only learns that it closed.
        toast(`The invite window says: ${(error as { message?: string }).message ?? 'Something went wrong.'}`);
        return { ok: true, result: { match: null } };
      }
      saveMatches(server);
      toast(`${picked.map((p) => p.username).join(', ')} ${picked.length > 1 ? 'each get' : 'gets'} a push: ${me.username} challenged you.`);
      return { ok: true, result: { match: server.view(m, me) } };
    }
    const server = loadMatches();
    if (verb === 'matches.openChat') {
      const m = server.find(String(p.matchUuid));
      if (!m || !server.seatOf(m, me)) return refuse(MATCH_ERROR_CODES.notFound, 'No such match.');
      await showChatWindow(m, me);
      return { ok: true };
    }
    const result = server.handle(me, verb, p);
    if (verb !== 'matches.get' && verb !== 'matches.list') {
      saveMatches(server);
      announceMatch(server, verb, String((result as { matchUuid?: unknown })?.matchUuid ?? p.matchUuid), me);
    }
    return { ok: true, result };
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    if (!code) throw error;
    return refuse(code, message ?? '');
  }
}

/** The pushes OddsRabbit sends the other players. Ours, never the game's words. */
function announceMatch(server: FakeOpenMatches, verb: string, uuid: string, me: Person): void {
  const m = server.find(uuid);
  if (!m) return;
  const onTurn = m.seats.find((s) => s.seat === m.turn);
  if (verb === 'matches.nudge' && onTurn) toast(`${onTurn.person.username} gets a push: ${me.username} nudged you.`);
  else if (m.status === 'active' && onTurn && onTurn.person.uuid !== me.uuid) {
    toast(`${onTurn.person.username} gets a push: it’s your turn.`);
  } else if (m.status === 'finished' && verb !== 'matches.rematch') toast('The others get a push: the game is over.');
}

/** Up to `seats - 1` people, or none when the player closed the window. */
function pickOpponents(me: Person, seats: number): Promise<Person[]> {
  const max = seats - 1;
  return new Promise((resolve) => {
    let picked: Person[] = [];
    const rows = everyone().filter((p) => p.uuid !== me.uuid).map((person) => {
      const box = el('input');
      box.type = max === 1 ? 'radio' : 'checkbox';
      box.name = 'invitee';
      box.addEventListener('change', sync);
      return { person, box };
    });
    const chosen = (): Person[] => rows.filter((r) => r.box.checked).map((r) => r.person);
    dialog.addEventListener('close', () => setTimeout(() => resolve(picked), 0), { once: true });
    openDialog(max > 1 ? 'Invite people to play' : 'Invite someone to play', [
      ...rows.map((r) => el('label', { className: 'check' }, [r.box, document.createTextNode(` ${r.person.username}`)])),
      el('p', { className: 'hint', text: `OddsRabbit’s own window, for a game of ${seats}. Seats left over get a join code. The game never sees this list, and an invited player has no name until they accept.` }),
    ], [
      { label: 'Cancel', onClick: () => undefined },
      { label: 'Invite', primary: true, onClick: () => { picked = chosen(); } },
    ]);
    const invite = $('dialog-actions').querySelector<HTMLButtonElement>('.primary')!;
    function sync(): void {
      const count = chosen().length;
      invite.disabled = count === 0;
      if (max > 1) for (const { box } of rows) box.disabled = !box.checked && count >= max;
    }
    sync();
  });
}

function showChatWindow(m: OpenMatch, me: Person): Promise<void> {
  const others = m.seats.filter((s) => s.person.uuid !== me.uuid && s.status !== 'invited').map((s) => s.person.username);
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(), { once: true });
    openDialog(others.length ? `Chat with ${others.join(', ')}` : 'Chat', [
      el('p', { text: others.length ? 'The players’ own OddsRabbit chat opens here, over the game.' : 'Nobody else is at the table yet.' }),
      el('p', { className: 'hint', text: 'The game is told when it closes. It never sees a message, or how many are unread.' }),
    ], [{ label: 'Close', primary: true, onClick: () => undefined }]);
  });
}

/** The player and their friends: everyone a tab can play as. */
function everyone(): Person[] {
  const { uuid, avatar } = DEFAULT_PLAYER;
  return [{ uuid, username: config.username.trim() || DEFAULT_PLAYER.username, avatar }, ...FRIENDS];
}

function openTabAs(person: Person, match?: string): void {
  const url = new URL(location.href);
  url.search = '';
  url.searchParams.set('gameUrl', config.gameUrl);
  url.searchParams.set('app', config.slug);
  if (person.uuid !== DEFAULT_PLAYER.uuid) url.searchParams.set('as', person.username);
  if (match) url.searchParams.set('match', match);
  window.open(url.toString(), '_blank');
}

function renderMatches(): void {
  const me = player();
  const { matches } = loadMatches().state;
  $('matches-count').textContent = matches.length ? String(matches.length) : '';
  $('matches').replaceChildren(
    ...(matches.length
      ? [...matches].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 10).map((m) => {
          const names = m.seats.map((s) => s.person.username + (s.status === 'joined' ? '' : ` (${s.status})`)).join(', ');
          const onTurn = m.seats.find((s) => s.seat === m.turn);
          const state =
            m.status === 'active' ? `${onTurn?.person.username}’s turn, ${m.history.length} moves`
            : m.status === 'lobby' ? (m.joinCode ? `waiting, code ${m.joinCode}` : 'waiting')
            : m.status;
          const row = [el('span', { className: 'grow', text: `${names} · ${state}` })];
          const others = m.seats.filter((s) => s.person.uuid !== me?.uuid).map((s) => s.person);
          const extra = m.status === 'lobby' && !others.length ? FRIENDS.filter((f) => f.uuid !== me?.uuid).slice(0, 1) : [];
          for (const person of [...others, ...extra]) {
            row.push(button(`Open as ${person.username}`, () => openTabAs(person, m.seats.some((s) => s.person.uuid === person.uuid) ? m.uuid : undefined)));
          }
          if (m.status === 'active') {
            row.push(button('15 days later', () => {
              const server = loadMatches();
              server.age(server.find(m.uuid)!, 15 * 24 * 3600 * 1000);
              saveMatches(server);
              sendLifecycle('match-changed');
            }));
          }
          return el('li', {}, row);
        })
      : [el('li', { className: 'muted', text: 'No matches yet.' })])
  );
}

// Another tab changed the matches. The host tells a game when a turn comes to
// its player or their game ends; anything else waits for the game's next look.
window.addEventListener('storage', (event) => {
  if (event.key !== MATCHES_KEY(config.slug)) return;
  renderMatches();
  const me = player();
  if (!me || !hostReady) return;
  const before = new Map(((JSON.parse(event.oldValue ?? 'null') as MatchesState | null)?.matches ?? []).map((m) => [m.uuid, m.version]));
  const server = loadMatches();
  const news = server.state.matches.some((m) => {
    const seat = server.seatOf(m, me);
    return seat && before.get(m.uuid) !== m.version && (m.status === 'finished' || m.turn === seat.seat);
  });
  if (news) sendLifecycle('match-changed');
});

/** What the player (or a friend) would see happen as a result of a call. */
function afterOutcome(verb: string, payload: unknown, outcome: Outcome): void {
  const p = (payload ?? {}) as Record<string, unknown>;
  if (outcome.ok) {
    const friend = FRIENDS.find((f) => f.uuid === p.toUserUuid);
    const name = player()?.username ?? 'player';
    if (verb === 'gifts.send' && friend) toast(`${friend.username} gets a bell: ${name} sent you a gift.`);
    if (verb === 'visits.record' && friend) {
      toast(`${friend.username} gets a bell: ${visitLine(visitLines(), String(p.kind), name)}`);
    }
    if (verb === 'actions.haptic' && config.host === 'app') toast(`Haptic: ${String(p.type)}`);
    if (verb === 'content.submit') toast(`"${String(p.title)}" went to the review queue.`);
    if (verb === 'wallet.spend') {
      const r = outcome.result as { item: string; balance: number; replayed: boolean };
      toast(r.replayed ? `Replayed ${r.item}: no charge.` : `Bought ${r.item}. ${r.balance} clover left.`);
    }
    if (verb === 'notifications.schedule') toast(`Reminder "${String(p.title)}" set for ${relative(String(p.fireAt))}.`);
  }
  if (verb !== 'ready' && verb !== 'time.now') {
    saveState();
    renderData();
  }
}

// ---- dialogs and toasts -------------------------------------------------------

const dialog = $('dialog') as HTMLDialogElement;

function openDialog(title: string, content: Node[], actions: Array<{ label: string; primary?: boolean; onClick: () => void }>): void {
  $('dialog-title').textContent = title;
  $('dialog-content').replaceChildren(...content);
  $('dialog-actions').replaceChildren(
    ...actions.map((action) =>
      button(
        action.label,
        () => {
          dialog.close();
          action.onClick();
        },
        action.primary ? 'btn primary' : 'btn'
      )
    )
  );
  dialog.showModal();
}

function pickChat(image: unknown, caption: string): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (value: string | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const content: Node[] = [];
    if (isPicture(image)) {
      const img = el('img', { className: 'dialog-picture' });
      img.src = image;
      img.alt = '';
      content.push(img);
    }
    if (caption) content.push(el('p', { text: caption }));
    content.push(el('p', { className: 'hint', text: "The host's own chat picker. The game never learns who it went to." }));
    dialog.addEventListener('close', () => settle(null), { once: true });
    openDialog('Send to a chat', content, [
      ...FRIENDS.slice(0, 3).map((f) => ({ label: f.username, onClick: () => settle(f.username) })),
      { label: 'Cancel', onClick: () => settle(null) },
    ]);
  });
}

/**
 * The app's sheet about the game. Like the app, the game is paused while it is
 * up and resumed when it closes; the request resolves as soon as it is shown.
 */
function showGameInfoSheet(section: string): void {
  sendLifecycle('pause');
  dialog.addEventListener('close', () => sendLifecycle('resume'), { once: true });
  openDialog('About this game', [
    el('p', { text: `Opened on: ${section}.` }),
    el('p', { className: 'hint', text: "The app's own sheet: description, how to play, ratings and reviews, notifications, report. The game only places the button." }),
  ], [{ label: 'Close', primary: true, onClick: () => undefined }]);
}

function sendLifecycle(event: string): void {
  post({ type: 'lifecycle', event });
  record({ at: Date.now(), direction: 'out', verb: `lifecycle ${event}`, payload: { event } });
}

function promptSignIn(reason: string): void {
  if (config.host === 'app') return;
  openDialog('Sign in to OddsRabbit', [el('p', { text: reason }), el('p', { className: 'hint', text: 'The prompt the games page shows. Signing in reloads the game as a signed-in player.' })], [
    { label: 'Not now', onClick: () => undefined },
    {
      label: 'Sign in',
      primary: true,
      onClick: () => {
        config.signedIn = true;
        saveConfig();
        syncControls();
        loadGame();
      },
    },
  ]);
}

function toast(text: string): void {
  const node = el('div', { className: 'toast', text });
  $('toasts').appendChild(node);
  setTimeout(() => node.remove(), 4000);
}

// ---- log ----------------------------------------------------------------------

function record(entry: LogEntry): void {
  log.unshift(entry);
  if (log.length > LOG_LIMIT) log.length = LOG_LIMIT;
  renderLog();
}

function renderLog(): void {
  $('log-count').textContent = String(log.length);
  const filter = input('log-filter').value.trim().toLowerCase();
  const items = log
    .filter((entry) => !filter || entry.verb.toLowerCase().includes(filter))
    .slice(0, 150)
    .map((entry) => {
      const failed = entry.outcome && !entry.outcome.ok;
      const status = entry.direction === 'out' ? 'sent' : failed ? (entry.outcome as { error: { code: string } }).error.code : 'ok';
      const summary = el('summary', {}, [
        el('span', { className: 'log-time', text: new Date(entry.at).toLocaleTimeString() }),
        el('span', { className: 'log-verb', text: entry.verb }),
        el('span', { className: `log-status ${failed ? 'bad' : entry.direction === 'out' ? 'muted' : 'good'}`, text: status }),
        el('span', { className: 'log-ms muted', text: entry.ms !== undefined ? `${entry.ms} ms` : '' }),
      ]);
      const body: Node[] = [el('pre', { text: `payload ${summarize(entry.payload)}` })];
      if (entry.outcome) {
        body.push(el('pre', { text: entry.outcome.ok ? `result ${summarize(entry.outcome.result)}` : `error ${summarize(entry.outcome.error)}` }));
      }
      return el('li', {}, [el('details', {}, [summary, ...body])]);
    });
  $('log').replaceChildren(...items);
}

// ---- data panel ---------------------------------------------------------------

function guestSaves(): Array<[string, string]> {
  const prefix = GUEST_PREFIX(config.slug);
  const rows: Array<[string, string]> = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) rows.push([key.slice(prefix.length), localStorage.getItem(key) ?? '']);
    }
  } catch {
    // Storage blocked; nothing to show.
  }
  return rows;
}

function renderData(): void {
  renderMatches();
  const signedIn = player() !== null;
  const saves: Array<[string, string]> = signedIn ? Object.entries(platform.state.storage) : guestSaves();
  const bytes = saves.reduce((sum, [, v]) => sum + new TextEncoder().encode(v).length, 0);
  const used = bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
  $('saves-size').textContent = `${signedIn ? 'signed in' : 'guest, on this device'} · ${used} of 64 KB`;
  $('saves').replaceChildren(
    ...(saves.length
      ? saves.map(([key, value]) =>
          el('li', {}, [
            el('code', { text: key }),
            el('span', { className: 'muted grow', text: value.length > 80 ? `${value.slice(0, 80)}…` : value }),
            button('Delete', () => {
              if (signedIn) delete platform.state.storage[key];
              else localStorage.removeItem(GUEST_PREFIX(config.slug) + key);
              saveState();
              renderData();
            }),
          ])
        )
      : [el('li', { className: 'muted', text: 'No saves yet.' })])
  );

  const reminders = platform.state.reminders.map((r) =>
    el('li', {}, [
      el('span', { className: 'grow', text: `${r.title} · ${relative(r.fireAt)}` }),
      button('Deliver now', () => {
        r.fireAt = new Date(Date.now() - 1).toISOString();
        deliver();
      }),
    ])
  );
  const delivered = platform.state.delivered.slice(0, 5).map((r) =>
    el('li', {}, [
      el('span', { className: 'grow muted', text: `Delivered: ${r.title}` }),
      button('Open game from it', () => openFromReminder(r)),
    ])
  );
  $('reminders').replaceChildren(
    ...(reminders.length || delivered.length ? [...reminders, ...delivered] : [el('li', { className: 'muted', text: 'No reminders.' })])
  );

  const social = [
    ...platform.state.giftsInbox.slice(0, 5).map((g) =>
      el('li', { text: `Gift from ${g.from.username}: ${g.kind}${g.claimedAt ? ' (claimed)' : ''}` })
    ),
    ...platform.state.visitsInbox.slice(0, 5).map((v) =>
      el('li', { text: `Visit from ${v.from.username}: ${v.kind}${v.seenAt ? ' (seen)' : ''}` })
    ),
  ];
  $('social').replaceChildren(...social);

  const wallet = platform.state;
  $('clover-balance').textContent = `${wallet.cloverBalance} clover`;
  $('purchases').replaceChildren(
    ...(wallet.walletPurchases.length
      ? wallet.walletPurchases
          .slice(-10)
          .reverse()
          .map((b) => el('li', {}, [el('code', { text: b.item }), el('span', { className: 'grow muted', text: `${b.key} · ${relative(b.at)}` })]))
      : [el('li', { className: 'muted', text: 'Nothing bought yet.' })])
  );

  $('submissions').replaceChildren(
    ...(platform.state.submissions.length
      ? platform.state.submissions.map((s) => {
          const children: Node[] = [];
          if (isPicture(s.image)) {
            const img = el('img');
            img.src = s.image;
            img.alt = '';
            children.push(img);
          }
          children.push(el('span', { className: 'grow', text: `${s.title} · ${s.kind}` }));
          return el('li', {}, children);
        })
      : [el('li', { className: 'muted', text: 'Nothing submitted yet.' })])
  );
}

// ---- the game's own browser storage -------------------------------------------
//
// What the game keeps in localStorage, IndexedDB and the like on its own
// origin, outside OddsRabbit storage. Only the SDK inside the game can read or
// clear it (src/sdk/dev-storage.ts); the host passes the messages through.

const STORAGE_CHECK_DELAY_MS = 1500;
const STORAGE_ANSWER_MS = 3000;

const AREA_LABELS: Record<StorageArea, string> = {
  localStorage: 'localStorage',
  sessionStorage: 'sessionStorage',
  indexedDB: 'IndexedDB',
  cacheStorage: 'Cache Storage',
  cookie: 'Cookie',
  fileSystem: 'File system',
  serviceWorker: 'Service worker',
};

/** The last answer, 'waiting' while asking, 'silent' when the game didn't answer. */
let browserStorage: StorageReport | 'waiting' | 'silent' | null = null;
let storageRequestId: string | null = null;

function checkBrowserStorage(): void {
  if (!hostReady) return;
  const id = `storage-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  storageRequestId = id;
  browserStorage = 'waiting';
  renderBrowserStorage();
  post({ type: 'host-dev-storage', id });
  setTimeout(() => {
    if (storageRequestId !== id) return;
    storageRequestId = null;
    browserStorage = 'silent';
    renderBrowserStorage();
  }, STORAGE_ANSWER_MS);
}

function onStorageReport(message: DevStorageReportMessage): void {
  if (message.id !== storageRequestId) return;
  storageRequestId = null;
  browserStorage = message.report;
  renderBrowserStorage();
}

function formatSize(chars: number): string {
  return chars < 1024 ? `${chars} chars` : `${(chars / 1024).toFixed(1)}k chars`;
}

function renderBrowserStorage(): void {
  const state = browserStorage;
  const summary = $('browser-storage-count');
  const list = $('browser-storage');
  const hint = $('browser-storage-hint');
  hint.hidden = true;
  if (state === null || state === 'waiting') {
    summary.textContent = state === 'waiting' ? 'checking…' : '';
    list.replaceChildren(el('li', { className: 'muted', text: state === 'waiting' ? 'Asking the game…' : 'Load the game to check.' }));
    return;
  }
  if (state === 'silent') {
    summary.textContent = 'unknown';
    list.replaceChildren(el('li', { className: 'muted', text: "The game didn't answer. It needs the current SDK (sdk-v1.js) to be checked from here." }));
    return;
  }
  summary.textContent = state.entries.length ? `${state.entries.length} found` : 'none';
  hint.hidden = state.entries.length === 0;
  const rows = state.entries.map((e) =>
    el('li', {}, [
      el('span', { className: 'muted', text: AREA_LABELS[e.area] ?? e.area }),
      el('code', { className: 'grow', text: e.name }),
      el('span', { className: 'muted', text: e.size !== undefined ? formatSize(e.size) : '' }),
    ])
  );
  const problems = state.problems.map((p) => el('li', { className: 'muted', text: p }));
  list.replaceChildren(
    ...(rows.length ? rows : [el('li', { className: 'muted', text: 'Nothing: the game keeps its data in OddsRabbit storage only.' })]),
    ...problems
  );
}

function deliver(): void {
  for (const reminder of platform.deliverDue()) {
    toast(`Reminder delivered: ${reminder.title} — ${reminder.body}`);
  }
  saveState();
  renderData();
}

function openFromReminder(reminder: Reminder): void {
  // What a tap on the push does: the game opens on its play screen.
  initialStateForNextLoad = { target: 'play', reminderKey: reminder.key };
  loadGame();
}

function renderErrorRules(): void {
  $('error-rules').replaceChildren(
    ...errorRules.map((rule) =>
      el('li', {}, [
        el('code', { text: rule.verb }),
        el('span', { className: 'grow', text: `${rule.code} · ${rule.mode === 'once' ? 'next call' : 'every call'}` }),
        button('Remove', () => {
          errorRules = errorRules.filter((r) => r !== rule);
          writeStore(ERRORS_KEY, errorRules);
          renderErrorRules();
        }),
      ])
    )
  );
}

// ---- controls -------------------------------------------------------------------

function radios(name: string): HTMLInputElement[] {
  return [...document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)];
}

function syncControls(): void {
  document.documentElement.dataset.colorScheme = config.scheme;
  input('game-url').value = config.gameUrl;
  input('app-slug').value = config.slug;
  ($('device') as HTMLSelectElement).value = config.device;
  ($('scheme') as HTMLSelectElement).value = config.scheme;
  for (const r of radios('signed-in')) r.checked = (r.value === 'yes') === config.signedIn;
  for (const r of radios('host')) r.checked = r.value === config.host;
  for (const r of radios('scope')) r.checked = config.scopes.includes(r.value);
  input('username').value = config.username;
  input('supporter').checked = config.supporter;
  input('fill-boards').checked = config.fillBoards;
  input('push-reachable').checked = config.pushReachable;
  ($('delay') as HTMLSelectElement).value = String(config.delay);
  input('initial-state').value = config.initialState;
  ($('daily-content') as HTMLTextAreaElement).value = config.dailyContent;
  ($('visit-lines') as HTMLTextAreaElement).value = config.visitLines;
  ($('wallet-items') as HTMLTextAreaElement).value = config.walletItems;
}

function readControls(): void {
  config.gameUrl = input('game-url').value.trim();
  config.slug = input('app-slug').value.trim() || 'my-game';
  config.device = ($('device') as HTMLSelectElement).value as Device;
  config.scheme = ($('scheme') as HTMLSelectElement).value as Config['scheme'];
  config.signedIn = radios('signed-in').some((r) => r.checked && r.value === 'yes');
  config.host = (radios('host').find((r) => r.checked)?.value ?? 'web') as HostKind;
  config.scopes = radios('scope').filter((r) => r.checked).map((r) => r.value);
  config.username = input('username').value;
  config.supporter = input('supporter').checked;
  config.fillBoards = input('fill-boards').checked;
  config.pushReachable = input('push-reachable').checked;
  config.delay = Number(($('delay') as HTMLSelectElement).value) || 0;
  config.initialState = input('initial-state').value;
  config.visitLines = ($('visit-lines') as HTMLTextAreaElement).value;
  document.documentElement.dataset.colorScheme = config.scheme;
  saveConfig();
}

function bind(): void {
  $('load-form').addEventListener('submit', (event) => {
    event.preventDefault();
    readControls();
    loadGame();
  });
  $('reload').addEventListener('click', () => {
    readControls();
    loadGame();
  });
  for (const id of ['device', 'scheme']) {
    $(id).addEventListener('change', () => {
      readControls();
      if (hostFrame.src) loadGame();
    });
  }
  // Settings the fake reads on every call apply at once; the rest (who the
  // player is, the capability list) are in `init` and need a reload.
  for (const id of ['fill-boards', 'push-reachable', 'delay', 'visit-lines']) {
    $(id).addEventListener('change', readControls);
  }
  for (const r of radios('scope')) r.addEventListener('change', readControls);

  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-lifecycle]')) {
    b.addEventListener('click', () => sendLifecycle(b.dataset.lifecycle!));
  }

  for (const tab of document.querySelectorAll<HTMLButtonElement>('.tab')) {
    tab.addEventListener('click', () => {
      for (const other of document.querySelectorAll<HTMLButtonElement>('.tab')) {
        other.setAttribute('aria-selected', String(other === tab));
      }
      for (const panel of document.querySelectorAll<HTMLElement>('.tab-panel')) {
        panel.hidden = panel.dataset.panel !== tab.dataset.tab;
      }
    });
  }

  $('apply-content').addEventListener('click', () => {
    const text = ($('daily-content') as HTMLTextAreaElement).value;
    try {
      parseDaily(text);
      config.dailyContent = text;
      saveConfig();
      $('content-error').textContent = '';
      toast('Daily content updated.');
    } catch (error) {
      $('content-error').textContent = error instanceof Error ? error.message : String(error);
    }
  });

  $('apply-wallet').addEventListener('click', () => {
    const text = ($('wallet-items') as HTMLTextAreaElement).value;
    try {
      parseWallet(text);
      config.walletItems = text;
      saveConfig();
      $('wallet-error').textContent = '';
      toast('Clover catalog updated.');
    } catch (error) {
      $('wallet-error').textContent = error instanceof Error ? error.message : String(error);
    }
  });
  $('earn-clover').addEventListener('click', () => {
    platform.earnClover(CLOVER_PER_QUEST);
    toast(`The player finished a quest: +${CLOVER_PER_QUEST} clover.`);
    saveState();
    renderData();
  });

  const from = $('friend-from') as HTMLSelectElement;
  from.replaceChildren(...FRIENDS.map((f) => {
    const option = el('option', { text: f.username });
    option.value = f.uuid;
    return option;
  }));
  const friend = () => FRIENDS.find((f) => f.uuid === from.value) ?? FRIENDS[0]!;
  const kind = () => {
    const value = input('friend-kind').value.trim();
    if (!/^[a-z0-9-]{1,32}$/.test(value)) {
      toast('Kind must be 1–32 lowercase letters, digits or dashes.');
      return null;
    }
    return value;
  };
  $('receive-gift').addEventListener('click', () => {
    const k = kind();
    if (!k) return;
    const message = input('friend-message').value.trim();
    platform.receiveGift(friend(), k, message || null, input('friend-counts').checked);
    toast(`${friend().username} sent the player a ${k}. It's in gifts.inbox().`);
    saveState();
    renderData();
  });
  $('receive-visit').addEventListener('click', () => {
    const k = kind();
    if (!k) return;
    platform.receiveVisit(friend(), k, input('friend-counts').checked, input('friend-note').value);
    toast(`The player's bell: ${visitLine(visitLines(), k, friend().username)}`);
    saveState();
    renderData();
  });

  $('clear-saves').addEventListener('click', () => {
    platform.state.storage = {};
    for (const [key] of guestSaves()) localStorage.removeItem(GUEST_PREFIX(config.slug) + key);
    saveState();
    renderData();
  });
  $('reset').addEventListener('click', () => {
    // This page and oddsrabbit.com are one site, so the game's storage here is
    // the same copy it uses when this browser plays it on OddsRabbit. A link
    // can open this page on any game (?gameUrl=), so the dialog names the
    // game's address and says so.
    const buildClearUrl = clearDataUrl(config.gameUrl);
    const clearUrl = framed ? null : buildClearUrl;
    const ownStorage = clearUrl
      ? `Anything ${new URL(clearUrl).host} saved in this browser without the SDK (localStorage, IndexedDB) is cleared too, including saves from playing it on OddsRabbit in this browser. Nothing is removed for other players.`
      : buildClearUrl
        ? 'This page is inside another page, so anything the game saved in the browser itself is kept. Open the playground in its own tab to clear that too.'
        : "A game served from your own machine keeps what it saves in the browser itself: clear that in your browser's developer tools.";
    openDialog('Reset all test data?', [
      el('p', { text: `Saves, scores, matches, reminders, gifts, visits, submissions, clover and purchases for "${config.slug}" are removed.` }),
      el('p', { text: ownStorage }),
    ], [
      { label: 'Cancel', onClick: () => undefined },
      {
        label: 'Reset',
        primary: true,
        onClick: () => {
          platform.state = emptyState();
          writeStore(MATCHES_KEY(config.slug), { matches: [] });
          for (const [key] of guestSaves()) localStorage.removeItem(GUEST_PREFIX(config.slug) + key);
          saveState();
          if (clearUrl) void clearGameStorage(clearUrl).then(loadGame);
          else loadGame();
        },
      },
    ]);
  });
  $('check-storage').addEventListener('click', () => {
    if (!hostReady) {
      toast('Load the game first.');
      return;
    }
    checkBrowserStorage();
  });

  const verbs = $('error-verb') as HTMLSelectElement;
  verbs.replaceChildren(...SIMULATED.map((v) => {
    const option = el('option', { text: v });
    option.value = v;
    return option;
  }));
  $('error-codes').replaceChildren(...[...new Set(KNOWN_CODES)].map((code) => {
    const option = el('option');
    option.value = code;
    return option;
  }));
  $('add-error').addEventListener('click', () => {
    const code = input('error-code').value.trim();
    if (!/^[a-z]+\/[a-z0-9-]+$/.test(code)) {
      toast('Codes look like area/name, e.g. gifts/too-many.');
      return;
    }
    errorRules = [
      ...errorRules.filter((r) => r.verb !== verbs.value),
      { verb: verbs.value, code, mode: ($('error-mode') as HTMLSelectElement).value as ErrorRule['mode'] },
    ];
    writeStore(ERRORS_KEY, errorRules);
    renderErrorRules();
  });

  input('log-filter').addEventListener('input', renderLog);
  $('clear-log').addEventListener('click', () => {
    log.length = 0;
    renderLog();
  });

  const as = $('match-as') as HTMLSelectElement;
  as.replaceChildren(...everyone().filter((p) => p.uuid !== player()?.uuid).map((p) => {
    const option = el('option', { text: p.username });
    option.value = p.uuid;
    return option;
  }));
  $('match-open-as').addEventListener('click', () => {
    if (!config.gameUrl) {
      toast('Load the game first.');
      return;
    }
    const person = everyone().find((p) => p.uuid === as.value);
    if (person) openTabAs(person);
  });

  $('back-button').addEventListener('click', () => toast('The app would close the game here.'));
  window.addEventListener('resize', fitDevice);
}

syncControls();
if (asFriend) {
  document.title = `${asFriend.username} · ${document.title}`;
  $('playing-as').textContent = `Playing as ${asFriend.username}`;
  $('playing-as').hidden = false;
  for (const id of ['username', 'supporter']) input(id).disabled = true;
  for (const r of radios('signed-in')) r.disabled = true;
}
bind();
renderErrorRules();
renderData();
renderBrowserStorage();
setInterval(deliver, 15_000);
setInterval(syncStatusBar, 500);
if (config.gameUrl) loadGame();

// Exposed for a console session: `playground.platform.state`.
(window as unknown as { playground: unknown }).playground = {
  get platform() {
    return platform;
  },
  get hostReady() {
    return hostReady;
  },
};
