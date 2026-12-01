import { describe, expect, it } from 'vitest';
import { RetroAudio } from './RetroAudio';

describe('RetroAudio — SFX & Chiptune Battle Music Toggle', () => {
  it('defaults SFX and BGM to enabled and safely no-ops in non-browser environments', () => {
    const audio = new RetroAudio();
    expect(audio.isEnabled()).toBe(true);
    expect(audio.isMusicEnabled()).toBe(true);
    expect(audio.isMusicPlaying()).toBe(false);

    // Safe no-op calls without window.AudioContext
    expect(() => audio.startMusic()).not.toThrow();
    expect(() => audio.ensureMusicPlaying()).not.toThrow();
    expect(() => audio.setBattleIntensity('combat')).not.toThrow();
    expect(() => audio.setBattleIntensity('main')).not.toThrow();
    expect(() => audio.playSummon()).not.toThrow();
    expect(() => audio.playVictory()).not.toThrow();
    expect(() => audio.stopMusic()).not.toThrow();
    expect(() => audio.destroy()).not.toThrow();
  });

  it('toggles SFX and BGM independently and cleans up cleanly on destroy', () => {
    const audio = new RetroAudio();

    audio.setEnabled(false);
    expect(audio.isEnabled()).toBe(false);
    expect(audio.isMusicEnabled()).toBe(true);

    audio.setMusicEnabled(false);
    expect(audio.isMusicEnabled()).toBe(false);
    expect(audio.isMusicPlaying()).toBe(false);

    audio.setMusicEnabled(true);
    expect(audio.isMusicEnabled()).toBe(true);

    audio.setEnabled(true);
    expect(audio.isEnabled()).toBe(true);

    audio.destroy();
    expect(audio.isMusicPlaying()).toBe(false);
  });
});
