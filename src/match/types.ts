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
  /** The line that says whose turn it is, for one small button at its end. Hidden once the game is over. */
  strip: HTMLElement;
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

/** A game's rules, for games played on the device. The server has its own copy. */
export interface GameRules<S> {
  /** `seed` is a whole number, for a game with chance in how it's set up: the same one gives the same start. */
  initial(seats: number, seed?: number): S;
  /**
   * Throws an Error with the reason when the move isn't legal. `again` keeps the
   * turn. Never changes `state` itself: positions are kept and played on from.
   */
  apply(state: S, seat: number, move: Record<string, unknown>): { state: S; again?: boolean };
  /** Null while the game goes on; `winner: null` is a draw. */
  outcome(state: S): { winner: number | null } | null;
  /** What a seat may see. */
  view(state: S, seat: number): Record<string, unknown>;
  /** `recap` on list rows and views, where the server's rules send one (MatchRecap). */
  recap?(state: S): Record<string, unknown> | null;
}

/** The computer opponent, for a two-player game (computer.ts). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each game has its own state type
export interface ComputerPlayer<S = any> {
  rules: GameRules<S>;
  /** Easiest first. `name` goes before "bot": "Easy bot". */
  levels: { id: string; name: string; blurb: string }[];
  /** A legal move. Runs on the page's own thread, so keep it under a few hundred ms. */
  choose(state: S, seat: number, level: string, random: () => number): Record<string, unknown>;
  /** False in a game with secrets, where taking a move back would be a free look. */
  undo?: boolean;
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

  /**
   * Art for the first screen, the New game cards and the `band` above the
   * list. The band's is drawn at its own size, from the bottom middle.
   */
  art?(where: 'hero' | 'quick' | 'friends' | 'computer' | 'band'): Node | null;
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
  /** Adds Play the computer, which also works signed out. */
  computer?: ComputerPlayer;
  /** Chat's one-tap messages. */
  quickReplies?: string[];
}
