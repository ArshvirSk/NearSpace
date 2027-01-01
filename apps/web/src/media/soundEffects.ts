// Lightweight procedural Web Audio sound effects & proximity lo-fi lounge music.
// Zero external audio files required; 100% browser-synthesized and respects user mute setting.

class OfficeSoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastStepAt = 0;
  private speakerGain: GainNode | null = null;
  private speakerTimer: ReturnType<typeof setInterval> | null = null;
  private speakerPlaying = false;
  private chordIdx = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined" || this.muted) return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted && this.speakerGain && this.ctx) {
      this.speakerGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    }
  }

  isMuted() {
    return this.muted;
  }

  playFootstep() {
    const now = performance.now();
    if (now - this.lastStepAt < 270) return;
    this.lastStepAt = now;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(115 + Math.random() * 25, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.045);
    gain.gain.setValueAtTime(0.035, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.055);
  }

  playChair(sit: boolean) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(sit ? 180 : 140, t);
    osc.frequency.exponentialRampToValueAtTime(sit ? 120 : 210, t + 0.09);
    gain.gain.setValueAtTime(0.06, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.11);
  }

  playDoor(open: boolean) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(open ? 260 : 340, t);
    osc.frequency.exponentialRampToValueAtTime(open ? 380 : 220, t + 0.14);
    gain.gain.setValueAtTime(0.045, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  playGong() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const [freq, amp] of [
      [196, 0.14],
      [293.66, 0.08],
      [392, 0.05],
      [523.25, 0.03],
    ] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(amp, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 1.85);
    }
  }

  /** Updates proximity lounge speaker volume (0..1). Plays gentle lo-fi chords only when > 0. */
  setSpeakerProximity(volume01: number) {
    const clamped = this.muted ? 0 : Math.max(0, Math.min(1, volume01));
    if (clamped <= 0.01) {
      if (this.speakerGain && this.ctx) {
        this.speakerGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
      }
      if (this.speakerTimer) {
        clearInterval(this.speakerTimer);
        this.speakerTimer = null;
        this.speakerPlaying = false;
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!this.speakerGain) {
      this.speakerGain = ctx.createGain();
      this.speakerGain.gain.setValueAtTime(0, ctx.currentTime);
      this.speakerGain.connect(ctx.destination);
    }
    this.speakerGain.gain.setTargetAtTime(clamped * 0.1, ctx.currentTime, 0.15);

    if (!this.speakerPlaying) {
      this.speakerPlaying = true;
      const chords = [
        [261.63, 329.63, 392.0, 493.88], // Cmaj7
        [220.0, 261.63, 329.63, 392.0], // Am7
        [174.61, 220.0, 261.63, 329.63], // Fmaj7
        [196.0, 246.94, 293.66, 392.0], // G6
      ];
      const playChord = () => {
        if (!this.ctx || !this.speakerGain || this.muted) return;
        const notes = chords[this.chordIdx % chords.length]!;
        this.chordIdx += 1;
        const now = this.ctx.currentTime;
        for (const freq of notes) {
          const osc = this.ctx.createOscillator();
          const env = this.ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(freq, now);
          env.gain.setValueAtTime(0.0001, now);
          env.gain.linearRampToValueAtTime(0.18, now + 0.35);
          env.gain.exponentialRampToValueAtTime(0.0001, now + 2.3);
          osc.connect(env).connect(this.speakerGain);
          osc.start(now);
          osc.stop(now + 2.35);
        }
      };
      playChord();
      this.speakerTimer = setInterval(playChord, 2400);
    }
  }

  destroy() {
    if (this.speakerTimer) {
      clearInterval(this.speakerTimer);
      this.speakerTimer = null;
    }
    this.speakerPlaying = false;
  }
}

export const soundEngine = new OfficeSoundEngine();
