// Tiny synthesised sounds. No audio files.

let context: AudioContext | null = null;
let muted = false;
const KEY = 'find-the-rabbit:muted';
try {
  muted = localStorage.getItem(KEY) === '1';
} catch {
  // Sound on, then.
}

function audio(): AudioContext | null {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    return context;
  } catch {
    return null;
  }
}

function tone(frequency: number, seconds: number, type: OscillatorType, gain: number, after = 0, slide = 1): void {
  const a = muted ? null : audio();
  if (!a) return;
  const t = a.currentTime + after;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(frequency, t);
  if (slide !== 1) o.frequency.exponentialRampToValueAtTime(frequency * slide, t + seconds);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + seconds + 0.02);
}

export const sound = {
  /** Browsers only allow sound after a tap. */
  unlock: (): void => void audio(),
  get muted(): boolean {
    return muted;
  },
  setMuted(value: boolean): void {
    muted = value;
    try {
      localStorage.setItem(KEY, value ? '1' : '0');
    } catch {
      // For this visit only.
    }
  },
  /** A shutter, then the chime. */
  found: (): void => {
    tone(2400, 0.03, 'square', 0.05);
    tone(1500, 0.04, 'square', 0.05, 0.06);
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.2, 'triangle', 0.13, 0.22 + i * 0.08));
  },
  wrong: (): void => tone(196, 0.18, 'triangle', 0.14, 0, 0.7),
};
