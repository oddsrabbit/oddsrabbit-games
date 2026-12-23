import type { MatchGame } from './types';

// The page every match game shares. Strings from the game go in as they are:
// they're written by us, never by a player.

const INFO = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 11v6M12 7.5v.01"/></svg>';
const CHAT = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.2 3.6c-.5.4-1.3.1-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
const TICK = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10.5l4 4 8-9"/></svg>';

export function frameHtml(game: MatchGame): string {
  const friends = game.maxSeats > 2 ? 'Play friends' : 'Play a friend';
  return `
<section class="screen screen-list">
  <header class="bar">
    <h1 class="title">${game.name}</h1>
    <button type="button" class="help-button icon-button" aria-label="How to play">?</button>
    <button type="button" class="info-button icon-button" aria-label="About and ratings" hidden>${INFO}</button>
  </header>
  <p class="unsupported notice" hidden>Playing against friends isn’t available on this version of the app yet.</p>
  <div class="hero" hidden>
    <div class="hero-art" aria-hidden="true"></div>
    <p class="hero-title">${game.tagline}</p>
    <ol class="hero-steps">${game.steps
      .map(([bold, rest], i) => `<li><span class="hero-step-mark" aria-hidden="true">${i + 1}</span><span><strong>${bold}</strong> ${rest}</span></li>`)
      .join('')}</ol>
    <p class="sign-in-note muted" hidden></p>
    <div class="hero-actions">
      <button type="button" class="hero-new new-game-button primary">Start a game</button>
      <button type="button" class="sign-in primary" hidden>Sign in to play friends</button>
      <button type="button" class="hero-computer computer-button" hidden>Play the computer</button>
      <button type="button" class="hero-join join-open-button">I have a join code</button>
    </div>
  </div>
  <p class="list-status muted" role="status"></p>
  <div class="list-band" aria-hidden="true" hidden></div>
  <div class="list-sheet" hidden>
    <div class="sheet-head"><h2 class="sheet-title">${game.name}</h2><span class="record" hidden></span></div>
    <div class="sign-in-card" hidden>
      <p class="sign-in-note"></p>
      <button type="button" class="sign-in primary" hidden>Sign in</button>
    </div>
    <div class="match-list"></div>
    <div class="action-bar">
      <button type="button" class="new-game-button primary">New game</button>
      <button type="button" class="join-open-button">Join with a code</button>
    </div>
  </div>
</section>

<section class="screen screen-choose" hidden>
  <header class="bar">
    <h1 class="title">New game</h1>
    <button type="button" class="back-button" data-back="list" aria-label="Back to games">✕</button>
  </header>
  <div class="screen-scroll choose-body">
    <button type="button" class="choose-card quick-button">
      <span class="choose-art" data-art="quick" aria-hidden="true"></span>
      <span class="choose-text"><strong>Find an opponent</strong><span>We’ll pair you with another player who’s looking for a game. You’ll get a notification when it starts.</span></span>
      <span class="choose-go" aria-hidden="true">›</span>
    </button>
    <button type="button" class="choose-card choose-friends">
      <span class="choose-art" data-art="friends" aria-hidden="true"></span>
      <span class="choose-text"><strong>${friends}</strong><span>${game.maxSeats > 2 ? `Challenge up to ${game.maxSeats - 1} people` : 'Challenge someone'}, or send a link to anyone.</span></span>
      <span class="choose-go" aria-hidden="true">›</span>
    </button>
    <button type="button" class="choose-card computer-button" hidden>
      <span class="choose-art" data-art="computer" aria-hidden="true"></span>
      <span class="choose-text"><strong>Play the computer</strong><span>Pick a level and play any time. These games stay on this device and don’t count toward your record.</span></span>
      <span class="choose-go" aria-hidden="true">›</span>
    </button>
    <button type="button" class="help-link join-open-button">Have a join code?</button>
    <button type="button" class="help-link sign-in" hidden>Sign in to play friends</button>
  </div>
</section>

<section class="screen screen-new" hidden>
  <header class="bar">
    <h1 class="title">${friends}</h1>
    <button type="button" class="back-button" data-back="choose" aria-label="Back">✕</button>
  </header>
  <div class="screen-scroll">
    <h2 class="group-title">Who’s playing</h2>
    <div class="table-seats" role="list" aria-label="Seats at this game"></div>
    <p class="table-note muted small" role="status"></p>
    <h2 class="group-title">Challenge</h2>
    <p class="invite-note muted small"></p>
    <div class="invite-search">
      <input class="invite-input" type="search" inputmode="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Search by username" aria-label="Search people to challenge" />
      <button type="button" class="invite-clear" aria-label="Clear search" hidden>×</button>
    </div>
    <p class="invite-count muted small" role="status"></p>
    <div class="invitable-list"></div>
    <p class="invitable-empty muted" hidden></p>
    <p class="color-note muted small">Who goes first is picked at random when the game starts.</p>
  </div>
  <p class="create-status muted" role="status"></p>
  <button type="button" class="create-button primary">Start game</button>
</section>

<section class="screen screen-computer" hidden>
  <header class="bar">
    <h1 class="title">Play the computer</h1>
    <button type="button" class="back-button" data-back="choose" aria-label="Back">✕</button>
  </header>
  <div class="screen-scroll choose-body">
    <p class="muted computer-note">Pick a level. Who goes first is random, then you take turns starting.</p>
    ${(game.computer?.levels ?? []).map((l) => `<button type="button" class="choose-card level-card" data-level="${l.id}">
      <span class="choose-text"><strong>${l.name}</strong><span>${l.blurb}</span></span>
      <span class="choose-go" aria-hidden="true">›</span>
    </button>`).join('')}
  </div>
</section>

<section class="screen screen-match" hidden>
  <header class="bar">
    <div class="players"></div>
    <button type="button" class="chat-button icon-button" aria-label="Chat" hidden>${CHAT}<span class="chat-badge" hidden></span></button>
    <button type="button" class="menu-button icon-button" aria-label="Game options">⋯</button>
    <button type="button" class="back-button" data-back="list" aria-label="Back to games">✕</button>
  </header>
  <div class="turn-strip"><span class="turn-main"></span></div>
  <div class="stall notice" hidden>
    <p class="stall-text"></p>
    <div class="stall-actions">
      <button type="button" class="nudge-button">Nudge</button>
      <button type="button" class="claim-button" hidden>Claim the win</button>
    </div>
  </div>
  <p class="last-move" hidden></p>

  <div class="finding-panel" hidden>
    <div class="finding-art" aria-hidden="true"><span class="find-tile find-you"></span><span class="find-vs">vs</span><span class="find-tile find-them flip-tile">?</span></div>
    <h2 class="finding-title">Finding you an opponent</h2>
    <p class="finding-text muted">You’ll be paired with the next player who’s also looking for a game. That can take a while, so there’s no need to wait here — we’ll send you a notification the moment your game starts.</p>
    <p class="finding-since muted small"></p>
    <div class="finding-actions">
      <button type="button" class="finding-back primary">Back to my games</button>
      <button type="button" class="finding-stop subtle">Stop looking</button>
    </div>
    <p class="finding-fine muted small">A table nobody joins closes after 2 days.</p>
  </div>

  <div class="lobby-panel" hidden>
    <div class="waiting-seats" aria-hidden="true"></div>
    <h2 class="waiting-title"></h2>
    <p class="lobby-lead muted"></p>
    <div class="share-card">
      <div class="lobby-link">
        <input class="lobby-link-field" type="text" readonly aria-label="Invite link" />
        <button type="button" class="copy-link-button">Copy</button>
      </div>
      <button type="button" class="share-code-button primary">Share invite link</button>
      <p class="lobby-code-row muted small">or give them the code <strong class="lobby-code"></strong></p>
    </div>
    <div class="finding-actions challenge-actions" hidden>
      <button type="button" class="accept-button primary">Accept</button>
      <button type="button" class="decline-button subtle">Decline</button>
    </div>
    <div class="finding-actions">
      <button type="button" class="lobby-back subtle">Back to my games</button>
      <button type="button" class="lobby-close subtle">Close table</button>
    </div>
  </div>

  <div class="board-wrap">
    <div class="board-host"></div>
    <div class="game-over" hidden>
      <div class="over-card">
        <p class="over-kicker"></p>
        <h2 class="game-over-title"></h2>
        <p class="game-over-text"></p>
        <ol class="over-scores"></ol>
        <p class="over-series" hidden></p>
        <div class="over-highlights"></div>
        <div class="game-over-actions">
          <button type="button" class="busy-button primary is-go" hidden></button>
          <div class="rematch-area" aria-live="polite">
            <div class="rematch-asked" hidden>${TICK}<div><p class="rematch-asked-title">You’re up for another game</p><p class="rematch-asked-text"></p></div></div>
            <button type="button" class="rematch-undo" hidden>Changed my mind</button>
            <div class="rematch-theirs" hidden>
              <p class="rematch-theirs-title"></p>
              <button type="button" class="rematch-accept primary">Play again</button>
              <p class="rematch-theirs-text"></p>
            </div>
            <button type="button" class="rematch-button primary" hidden>Rematch</button>
            <p class="rematch-hint" hidden>They’ll see you’re up for another. If they pass, it just closes quietly.</p>
          </div>
          <button type="button" class="find-new-button over-outline" hidden>Find a new opponent</button>
          <button type="button" class="see-board-button over-outline">See the board</button>
          <button type="button" class="game-over-back over-outline">Back to games</button>
        </div>
      </div>
    </div>
  </div>
  <p class="board-status visually-hidden" role="status" aria-live="polite"></p>
  <div class="game-controls"></div>
  <div class="wait-bar" hidden><span class="wait-text"></span></div>
  <div class="review-bar" hidden><span class="review-text"></span><button type="button" class="result-button subtle">Result</button></div>

  <div class="chat-backdrop" hidden>
    <section class="chat-sheet" role="dialog" aria-modal="true" aria-labelledby="chat-title">
      <header class="chat-head">
        <div class="chat-heading"><h2 class="chat-title" id="chat-title">Chat</h2><p class="chat-sub muted small"></p></div>
        <button type="button" class="chat-close icon-button" aria-label="Close chat">✕</button>
      </header>
      <div class="chat-log">
        <button type="button" class="chat-older subtle" hidden>Earlier messages</button>
        <p class="chat-empty muted" hidden></p>
        <ol class="chat-list" role="log" aria-live="polite"></ol>
      </div>
      <div class="chat-quick" role="group" aria-label="Quick replies"></div>
      <form class="chat-form">
        <textarea class="chat-input" rows="1" maxlength="500" placeholder="Message" aria-label="Message" enterkeyhint="send"></textarea>
        <button type="submit" class="chat-send primary" disabled>Send</button>
      </form>
    </section>
  </div>
</section>

<div class="dialog-backdrop" hidden>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" tabindex="-1">
    <h2 class="dialog-title" id="dialog-title"></h2>
    <div class="dialog-body"></div>
    <div class="dialog-actions">
      <button type="button" class="dialog-cancel subtle">Cancel</button>
      <button type="button" class="dialog-confirm primary">OK</button>
    </div>
  </div>
</div>
<p class="toast" role="status" hidden></p>`;
}
