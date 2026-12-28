// The screens every match game shares: your games, a new game, waiting for
// players, a match, its result and the next one. A game supplies its board and
// its words (MatchGame, types.ts) and calls startMatchGame().
//
// Every position on screen comes from the server's per-viewer MatchView. A move
// goes to the server, which answers with the new view or a reason.

import type { MatchLastMove, MatchPlayer, MatchSummary, MatchView, OddsRabbitGlobal } from '../sdk/sdk';
import { canChat, createChat } from './chat';
import { createLocalGames } from './computer';
import { createDialogs } from './dialog';
import { avatar, button, clear, el, find, reducedMotion } from './dom';
import { frameHtml } from './frame';
import { createInvitePicker, fetchInvitable } from './invite';
import type { AnyMatch, MatchBoard, MatchGame } from './types';
import {
  activeCount, ago, at, byNewest, CLAIM_AFTER_MS, daysText, errorCode, errorText, hostOf, invitedOthers,
  isChallenge, isDone, isMine, isOut, meIn, nameOf, NUDGE_AFTER_MS, opponentNames, opponentsOf, parseJoinCode,
  playerAt, plural, recordOf, resultOf, seatsMissing, seriesText, waitedMs, waitingOn,
} from './words';

const LIST_POLL_MS = 20_000;
const JOIN_STASH_MS = 24 * 3600 * 1000;
/** `quick`, `join` and `rematch` have no limit in the SDK: past this, let the player act again. */
const ANSWER_LIMIT_MS = 40_000;
/** With this many games already waiting, the result card points at those first. */
const BUSY = 3;
const RESULT_LABEL = { won: 'Won', lost: 'Lost', draw: 'Draw', resigned: 'Resigned', closed: 'Closed' } as const;
const RESULT_CLASS = { won: 'is-up', lost: 'is-down', draw: 'is-even', resigned: 'is-down', closed: 'is-even' } as const;

type Screen = 'list' | 'choose' | 'new' | 'computer' | 'match';

export async function startMatchGame(game: MatchGame, root: HTMLElement = document.body): Promise<void> {
  const sdk = (window as { OddsRabbit?: OddsRabbitGlobal }).OddsRabbit;
  if (!sdk) {
    root.appendChild(el('p', 'fatal', 'This game needs to run inside the OddsRabbit app or website.'));
    return;
  }
  const OR = sdk;
  const holder = el('div');
  holder.innerHTML = frameHtml(game); // our own fixed page
  root.append(...holder.childNodes);

  const slug = (() => {
    const last = location.pathname.split('/').filter((p) => p && !/\.html?$/.test(p)).at(-1);
    return last && /^[a-z0-9-]{1,64}$/.test(last) ? last : game.id;
  })();
  const JOIN_STASH = `match.${slug}.joinCode`;
  const inviteUrl = (code: string): string => `https://www.oddsrabbit.com/games/${slug}/?target=join&code=${code}`;

  const screens: Record<Screen, HTMLElement> = {
    list: find('.screen-list'),
    choose: find('.screen-choose'),
    new: find('.screen-new'),
    computer: find('.screen-computer'),
    match: find('.screen-match'),
  };
  const listBody = find('.match-list');
  const listStatus = find('.list-status');
  const controls = find('.game-controls');
  const over = find('.game-over');
  const rematchButton = find<HTMLButtonElement>('.rematch-button');
  const createButton = find<HTMLButtonElement>('.create-button');

  let screen: Screen = 'list';
  let rows: MatchSummary[] = [];
  let listSignature = '';
  let match: MatchView | null = null;
  let stopWatch: (() => void) | null = null;
  let board: MatchBoard | null = null;
  let sending = false;
  /** One request that starts or joins a game at a time. */
  let busy = false;
  let answering = false;
  /** The result card is put away to look at the board. */
  let reviewing = false;
  let shownPly = -1;
  let spot: { uuid: string; version: number; view: MatchView | null } | null = null;
  let spotLoading = '';
  let flipTimer: ReturnType<typeof setInterval> | undefined;
  const nudged = new Map<string, number>();

  // ---- saying things

  const toastNode = find('.toast');
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function toast(text: string, isError = false): void {
    toastNode.textContent = text;
    toastNode.classList.toggle('is-error', isError);
    toastNode.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastNode.hidden = true; }, 3200);
  }
  const fail = (error: unknown, fallback: string): void => {
    console.warn(`[${slug}]`, error);
    toast(errorText(error, fallback), true);
  };
  const haptic = (kind: 'light' | 'medium' | 'success' | 'error'): void => {
    OR.actions.haptic(kind).catch(() => undefined);
  };

  await OR.whenReady();
  document.documentElement.setAttribute('data-theme', OR.colorScheme === 'dark' ? 'dark' : 'light');

  const dialogs = createDialogs();
  const chat = createChat(
    OR, dialogs,
    { toast, hideToast: () => { toastNode.hidden = true; }, haptic: () => haptic('light') },
    game.quickReplies ?? ['Good game!', 'Nice move!', 'Your move 👀', '👍']
  );
  const picker = createInvitePicker(OR, game, toast);
  const has = (verb: string): boolean => OR.capabilities.has(verb);

  /** Games with people: needs an account and a host with the matches verbs. */
  const online = has('matches.get') && !!OR.user;
  const local = game.computer
    ? createLocalGames(game.computer, {
        gameId: game.id,
        key: `match.${slug}.computer.${OR.user?.uuid ?? 'guest'}`,
        adopt: OR.user ? `match.${slug}.computer.guest` : undefined,
        me: OR.user ? { uuid: OR.user.uuid, username: OR.user.username, avatar: OR.user.avatar } : null,
        storage: (() => { try { return localStorage; } catch { return null; } })(),
      })
    : null;
  const isLocal = (m: { matchUuid: string }): boolean => !!local?.has(m.matchUuid);
  /** `OR.matches`, with games against the computer answered here. */
  const matches = {
    list: async (): Promise<MatchSummary[]> => [
      ...(online ? await OR.matches.list({ status: 'all', limit: 100 }) : []),
      ...(local?.list() ?? []),
    ],
    get: async (matchUuid: string): Promise<MatchView> =>
      local?.has(matchUuid) ? local.get(matchUuid) : OR.matches.get({ matchUuid }),
    move: async (m: MatchView, move: Record<string, unknown>): Promise<MatchView> =>
      local && isLocal(m) ? local.move(m.matchUuid, move) : OR.matches.move({ matchUuid: m.matchUuid, version: m.version, move }),
    resign: async (matchUuid: string): Promise<MatchView> =>
      local?.has(matchUuid) ? local.resign(matchUuid) : OR.matches.resign({ matchUuid }),
    watch: (matchUuid: string, onView: (view: MatchView) => void): (() => void) =>
      local?.has(matchUuid) ? local.watch(matchUuid, onView) : OR.matches.watch(matchUuid, onView, { followRematch: true }),
  };

  function showScreen(name: Screen): void {
    screen = name;
    for (const key of Object.keys(screens) as Screen[]) screens[key].hidden = key !== name;
    document.documentElement.setAttribute('data-screen', name);
    if (name !== 'match') {
      stopWatch?.();
      stopWatch = null;
      chat.stop();
      stopFlipping();
      match = null;
      return;
    }
    // A hidden board measures 0×0, so it's sized once the screen is up.
    board?.resize?.();
    requestAnimationFrame(() => board?.resize?.());
  }

  // ---- your games

  function loadList(quiet = false): Promise<void> {
    if (!quiet) listStatus.textContent = 'Loading…';
    return matches.list().then(
      (next) => {
        rows = next;
        listStatus.textContent = '';
        renderList();
      },
      (error: unknown) => {
        if (!quiet) listStatus.textContent = errorText(error, 'Couldn’t load your games.');
        if (!local) return;
        // Games against the computer don't need the server.
        rows = [...rows.filter((m) => !isLocal(m)), ...local.list()];
        renderList();
      }
    );
  }

  function setListMode(mode: 'landing' | 'games' | 'none'): void {
    find('.hero').hidden = mode !== 'landing';
    find('.list-band').hidden = mode !== 'games';
    find('.list-sheet').hidden = mode !== 'games';
    screens.list.classList.toggle('has-games', mode === 'games');
    screens.list.classList.toggle('is-bare', mode === 'none');
  }

  function renderList(): void {
    const sorted = [...rows].sort(byNewest);
    setListMode(sorted.length ? 'games' : 'landing');
    renderRecord();
    // A poll with nothing new must not throw away the player's scroll. The ages
    // are in here so "4m" becomes "5m"; a chat message moves no version.
    const signature = sorted
      .map((m) => [m.matchUuid, m.version, ago(m.updatedAt), ago(m.turnStartedAt), m.chatUnread].join())
      .join(';');
    if (signature === listSignature && listBody.firstChild) return;
    listSignature = signature;

    const people = sorted.filter((m) => !isLocal(m));
    const mine = people.filter(isMine);
    const scroll = listBody.scrollTop;
    clear(listBody);
    if (mine[0]) {
      listBody.appendChild(renderSpotlight(mine[0], mine.length));
      loadSpotlight(mine[0]);
    }
    const group = (title: string, found: MatchSummary[], draw: (m: MatchSummary) => HTMLElement): void => {
      if (!found.length) return;
      listBody.appendChild(el('h2', 'group-title', title));
      found.forEach((m) => listBody.appendChild(draw(m)));
    };
    group('Challenges', people.filter(isChallenge), renderChallenge);
    group('Also your move', mine.slice(1), renderRow);
    group('Their move', people.filter((m) => m.status === 'active' && !m.isMyTurn && !isOut(m)), renderRow);
    group('Waiting for players', people.filter((m) => m.status === 'lobby' && !isChallenge(m)), renderRow);
    group('Against the computer', sorted.filter(isLocal), renderRow);
    group('Finished', people.filter(isDone), renderResult);
    listBody.scrollTop = scroll;
  }

  function renderRecord(): void {
    const node = find('.record');
    const r = recordOf(rows.filter((m) => !isLocal(m)));
    node.hidden = !r;
    if (!r) return;
    clear(node);
    node.append('Record ', el('b', '', `${r.won}–${r.lost}${r.drawn ? `–${r.drawn}` : ''}`));
    node.setAttribute(
      'aria-label',
      `${plural(r.won, 'win')}, ${plural(r.lost, 'loss', 'losses')}${r.drawn ? `, ${plural(r.drawn, 'draw')}` : ''}`
    );
  }

  /** The last move in words: the game's own, or the two every game shares. */
  function lastMoveText(m: AnyMatch): string | null {
    const last: MatchLastMove | null = m.lastMove;
    if (!last || m.status === 'lobby') return null;
    const who = nameOf(playerAt(m, last.seat));
    if (last.move.type === 'claim') return `${who} stopped playing`;
    return game.moveText?.(m, who) ?? null;
  }

  function faces(m: AnyMatch): HTMLElement {
    const wrap = el('span', 'match-faces');
    const others = opponentsOf(m);
    (others.length ? others : m.players).slice(0, 3).forEach((p) => wrap.appendChild(avatar(p.username, p.avatar)));
    return wrap;
  }

  /** The age and unread chat, at the end of a row. */
  function side(m: MatchSummary): HTMLElement {
    const node = el('span', 'match-side');
    node.appendChild(el('span', 'match-when', ago(m.updatedAt)));
    if (isMine(m)) node.appendChild(el('span', 'badge', 'Play'));
    if (canChat(OR) && m.chatUnread) node.appendChild(el('span', 'row-chat', `${m.chatUnread > 9 ? '9+' : m.chatUnread} new`));
    return node;
  }

  function openButton(m: MatchSummary, className: string): HTMLButtonElement {
    const node = button(className, '', () => {
      if (node.classList.contains('is-busy')) return;
      node.classList.add('is-busy');
      openMatch(m.matchUuid).then(() => node.classList.remove('is-busy'));
    });
    return node;
  }

  function rowText(m: MatchSummary): string {
    if (m.status === 'lobby') {
      if (m.matchmaking) return 'Looking for an opponent…';
      const asked = invitedOthers(m);
      return asked.length ? `Waiting for ${asked.map((p) => at(p)).join(', ')} to accept` : 'Open it to share the link';
    }
    const waited = waitedMs(m);
    if (waited !== null && waited >= NUDGE_AFTER_MS) return `Waiting on ${at(waitingOn(m))} for ${daysText(waited)}`;
    return lastMoveText(m) ?? (m.isMyTurn ? 'You go first' : 'They go first');
  }

  function matchRow(m: MatchSummary, title: string, detail: string): HTMLElement {
    const row = el('div', `match-row${isMine(m) ? ' is-mine' : ''}`);
    const open = openButton(m, 'match-open');
    const text = el('span', 'match-text');
    text.append(el('span', 'match-names', title), el('span', 'match-detail', detail));
    open.append(faces(m), text, side(m));
    open.setAttribute('aria-label', `${title}. ${detail}. Last activity ${ago(m.updatedAt, true)}.`);
    row.appendChild(open);
    return row;
  }

  function renderRow(m: MatchSummary): HTMLElement {
    const row = matchRow(m, opponentNames(m), rowText(m));
    if (canNudge(m)) {
      const node = button('row-nudge', nudgedLately(m) ? 'Nudged' : 'Nudge', () => {
        node.disabled = true;
        nudge(m).then(() => {
          node.disabled = nudgedLately(m);
          node.textContent = node.disabled ? 'Nudged' : 'Nudge';
        });
      });
      node.disabled = nudgedLately(m);
      node.setAttribute('aria-label', `Nudge ${at(waitingOn(m))}`);
      row.appendChild(node);
    }
    return row;
  }

  function renderChallenge(m: MatchSummary): HTMLElement {
    const row = matchRow(
      m, `${at(hostOf(m))} challenged you`,
      `A game of ${game.name}${game.maxSeats > 2 ? ` for ${m.maxPlayers}` : ''}`
    );
    row.classList.add('is-challenge');
    const actions = el('span', 'row-actions');
    actions.append(
      button('primary', 'Accept', () => accept(m)),
      button('subtle', 'Decline', () => decline(m))
    );
    row.appendChild(actions);
    return row;
  }

  function renderResult(m: MatchSummary): HTMLElement {
    const r = resultOf(m);
    const row = openButton(m, 'result-row');
    row.append(
      el('span', `result-label ${RESULT_CLASS[r]}`, RESULT_LABEL[r]),
      el('span', 'result-names', opponentNames(m)),
      el('span', 'result-when', ago(m.updatedAt))
    );
    row.setAttribute('aria-label', `${RESULT_LABEL[r]} against ${opponentNames(m)}. ${ago(m.updatedAt, true)}.`);
    return row;
  }

  /** The game waiting on you, big. Drawn from the row; the preview needs the full view. */
  function renderSpotlight(m: MatchSummary, waiting: number): HTMLElement {
    const view = spot?.uuid === m.matchUuid && spot.version >= m.version ? spot.view : null;
    const card = el('section', 'spotlight');
    card.dataset.uuid = m.matchUuid;
    card.setAttribute('aria-label', `Up next: your move against ${opponentNames(m)}`);
    const head = el('div', 'spot-head');
    const titles = el('div', 'spot-titles');
    titles.append(
      el('span', 'spot-kicker', waiting > 1 ? `Up next · ${waiting} waiting on you` : 'Your move'),
      el('span', 'spot-name', `vs ${opponentNames(m)}`)
    );
    const when = side(m);
    when.querySelector('.badge')?.remove();
    head.append(faces(m), titles, when);
    card.appendChild(head);

    const last = lastMoveText(view ?? m);
    const preview = view ? game.preview?.(view) : null;
    if (view && preview) {
      const body = el('div', 'spot-body');
      const facts = el('div', 'spot-facts');
      if (last) facts.appendChild(el('p', 'spot-last', last));
      const line = game.facts?.(view);
      if (line) facts.appendChild(el('p', 'spot-meta', line));
      body.append(preview, facts);
      card.appendChild(body);
    } else {
      if (game.preview && spotLoading === `${m.matchUuid}@${m.version}`) card.appendChild(el('div', 'spot-body is-loading'));
      if (last) card.appendChild(el('p', 'spot-last', last));
    }
    const play = openButton(m, 'primary spot-play');
    play.textContent = 'Play your move';
    card.appendChild(play);
    return card;
  }

  function loadSpotlight(m: MatchSummary): void {
    const key = `${m.matchUuid}@${m.version}`;
    if (!game.preview || spotLoading === key || (spot?.uuid === m.matchUuid && spot.version >= m.version)) return;
    spotLoading = key;
    OR.matches
      .get({ matchUuid: m.matchUuid })
      .then((view) => { spot = { uuid: view.matchUuid, version: view.version, view }; })
      .catch(() => { spot = { uuid: m.matchUuid, version: m.version, view: null }; })
      .then(() => {
        if (spotLoading === key) spotLoading = '';
        const card = listBody.querySelector<HTMLElement>('.spotlight');
        const row = rows.find((r) => r.matchUuid === m.matchUuid);
        if (row && card?.dataset.uuid === m.matchUuid) card.replaceWith(renderSpotlight(row, rows.filter((r) => isMine(r) && !isLocal(r)).length));
      });
  }

  // ---- starting and joining

  /** Stop waiting for an answer that isn't coming. The request may have landed, so send them to look. */
  function withLimit<T>(request: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        void loadList(true);
        reject({ code: 'bridge/timeout', message: 'No answer. It may still have worked: check your games before trying again.' });
      }, ANSWER_LIMIT_MS);
    });
    return Promise.race([request, limit]).finally(() => clearTimeout(timer));
  }

  /** Run one request that ends in a match, and open it. */
  async function begin(work: () => Promise<MatchView>, failed: string, opened?: (view: MatchView) => void): Promise<boolean> {
    if (busy) return false;
    busy = true;
    try {
      const view = await work();
      haptic('success');
      enterMatch(view);
      opened?.(view);
      return true;
    } catch (error) {
      fail(error, failed);
      return false;
    } finally {
      busy = false;
      if (match?.status === 'finished') renderNext(match);
    }
  }

  const startedText = (view: MatchView): string => (view.isMyTurn ? 'you go first!' : 'they go first.');

  function accept(m: AnyMatch): void {
    void begin(() => withLimit(OR.matches.join({ matchUuid: m.matchUuid })), 'Couldn’t accept the challenge.', (view) => {
      if (view.status === 'active') toast(`Game on — ${startedText(view)}`);
    }).then((ok) => { if (!ok) void loadList(true); });
  }

  function decline(m: AnyMatch): void {
    dialogs.confirm(
      {
        title: 'Decline this challenge?',
        text: `${at(hostOf(m), 'They')} won’t get a notification; the game just closes. To stop challenges from people you don’t follow, turn on “Only People I Follow Can Challenge Me” in your OddsRabbit settings.`,
        confirmLabel: 'Decline',
      },
      () => leaveLobby(m.matchUuid).then(
        (view) => {
          if (view.status !== 'active') return backToList();
          enterMatch(view); // accepted on another device
          toast(alreadyStarted(view));
        },
        (e: unknown) => fail(e, 'Couldn’t decline.')
      )
    );
  }

  function joinByCode(raw: string): void {
    const code = parseJoinCode(raw);
    if (!code) {
      toast('Codes are six letters or digits.', true);
      return;
    }
    listStatus.textContent = `Joining ${code}…`;
    void begin(() => withLimit(OR.matches.join({ joinCode: code })), 'Couldn’t join that table.').then(() => { listStatus.textContent = ''; });
  }

  function openJoinDialog(): void {
    dialogs.open({
      title: 'Join a game',
      prose: true,
      confirmLabel: 'Join',
      build(body, close) {
        body.appendChild(el('p', 'muted', 'Enter the six-character code your friend shared, or paste their invite link.'));
        const input = el('input', 'join-field');
        input.type = 'text';
        input.autocomplete = 'off';
        input.placeholder = 'ABC123';
        input.setAttribute('autocapitalize', 'characters');
        input.setAttribute('aria-label', 'Join code');
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            close(input.value);
          }
        });
        body.appendChild(input);
        return { focus: input, value: () => input.value };
      },
      onClose: (code) => { if (typeof code === 'string' && code) joinByCode(code); },
    });
  }

  const quick = (): void => {
    void begin(() => withLimit(OR.matches.quick({ game: game.id })), 'Couldn’t start looking for an opponent.');
  };

  function create(): void {
    const { invitees, openSeats } = picker.table();
    createButton.disabled = true;
    find('.create-status').textContent = 'Setting up the table…';
    void begin(
      () => OR.matches.create({
        game: game.id,
        maxPlayers: 1 + invitees.length + openSeats,
        invitees: invitees.map((p) => p.uuid),
        open: openSeats > 0,
      }),
      'Couldn’t create the game.',
      // An open seat is only useful once the link is out.
      (view) => { if (view.joinCode) share(); }
    ).then(() => {
      createButton.disabled = false;
      find('.create-status').textContent = '';
    });
  }

  function share(): void {
    const code = match?.joinCode;
    if (!code) return;
    const url = inviteUrl(code);
    OR.actions
      .share({ title: game.name, text: `Play me at ${game.name} on OddsRabbit — join with code ${code}: ${url}` })
      .catch(() => copyLink());
  }

  /** The clipboard where the host allows it, else the link selected for copying by hand. */
  function copyLink(): void {
    const field = find<HTMLInputElement>('.lobby-link-field');
    const byHand = (): void => {
      field.focus();
      field.select();
      toast('Select the link and copy it.');
    };
    if (!navigator.clipboard) return byHand();
    navigator.clipboard.writeText(field.value).then(() => toast('Invite link copied.'), byHand);
  }

  // An invite has to survive the sign-in round trip. localStorage, because
  // signing up often finishes in another tab.
  function stashedJoin(take: boolean): string | null {
    try {
      const saved = JSON.parse(localStorage.getItem(JOIN_STASH) ?? 'null') as { code?: unknown; at?: unknown } | null;
      if (take) localStorage.removeItem(JOIN_STASH);
      if (typeof saved?.code === 'string' && Date.now() - Number(saved.at) < JOIN_STASH_MS) return saved.code;
    } catch {
      // Storage is off: the player types the code.
    }
    return null;
  }

  // ---- a match

  const openMatch = (uuid: string): Promise<void> =>
    matches.get(uuid).then(enterMatch, (e: unknown) => fail(e, 'Couldn’t open that game.'));

  function enterMatch(view: MatchView): void {
    dialogs.close();
    stopWatch?.();
    match = null;
    sending = false;
    reviewing = false;
    shownPly = view.lastMove?.ply ?? -1;
    showScreen('match');
    applyView(view);
    board?.resize?.();
    if (isLocal(view)) find('.chat-button').hidden = true;
    else chat.start(view);
    watch(view.matchUuid);
  }

  /** Whether a late answer still belongs on screen. */
  const isCurrent = (view: MatchView): boolean =>
    match?.matchUuid === view.matchUuid && view.version >= match.version;

  function watch(uuid: string): void {
    stopWatch?.();
    stopWatch = matches.watch(uuid, (view) => {
      const before = match;
      if (!before || !isCurrent(view) || view.version === before.version) return;
      applyView(view);
      if (before.status === 'lobby' && view.status === 'active') {
        dialogs.close(); // "Stop looking?" is no longer the question
        haptic('success');
        toast(`${before.matchmaking ? `Matched with ${opponentNames(view)}` : 'Game on'} — ${startedText(view)}`);
      } else if (!before.isMyTurn && view.isMyTurn) haptic('light');
      announceRematch(before, view);
    });
  }

  /** The one way a view reaches the screen. */
  function applyView(view: MatchView): void {
    const before = match?.matchUuid === view.matchUuid ? match : null;
    match = view;
    const lobby = view.status === 'lobby';
    const done = view.status === 'finished' || view.status === 'abandoned';
    screens.match.classList.toggle('is-lobby', lobby);
    screens.match.classList.toggle('is-over', done);
    screens.match.classList.toggle('is-finding', lobby && view.matchmaking);
    renderPlayers(view);
    renderTurn(view);
    renderLobby(view);
    if (!isLocal(view)) chat.update(view);

    const ply = view.lastMove?.ply ?? -1;
    const fresh = ply > shownPly;
    shownPly = Math.max(shownPly, ply);
    const text = lastMoveText(view);
    find('.last-move').hidden = !text;
    find('.last-move').textContent = text;
    if (fresh && text && view.lastMove?.seat !== meIn(view)?.seat) {
      find('.board-status').textContent = `${text}.${view.isMyTurn ? ' Your move.' : ''}`;
    }
    if (!lobby && view.status !== 'abandoned') {
      board ??= game.mount(find('.board-host'), { controls, strip: find('.turn-strip'), play, toast, haptic });
      showBoard(fresh);
    }
    renderBars(view);
    renderOver(view, !!before && before.status === 'active' && view.status === 'finished');
  }

  function showBoard(fresh: boolean): void {
    if (!match || !board) return;
    const live = isMine(match) && !sending;
    controls.hidden = !isMine(match);
    board.show(match, { live, fresh });
  }

  async function play(move: Record<string, unknown>): Promise<boolean> {
    const from = match;
    if (!from || sending || !isMine(from)) return false;
    sending = true;
    showBoard(false);
    const here = (): boolean => match?.matchUuid === from.matchUuid;
    try {
      const view = await matches.move(from, move);
      if (here()) sending = false;
      if (isCurrent(view)) applyView(view);
      // The reply to this move got here first, drawn while the board was locked.
      else if (here()) showBoard(false);
      haptic('success');
      return true;
    } catch (error) {
      if (!here()) return false;
      sending = false;
      const code = errorCode(error);
      if (code === 'match/version-conflict' || code === 'match/not-your-turn') {
        toast('The game moved on — refreshing.', true);
        const view = await matches.get(from.matchUuid).catch(() => null);
        if (view && isCurrent(view)) applyView(view);
        else showBoard(false);
        return false;
      }
      haptic('error');
      fail(error, 'That move was refused.');
      showBoard(false);
      return false;
    }
  }

  function renderPlayers(view: MatchView): void {
    const strip = find('.players');
    clear(strip);
    // You first, then the others in turn order, as round a table.
    const base = meIn(view)?.seat ?? 0;
    const turns = (p: MatchPlayer): number => (p.seat - base + view.maxPlayers) % view.maxPlayers;
    for (const p of [...view.players].sort((a, b) => turns(a) - turns(b))) {
      const on = view.status === 'active' && view.turnSeat === p.seat;
      const card = el('div', `player${on ? ' is-turn' : ''}${p.isSelf ? ' is-self' : ''}`);
      card.dataset.seat = String(p.seat);
      const status = p.status === 'invited' ? 'invited' : p.status === 'resigned' ? 'resigned' : p.status === 'forfeited' ? 'left' : '';
      const detail = [view.status === 'lobby' ? '' : game.playerDetail?.(view, p) ?? '', status].filter(Boolean).join(' · ');
      const text = el('div', 'player-text');
      text.appendChild(el('div', 'player-name', nameOf(p)));
      if (detail) text.appendChild(el('div', 'player-score', detail));
      card.append(avatar(p.username, p.avatar), text);
      strip.appendChild(card);
    }
    markPlayerEdges();
  }

  function markPlayerEdges(): void {
    const s = find('.players');
    s.classList.toggle('more-left', s.scrollLeft > 1);
    s.classList.toggle('more-right', s.scrollLeft + s.clientWidth < s.scrollWidth - 1);
  }

  function renderTurn(view: MatchView): void {
    const main = find('.turn-main');
    main.textContent = view.status !== 'active' ? '' : isMine(view) ? 'Your move' : `${at(playerAt(view, view.turnSeat))}’s move`;
    main.classList.toggle('is-mine', isMine(view));

    const waited = waitedMs(view);
    const claimable = has('matches.claim') && waited !== null && waited >= CLAIM_AFTER_MS;
    const stall = find('.stall');
    stall.hidden = !(canNudge(view) || claimable);
    if (stall.hidden || waited === null) return;
    const other = at(waitingOn(view));
    find('.stall-text').textContent = `${other} hasn’t moved in ${daysText(waited)}.`;
    const nudgeButton = find<HTMLButtonElement>('.nudge-button');
    nudgeButton.hidden = !canNudge(view);
    nudgeButton.disabled = nudgedLately(view);
    nudgeButton.textContent = nudgeButton.disabled ? 'Nudged' : 'Nudge';
    const claimButton = find('.claim-button');
    claimButton.hidden = !claimable;
    claimButton.textContent = activeCount(view) > 2 ? `Drop ${other}` : 'End the game';
  }

  const canNudge = (m: AnyMatch): boolean => has('matches.nudge') && (waitedMs(m) ?? 0) >= NUDGE_AFTER_MS;
  const nudgedLately = (m: AnyMatch): boolean => Date.now() - (nudged.get(m.matchUuid) ?? 0) < NUDGE_AFTER_MS;

  function nudge(m: AnyMatch): Promise<void> {
    const other = at(waitingOn(m));
    return OR.matches.nudge({ matchUuid: m.matchUuid }).then(
      () => {
        nudged.set(m.matchUuid, Date.now());
        haptic('light');
        toast(`Nudged ${other}.`);
      },
      // `match/too-soon` says when, in words.
      (error: unknown) => fail(error, 'Couldn’t send the nudge.')
    );
  }

  function claim(): void {
    const m = match;
    const waited = m && waitedMs(m);
    if (!m || !waited) return;
    const other = at(waitingOn(m));
    const table = activeCount(m) > 2;
    dialogs.confirm(
      {
        title: table ? `Drop ${other}?` : 'End this game?',
        text: `${other} hasn’t moved in ${daysText(waited)}. ${table ? 'They leave the game, and the rest of you play on.' : game.claimText}`,
        confirmLabel: table ? 'Drop' : 'End the game',
        danger: table,
      },
      () => OR.matches.claim({ matchUuid: m.matchUuid }).then(
        (view) => { if (isCurrent(view)) applyView(view); },
        (e: unknown) => fail(e, 'Couldn’t end the game.')
      )
    );
  }

  const alreadyStarted = (view: MatchView): string => `Your game has already started — ${startedText(view)}`;

  /**
   * Leave a table that hasn't started. Answers the live view, and leaves
   * nothing, when it has. The server decides (`onlyIfLobby`); looking first
   * covers hosts that predate the field and would forfeit the game.
   */
  async function leaveLobby(matchUuid: string): Promise<MatchView> {
    const now = await OR.matches.get({ matchUuid });
    return now.status === 'active' ? now : OR.matches.resign({ matchUuid, onlyIfLobby: true });
  }

  function resign(): void {
    const m = match;
    if (!m) return;
    const lobby = m.status === 'lobby';
    const mine = meIn(m)?.seat === 0;
    const words = !lobby
      ? { title: 'Resign this game?', confirmLabel: 'Resign', text: activeCount(m) > 2 ? 'You leave the game and the others play on. This can’t be undone.' : isLocal(m) ? 'The computer wins this one.' : 'Your opponent wins. This can’t be undone.' }
      : m.matchmaking
        ? { title: 'Stop looking?', confirmLabel: 'Stop looking', text: 'You won’t be matched with anyone for this table.' }
        : mine
          ? { title: 'Close this table?', confirmLabel: 'Close table', text: 'Nobody will be able to join it, and anyone already seated is told it was closed.' }
          : { title: 'Leave this table?', confirmLabel: 'Leave', text: 'The seat opens up again for someone else.' };
    const send = async (): Promise<void> => {
      const view = await (lobby ? leaveLobby(m.matchUuid) : matches.resign(m.matchUuid));
      const started = lobby && view.status === 'active';
      if (started) toast(alreadyStarted(view));
      if (match?.matchUuid !== m.matchUuid) return;
      if (lobby && !started) backToList();
      else if (isCurrent(view)) applyView(view);
    };
    dialogs.confirm({ ...words, danger: true }, () => {
      send().catch((e: unknown) => fail(e, 'Couldn’t do that.'));
    });
  }

  function renderBars(view: MatchView): void {
    const waiting = view.status === 'active' && !view.isMyTurn && !isOut(view);
    find('.wait-bar').hidden = !waiting;
    const other = at(playerAt(view, view.turnSeat), 'They');
    find('.wait-text').textContent = isLocal(view) ? `${other} is thinking…` : `${other}’s move — we’ll let you know when it’s yours.`;
    find('.review-bar').hidden = !(view.status === 'finished' && reviewing);
    find('.review-text').textContent = [RESULT_LABEL[resultOf(view)], game.endReason?.(view)].filter(Boolean).join(' · ');
  }

  // ---- waiting for players

  function renderLobby(view: MatchView): void {
    const waiting = view.status === 'lobby';
    find('.finding-panel').hidden = !(waiting && view.matchmaking);
    find('.lobby-panel').hidden = !waiting || view.matchmaking;
    if (!waiting) {
      stopFlipping();
      return;
    }
    startFlipping();
    const initial = (p: MatchPlayer | null): string => (p?.username.charAt(0) ?? '?').toUpperCase();
    if (view.matchmaking) {
      find('.find-you').textContent = initial(meIn(view));
      find('.finding-since').textContent = `Started looking ${ago(view.updatedAt, true)}.`;
      return;
    }
    const challenged = isChallenge(view);
    const missing = seatsMissing(view);
    const empty = Math.max(0, view.maxPlayers - view.players.length);
    const asked = invitedOthers(view);
    find('.waiting-title').textContent = challenged
      ? `${at(hostOf(view))} challenged you`
      : !empty && asked.length
        ? `Waiting for ${asked.map((p) => at(p)).join(', ')} to accept`
        : `Waiting for ${plural(missing, 'more player')}`;
    find('.lobby-lead').textContent = challenged
      ? `A game of ${game.name}. Who goes first is picked at random when it starts.`
      : empty
        ? 'The game starts the moment every seat is filled. Whoever opens the link signs in (or signs up), then takes a seat.'
        : 'They’ve been sent your challenge. The game starts as soon as everyone accepts.';
    const code = challenged ? null : view.joinCode;
    find('.share-card').hidden = !code;
    find('.lobby-code').textContent = code;
    find<HTMLInputElement>('.lobby-link-field').value = code ? inviteUrl(code) : '';
    find('.challenge-actions').hidden = !challenged;
    find('.lobby-close').hidden = challenged;
    find('.lobby-close').textContent = meIn(view)?.seat === 0 ? 'Close table' : 'Leave table';

    const seats = find('.waiting-seats');
    clear(seats);
    const seat = (letter: string, caption: string, open: boolean): void => {
      const node = el('span', `waiting-seat${open ? ' is-open' : ''}`);
      node.append(el('span', `find-tile${open ? ' flip-tile' : ''}`, letter), el('span', 'waiting-name', caption));
      seats.appendChild(node);
    };
    view.players.forEach((p) => seat(initial(p), nameOf(p) + (p.status === 'invited' ? ' · invited' : ''), p.status === 'invited'));
    for (let i = 0; i < empty; i++) seat('?', 'Open seat', true);
  }

  /** The mystery seats turn over while we wait. */
  function startFlipping(): void {
    if (flipTimer || reducedMotion()) return;
    flipTimer = setInterval(() => {
      if (document.hidden) return;
      document.querySelectorAll<HTMLElement>('.flip-tile').forEach((tile, i) => {
        setTimeout(() => {
          tile.classList.remove('is-flip');
          void tile.offsetWidth; // restart the animation
          tile.classList.add('is-flip');
        }, i * 350);
      });
    }, 2600);
  }
  function stopFlipping(): void {
    clearInterval(flipTimer);
    flipTimer = undefined;
  }

  // ---- the result, and what's next

  /** The game that ended in front of the player: its last move is seen before the result covers it. */
  let freshResult: string | null = null;

  function renderOver(view: MatchView, justEnded: boolean): void {
    const done = view.status === 'finished' || view.status === 'abandoned';
    over.hidden = !done || reviewing;
    // A resignation or a claim leaves no last move to look at.
    const played = view.lastMove?.move.type !== 'claim' && !view.players.some((p) => p.status === 'resigned');
    if (justEnded && played) freshResult = view.matchUuid;
    if (reviewing) freshResult = null;
    over.classList.toggle('is-fresh', freshResult === view.matchUuid);
    if (!done) return;
    const closed = view.status === 'abandoned';
    const result = resultOf(view);
    const winner = playerAt(view, view.winnerSeat);
    find('.over-kicker').textContent = closed ? 'Table closed' : 'Final';
    find('.game-over-title').textContent = closed
      ? 'This game never got going'
      : !winner ? 'It’s a draw' : result === 'won' ? 'You won!' : `${at(winner)} won`;
    const resigned = view.players.filter((p) => p.status === 'resigned').map(nameOf);
    find('.game-over-text').textContent = closed
      ? 'The table closed before everyone was in.'
      : view.lastMove?.move.type === 'claim'
        ? `${nameOf(playerAt(view, view.lastMove.seat))} stopped playing, so the game was ended.`
        : resigned.length ? `${resigned.join(', ')} resigned.` : game.endReason?.(view) ?? '';
    if (justEnded && result === 'won') haptic('success');

    const scores = find('.over-scores');
    clear(scores);
    const lights = find('.over-highlights');
    clear(lights);
    if (!closed) {
      const first = (p: MatchPlayer): number => (p.seat === view.winnerSeat ? 1 : 0);
      for (const p of [...view.players].sort((a, b) => first(b) - first(a) || b.score - a.score)) {
        const row = el('li', `over-row${first(p) ? ' is-winner' : ''}${p.isSelf ? ' is-self' : ''}`);
        row.append(
          el('span', 'over-rank', first(p) ? '★' : ''),
          avatar(p.username, p.avatar),
          el('span', 'over-name', nameOf(p)),
          el('span', 'over-score', game.score?.(view, p) ?? '')
        );
        scores.appendChild(row);
      }
      for (const { label, value } of game.highlights?.(view) ?? []) {
        const box = el('div', 'over-highlight');
        box.append(el('span', 'over-hl-label', label), el('span', 'over-hl-value', value));
        lights.appendChild(box);
      }
    }
    find('.see-board-button').hidden = closed;
    const series = closed ? null : seriesText(view);
    const seriesNode = find('.over-series');
    seriesNode.hidden = !series;
    clear(seriesNode);
    if (series) seriesNode.append(`You and ${opponentNames(view)}: `, el('strong', '', series));
    renderNext(view);
  }

  const rematchOf = (view: MatchView) => (has('matches.rematch') && view.status === 'finished' && meIn(view) ? view.rematch : null);

  /**
   * Each player says on their own card whether they're up for another, and
   * nobody is told of a no. Hosts without `matches.rematch`, and tables of
   * three or four, get a plain Rematch, which sends new challenges.
   */
  function renderNext(view: MatchView): void {
    const finished = view.status === 'finished' && !!meIn(view);
    const rm = rematchOf(view);
    const who = opponentNames(view);
    const next = rm?.nextMatchUuid ?? null;
    const asked = !!rm && !next && rm.mine;
    const theirs = !!rm && !next && !rm.mine && rm.theirs;
    const waiting = finished ? rows.filter((r) => r.matchUuid !== view.matchUuid && isMine(r) && !isLocal(r)).length : 0;
    const swamped = waiting >= BUSY;

    find('.busy-button').hidden = !swamped;
    find('.busy-button').textContent = `${waiting} games are waiting on you`;
    find('.rematch-asked').hidden = !asked;
    find('.rematch-asked-text').textContent = `It starts when ${who} says yes. Nothing for you to do until then.`;
    find('.rematch-undo').hidden = !asked;
    find('.rematch-theirs').hidden = !theirs;
    find('.rematch-theirs-title').textContent = `${who} is up for another game`;
    find('.rematch-theirs-text').textContent = `Starts right away. Not today? Just leave it: ${who} isn’t told either way.`;
    find('.rematch-hint').hidden = !rm || !!next || asked || theirs || swamped;
    rematchButton.hidden = !finished || asked || theirs;
    rematchButton.textContent = next ? 'Go to the new game' : rm ? `Play ${who} again` : isLocal(view) ? 'Play again' : 'Rematch';
    rematchButton.className = `rematch-button ${swamped && !next ? 'over-outline' : 'primary'}`;
    for (const b of [rematchButton, find<HTMLButtonElement>('.rematch-undo'), find<HTMLButtonElement>('.rematch-accept')]) {
      b.disabled = answering || busy;
    }
    find('.find-new-button').hidden = !finished || swamped || isLocal(view) || !has('matches.quick') || game.minSeats > 2;
  }

  function announceRematch(before: MatchView, view: MatchView): void {
    const now = view.rematch;
    if (!now || before.status !== 'finished') return;
    if (now.nextMatchUuid && !before.rematch?.nextMatchUuid) {
      haptic('success');
      toast(`${opponentNames(view)} said yes — your new game has started.`);
    } else if (now.theirs && !before.rematch?.theirs) haptic('light');
  }

  function answerRematch(want: boolean): void {
    const m = match;
    if (!m || answering) return;
    answering = true;
    renderNext(m);
    withLimit(OR.matches.rematch({ matchUuid: m.matchUuid, want }))
      .then(
        (res) => {
          answering = false;
          const here = match?.matchUuid === m.matchUuid;
          if (want) haptic(res.next ? 'success' : 'light');
          if (res.next) {
            if (here) enterMatch(res.next);
            else toast('Your new game has started. It’s in your games.');
          } else if (isCurrent(res.match)) {
            applyView(res.match);
            // The watch lets go of a finished game nobody had asked about.
            if (want) watch(m.matchUuid);
          }
        },
        (error: unknown) => {
          answering = false;
          fail(error, 'Couldn’t save that. Try again.');
        }
      )
      .then(() => { if (match?.matchUuid === m.matchUuid && match.status === 'finished') renderNext(match); });
  }

  function onRematch(): void {
    const m = match;
    if (!m) return;
    const rm = rematchOf(m);
    if (rm?.nextMatchUuid) void openMatch(rm.nextMatchUuid);
    else if (rm) answerRematch(true);
    else void begin(async () => (local && isLocal(m) ? local.again(m.matchUuid) : challengeAgain(m)), 'Couldn’t set up the rematch.');
  }

  /** New challenges to the same players. Whoever can't be invited gets a seat with a code. */
  async function challengeAgain(m: MatchView): Promise<MatchView> {
    const others = opponentsOf(m).map((p) => p.uuid);
    const make = (invitees: string[]): Promise<MatchView> =>
      OR.matches.create({ game: m.game, maxPlayers: m.maxPlayers, invitees, open: invitees.length < m.maxPlayers - 1 });
    try {
      return await make(others);
    } catch (error) {
      if (!['match/not-connected', 'match/invite-limit'].includes(errorCode(error))) throw error;
      const known = new Set((await fetchInvitable(OR)).map((p) => p.uuid));
      return make(others.filter((uuid) => known.has(uuid)));
    }
  }

  // ---- the rest

  function showHowTo(): void {
    dialogs.open({
      title: 'How to play',
      prose: true,
      cancelLabel: 'Close',
      build(body) {
        const wrap = el('div', 'howto');
        wrap.innerHTML = game.howTo; // the game's own fixed text
        body.appendChild(wrap);
      },
    });
  }

  function undo(): void {
    const m = match;
    if (!local || !m || !isLocal(m) || sending) return;
    const view = local.undo(m.matchUuid);
    shownPly = view.lastMove?.ply ?? -1;
    applyView(view);
  }

  function openMenu(): void {
    const m = match;
    if (!m) return;
    dialogs.open({
      title: 'Game options',
      menu: true,
      cancelLabel: 'Close',
      build(body, close) {
        const item = (label: string, run: () => void, danger = false): void => {
          body.appendChild(button(`menu-item${danger ? ' is-danger' : ''}`, label, () => {
            close();
            run();
          }));
        };
        item('How to play', showHowTo);
        for (const extra of game.menu?.(m) ?? []) item(extra.label, extra.run);
        if (local && isLocal(m) && m.status === 'active' && local.canUndo(m.matchUuid)) item('Take back your last move', undo);
        if (m.status === 'lobby' && m.joinCode) item('Share invite', share);
        if (m.status === 'lobby' && !isChallenge(m)) item(m.matchmaking ? 'Stop looking' : 'Leave table', resign, true);
        if (m.status === 'active' && !isOut(m)) item('Resign', resign, true);
      },
    });
  }

  function backToList(): void {
    showScreen('list');
    void loadList(rows.length > 0);
  }

  const on = (selector: string, run: () => void): void =>
    document.querySelectorAll(selector).forEach((node) => node.addEventListener('click', run));

  on('.new-game-button', () => showScreen('choose'));
  on('.join-open-button', openJoinDialog);
  on('.help-button', showHowTo);
  on('.quick-button', quick);
  on('.find-new-button', quick);
  on('.choose-friends', () => {
    showScreen('new');
    picker.reset();
  });
  on('[data-back="list"], .finding-back, .lobby-back, .game-over-back, .busy-button', backToList);
  on('[data-back="choose"]', () => showScreen('choose'));
  on('.computer-button', () => showScreen('computer'));
  document.querySelectorAll<HTMLElement>('.level-card').forEach((card) => card.addEventListener('click', () => {
    if (local) void begin(async () => local.create(card.dataset.level!), 'Couldn’t start that game.');
  }));
  on('.create-button', create);
  on('.finding-stop, .lobby-close', resign);
  on('.accept-button', () => { if (match) accept(match); });
  on('.decline-button', () => { if (match) decline(match); });
  on('.share-code-button', share);
  on('.copy-link-button', copyLink);
  on('.menu-button', openMenu);
  on('.claim-button', claim);
  on('.nudge-button', () => {
    const m = match;
    if (m) void nudge(m).then(() => { if (match?.matchUuid === m.matchUuid) renderTurn(match); });
  });
  on('.rematch-button', onRematch);
  on('.rematch-accept', () => answerRematch(true));
  on('.rematch-undo', () => answerRematch(false));
  const review = (looking: boolean) => (): void => {
    reviewing = looking;
    over.hidden = looking;
    if (match) renderBars(match);
  };
  on('.see-board-button', review(true));
  on('.result-button', review(false));
  on('.sign-in', () => {
    void OR.actions.requestSignIn(stashedJoin(false) ? 'Sign in to take your seat in this game.' : 'Sign in to play against friends.');
  });
  find('.players').addEventListener('scroll', markPlayerEdges, { passive: true });
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => { if (screen === 'match') board?.resize?.(); }).observe(find('.board-wrap'));
  }

  const infoButton = find('.info-button');
  infoButton.hidden = !has('actions.showGameInfo');
  on('.info-button', () => void OR.actions.showGameInfo().catch(() => { infoButton.hidden = !has('actions.showGameInfo'); }));

  const draw = (node: HTMLElement, where: 'hero' | 'quick' | 'friends' | 'computer'): void => {
    const art = game.art?.(where);
    if (art) node.appendChild(art);
    else node.hidden = true;
  };
  draw(find('.hero-art'), 'hero');
  draw(find('[data-art="quick"]'), 'quick');
  draw(find('[data-art="friends"]'), 'friends');
  draw(find('[data-art="computer"]'), 'computer');
  const band = game.art?.('band');
  if (band) find('.list-band').appendChild(band);
  find('.quick-button').hidden = !online || !has('matches.quick') || game.minSeats > 2;
  find('.choose-friends').hidden = !online;
  document.querySelectorAll<HTMLElement>('.computer-button').forEach((b) => { b.hidden = !local; });
  if (!online) document.querySelectorAll<HTMLElement>('.join-open-button').forEach((b) => { b.hidden = true; });
  const canSignIn = !OR.user && has('matches.get') && has('actions.requestSignIn');
  document.querySelectorAll<HTMLElement>('.sign-in').forEach((b) => { b.hidden = !canSignIn; });

  showScreen('list');
  setListMode('none');
  const link = OR.initialState ?? {};
  if (!has('matches.get')) {
    find('.unsupported').hidden = false;
    find('.hero-new').hidden = true;
    if (local) await loadList();
    OR.ready();
    return;
  }
  if (!OR.user) {
    if (link.target === 'join' && typeof link.joinCode === 'string') {
      try {
        localStorage.setItem(JOIN_STASH, JSON.stringify({ code: link.joinCode, at: Date.now() }));
      } catch {
        // Storage is off: the player types the code after signing in.
      }
    }
    const code = stashedJoin(false);
    setListMode('landing');
    find('.hero-new').hidden = true;
    // On the first screen, and above the list when they have games against the computer.
    find('.hero .sign-in-note').hidden = !code;
    find('.sign-in-card').hidden = !code;
    if (code) document.querySelectorAll('.sign-in-note').forEach((p) => {
      p.textContent = `You’ve been invited to a table (code ${code}). Sign in to take your seat.`;
    });
    if (local) await loadList();
    OR.ready();
    return;
  }

  const refresh = (): void => {
    if (screen === 'list' && !document.hidden && !dialogs.isOpen()) void loadList(true);
  };
  setInterval(refresh, LIST_POLL_MS);
  document.addEventListener('visibilitychange', refresh);
  OR.lifecycle.on('resume', refresh);
  OR.lifecycle.on('match-changed', refresh);

  const stashed = stashedJoin(true);
  if (link.target === 'match' && typeof link.matchUuid === 'string') void openMatch(link.matchUuid);
  else if (link.target === 'join' && typeof link.joinCode === 'string') joinByCode(link.joinCode);
  else if (stashed) joinByCode(stashed);
  await loadList();
  OR.ready();
}
