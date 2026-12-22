import type { InvitablePlayer, OddsRabbitGlobal } from '../sdk/sdk';
import { avatarKeeper, button, clear, el, find } from './dom';
import type { MatchGame } from './types';
import { at, byRelationThenName, plural } from './words';

const PAGE = 200;
const MAX_PAGES = 20;
const SEARCH_MIN = 2;
const SEARCH_DELAY_MS = 250;
const RELATION_LABEL: Record<string, string> = { mutual: 'mutual', follower: 'follows you', none: 'not following' };

/**
 * Everyone the player follows or is followed by, a page at a time. Stops at a
 * short page, or at one with nobody new: a host that ignores `offset` answers
 * every page with the first. `onPage` returns false to stop early.
 */
export async function fetchInvitable(
  OR: OddsRabbitGlobal,
  onPage?: (people: InvitablePlayer[]) => boolean | void
): Promise<InvitablePlayer[]> {
  const people = new Map<string, InvitablePlayer>();
  let offset = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = await OR.matches.invitable({ limit: PAGE, offset });
    const before = people.size;
    for (const row of rows) if (!people.has(row.uuid)) people.set(row.uuid, row);
    if (onPage?.([...people.values()]) === false) break;
    if (people.size === before || rows.length < PAGE) break;
    offset += rows.length;
  }
  return [...people.values()];
}

export interface Table {
  invitees: InvitablePlayer[];
  /** Seats filled by whoever opens the link. */
  openSeats: number;
}

export interface InvitePicker {
  /** A fresh table: the player and one seat for a link. */
  reset(): void;
  table(): Table;
}

/** The "Play friends" screen: the seats, and the people to fill them with. */
export function createInvitePicker(
  OR: OddsRabbitGlobal,
  game: MatchGame,
  toast: (text: string) => void
): InvitePicker {
  const seats = find('.table-seats');
  const note = find('.table-note');
  const list = find('.invitable-list');
  const empty = find('.invitable-empty');
  const count = find('.invite-count');
  const input = find<HTMLInputElement>('.invite-input');
  const clearButton = find('.invite-clear');
  const createButton = find<HTMLButtonElement>('.create-button');
  const createStatus = find('.create-status');
  const canSearch = (): boolean => OR.capabilities.has('matches.searchPlayers');

  let rowAvatar = avatarKeeper();
  let seatAvatar = avatarKeeper();
  let picked = new Map<string, InvitablePlayer>();
  let openSeats = 1;
  /** The link seat is the one a new table starts with, so picking someone takes its place. */
  let openAuto = true;
  let people: InvitablePlayer[] = [];
  let loading = false;
  let failed = false;
  let found: { query: string; rows: InvitablePlayer[] } = { query: '', rows: [] };
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped to drop answers to a question nobody is asking any more. */
  let run = 0;
  let searchRun = 0;

  const total = (): number => 1 + picked.size + openSeats;

  function pick(person: InvitablePlayer): void {
    if (openAuto) {
      openSeats = 0;
      openAuto = false;
    }
    // With two seats, picking someone replaces whoever was there.
    if (game.maxSeats === 2) {
      picked.clear();
      openSeats = 0;
    }
    if (total() >= game.maxSeats) toast(`A table seats ${game.maxSeats}. Remove a seat to add someone else.`);
    else picked.set(person.uuid, person);
  }

  function chip(className: string, avatarNode: Node | null, text: string, remove?: { label: string; run: () => void }): void {
    const node = el('span', `table-seat ${className}`);
    node.setAttribute('role', 'listitem');
    if (avatarNode) node.appendChild(avatarNode);
    node.appendChild(el('span', '', text));
    if (remove) {
      const x = button('seat-remove', '✕', () => {
        remove.run();
        render();
      });
      x.setAttribute('aria-label', remove.label);
      node.appendChild(x);
    }
    seats.appendChild(node);
  }

  function renderSeats(): void {
    clear(seats);
    chip('is-you', seatAvatar('you', OR.user?.username ?? 'you', OR.user?.avatar ?? null), 'You');
    for (const p of picked.values()) {
      chip('', seatAvatar(p.uuid, p.username, p.avatar), at(p), {
        label: `Remove ${at(p)}`,
        run: () => picked.delete(p.uuid),
      });
    }
    for (let i = 0; i < openSeats; i++) {
      chip('is-open', null, 'Seat for a link', {
        label: 'Remove the open seat',
        run: () => {
          openSeats--;
          openAuto = false;
        },
      });
    }
    if (total() < game.maxSeats) {
      seats.appendChild(
        button('table-seat is-add', '+ Seat for a link', () => {
          openSeats++;
          openAuto = false;
          render();
        })
      );
    }
    const short = total() < game.minSeats;
    note.textContent = short
      ? 'Pick someone below, or add a seat for a link.'
      : openSeats
        ? `You’ll get a link to send for the open ${openSeats > 1 ? 'seats' : 'seat'}. Whoever opens it signs in, then takes the seat. The game starts when every seat is filled.`
        : picked.size === 1
          ? 'They get a challenge to accept or decline. The game starts when they accept.'
          : `${total()} players. Everyone gets a challenge, and the game starts once they’ve all accepted.`;
    createStatus.textContent = '';
    createButton.disabled = short;
    createButton.textContent = short
      ? 'Add a player'
      : openSeats
        ? 'Create game & get link'
        : picked.size > 1
          ? 'Send challenges'
          : 'Send challenge';
  }

  function row(person: InvitablePlayer): HTMLElement {
    const label = el('label', 'invitable-row');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = picked.has(person.uuid);
    box.addEventListener('change', () => {
      if (box.checked) pick(person);
      else picked.delete(person.uuid);
      render();
    });
    label.append(box, rowAvatar(person.uuid, person.username, person.avatar), el('span', 'invitable-name', at(person)));
    const relation = RELATION_LABEL[person.relation];
    if (relation) label.appendChild(el('span', 'muted small relation', relation));
    return label;
  }

  function renderPeople(): void {
    // Ticking someone redraws the list; keep the player's place in it.
    const scroll = list.scrollTop;
    clear(list);
    const typed = input.value.trim();
    const query = typed.toLowerCase();
    const matches = (p: InvitablePlayer): boolean => p.username.toLowerCase().includes(query);
    const rest = people.filter((p) => !picked.has(p.uuid) && matches(p)).sort(byRelationThenName);
    const known = new Set(people.map((p) => p.uuid));
    const searching = canSearch() && query.length >= SEARCH_MIN;
    const answered = found.query.toLowerCase() === query;
    const others = searching && answered ? found.rows.filter((p) => !known.has(p.uuid) && !picked.has(p.uuid)) : [];

    // Whoever is picked stays in view whatever is typed.
    [...picked.values()].sort(byRelationThenName).forEach((p) => list.appendChild(row(p)));
    rest.forEach((p) => list.appendChild(row(p)));
    if (others.length) {
      list.appendChild(el('div', 'invite-group', 'Everyone else'));
      others.forEach((p) => list.appendChild(row(p)));
    }
    if (loading && !people.length) list.appendChild(el('p', 'muted', 'Loading people you can invite…'));

    clearButton.hidden = !input.value;
    count.textContent = searching && !answered
      ? 'Searching…'
      : query || !people.length
        ? ''
        : `${plural(people.length, 'person', 'people')} you follow or who follow you`;
    const nothing = !loading && !picked.size && !rest.length && !others.length && !(searching && !answered);
    empty.hidden = !nothing;
    empty.textContent = failed && !query
      ? `Couldn’t load the people you follow. ${canSearch() ? 'Search by username, or add' : 'Add'} a seat for a link.`
      : searching
      ? 'Nobody by that name is taking challenges. Check the spelling, or add a seat for a link.'
      : canSearch()
        ? query ? 'Keep typing to search everyone on OddsRabbit.' : 'Search for anyone by username, or add a seat for a link and send it to anyone.'
        : 'Nobody to show. Add a seat for a link and send it to anyone.';
    list.scrollTop = scroll;
  }

  function render(): void {
    renderSeats();
    renderPeople();
  }

  function onType(): void {
    clearTimeout(timer);
    const query = input.value.trim();
    const mine = ++searchRun;
    if (canSearch() && query.length >= SEARCH_MIN) {
      timer = setTimeout(() => {
        const answer = (rows: InvitablePlayer[]): void => {
          if (mine !== searchRun) return;
          found = { query, rows };
          renderPeople();
        };
        OR.matches.searchPlayers({ query, limit: 20 }).then(answer, () => answer([]));
      }, SEARCH_DELAY_MS);
    }
    renderPeople();
  }

  function clearSearch(): void {
    input.value = '';
    onType();
  }
  input.addEventListener('input', onType);
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !input.value) return;
    e.stopPropagation();
    clearSearch();
  });
  clearButton.addEventListener('click', () => {
    clearSearch();
    input.focus();
  });

  return {
    table: () => ({ invitees: [...picked.values()], openSeats }),
    reset() {
      const mine = ++run;
      searchRun++;
      clearTimeout(timer);
      rowAvatar = avatarKeeper();
      seatAvatar = avatarKeeper();
      picked = new Map();
      openSeats = 1;
      openAuto = true;
      people = [];
      found = { query: '', rows: [] };
      input.value = '';
      loading = true;
      failed = false;
      find('.invite-note').textContent = canSearch()
        ? 'Search for anyone on OddsRabbit. They get a challenge to accept or decline.'
        : 'People you follow, or who follow you. For anyone else, use a seat for a link.';
      render();
      const done = (ok: boolean): void => {
        if (mine !== run) return;
        loading = false;
        failed = !ok;
        renderPeople();
      };
      fetchInvitable(OR, (sofar) => {
        if (mine !== run) return false;
        people = sofar;
        renderPeople();
        return true;
      }).then(() => done(true), () => done(false));
    },
  };
}
