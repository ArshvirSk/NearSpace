import { CONNECT_RADIUS, DISCONNECT_RADIUS, volumeForDistance } from "@nearspace/shared";

/**
 * Computes the local demo bot's proximity state with the same 160/200 px hysteresis
 * and linear volume curve used for real open-floor peers.
 */
export function computeDemoBotVolume(
  distancePx: number,
  wasConnected: boolean,
  areaId: string,
  status: string,
): { connected: boolean; volume: number } {
  if (areaId !== "open" || status === "busy") {
    return { connected: false, volume: 0 };
  }
  const threshold = wasConnected ? DISCONNECT_RADIUS : CONNECT_RADIUS;
  if (distancePx > threshold) {
    return { connected: false, volume: 0 };
  }
  return { connected: true, volume: volumeForDistance(distancePx) };
}

/**
 * Local Web Audio synthesizer for the public demo office bot.
 * Plays a calm, gentle chime loop entirely in the browser (zero LiveKit minutes).
 */
export class DemoBotAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noteTimer: ReturnType<typeof setInterval> | null = null;
  private noteIndex = 0;
  private muted = false;
  private volume = 0;
  private unlocked = false;

  // Warm Cmaj9 pentatonic notes (Hz) for a calm, unobtrusive office ambience.
  private readonly notes = [261.63, 329.63, 392.0, 493.88, 392.0, 329.63, 293.66, 392.0];

  isUnlocked(): boolean {
    return this.unlocked;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGain();
  }

  /** Must be called from a user gesture (click/keydown) to satisfy browser autoplay rules. */
  unlock(): boolean {
    if (typeof window === "undefined") return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.ctx.destination);
      this.noteTimer = setInterval(() => this.playPulse(), 900);
      this.playPulse();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    this.unlocked = this.ctx.state !== "closed";
    this.applyGain();
    return this.unlocked;
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.applyGain();
  }

  private applyGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.muted ? 0 : this.volume * 0.18;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, 0.08);
  }

  private playPulse(): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== "running") return;
    if (this.muted || this.volume <= 0.005) return;

    const now = this.ctx.currentTime;
    const freq = this.notes[this.noteIndex % this.notes.length]!;
    this.noteIndex += 1;

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(1, now + 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.78);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.85);
  }

  destroy(): void {
    if (this.noteTimer) {
      clearInterval(this.noteTimer);
      this.noteTimer = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.unlocked = false;
  }
}
