// The knocks and drops, made as they're needed. Off for anyone who turns it off.

const KEY = 'pool:muted';
let context: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let muted = (() => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
})();

function burst(pitch: number, long: number, loud: number, sharp: number, wait = 0): void {
  if (!context || muted || loud < 0.004) return;
  const at = context.currentTime + wait;
  if (!noise) {
    noise = context.createBuffer(1, context.sampleRate / 4, context.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const from = context.createBufferSource();
  from.buffer = noise;
  const band = context.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = pitch;
  band.Q.value = sharp;
  const gain = context.createGain();
  gain.gain.setValueAtTime(loud, at);
  gain.gain.exponentialRampToValueAtTime(0.0005, at + long);
  from.connect(band).connect(gain).connect(context.destination);
  from.loop = true;
  from.start(at);
  from.stop(at + long);
}

/** A note that slides from one pitch to another. */
function tone(from: number, to: number, long: number, loud: number, wait = 0, kind: OscillatorType = 'sine'): void {
  if (!context || muted) return;
  const at = context.currentTime + wait;
  const osc = context.createOscillator();
  osc.type = kind;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + long * 0.7);
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0005, at);
  gain.gain.exponentialRampToValueAtTime(loud, at + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0005, at + long);
  osc.connect(gain).connect(context.destination);
  osc.start(at);
  osc.stop(at + long);
}

export const sound = {
  get muted(): boolean {
    return muted;
  },
  setMuted(next: boolean): void {
    muted = next;
    try {
      localStorage.setItem(KEY, next ? '1' : '0');
    } catch {
      // For this visit only.
    }
  },
  /** Browsers only allow sound after a touch. */
  unlock(): void {
    try {
      context ??= new AudioContext();
      if (context.state === 'suspended') void context.resume();
    } catch {
      // No sound here.
    }
  },
  /** `speed` in millimetres a second. */
  ball: (speed: number): void => burst(2600, 0.045, Math.min(0.9, speed / 3500), 3),
  rail: (speed: number): void => burst(320, 0.09, Math.min(0.5, speed / 7000), 1.2),
  cue: (speed: number): void => burst(1500, 0.05, 0.12 + Math.min(0.4, speed / 12000), 2),
  /** It drops, then rolls away under the table (picked 2026-12-31, from five). */
  pot: (): void => {
    tone(170, 80, 0.14, 0.5);
    burst(700, 0.05, 0.4, 1.5);
    [0.13, 0.24, 0.33].forEach((t, i) => burst(1500 - i * 200, 0.04, 0.26 - i * 0.06, 3, t));
    burst(240, 0.75, 0.3, 2, 0.16);
  },
};
