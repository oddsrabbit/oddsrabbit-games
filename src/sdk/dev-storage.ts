/**
 * What a game keeps in the browser on its own origin, outside OddsRabbit
 * storage. For the playground only.
 *
 * The playground (apps.oddsrabbit.com) can't see a game's localStorage or
 * IndexedDB: those belong to the game's origin (<slug>.oddsrabbitgames.com,
 * or a developer's localhost). The SDK runs on that origin, so it looks for
 * the playground: the host sends `oddsrabbit-dev-storage` and the SDK answers
 * with names and sizes, never values. Clearing that storage on reset is the
 * playground's own job (clearGameStorage, through Clear-Site-Data).
 *
 * Only the host passes these on, and only for a game loaded through
 * `?gameUrl=` (the playground); the games page and the app never do. Here the
 * SDK answers its parent frame only. A game can still fake its own answer:
 * this helps a reviewer, it doesn't prove anything.
 *
 * The listener is in every game's SDK, in production too, on purpose: the SDK
 * is the only code on the game's origin, and the playground loads a game's
 * real build. It costs a message listener that the production host never
 * calls.
 */

export const DEV_STORAGE_REQUEST = 'oddsrabbit-dev-storage';
export const DEV_STORAGE_REPORT = 'oddsrabbit-dev-storage-report';

export type StorageArea =
  | 'localStorage'
  | 'sessionStorage'
  | 'indexedDB'
  | 'cacheStorage'
  | 'cookie'
  | 'fileSystem'
  | 'serviceWorker';

export interface StorageEntry {
  area: StorageArea;
  name: string;
  /** Characters in the key and value, for Web Storage; absent elsewhere. */
  size?: number;
}

export interface StorageReport {
  entries: StorageEntry[];
  /** Areas that couldn't be read, and why. */
  problems: string[];
}

export interface DevStorageReportMessage {
  type: typeof DEV_STORAGE_REPORT;
  /** The request's id. */
  id: string;
  report: StorageReport;
}

const MAX_ENTRIES = 200;
const MAX_NAME = 200;
const MAX_PROBLEMS = 20;
const MAX_PROBLEM = 300;

function shorten(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function errorText(error: unknown): string {
  return shorten(error instanceof Error ? error.message : String(error), MAX_PROBLEM - 50);
}

function entry(area: StorageArea, name: string, size?: number): StorageEntry {
  const short = shorten(name, MAX_NAME);
  return size === undefined ? { area, name: short } : { area, name: short, size };
}

function webStorage(area: 'localStorage' | 'sessionStorage', out: StorageEntry[], problems: string[]): void {
  try {
    const store = window[area];
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (key === null) continue;
      out.push(entry(area, key, key.length + (store.getItem(key)?.length ?? 0)));
    }
  } catch (error) {
    problems.push(`${area}: ${errorText(error)}`);
  }
}

/** The origin-private file system, which `navigator.storage` types leave out. */
interface DirectoryHandle {
  keys(): AsyncIterable<string>;
}

function fileSystemRoot(): Promise<DirectoryHandle> | null {
  const storage = navigator.storage as unknown as { getDirectory?: () => Promise<DirectoryHandle> } | undefined;
  return typeof storage?.getDirectory === 'function' ? storage.getDirectory() : null;
}

function cookieNames(): string[] {
  return document.cookie
    .split(';')
    .map((part) => part.split('=')[0]!.trim())
    .filter(Boolean);
}

/** Names and sizes of everything the game keeps on its origin. */
export async function inspectStorage(): Promise<StorageReport> {
  const entries: StorageEntry[] = [];
  const problems: string[] = [];
  webStorage('localStorage', entries, problems);
  webStorage('sessionStorage', entries, problems);

  try {
    if (typeof indexedDB.databases === 'function') {
      for (const db of await indexedDB.databases()) {
        if (db.name) entries.push(entry('indexedDB', db.name));
      }
    } else {
      problems.push("indexedDB: this browser can't list databases. Try Chrome.");
    }
  } catch (error) {
    problems.push(`indexedDB: ${errorText(error)}`);
  }

  try {
    if (typeof caches !== 'undefined') {
      for (const name of await caches.keys()) entries.push(entry('cacheStorage', name));
    }
  } catch (error) {
    problems.push(`cacheStorage: ${errorText(error)}`);
  }

  try {
    for (const name of cookieNames()) entries.push(entry('cookie', name));
  } catch (error) {
    problems.push(`cookie: ${errorText(error)}`);
  }

  try {
    const root = await fileSystemRoot();
    if (root) for await (const name of root.keys()) entries.push(entry('fileSystem', name));
  } catch (error) {
    problems.push(`fileSystem: ${errorText(error)}`);
  }

  try {
    if (navigator.serviceWorker) {
      for (const registration of await navigator.serviceWorker.getRegistrations()) {
        entries.push(entry('serviceWorker', registration.scope));
      }
    }
  } catch (error) {
    problems.push(`serviceWorker: ${errorText(error)}`);
  }

  if (entries.length > MAX_ENTRIES) {
    problems.push(`${entries.length - MAX_ENTRIES} more entries not shown.`);
    entries.length = MAX_ENTRIES;
  }
  return { entries, problems };
}

function framed(): boolean {
  return typeof window !== 'undefined' && window.parent !== window;
}

function send(message: DevStorageReportMessage): void {
  window.parent.postMessage(message, '*');
}

/** Answers the host's inspect requests. */
export function listenForInspect(): void {
  if (!framed()) return;
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return;
    const data = event.data as { type?: unknown; id?: unknown } | null;
    if (!data || data.type !== DEV_STORAGE_REQUEST || typeof data.id !== 'string') return;
    const id = data.id;
    void inspectStorage().then((report) => send({ type: DEV_STORAGE_REPORT, id, report }));
  });
}

/** Whether a message from the game is a storage report (checked by the host). */
export function isDevStorageReport(data: unknown): data is DevStorageReportMessage {
  if (!data || typeof data !== 'object') return false;
  const m = data as Partial<DevStorageReportMessage>;
  return m.type === DEV_STORAGE_REPORT && typeof m.id === 'string' && isReport(m.report);
}

function isReport(value: unknown): value is StorageReport {
  if (!value || typeof value !== 'object') return false;
  const r = value as Partial<StorageReport>;
  // The lengths allow the "…" that shorten() adds.
  return Array.isArray(r.entries) && r.entries.length <= MAX_ENTRIES
    && r.entries.every((e) => !!e && typeof e === 'object'
      && typeof e.area === 'string' && e.area.length <= 32
      && typeof e.name === 'string' && e.name.length <= MAX_NAME + 1
      && (e.size === undefined || typeof e.size === 'number'))
    && Array.isArray(r.problems) && r.problems.length <= MAX_PROBLEMS
    && r.problems.every((p) => typeof p === 'string' && p.length <= MAX_PROBLEM);
}
