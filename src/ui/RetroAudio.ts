/**
 * Lightweight 32-bit / chiptune Web Audio synthesizer for snappy game feel.
 * Zero external audio files required; gracefully no-ops when muted or unsupported.
 */
export class RetroAudio {
  private ctx: AudioContext | null = null;
  private enabled = true;

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  private getContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') {
      return null;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume = 0.09,
    delay = 0
  ): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, freqEnd),
        now + duration
      );
    }

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  private noise(duration: number, volume = 0.08, delay = 0): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const sampleRate = ctx.sampleRate;
    const frameCount = Math.max(1, Math.floor(sampleRate * duration));
    const buffer = ctx.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }

    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  /**
   * High-pass filtered electric crackle & sizzling fizzle burst for arcane card plays!
   */
  private playArcaneCrackle(duration = 0.55, volume = 0.08): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const sampleRate = ctx.sampleRate;
    const frameCount = Math.max(1, Math.floor(sampleRate * duration));
    const buffer = ctx.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);

    // Sparse sharp pops (electric crackle) + continuous high-frequency sizzle bed
    for (let i = 0; i < frameCount; i += 1) {
      const progress = i / frameCount;
      const env = Math.pow(1 - progress, 1.4);
      const sizzle = (Math.random() * 2 - 1) * 0.35;
      const snap = Math.random() < 0.018 ? (Math.random() * 2 - 1) * 1.9 : 0;
      data[i] = Math.max(-1, Math.min(1, (sizzle + snap) * env));
    }

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(3400, now);
    filter.frequency.exponentialRampToValueAtTime(1600, now + duration);
    filter.Q.setValueAtTime(1.1, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);

    // Rapid glittering high-pitched arcane spark pings
    for (let k = 0; k < 4; k += 1) {
      const f = 920 + Math.random() * 1400;
      this.tone(f, f * 1.35, 0.045, 'triangle', 0.032, k * 0.065);
    }
  }

  playSelect(): void {
    this.tone(520, 680, 0.06, 'square', 0.05);
  }

  playSummon(): void {
    this.tone(130, 65, 0.14, 'triangle', 0.14);
    this.tone(330, 520, 0.09, 'square', 0.06, 0.04);
    this.tone(520, 780, 0.12, 'square', 0.06, 0.1);
    this.playArcaneCrackle(0.58, 0.09);
  }

  playSpell(): void {
    this.tone(440, 1280, 0.18, 'sawtooth', 0.06);
    this.tone(880, 320, 0.2, 'triangle', 0.07, 0.08);
    this.playArcaneCrackle(0.68, 0.11);
  }

  playRelic(): void {
    this.tone(523.25, 523.25, 0.08, 'square', 0.06, 0);
    this.tone(659.25, 659.25, 0.08, 'square', 0.06, 0.07);
    this.tone(783.99, 783.99, 0.1, 'square', 0.06, 0.14);
    this.tone(1046.5, 1046.5, 0.18, 'triangle', 0.09, 0.21);
    this.playArcaneCrackle(0.52, 0.08);
  }

  playAttack(isRanged: boolean): void {
    if (isRanged) {
      this.tone(1400, 360, 0.15, 'sawtooth', 0.07);
      this.tone(900, 260, 0.12, 'square', 0.05, 0.03);
    } else {
      this.noise(0.09, 0.09);
      this.tone(240, 90, 0.12, 'sawtooth', 0.1);
    }
  }

  playDamage(isLethal: boolean): void {
    this.noise(isLethal ? 0.22 : 0.11, isLethal ? 0.12 : 0.08);
    this.tone(isLethal ? 140 : 180, 42, isLethal ? 0.26 : 0.13, 'square', 0.11);
  }

  playDestroy(): void {
    this.noise(0.24, 0.1);
    this.tone(420, 140, 0.12, 'square', 0.07);
    this.tone(260, 70, 0.18, 'sawtooth', 0.08, 0.08);
  }

  playTurnChange(): void {
    this.tone(392, 392, 0.07, 'square', 0.05, 0);
    this.tone(587.33, 587.33, 0.11, 'square', 0.05, 0.06);
  }

  playCombatStart(): void {
    this.tone(220, 330, 0.09, 'sawtooth', 0.08, 0);
    this.tone(330, 440, 0.11, 'sawtooth', 0.09, 0.07);
    this.noise(0.08, 0.07, 0.06);
  }

  playHeal(): void {
    this.tone(523.25, 659.25, 0.1, 'triangle', 0.08, 0);
    this.tone(659.25, 880, 0.14, 'triangle', 0.08, 0.08);
    this.tone(1046.5, 1174.66, 0.16, 'sine', 0.07, 0.15);
  }

  playBuff(): void {
    this.tone(320, 640, 0.1, 'square', 0.06, 0);
    this.tone(480, 960, 0.14, 'triangle', 0.08, 0.07);
  }

  playDraw(): void {
    this.tone(620, 920, 0.07, 'triangle', 0.045, 0);
  }

  playGuardBlock(): void {
    this.tone(180, 120, 0.12, 'square', 0.1, 0);
    this.tone(760, 520, 0.09, 'triangle', 0.07, 0.02);
  }

  playPierce(): void {
    this.noise(0.14, 0.1, 0);
    this.tone(920, 220, 0.18, 'sawtooth', 0.09, 0);
  }

  playVictory(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.tone(n, n, i === notes.length - 1 ? 0.35 : 0.11, 'square', 0.07, i * 0.1);
    });
  }
}
