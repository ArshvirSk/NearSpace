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

  /** Filtered steam hiss + espresso drip for the coffee machine. */
  playCoffeeBrew() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.9);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * 0.35;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(2400, t);
    filter.Q.setValueAtTime(1.4, t);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.08, t + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.88);
    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start(t);
    noise.stop(t + 0.9);
  }

  /** Rising bubbly water-filling glugs for the water cooler. */
  playWaterPour() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 6; i++) {
      const start = t + i * 0.11;
      const baseFreq = 320 + i * 55;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(baseFreq, start);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.45, start + 0.085);
      gain.gain.setValueAtTime(0.06, start);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.095);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.1);
    }
  }

  /** Three crisp crunchy bites for grabbing/munching a snack. */
  playMunch() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const start = t + i * 0.18;
      const len = Math.floor(ctx.sampleRate * 0.08);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let j = 0; j < len; j++) ch[j] = (Math.random() * 2 - 1) * (1 - j / len);
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1100 + i * 160, start);
      filter.Q.setValueAtTime(2.2, start);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.14, start);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.075);
      noise.connect(filter).connect(gain).connect(ctx.destination);
      noise.start(start);
      noise.stop(start + 0.08);
    }
  }

  /** Tactile click for toggling a floor lamp. */
  playSwitch() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(620, t);
    osc.frequency.exponentialRampToValueAtTime(220, t + 0.03);
    gain.gain.setValueAtTime(0.04, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.04);
  }

  /** Species-specific soft happy sound when petting an office animal. */
  playPetChirp(
    species: "cat" | "dog" | "bird" | "bunny" | "fox" | "red_panda" | "frog" | "tuxedo_cat" = "cat",
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    if (species === "dog" || species === "fox") {
      // Gentle playful yip (fox is slightly higher pitched)
      const base = species === "fox" ? 460 : 340;
      for (let i = 0; i < 2; i++) {
        const start = t + i * 0.13;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(base, start);
        osc.frequency.exponentialRampToValueAtTime(base * 1.7, start + 0.05);
        osc.frequency.exponentialRampToValueAtTime(base * 0.85, start + 0.1);
        gain.gain.setValueAtTime(0.055, start);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.11);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.12);
      }
      return;
    }
    if (species === "bird") {
      // Bright cheerful budgie double tweet
      for (let i = 0; i < 2; i++) {
        const start = t + i * 0.1;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(1400, start);
        osc.frequency.exponentialRampToValueAtTime(2200, start + 0.05);
        osc.frequency.exponentialRampToValueAtTime(1650, start + 0.085);
        gain.gain.setValueAtTime(0.045, start);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.09);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.095);
      }
      return;
    }
    if (species === "frog") {
      // Friendly double ribbit
      for (let i = 0; i < 2; i++) {
        const start = t + i * 0.14;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(180, start);
        osc.frequency.exponentialRampToValueAtTime(420, start + 0.07);
        gain.gain.setValueAtTime(0.035, start);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.09);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.1);
      }
      return;
    }
    if (species === "bunny" || species === "red_panda") {
      // Soft high squeak / chirp
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(species === "red_panda" ? 720 : 880, t);
      osc.frequency.exponentialRampToValueAtTime(species === "red_panda" ? 1100 : 1240, t + 0.08);
      gain.gain.setValueAtTime(0.04, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.12);
      return;
    }
    // Cat / tuxedo cat: soft upward chirp
    const pitch = species === "tuxedo_cat" ? 420 : 520;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(pitch, t);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.5, t + 0.12);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.2, t + 0.22);
    gain.gain.setValueAtTime(0.055, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.25);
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
