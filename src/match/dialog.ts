import { clear, el, find } from './dom';

export interface DialogOptions {
  title: string;
  /** Left-aligned reading text rather than a row of choices. */
  prose?: boolean;
  menu?: boolean;
  danger?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Fill the body. `focus` takes focus; `value` is what confirming answers. */
  build?(body: HTMLElement, close: (result?: unknown) => void): { focus?: HTMLElement; value?: () => unknown } | void;
  /** Answered with `value()`, `true` without one, or null when it was dismissed. */
  onClose?(result: unknown): void;
}

export interface Dialogs {
  open(options: DialogOptions): void;
  close(result?: unknown): void;
  isOpen(): boolean;
  confirm(options: { title: string; text: string; confirmLabel: string; danger?: boolean }, done: () => void): void;
}

/** One modal for every prompt: `window.confirm` prints the page's address in a WebView. */
export function createDialogs(): Dialogs {
  const wrap = find('.dialog-backdrop');
  const card = find('.dialog');
  const title = find('.dialog-title');
  const body = find('.dialog-body');
  const confirmButton = find<HTMLButtonElement>('.dialog-confirm');
  const cancelButton = find<HTMLButtonElement>('.dialog-cancel');
  let current: { value?: () => unknown; done?: (result: unknown) => void; restore: Element | null } | null = null;

  const close = (result: unknown = null): void => {
    if (!current) return;
    const was = current;
    current = null;
    wrap.hidden = true;
    document.documentElement.removeAttribute('data-overlay');
    clear(body);
    (was.restore as HTMLElement | null)?.focus?.();
    was.done?.(result);
  };

  const open = (options: DialogOptions): void => {
    close();
    const restore = document.activeElement;
    title.textContent = options.title;
    body.className = `dialog-body${options.prose ? ' is-prose' : ''}${options.menu ? ' is-menu' : ''}`;
    const built = options.build?.(body, close) ?? {};
    confirmButton.hidden = !options.confirmLabel;
    confirmButton.textContent = options.confirmLabel ?? 'OK';
    confirmButton.classList.toggle('is-danger', !!options.danger);
    cancelButton.textContent = options.cancelLabel ?? 'Cancel';
    wrap.hidden = false;
    // The host reads the status bar's colour from <html> (match.css, data-overlay).
    document.documentElement.setAttribute('data-overlay', 'dialog');
    current = { value: built.value, done: options.onClose, restore };
    // Focusing a button at the end of a long read would open it scrolled down.
    const target = built.focus ?? (options.prose && !options.confirmLabel ? card : options.confirmLabel ? confirmButton : cancelButton);
    setTimeout(() => {
      target.focus();
      card.scrollTop = 0;
    }, 0);
  };

  confirmButton.addEventListener('click', () => {
    if (current) close(current.value ? current.value() : true);
  });
  cancelButton.addEventListener('click', () => close());
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) close();
  });
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'Tab') return;
    const stops = [...card.querySelectorAll<HTMLElement>('button, input, summary, a[href]')].filter(
      (n) => n.offsetParent !== null && !(n as HTMLButtonElement).disabled
    );
    if (!stops.length) return;
    e.preventDefault();
    const i = stops.indexOf(document.activeElement as HTMLElement);
    const next = e.shiftKey ? (i <= 0 ? stops.length - 1 : i - 1) : (i + 1) % stops.length;
    stops[next]?.focus();
  });

  return {
    open,
    close,
    isOpen: () => current !== null,
    confirm: ({ title: heading, text, confirmLabel, danger }, done) =>
      open({
        title: heading,
        prose: true,
        danger,
        confirmLabel,
        build: (b) => void b.appendChild(el('p', 'muted', text)),
        onClose: (result) => {
          if (result === true) done();
        },
      }),
  };
}
