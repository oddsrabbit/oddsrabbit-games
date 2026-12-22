import type { MatchPlayer, MatchSummary, MatchView } from '../sdk/sdk';

/** A list row or an open match: what the wording helpers read. */
export type AnyMatch = MatchSummary | MatchView;

export interface BoardState {
  /** The player may move: their turn, and nothing on its way to the server. */
  live: boolean;
  /** This view brought a move the player hasn't seen: animate `view.lastMove`. */
  fresh: boolean;
}

/** What the shared client gives a game's board. */
export interface BoardApi {
  /** Under the board, for the game's own buttons. Hidden while it isn't the player's turn. */
  controls: HTMLElement;
  /**
   * Send a move. Resolves true once the server has taken it, and `show()` has
   * run with the new view. On false the reason is already on screen, and
   * `show()` has run with the position as it stands.
   */
  play(move: Record<string, unknown>): Promise<boolean>;
  toast(text: string, isError?: boolean): void;
  haptic(kind: 'light' | 'medium' | 'success' | 'error'): void;
}

export interface MatchBoard {
  /** Draw a position. Called for every new view, and again when `live` changes. */
  show(view: MatchView, state: BoardState): void;
  /** The box changed size. */
  resize?(): void;
}

/** Everything the shared screens need from a game. */
export interface MatchGame {
  /** The rules class's id on the server, e.g. `'chess'`. */
  id: string;
  name: string;
  minSeats: number;
  maxSeats: number;
  /** One line for the first screen. */
  tagline: string;
  /** Three first-screen steps: `[bold, rest]`. */
  steps: [string, string][];
  /** Fixed HTML for "How to play". Never put a player's text in it. */
  howTo: string;
  /** What a claim after 14 days does with two players left, e.g. "The game ends now and you win." */
  claimText: string;
  mount(host: HTMLElement, api: BoardApi): MatchBoard;

  /** Art for the first screen and the two New game cards. */
  art?(where: 'hero' | 'quick' | 'friends'): Node | null;
  /** The board in miniature, for the game waiting on you. */
  preview?(view: MatchView): Node | null;
  /** A line beside it, e.g. "You're red". */
  facts?(view: MatchView): string;
  /** Under a player's name: their score, colour, balls left. */
  playerDetail?(view: MatchView, player: MatchPlayer): string;
  /**
   * The last move as a sentence, e.g. "@pip played column 3". From a list row
   * there is only `lastMove` and `recap`. Null when there's nothing to say.
   */
  moveText?(match: AnyMatch, who: string): string | null;
  /** How it ended, e.g. "Four in a row." */
  endReason?(view: MatchView): string;
  /** A player's figure on the result card. */
  score?(view: MatchView, player: MatchPlayer): string;
  highlights?(view: MatchView): { label: string; value: string }[];
  /** Extra lines in the ⋯ menu. */
  menu?(view: MatchView): { label: string; run: () => void }[];
  /** Chat's one-tap messages. */
  quickReplies?: string[];
}
