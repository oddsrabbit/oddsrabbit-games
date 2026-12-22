import { leaderboardAvatar } from '../ui/leaderboard';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  // Always textContent: usernames and chat come through here.
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

export const clear = (node: Node): void => {
  while (node.firstChild) node.removeChild(node.firstChild);
};

export const avatar = leaderboardAvatar;

/** The page's one element for a selector. Throws when the frame and the client disagree. */
export function find<T extends HTMLElement = HTMLElement>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`match frame has no ${selector}`);
  return node;
}

export const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Avatars for a list that's rebuilt on every keystroke: the same node moves to
 * the new row, so a photo that has loaded doesn't blink back to its initial.
 * One keeper per list.
 */
export function avatarKeeper(): (key: string, username: string, url: string | null) => HTMLElement {
  const kept = new Map<string, HTMLElement>();
  return (key, username, url) => {
    const k = `${key}|${url ?? ''}`;
    const node = kept.get(k) ?? avatar(username, url);
    kept.set(k, node);
    return node;
  };
}
