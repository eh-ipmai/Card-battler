/**
 * Lightweight 32-bit / chiptune Web Audio synthesizer for snappy game feel,
 * including a toggleable Web Audio chiptune battle music loop.
 * Zero external audio files required; gracefully no-ops when muted or unsupported.
 */

const SFX_STORAGE_KEY = 'card_battler_sfx_v1';
const BGM_STORAGE_KEY = 'card_battler_bgm_v1';

export type BattleIntensity = 'main' | 'combat';

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return fallback;
    }
    const raw = window.localStorage.getItem(key);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
    return fallback;
  } catch {
    return fallback;
  }
}

function writeStoredBool(key: string, value: boolean): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value ? '1' : '0');
    }
  } catch {
    // Ignore private-browsing or storage quota errors
  }
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// 8-bar (64 eighth-note steps) heroic D-minor 16-bit RPG Colosseum Battle theme
// 0 = rest; MIDI note numbers (D4=62, F4=65, A4=69, D5=74)
const BGM_LEAD: readonly number[] = [
  // Bar 1 (Dm): heroic fanfare pickup
  62, 0, 65, 69, 74, 0, 72, 69,
  // Bar 2 (Bb): driving response
  70, 69, 65, 0, 62, 65, 69, 0,
  // Bar 3 (C): ascending tension
  67, 0, 72, 74, 76, 0, 74, 72,
  // Bar 4 (A7): crisp turnaround
  73, 0, 69, 73, 76, 73, 69, 0,
  // Bar 5 (Dm): soaring B-phrase
  74, 0, 77, 76, 74, 72, 69, 0,
  // Bar 6 (Gm): heroic peak
  70, 0, 74, 77, 79, 0, 77, 74,
  // Bar 7 (Bb -> C): climactic climb
  70, 72, 74, 0, 72, 74, 76, 79,
  // Bar 8 (Dm -> A7): energetic cadence back to Bar 1
  77, 74, 69, 0, 73, 76, 73, 69,
];

const BGM_ARP: readonly number[] = [
  // Bar 1 (Dm)
  50, 57, 62, 57, 53, 57, 62, 57,
  // Bar 2 (Bb)
  46, 53, 58, 53, 50, 53, 58, 53,
  // Bar 3 (C)
  48, 55, 60, 55, 52, 55, 60, 55,
  // Bar 4 (A7)
  45, 52, 57, 61, 57, 52, 55, 52,
  // Bar 5 (Dm)
  50, 57, 62, 65, 62, 57, 53, 57,
  // Bar 6 (Gm)
  43, 50, 55, 58, 55, 50, 58, 55,
  // Bar 7 (Bb -> C)
  46, 53, 58, 53, 48, 55, 60, 55,
  // Bar 8 (Dm -> A7)
  50, 57, 62, 57, 45, 52, 57, 61,
];

const BGM_BASS: readonly number[] = [
  // Bar 1 (Dm)
  38, 50, 38, 50, 38, 50, 41, 45,
  // Bar 2 (Bb)
  34, 46, 34, 46, 34, 46, 38, 41,
  // Bar 3 (C)
  36, 48, 36, 48, 36, 48, 40, 43,
  // Bar 4 (A7)
  33, 45, 33, 45, 37, 45, 43, 40,
  // Bar 5 (Dm)
  38, 50, 38, 50, 41, 50, 45, 50,
  // Bar 6 (Gm)
  43, 55, 43, 55, 46, 55, 50, 46,
  // Bar 7 (Bb -> C)
  34, 46, 34, 46, 36, 48, 36, 48,
  // Bar 8 (Dm -> A7)
  38, 50, 38, 45, 33, 45, 37, 40,
];

const STEP_DURATION_SEC = 60 / 144 / 2; // 144 BPM eighth-note pulse (~0.208s)
const SCHEDULER_INTERVAL_MS = 50;
const LOOKAHEAD_SEC = 0.16;

export class RetroAudio {
  private ctx: AudioContext | null = null;
  private enabled: boolean;
  private musicEnabled: boolean;
  private musicPlaying = false;
  private battleIntensity: BattleIntensity = 'main';
  private musicGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private schedulerId: ReturnType<typeof setInterval> | null = null;
  private nextNoteTime = 0;
  private currentStep = 0;

  constructor() {
    this.enabled = readStoredBool(SFX_STORAGE_KEY, true);
    this.musicEnabled = readStoredBool(BGM_STORAGE_KEY, true);
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    writeStoredBool(SFX_STORAGE_KEY, enabled);
  }

  isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  isMusicPlaying(): boolean {
    return this.musicPlaying;
  }

  setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    writeStoredBool(BGM_STORAGE_KEY, enabled);
    if (enabled) {
      this.startMusic();
    } else {
      this.stopMusic();
    }
  }

  setBattleIntensity(intensity: BattleIntensity): void {
    this.battleIntensity = intensity;
    if (this.musicFilter && this.ctx) {
      const targetFreq = intensity === 'combat' ? 3800 : 2500;
      this.musicFilter.frequency.setTargetAtTime(
        targetFreq,
        this.ctx.currentTime,
        0.12
      );
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') {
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

  private getSfxContext(): AudioContext | null {
    if (!this.enabled) {
      return null;
    }
    return this.ensureContext();
  }

  private ensureMusicBus(ctx: AudioContext): GainNode {
    if (!this.musicFilter) {
      this.musicFilter = ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.setValueAtTime(
        this.battleIntensity === 'combat' ? 3800 : 2500,
        ctx.currentTime
      );
      this.musicFilter.Q.setValueAtTime(0.7, ctx.currentTime);
    }
    if (!this.musicGain) {
      this.musicGain = ctx.createGain();
      this.musicGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      this.musicFilter.connect(this.musicGain);
      this.musicGain.connect(ctx.destination);
    }
    return this.musicGain;
  }

  private getSharedNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.25));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  startMusic(): void {
    if (!this.musicEnabled) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }

    const bus = this.ensureMusicBus(ctx);
    const now = ctx.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setTargetAtTime(0.55, now, 0.06);

    if (this.musicPlaying) {
      return;
    }

    this.musicPlaying = true;
    this.nextNoteTime = now + 0.05;
    this.scheduleBgmTick();
    this.schedulerId = setInterval(() => {
      this.scheduleBgmTick();
    }, SCHEDULER_INTERVAL_MS);
  }

  /**
   * Called on user gestures inside the Arena to unlock suspended AudioContext
   * when BGM is enabled by default.
   */
  ensureMusicPlaying(): void {
    if (!this.musicEnabled) {
      return;
    }
    if (!this.musicPlaying) {
      this.startMusic();
      return;
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  stopMusic(): void {
    if (this.schedulerId !== null) {
      clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
    this.musicPlaying = false;

    if (this.musicGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setTargetAtTime(0.0001, now, 0.03);
    }
  }

  destroy(): void {
    this.stopMusic();
    if (this.ctx) {
      const toClose = this.ctx;
      this.ctx = null;
      this.musicGain = null;
      this.musicFilter = null;
      this.noiseBuffer = null;
      toClose.close().catch(() => {});
    }
  }

  private scheduleBgmTick(): void {
    if (!this.musicPlaying || !this.musicEnabled || !this.ctx || !this.musicFilter) {
      return;
    }
    if (this.ctx.state === 'suspended') {
      // Keep nextNoteTime fresh so resuming doesn't dump a backlog of notes
      this.nextNoteTime = this.ctx.currentTime + 0.05;
      return;
    }

    const horizon = this.ctx.currentTime + LOOKAHEAD_SEC;
    if (this.nextNoteTime < this.ctx.currentTime - 0.1) {
      this.nextNoteTime = this.ctx.currentTime + 0.04;
    }

    while (this.nextNoteTime < horizon) {
      this.scheduleBgmStep(this.ctx, this.musicFilter, this.currentStep, this.nextNoteTime);
      this.nextNoteTime += STEP_DURATION_SEC;
      this.currentStep = (this.currentStep + 1) % BGM_LEAD.length;
    }
  }

  private scheduleBgmStep(
    ctx: AudioContext,
    dest: AudioNode,
    step: number,
    time: number
  ): void {
    const isCombat = this.battleIntensity === 'combat';
    const leadMidi = BGM_LEAD[step];
    const arpMidi = BGM_ARP[step];
    const bassMidi = BGM_BASS[step];
    const beatInBar = step % 8;

    // Channel 1: Square Lead
    if (leadMidi > 0) {
      const nextIsRest = BGM_LEAD[(step + 1) % BGM_LEAD.length] === 0;
      const dur = nextIsRest ? STEP_DURATION_SEC * 1.65 : STEP_DURATION_SEC * 0.82;
      this.scheduleSynthNote(
        ctx,
        dest,
        midiToFreq(leadMidi),
        time,
        dur,
        'square',
        isCombat ? 0.058 : 0.046
      );
    }

    // Channel 2: Triangle Harmony Arpeggio
    if (arpMidi > 0) {
      this.scheduleSynthNote(
        ctx,
        dest,
        midiToFreq(arpMidi),
        time,
        STEP_DURATION_SEC * 0.72,
        'triangle',
        isCombat ? 0.04 : 0.032
      );
    }

    // Channel 3: Pumping Triangle Bass
    if (bassMidi > 0) {
      this.scheduleSynthNote(
        ctx,
        dest,
        midiToFreq(bassMidi),
        time,
        STEP_DURATION_SEC * 0.85,
        'triangle',
        0.085
      );
    }

    // Channel 4: Chiptune Percussion (Kick, Snare, Hi-Hat)
    if (beatInBar === 0 || beatInBar === 4 || (isCombat && beatInBar === 5)) {
      this.scheduleKick(ctx, dest, time, isCombat ? 0.11 : 0.09);
    }
    if (beatInBar === 2 || beatInBar === 6) {
      this.scheduleSnare(ctx, dest, time, isCombat ? 0.055 : 0.042);
    }
    if (beatInBar % 2 === 1 || isCombat) {
      this.scheduleHat(ctx, dest, time, isCombat ? 0.024 : 0.016);
    }
  }

  private scheduleSynthNote(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    type: OscillatorType,
    volume: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.015);
  }

  private scheduleKick(
    ctx: AudioContext,
    dest: AudioNode,
    startTime: number,
    volume: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, startTime);
    osc.frequency.exponentialRampToValueAtTime(42, startTime + 0.085);

    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.095);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + 0.105);
  }

  private scheduleSnare(
    ctx: AudioContext,
    dest: AudioNode,
    startTime: number,
    volume: number
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = this.getSharedNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1800, startTime);
    filter.Q.setValueAtTime(0.8, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.085);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(startTime);
    src.stop(startTime + 0.095);
  }

  private scheduleHat(
    ctx: AudioContext,
    dest: AudioNode,
    startTime: number,
    volume: number
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = this.getSharedNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(6200, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.032);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(startTime);
    src.stop(startTime + 0.04);
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume = 0.09,
    delay = 0
  ): void {
    const ctx = this.getSfxContext();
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
    const ctx = this.getSfxContext();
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
    const ctx = this.getSfxContext();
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
    this.stopMusic();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.tone(n, n, i === notes.length - 1 ? 0.35 : 0.11, 'square', 0.07, i * 0.1);
    });
  }
}
