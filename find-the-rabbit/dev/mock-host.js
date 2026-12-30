// A stand-in host for trying the game locally: `npm run dev` puts this where
// the real SDK would be. A signed-in player ("you"), storage and rows kept in
// this browser, a board of made-up players, and the server's own rule that a
// finish is timed from its start row. Nothing leaves the browser.
//
//   ?user=0     signed out          ?fail=1   every score write fails
//   ?reset=1    forget everything first        ?lost=1   a finish is saved, but the first answer is lost
(function () {
  const q = new URLSearchParams(location.search);
  const KEY = (k) => 'mockhost:' + k;
  if (q.get('reset') === '1') for (const k of Object.keys(localStorage)) if (/^(mockhost|find-the-rabbit):/.test(k)) localStorage.removeItem(k);
  // As the server sends them: UTC, without saying so.
  const stamp = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
  let lost = q.get('lost') === '1';
  const NAMES = ['bunbun', 'clover_k', 'mochi_lop', 'hopscotch', 'thumper22', 'velvet.rex', 'dandelion', 'pipsqueak', 'binky_queen', 'flopsy', 'nibbles', 'cottontail'];
  const score = (seconds) => Math.round(600000 / (60 + seconds));
  const person = (name, i, value) => ({ uuid: 'p' + i, username: name, avatar: null, metadata: null, score: value, createdAt: stamp(Date.now() - i * 3600e3), likes: 0 });
  const row = (key) => JSON.parse(localStorage.getItem(KEY('row:' + key)) || 'null');
  const me = q.get('user') === '0' ? null : { uuid: 'me', username: 'you' };
  function board(key) {
    // Two of them have started and not finished.
    const list = NAMES.map((n, i) => person(n, i, i > 9 ? 0 : score(18 + i * 7.3)));
    const mine = me && row(key);
    if (mine) list.push({ ...person('you', 0, mine.score), uuid: 'me', createdAt: mine.createdAt });
    return list.sort((a, b) => b.score - a.score);
  }
  const later = (v) => new Promise((r) => setTimeout(() => r(v), 200));
  const no = (code) => new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error(code), { code })), 200));

  window.OddsRabbit = {
    whenReady: () => later(),
    user: me,
    capabilities: { has: (c) => (c === 'actions.requestSignIn' ? !me : true) },
    storage: {
      get: (k) => Promise.resolve(localStorage.getItem(KEY(k))),
      set: (k, v) => Promise.resolve(localStorage.setItem(KEY(k), v)),
    },
    scores: {
      submit({ roundKey, score: value }) {
        if (q.get('fail') === '1') return no('network');
        const mine = row(roundKey);
        if (value > 0 && !mine) return no('scores/search-not-started');
        if (value > 0 && mine.score > 0) return no('scores/already-submitted');
        if (!mine || value > mine.score) localStorage.setItem(KEY('row:' + roundKey), JSON.stringify({ score: value, createdAt: mine ? mine.createdAt : stamp(Date.now()) }));
        console.info('mock host: submitted', roundKey, value);
        if (value > 0 && lost) {
          lost = false;
          return no('network');
        }
        return later();
      },
      top: ({ roundKey, limit }) => later(board(roundKey).slice(0, limit || 100)),
      friends: ({ roundKey }) => later(board(roundKey).filter((r, i) => r.uuid === 'me' || i % 3 === 0)),
      distribution: ({ roundKey }) => later(board(roundKey).map((r) => ({ score: r.score, count: 1 }))),
      rank({ roundKey }) {
        const list = board(roundKey);
        const i = list.findIndex((r) => r.uuid === 'me');
        return later(i < 0 ? null : { rank: i + 1, total: list.length, entry: list[i] });
      },
      season: ({ period }) => later({
        period, metric: 'sum', puzzleDays: 31, qualifyingDays: null,
        entries: NAMES.map((n, i) => ({ uuid: 'p' + i, username: n, avatar: null, value: 61200 - i * 4100, daysPlayed: 12 - Math.floor(i / 2), average: 5100 - i * 90, streak: 5, isSelf: false })),
      }),
      seasonRank: () => later(null),
    },
    actions: { haptic: () => Promise.resolve(), share: () => Promise.resolve(), requestSignIn: () => Promise.resolve() },
  };
})();
