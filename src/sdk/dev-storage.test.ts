import assert from 'node:assert/strict';
import test from 'node:test';

import { DEV_STORAGE_REPORT, inspectStorage, isDevStorageReport } from './dev-storage';

class FakeStorage {
  private items = new Map<string, string>();
  get length(): number {
    return this.items.size;
  }
  key(i: number): string | null {
    return [...this.items.keys()][i] ?? null;
  }
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

/** A browser origin's storage: Web Storage, IndexedDB, Cache Storage and cookies. */
function fakeOrigin() {
  const local = new FakeStorage();
  const session = new FakeStorage();
  const databases = new Set<string>();
  const cacheNames = new Set<string>();
  const cookies = new Map<string, string>();

  const indexedDB = {
    databases: async () => [...databases].map((name) => ({ name, version: 1 })),
  };
  const caches = {
    keys: async () => [...cacheNames],
  };
  const document = {
    get cookie() {
      return [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    set cookie(value: string) {
      const [name, v] = value.split(';')[0]!.split('=');
      cookies.set(name!.trim(), v ?? '');
    },
  };

  const globals: Record<string, unknown> = {
    window: { localStorage: local, sessionStorage: session },
    localStorage: local,
    sessionStorage: session,
    indexedDB,
    caches,
    document,
    navigator: {},
  };
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries(globals)) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  const restore = () => {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete (globalThis as Record<string, unknown>)[name];
    }
  };
  return { local, session, databases, cacheNames, document, restore };
}

test('lists what a game keeps in the browser, names and sizes only', async () => {
  const origin = fakeOrigin();
  try {
    origin.local.setItem('best', '2048');
    origin.session.setItem('tab', 'x');
    origin.databases.add('/idbfs');
    origin.cacheNames.add('UnityCache');
    origin.document.cookie = 'seen=1';
    const report = await inspectStorage();
    assert.deepEqual(report.entries, [
      { area: 'localStorage', name: 'best', size: 8 },
      { area: 'sessionStorage', name: 'tab', size: 4 },
      { area: 'indexedDB', name: '/idbfs' },
      { area: 'cacheStorage', name: 'UnityCache' },
      { area: 'cookie', name: 'seen' },
    ]);
    assert.deepEqual(report.problems, []);
    assert.equal(JSON.stringify(report).includes('2048'), false, 'values never leave the game');
  } finally {
    origin.restore();
  }
});

test('the host relays only well-formed reports', () => {
  const report = { entries: [{ area: 'localStorage', name: 'best', size: 8 }], problems: [] };
  assert.equal(isDevStorageReport({ type: DEV_STORAGE_REPORT, id: 'a', report }), true);
  assert.equal(isDevStorageReport({ type: DEV_STORAGE_REPORT, id: null, report }), false);
  assert.equal(isDevStorageReport({ type: 'response', id: 'a', report }), false);
  assert.equal(isDevStorageReport({ type: DEV_STORAGE_REPORT, id: 7, report }), false);
  assert.equal(isDevStorageReport({ type: DEV_STORAGE_REPORT, id: 'a', report: { entries: [{ name: 1 }], problems: [] } }), false);
  const tooMany = { entries: Array.from({ length: 201 }, () => report.entries[0]), problems: [] };
  assert.equal(isDevStorageReport({ type: DEV_STORAGE_REPORT, id: 'a', report: tooMany }), false);
  const longName = { entries: [{ area: 'localStorage', name: 'x'.repeat(500) }], problems: [] };
  assert.equal(isDevStorageReport({ type: DEV_STORAGE_REPORT, id: 'a', report: longName }), false);
  const longProblem = { entries: [], problems: ['x'.repeat(5000)] };
  assert.equal(isDevStorageReport({ type: DEV_STORAGE_REPORT, id: 'a', report: longProblem }), false);
  const manyProblems = { entries: [], problems: Array.from({ length: 21 }, () => 'p') };
  assert.equal(isDevStorageReport({ type: DEV_STORAGE_REPORT, id: 'a', report: manyProblems }), false);
});

test('a long key is shortened to a size the host accepts', async () => {
  const origin = fakeOrigin();
  try {
    origin.local.setItem('k'.repeat(500), 'v');
    const report = await inspectStorage();
    assert.equal(report.entries[0]!.name.length, 201);
    assert.equal(isDevStorageReport({ type: DEV_STORAGE_REPORT, id: 'a', report }), true);
  } finally {
    origin.restore();
  }
});
