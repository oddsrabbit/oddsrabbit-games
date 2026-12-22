import {
  BridgeOutboundSchema,
  type BridgeError,
  type BridgeOutbound,
  type BridgeRequest,
} from '../schemas/messages';

const CORRELATION_ID_BYTES = 12;

/** Error code of a request the host never answered. Per call: never retires a verb. */
export const TIMEOUT_CODE = 'bridge/timeout';
const READ_TIMEOUT_MS = 15_000;
/** Longer than the app's own 30s network limit, so its answer wins when there is one. */
const WRITE_TIMEOUT_MS = 35_000;
/** A timer this late means the page was asleep, not that the host is silent. */
const SLEPT_MS = 5_000;

/**
 * Requests that give up when no answer comes. An allowlist, because the rest
 * have a reason to wait:
 *   - verbs that wait on a person (sign-in, share, the picture picker);
 *   - `storage.*`: a game that takes a failed load for "no save yet" could
 *     write over a real one;
 *   - other writes, which may have landed. `matches.move` and
 *     `matches.create` are here because the SDK can check whether they did
 *     (see both in sdk.ts), and `matches.chatSend` because its nonce makes
 *     sending again safe.
 * `content.daily` has its own, shorter cap in sdk.ts.
 */
const TIMEOUTS: Partial<Record<BridgeRequest['type'], number>> = {
  'matches.move': WRITE_TIMEOUT_MS,
  'matches.create': WRITE_TIMEOUT_MS,
  'matches.chatSend': WRITE_TIMEOUT_MS,
  ...Object.fromEntries(
    (
      [
        'matches.list', 'matches.get', 'matches.check', 'matches.chat',
        'matches.invitable', 'matches.searchPlayers',
        'scores.friends', 'scores.distribution', 'scores.top', 'scores.season',
        'scores.rank', 'scores.seasonRank', 'scores.myLikes',
        'time.now',
        'notifications.list', 'notifications.status', 'notifications.muted',
        'notifications.mutedKinds',
        'showcase.friends', 'showcase.get',
        'gifts.inbox', 'gifts.sentToday',
        'visits.inbox', 'visits.sentToday', 'visits.canWriteNote', 'visits.notes',
        'visits.pinnedNotes', 'visits.noteSettings',
        'wallet.balance', 'wallet.items',
        'gallery.data', 'gallery.hidden', 'gallery.comments', 'gallery.commentCounts',
      ] satisfies BridgeRequest['type'][]
    ).map((type) => [type, READ_TIMEOUT_MS])
  ),
};

export interface PendingCall {
  resolve: (result: unknown) => void;
  reject: (error: BridgeError) => void;
}

export type LifecycleHandler = () => void;
export type InitHandler = (
  payload: Extract<BridgeOutbound, { type: 'init' }>
) => void;

function randomCorrelationId(): string {
  const bytes = new Uint8Array(CORRELATION_ID_BYTES);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * RPC transport for the bridge SDK.
 *
 * The SDK runs inside the dev's game iframe; its parent is the sandbox host.
 * Outgoing messages always go to `window.parent.postMessage`. Incoming
 * messages are validated against the BridgeOutboundSchema before dispatch.
 */
export class BridgeTransport {
  private readonly parent: Window;
  private readonly pending = new Map<string, PendingCall>();
  private readonly lifecycleHandlers = new Map<string, Set<LifecycleHandler>>();
  private readonly initHandlers = new Set<InitHandler>();

  constructor(parent: Window = window.parent) {
    this.parent = parent;
    window.addEventListener('message', this.onMessage);
    window.addEventListener('oddsrabbit:bridge', this.onCustomEvent as EventListener);
  }

  request<T = unknown>(
    type: BridgeRequest['type'],
    payload?: unknown
  ): Promise<T> {
    const correlationId = randomCorrelationId();
    const message =
      payload === undefined
        ? { type, correlationId }
        : { type, correlationId, payload };
    return new Promise<T>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      this.pending.set(correlationId, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value as T);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      const timeoutMs = TIMEOUTS[type];
      if (timeoutMs !== undefined) {
        const arm = (): void => {
          const armedAt = Date.now();
          timer = setTimeout(() => {
            // A phone that slept fires this on waking, before an answer
            // already on its way is delivered: wait again instead.
            if (Date.now() - armedAt > timeoutMs + SLEPT_MS) {
              arm();
              return;
            }
            const call = this.pending.get(correlationId);
            // Deleted first, so a late answer is ignored.
            this.pending.delete(correlationId);
            call?.reject({ code: TIMEOUT_CODE, message: 'No answer. Check your connection and try again.' });
          }, timeoutMs);
        };
        arm();
      }
      this.parent.postMessage(message, '*');
    });
  }

  onLifecycle(event: string, handler: LifecycleHandler): () => void {
    let handlers = this.lifecycleHandlers.get(event);
    if (!handlers) {
      handlers = new Set();
      this.lifecycleHandlers.set(event, handlers);
    }
    handlers.add(handler);
    return () => handlers!.delete(handler);
  }

  onInit(handler: InitHandler): () => void {
    this.initHandlers.add(handler);
    return () => this.initHandlers.delete(handler);
  }

  private readonly onMessage = (event: MessageEvent): void => {
    this.handleData(event.data);
  };

  private readonly onCustomEvent = (event: MessageEvent): void => {
    this.handleData(event.data);
  };

  private handleData(raw: unknown): void {
    const data = typeof raw === 'string' ? safeParseJson(raw) : raw;
    if (data === undefined) return;

    const parsed = BridgeOutboundSchema.safeParse(data);
    if (!parsed.success) return;

    const message = parsed.data;
    switch (message.type) {
      case 'response': {
        const call = this.pending.get(message.correlationId);
        if (!call) return;
        this.pending.delete(message.correlationId);
        if (message.ok) {
          call.resolve(message.result);
        } else {
          call.reject(
            message.error ?? { code: 'bridge/unknown', message: 'Bridge error' }
          );
        }
        return;
      }
      case 'lifecycle': {
        const handlers = this.lifecycleHandlers.get(message.event);
        if (!handlers) return;
        handlers.forEach((h) => {
          try {
            h();
          } catch {
            // Game-side handler errors must not crash the bridge.
          }
        });
        return;
      }
      case 'init': {
        this.initHandlers.forEach((h) => {
          try {
            h(message);
          } catch {
            // Game-side handler errors must not crash the bridge.
          }
        });
        return;
      }
    }
  }
}

function safeParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
