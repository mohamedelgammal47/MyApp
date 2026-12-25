import { getSharedAudioContext } from './sfxSynth';

export type TrackTimeOfDay = 'day' | 'night';

// Lightweight WebAudio Aerodynamic Turbo Whoosh & Warm Sub-Bass Engine (zero Three.js dependency)
export function playRaceAudio(
  type: 'rev' | 'nitro_max' | 'nitro_super' | 'nitro_normal' | 'sputter',
  sfxVolume: number = 0.8
) {
  try {
    const vol = Math.max(0, Math.min(1, sfxVolume));
    if (vol <= 0.001) return;
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const createNoiseWhoosh = (
      duration: number,
      startFreq: number,
      peakFreq: number,
      endFreq: number,
      peakGain: number,
      qFactor = 1.8
    ) => {
      const bufferSize = Math.floor(ctx.sampleRate * duration);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.08 * white) / 1.08;
        lastOut = data[i];
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.setValueAtTime(qFactor, now);
      filter.frequency.setValueAtTime(startFreq, now);
      filter.frequency.exponentialRampToValueAtTime(peakFreq, now + duration * 0.35);
      filter.frequency.exponentialRampToValueAtTime(endFreq, now + duration);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0008, now);
      gain.gain.linearRampToValueAtTime(Math.max(0.001, peakGain * vol), now + duration * 0.25);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      noise.start(now);
      noise.stop(now + duration);
    };

    if (type === 'rev') {
      createNoiseWhoosh(0.32, 180, 620, 220, 0.16, 2.2);

      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(65, now);
      sub.frequency.exponentialRampToValueAtTime(115, now + 0.15);
      sub.frequency.exponentialRampToValueAtTime(75, now + 0.3);
      subGain.gain.setValueAtTime(0.0008, now);
      subGain.gain.linearRampToValueAtTime(Math.max(0.001, 0.14 * vol), now + 0.06);
      subGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.32);
      sub.connect(subGain);
      subGain.connect(ctx.destination);
      sub.start(now);
      sub.stop(now + 0.33);
    } else if (type === 'nitro_max' || type === 'nitro_super' || type === 'nitro_normal') {
      const dur = type === 'nitro_max' ? 0.95 : type === 'nitro_super' ? 0.78 : 0.6;
      const peakF = type === 'nitro_max' ? 1450 : type === 'nitro_super' ? 1050 : 750;
      createNoiseWhoosh(dur, 220, peakF, 280, type === 'nitro_max' ? 0.34 : 0.24, 1.4);

      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(58, now);
      sub.frequency.exponentialRampToValueAtTime(135, now + 0.28);
      sub.frequency.exponentialRampToValueAtTime(48, now + dur);
      subGain.gain.setValueAtTime(0.0008, now);
      subGain.gain.linearRampToValueAtTime(Math.max(0.001, 0.28 * vol), now + 0.05);
      subGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      sub.connect(subGain);
      subGain.connect(ctx.destination);
      sub.start(now);
      sub.stop(now + dur + 0.02);

      const notes =
        type === 'nitro_max'
          ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
          : type === 'nitro_super'
          ? [523.25, 659.25, 783.99, 1046.5]
          : [440, 554.37, 659.25];

      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const lp = ctx.createBiquadFilter();
        const g = ctx.createGain();
        const t0 = now + idx * 0.045;

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0);

        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(2400, t0);

        g.gain.setValueAtTime(0.0008, t0);
        g.gain.linearRampToValueAtTime(Math.max(0.001, 0.14 * vol), t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.45);

        osc.connect(lp);
        lp.connect(g);
        g.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.48);
      });
    } else if (type === 'sputter') {
      createNoiseWhoosh(0.35, 500, 320, 120, 0.14, 2.5);
    }
  } catch {
    // Ignore audio context restrictions
  }
}
