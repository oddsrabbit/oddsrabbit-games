// The match's conversation, which is the platform's own chat seen through the
// match: two players share their DM, three or four a group. A message doesn't
// move the match's `version`, so `watch` never sees one and this polls itself.

import type { MatchChatMessage, MatchView, OddsRabbitGlobal } from '../sdk/sdk';
import type { Dialogs } from './dialog';
import { button, clear, el, find } from './dom';
import { at, errorCode, errorText, isChallenge, opponentsOf } from './words';

const POLL_OPEN_MS = 4000;
const POLL_CLOSED_MS = 15_000;
const PAGE = 30;
const MAX_CHARS = 500;
/** A gap this long starts a new time heading. */
const GAP_MS = 30 * 60 * 1000;

interface Outgoing {
  nonce: string;
  text: string;
  failed: boolean;
  /** The platform said no (muted, blocked, moderation): retrying can't help. */
  refused: string;
}
interface Conversation {
  uuid: string;
  messages: MatchChatMessage[];
  outbox: Outgoing[];
  unread: number;
  hasMore: boolean;
  loaded: boolean;
  loadError: boolean;
  loadingOlder: boolean;
  inFlight: boolean;
  open: boolean;
}

export interface Chat {
  start(view: MatchView): void;
  stop(): void;
  /** The match changed: someone may have sat down to talk to. */
  update(view: MatchView): void;
  isOpen(): boolean;
}

export const canChat = (OR: OddsRabbitGlobal): boolean =>
  OR.capabilities.has('matches.chat') && OR.capabilities.has('matches.chatSend');

/** Oldest first, each message once, and what wasn't held before. */
export function mergeMessages(
  held: readonly MatchChatMessage[],
  page: readonly MatchChatMessage[]
): { messages: MatchChatMessage[]; fresh: MatchChatMessage[] } {
  const have = new Set(held.map((m) => m.messageUuid));
  const fresh = page.filter((m) => !have.has(m.messageUuid));
  const messages = fresh.length ? [...held, ...fresh].sort((a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt)) : [...held];
  return { messages, fresh };
}

const KIND_TEXT: Record<string, string> = { image: 'Sent a photo', voice: 'Sent a voice message', video: 'Sent a video' };
const textOf = (m: MatchChatMessage): string => (m.kind === 'text' ? m.text : KIND_TEXT[m.kind] ?? 'Sent something');

function timeHeading(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = d.toDateString();
  if (day === new Date().toDateString()) return `Today ${time}`;
  if (day === new Date(Date.now() - 86_400_000).toDateString()) return `Yesterday ${time}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`;
}

function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return `m-${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function createChat(
  OR: OddsRabbitGlobal,
  dialogs: Dialogs,
  say: { toast(text: string, isError?: boolean): void; hideToast(): void; haptic(): void },
  quickReplies: readonly string[]
): Chat {
  const openButton = find('.chat-button');
  const badge = find('.chat-badge');
  const wrap = find('.chat-backdrop');
  const sheet = find('.chat-sheet');
  const log = find('.chat-log');
  const list = find('.chat-list');
  const older = find<HTMLButtonElement>('.chat-older');
  const empty = find('.chat-empty');
  const quick = find('.chat-quick');
  const input = find<HTMLTextAreaElement>('.chat-input');
  const sendButton = find<HTMLButtonElement>('.chat-send');

  let view: MatchView | null = null;
  let c: Conversation | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Somebody to talk to: another seat that's really at the table. */
  const available = (): boolean =>
    !!view && canChat(OR) && !isChallenge(view) && opponentsOf(view).some((p) => p.status !== 'invited');

  function schedule(ms?: number): void {
    clearTimeout(timer);
    if (c) timer = setTimeout(poll, ms ?? (c.open ? POLL_OPEN_MS : POLL_CLOSED_MS));
  }

  function take(conv: Conversation, page: readonly MatchChatMessage[]): MatchChatMessage[] {
    const { messages, fresh } = mergeMessages(conv.messages, page);
    conv.messages = messages;
    const stored = new Set(fresh.map((m) => m.nonce).filter(Boolean));
    conv.outbox = conv.outbox.filter((o) => !stored.has(o.nonce));
    return fresh;
  }

  function poll(): void {
    const conv = c;
    if (!conv || !available()) return;
    if (document.hidden || conv.inFlight) {
      schedule();
      return;
    }
    conv.inFlight = true;
    OR.matches
      .chat({ matchUuid: conv.uuid, limit: PAGE, markSeen: conv.open })
      .then(
        (page) => {
          if (c !== conv) return;
          const fresh = take(conv, page.messages);
          const first = !conv.loaded;
          if (first) conv.hasMore = page.hasMore;
          conv.loaded = true;
          conv.loadError = false;
          conv.unread = conv.open ? 0 : page.unread;
          if (conv.open) {
            if (fresh.length || first) renderLog(first);
          } else if (!first) announce(fresh);
          renderButton();
        },
        () => {
          if (c !== conv) return;
          conv.loadError = !conv.loaded;
          if (conv.open) renderLog(false);
        }
      )
      .then(() => {
        conv.inFlight = false;
        if (c === conv) schedule();
      });
  }

  function announce(fresh: readonly MatchChatMessage[]): void {
    const last = fresh.filter((m) => !m.isSelf).at(-1);
    if (!last || dialogs.isOpen()) return;
    const text = textOf(last);
    say.haptic();
    say.toast(`${at(last)}: ${text.length > 60 ? `${text.slice(0, 57)}…` : text}`);
  }

  function renderButton(): void {
    openButton.hidden = !available();
    const n = c?.unread ?? 0;
    badge.hidden = !n;
    badge.textContent = n > 9 ? '9+' : String(n);
    openButton.setAttribute('aria-label', n ? `Chat, ${n} unread` : 'Chat');
  }

  function renderLog(toBottom: boolean): void {
    if (!c) return;
    const fromBottom = log.scrollHeight - log.scrollTop;
    const atBottom = fromBottom - log.clientHeight < 40;
    const many = !!view && opponentsOf(view).length > 1;
    clear(list);
    let prev: MatchChatMessage | null = null;
    for (const m of c.messages) {
      if (!prev || Date.parse(m.sentAt) - Date.parse(prev.sentAt) > GAP_MS) {
        list.appendChild(el('li', 'chat-time', timeHeading(m.sentAt)));
        prev = null;
      }
      const first = prev?.uuid !== m.uuid;
      const row = el('li', `chat-msg${m.isSelf ? ' is-self' : ''}${first ? ' is-first' : ''}`);
      if (first && many && !m.isSelf) row.appendChild(el('span', 'chat-who', at(m)));
      row.appendChild(
        el('span', `chat-bubble${m.kind === 'text' ? '' : ' is-other'}`, m.kind === 'text' ? m.text : `${textOf(m)} — open Chat to see it`)
      );
      list.appendChild(row);
      prev = m;
    }
    for (const o of c.outbox) {
      const row = el('li', `chat-msg is-self is-first ${o.failed ? 'is-failed' : 'is-sending'}`);
      row.appendChild(el('span', 'chat-bubble', o.text));
      if (o.failed) {
        row.appendChild(
          button('chat-retry', o.refused ? `${o.refused} · Remove` : 'Not sent · Tap to retry', () => {
            if (!c) return;
            if (o.refused) c.outbox = c.outbox.filter((x) => x !== o);
            else deliver(c, o);
            renderLog(false);
          })
        );
      }
      list.appendChild(row);
    }
    older.hidden = !(c.loaded && c.hasMore);
    older.disabled = c.loadingOlder;
    older.textContent = c.loadingOlder ? 'Loading…' : 'Earlier messages';
    empty.hidden = c.messages.length + c.outbox.length > 0;
    empty.textContent = c.loadError
      ? 'Couldn’t load messages. Trying again…'
      : c.loaded ? 'No messages yet. Say hi — it’ll land in their Chat too.' : 'Loading…';
    quick.hidden = !c.loaded;
    log.scrollTop = log.scrollHeight - (toBottom || atBottom ? 0 : fromBottom);
  }

  function loadOlder(): void {
    const conv = c;
    const first = conv?.messages[0];
    if (!conv || !first || conv.loadingOlder || !conv.hasMore) return;
    conv.loadingOlder = true;
    renderLog(false);
    OR.matches
      .chat({ matchUuid: conv.uuid, before: first.messageUuid, limit: PAGE })
      .then(
        (page) => {
          take(conv, page.messages);
          conv.hasMore = page.hasMore;
        },
        (error: unknown) => {
          if (c === conv) say.toast(errorText(error, 'Couldn’t load earlier messages.'), true);
        }
      )
      .then(() => {
        conv.loadingOlder = false;
        if (c === conv && conv.open) renderLog(false);
      });
  }

  // The nonce goes with every attempt, so a retry after a lost reply is stored once.
  function deliver(conv: Conversation, o: Outgoing): void {
    o.failed = false;
    OR.matches.chatSend({ matchUuid: conv.uuid, text: o.text, nonce: o.nonce }).then(
      (m) => {
        if (c !== conv) return;
        conv.outbox = conv.outbox.filter((x) => x !== o);
        take(conv, [m]);
        if (conv.open) renderLog(true);
      },
      (error: unknown) => {
        if (c !== conv) return;
        o.failed = true;
        o.refused = errorCode(error) === 'match/chat-refused' ? errorText(error, 'That message can’t be sent.') : '';
        if (conv.open) renderLog(false);
        else say.toast(o.refused || 'Your message didn’t send.', true);
      }
    );
  }

  function send(raw: string): void {
    const text = raw.trim().slice(0, MAX_CHARS);
    if (!c || !text) return;
    const o: Outgoing = { nonce: newNonce(), text, failed: false, refused: '' };
    c.outbox.push(o);
    renderLog(true);
    deliver(c, o);
  }

  function open(): void {
    if (!c || !view || c.open || !available()) return;
    dialogs.close();
    c.open = true;
    c.unread = 0;
    say.hideToast();
    const others = opponentsOf(view).filter((p) => p.status !== 'invited');
    find('.chat-sub').textContent = `${others.length === 1 ? `With ${at(others[0])}` : 'Everyone in this game'} · also in your Chat`;
    renderLog(true);
    renderButton();
    wrap.hidden = false;
    document.documentElement.setAttribute('data-overlay', 'chat');
    fitKeyboard();
    schedule(0); // marks it read, and fetches anything newer
    // On touch, focusing the field would put the keyboard over half the sheet.
    const touch = matchMedia('(pointer: coarse)').matches;
    setTimeout(() => (touch ? find('.chat-close') : input).focus({ preventScroll: true }), 0);
  }

  function close(): void {
    if (!c?.open) return;
    c.open = false;
    wrap.hidden = true;
    input.blur();
    document.documentElement.removeAttribute('data-overlay');
    schedule();
    openButton.focus({ preventScroll: true });
  }

  /** iOS WebViews shrink the visual viewport for the keyboard, not the layout one. */
  function fitKeyboard(): void {
    const vv = window.visualViewport;
    const lift = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
    sheet.style.setProperty('--chat-kb', `${lift}px`);
  }

  function sizeInput(): void {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
    sendButton.disabled = !input.value.trim();
  }

  function submit(): void {
    const text = input.value;
    input.value = '';
    sizeInput();
    send(text);
  }

  quickReplies.forEach((text) => quick.appendChild(button('chat-chip', text, () => send(text))));
  openButton.addEventListener('click', open);
  find('.chat-close').addEventListener('click', close);
  older.addEventListener('click', loadOlder);
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) close();
  });
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  });
  find('.chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    submit();
  });
  input.addEventListener('input', sizeInput);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  });
  window.visualViewport?.addEventListener('resize', () => {
    if (!c?.open) return;
    fitKeyboard();
    log.scrollTop = log.scrollHeight;
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) schedule(0);
  });

  const stop = (): void => {
    close();
    clearTimeout(timer);
    c = null;
    view = null;
  };
  return {
    isOpen: () => !!c?.open,
    stop,
    start(v) {
      stop();
      view = v;
      c = {
        uuid: v.matchUuid, messages: [], outbox: [], unread: v.chatUnread, hasMore: false,
        loaded: false, loadError: false, loadingOlder: false, inFlight: false, open: false,
      };
      renderButton();
      poll();
    },
    update(v) {
      if (c?.uuid !== v.matchUuid) return;
      const was = available();
      view = v;
      renderButton();
      if (!was && available()) schedule(0);
    },
  };
}
