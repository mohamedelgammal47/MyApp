// Web Audio synthesizer for zero-network, 100% local procedural background tracks
// Uses shared AudioContext + master GainNode + tracked oscillators for instant stop/volume control
import { getSharedAudioContext } from './sfxSynth';

class SynthesizedMusicPlayer {
  private isPlaying = false;
  private timerId: any = null;
  private volume = 0.4;
  private currentTrack = 'challenge';
  private masterGain: GainNode | null = null;
  private activeOscillators = new Set<OscillatorNode>();

  private ensureMasterGain(): { ctx: AudioContext; master: GainNode } | null {
    const ctx = getSharedAudioContext();
    if (!ctx) return null;
    if (!this.masterGain || this.masterGain.context !== ctx) {
      this.masterGain = ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.volume, ctx.currentTime);
      this.masterGain.connect(ctx.destination);
    }
    return { ctx, master: this.masterGain };
  }

  private scheduleNote(
    ctx: AudioContext,
    master: GainNode,
    type: OscillatorType,
    freq: number,
    startTime: number,
    duration: number,
    peakGain: number,
    attack = 0.015,
    release = 0.1
  ) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, peakGain), startTime + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration + release);

    osc.connect(gain);
    gain.connect(master);

    this.activeOscillators.add(osc);
    osc.onended = () => {
      this.activeOscillators.delete(osc);
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {}
    };

    osc.start(startTime);
    osc.stop(startTime + duration + release + 0.03);
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.masterGain.context.state !== 'closed') {
      try {
        this.masterGain.gain.setTargetAtTime(this.volume, this.masterGain.context.currentTime, 0.03);
      } catch {}
    }
  }

  public play(trackId = 'challenge') {
    this.stop();
    this.currentTrack = trackId;
    this.isPlaying = true;
    const ready = this.ensureMasterGain();
    if (!ready) return;

    const startNow = () => {
      if (!this.isPlaying || this.currentTrack !== trackId) return;
      try {
        ready.master.gain.setValueAtTime(this.volume, ready.ctx.currentTime);
      } catch {}

      if (trackId === 'fur-elise') {
        this.playFurEliseLoop();
      } else if (trackId === 'rondo-alla-turca' || trackId === 'rondo') {
        this.playRondoLoop();
      } else {
        this.playChallengeLoop();
      }
    };

    if (ready.ctx.state === 'suspended') {
      ready.ctx.resume().then(startNow).catch(() => {});
    } else {
      startNow();
    }
  }

  public stop() {
    this.isPlaying = false;
    if (this.timerId) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    // Immediately silence & stop all scheduled oscillators so zero notes bleed after stop/switch
    this.activeOscillators.forEach((osc) => {
      try {
        osc.stop();
        osc.disconnect();
      } catch {}
    });
    this.activeOscillators.clear();
  }

  public getIsPlaying() {
    return this.isPlaying;
  }

  private playChallengeLoop() {
    if (!this.isPlaying) return;
    const ready = this.ensureMasterGain();
    if (!ready) return;
    const { ctx, master } = ready;

    if (this.volume <= 0.001) {
      this.timerId = setTimeout(() => {
        if (this.isPlaying) this.playChallengeLoop();
      }, 2000);
      return;
    }

    const D3 = 146.83, Bb2 = 116.54, G2 = 98.0, A2 = 110.0;
    const D4 = 293.66, F4 = 349.23, A4 = 440.0, Bb4 = 466.16, G4 = 392.0, Cs4 = 277.18, E4 = 329.63;

    const pattern: { f: number; d: number; bass?: number }[] = [
      { f: D4, d: 0.22, bass: D3 }, { f: F4, d: 0.22 }, { f: A4, d: 0.22 }, { f: F4, d: 0.22 },
      { f: D4, d: 0.22, bass: D3 }, { f: A4, d: 0.22 }, { f: F4, d: 0.22 }, { f: D4, d: 0.22 },
      { f: D4, d: 0.22, bass: Bb2 }, { f: F4, d: 0.22 }, { f: Bb4, d: 0.22 }, { f: F4, d: 0.22 },
      { f: D4, d: 0.22, bass: Bb2 }, { f: Bb4, d: 0.22 }, { f: A4, d: 0.22 }, { f: F4, d: 0.22 },
      { f: D4, d: 0.22, bass: G2 }, { f: G4, d: 0.22 }, { f: Bb4, d: 0.22 }, { f: G4, d: 0.22 },
      { f: D4, d: 0.22, bass: G2 }, { f: Bb4, d: 0.22 }, { f: G4, d: 0.22 }, { f: F4, d: 0.22 },
      { f: Cs4, d: 0.22, bass: A2 }, { f: E4, d: 0.22 }, { f: A4, d: 0.22 }, { f: E4, d: 0.22 },
      { f: Cs4, d: 0.22, bass: A2 }, { f: E4, d: 0.22 }, { f: G4, d: 0.22 }, { f: E4, d: 0.22 },
    ];

    let offset = 0;
    const now = ctx.currentTime + 0.04;

    pattern.forEach((step) => {
      this.scheduleNote(ctx, master, 'triangle', step.f, now + offset, step.d, 0.22, 0.015, 0.08);
      if (step.bass) {
        this.scheduleNote(ctx, master, 'sine', step.bass, now + offset, step.d * 3.6, 0.32, 0.02, 0.12);
      }
      offset += step.d;
    });

    this.timerId = setTimeout(() => {
      if (this.isPlaying) this.playChallengeLoop();
    }, offset * 1000);
  }

  private playRondoLoop() {
    if (!this.isPlaying) return;
    const ready = this.ensureMasterGain();
    if (!ready) return;
    const { ctx, master } = ready;

    if (this.volume <= 0.001) {
      this.timerId = setTimeout(() => {
        if (this.isPlaying) this.playRondoLoop();
      }, 2000);
      return;
    }

    const Gs4 = 415.3, A4 = 440.0, B4 = 493.88, C5 = 523.25, D5 = 587.33, E5 = 659.25, F5 = 698.46;
    const A3 = 220.0, E3 = 164.81;

    const notes: { f: number; d: number; bass?: number }[] = [
      { f: B4, d: 0.14 }, { f: A4, d: 0.14 }, { f: Gs4, d: 0.14 }, { f: A4, d: 0.14 },
      { f: C5, d: 0.42, bass: A3 },
      { f: D5, d: 0.14 }, { f: C5, d: 0.14 }, { f: B4, d: 0.14 }, { f: C5, d: 0.14 },
      { f: E5, d: 0.42, bass: A3 },
      { f: F5, d: 0.14 }, { f: E5, d: 0.14 }, { f: D5, d: 0.14 }, { f: E5, d: 0.14 },
      { f: B4, d: 0.14, bass: E3 }, { f: C5, d: 0.14 }, { f: D5, d: 0.14 }, { f: B4, d: 0.14 },
      { f: C5, d: 0.28, bass: A3 }, { f: A4, d: 0.28 }, { f: A4, d: 0.42 },
    ];

    let offset = 0;
    const now = ctx.currentTime + 0.04;

    notes.forEach((n) => {
      this.scheduleNote(ctx, master, 'triangle', n.f, now + offset, n.d, 0.25, 0.012, 0.12);
      if (n.bass) {
        this.scheduleNote(ctx, master, 'sine', n.bass, now + offset, 0.35, 0.3, 0.015, 0.1);
      }
      offset += n.d;
    });

    this.timerId = setTimeout(() => {
      if (this.isPlaying) this.playRondoLoop();
    }, offset * 1000);
  }

  private playFurEliseLoop() {
    if (!this.isPlaying) return;
    const ready = this.ensureMasterGain();
    if (!ready) return;
    const { ctx, master } = ready;

    if (this.volume <= 0.001) {
      this.timerId = setTimeout(() => {
        if (this.isPlaying) this.playFurEliseLoop();
      }, 2000);
      return;
    }

    const E5 = 659.25, Ds5 = 622.25, B4 = 493.88, D5 = 587.33, C5 = 523.25;
    const A4 = 440.0, C4 = 261.63, E4 = 329.63, Gs4 = 415.3, A3 = 220.0, E3 = 164.81;

    const notes: { f: number; d: number; isBass?: boolean }[] = [
      { f: E5, d: 0.22 }, { f: Ds5, d: 0.22 }, { f: E5, d: 0.22 }, { f: Ds5, d: 0.22 },
      { f: E5, d: 0.22 }, { f: B4, d: 0.22 }, { f: D5, d: 0.22 }, { f: C5, d: 0.22 },
      { f: A4, d: 0.48 }, { f: A3, d: 0.48, isBass: true },
      { f: C4, d: 0.22 }, { f: E4, d: 0.22 }, { f: A4, d: 0.22 },
      { f: B4, d: 0.48 }, { f: E3, d: 0.48, isBass: true },
      { f: E4, d: 0.22 }, { f: Gs4, d: 0.22 }, { f: B4, d: 0.22 },
      { f: C5, d: 0.48 }, { f: A3, d: 0.48, isBass: true },
      { f: E5, d: 0.22 }, { f: Ds5, d: 0.22 }, { f: E5, d: 0.22 }, { f: Ds5, d: 0.22 },
      { f: E5, d: 0.22 }, { f: B4, d: 0.22 }, { f: D5, d: 0.22 }, { f: C5, d: 0.22 },
      { f: A4, d: 0.52 }, { f: A3, d: 0.52, isBass: true },
      { f: C4, d: 0.22 }, { f: E4, d: 0.22 }, { f: A4, d: 0.22 },
      { f: B4, d: 0.48 }, { f: E3, d: 0.48, isBass: true },
      { f: E4, d: 0.22 }, { f: C5, d: 0.22 }, { f: B4, d: 0.22 },
      { f: A4, d: 0.7 }, { f: A3, d: 0.7, isBass: true },
    ];

    let offset = 0;
    const now = ctx.currentTime + 0.05;

    notes.forEach((n) => {
      this.scheduleNote(
        ctx,
        master,
        n.isBass ? 'triangle' : 'sine',
        n.f,
        now + offset,
        n.d,
        n.isBass ? 0.35 : 0.28,
        0.02,
        0.3
      );
      if (!n.isBass) {
        offset += n.d;
      }
    });

    this.timerId = setTimeout(() => {
      if (this.isPlaying) this.playFurEliseLoop();
    }, offset * 1000);
  }
}

export const synthMusicPlayer = new SynthesizedMusicPlayer();
