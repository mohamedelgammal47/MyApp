let sharedAudioCtx: AudioContext | null = null;
let audioUnlocked = false;

export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioCtx) {
      sharedAudioCtx = new AudioCtx();
      audioUnlocked = false;
    }
  }
  if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/**
 * Unlocks Web Audio on iOS Safari, Android Chrome, and interactive smartboards
 * inside a user gesture by resuming the AudioContext and playing a silent 1-sample buffer.
 */
export function unlockAudioContext(): AudioContext | null {
  const ctx = getSharedAudioContext();
  if (!ctx) return null;
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (!audioUnlocked) {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
      audioUnlocked = true;
    }
  } catch {}
  return ctx;
}

// Web Audio synthesizer: 100% local, zero-network sound effects respecting sfxVolume
export function synthesizeBeep(
  type:
    | 'correct'
    | 'wrong'
    | 'timeup'
    | 'spin'
    | 'applause'
    | 'boxOpen'
    | 'swap'
    | 'click'
    | 'freeze'
    | 'penalty'
    | 'unfreeze'
    | 'tick'
    | 'urgent-tick'
    | string,
  volumeMultiplier = 0.8
): void {
  try {
    const vol = Math.max(0, Math.min(1, volumeMultiplier));
    if (vol <= 0.001) return;

    const ctx = unlockAudioContext();
    if (!ctx) return;

    const runSynth = () => {
      try {
        if (ctx.state === 'closed') return;
        const now = ctx.currentTime + 0.005;

        if (type === 'click') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.exponentialRampToValueAtTime(360, now + 0.045);
      gain.gain.setValueAtTime(0.18 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    } else if (type === 'boxOpen') {
      const popOsc = ctx.createOscillator();
      const popGain = ctx.createGain();
      popOsc.type = 'triangle';
      popOsc.frequency.setValueAtTime(320, now);
      popOsc.frequency.exponentialRampToValueAtTime(80, now + 0.08);
      popGain.gain.setValueAtTime(0.35 * vol, now);
      popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      popOsc.connect(popGain);
      popGain.connect(ctx.destination);
      popOsc.start(now);
      popOsc.stop(now + 0.09);

      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const noteTime = now + 0.04 + idx * 0.06;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, noteTime);
        gain.gain.setValueAtTime(0.2 * vol, noteTime);
        gain.gain.exponentialRampToValueAtTime(0.001, noteTime + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(noteTime);
        osc.stop(noteTime + 0.5);
      });
    } else if (type === 'correct') {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t = now + i * 0.055;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.26 * vol, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.44);
      });
    } else if (type === 'wrong') {
      [220, 164.81].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const lp = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        const t = now + i * 0.11;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(600, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.28 * vol, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
        osc.connect(lp);
        lp.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.28);
      });
    } else if (type === 'timeup') {
      const tones = [
        { f: 440, t: 0, d: 0.16 },
        { f: 349.23, t: 0.18, d: 0.16 },
        { f: 261.63, t: 0.36, d: 0.42 },
      ];
      tones.forEach((tone) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = now + tone.t;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(tone.f, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.35 * vol, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, start + tone.d);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + tone.d + 0.02);
      });
    } else if (type === 'applause') {
      const fanfare = [
        { f: 523.25, t: 0, d: 0.14 },
        { f: 659.25, t: 0.1, d: 0.14 },
        { f: 783.99, t: 0.2, d: 0.14 },
        { f: 1046.5, t: 0.32, d: 0.55 },
        { f: 1318.51, t: 0.32, d: 0.55 },
      ];
      fanfare.forEach((n) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = now + n.t;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(n.f, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.24 * vol, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + n.d);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + n.d + 0.03);
      });
    } else if (type === 'spin') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.06);
      gain.gain.setValueAtTime(0.16 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.07);
    } else if (type === 'hype-up') {
      const freqs = [523.25, 783.99, 1046.5, 1318.51];
      freqs.forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t = now + i * 0.05;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.22 * vol, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.37);
      });
    } else if (type === 'frenzy') {
      const chord = [523.25, 659.25, 783.99, 1046.5, 1318.51];
      chord.forEach((f, i) => {
        const osc = ctx.createOscillator();
        const lp = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        const t = now + i * 0.03;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, t);
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(2200, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.18 * vol, t + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.85);
        osc.connect(lp);
        lp.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.88);
      });
    } else if (type === 'whoosh-slide') {
      const dur = 0.22;
      const bufSize = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < bufSize; i++) {
        const w = Math.random() * 2 - 1;
        data[i] = (last + 0.1 * w) / 1.1;
        last = data[i];
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.setValueAtTime(2.0, now);
      bp.frequency.setValueAtTime(260, now);
      bp.frequency.exponentialRampToValueAtTime(920, now + dur * 0.5);
      bp.frequency.exponentialRampToValueAtTime(340, now + dur);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.16 * vol, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      noise.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now);
      noise.stop(now + dur);
    } else if (type === 'gong-dramatic') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(98, now);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.8);
      gain.gain.setValueAtTime(0.32 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 1.15);
    } else if (type === 'swap') {
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(480, now);
      osc1.frequency.exponentialRampToValueAtTime(720, now + 0.12);
      gain1.gain.setValueAtTime(0.2 * vol, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.15);

      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(640, now + 0.06);
      osc2.frequency.exponentialRampToValueAtTime(960, now + 0.18);
      gain2.gain.setValueAtTime(0.15 * vol, now + 0.06);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.06);
      osc2.stop(now + 0.22);
    } else if (type === 'freeze') {
      const freqs = [1046, 1318, 1567, 2093];
      freqs.forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + i * 0.04);
        gain.gain.setValueAtTime(0.16 * vol, now + i * 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.04 + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.04);
        osc.stop(now + i * 0.04 + 0.25);
      });
    } else if (type === 'penalty') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.setValueAtTime(240, now + 0.12);
      gain.gain.setValueAtTime(0.22 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.28);
    } else if (type === 'unfreeze') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.2);
      gain.gain.setValueAtTime(0.2 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    } else if (type === 'tick') {
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'square';
      osc1.frequency.setValueAtTime(1400, now);
      osc1.frequency.exponentialRampToValueAtTime(300, now + 0.035);
      gain1.gain.setValueAtTime(0.55 * vol, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.04);

      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(750, now);
      osc2.frequency.exponentialRampToValueAtTime(220, now + 0.065);
      gain2.gain.setValueAtTime(0.6 * vol, now);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now);
      osc2.stop(now + 0.075);
    } else if (type === 'urgent-tick') {
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sawtooth';
      osc1.frequency.setValueAtTime(1600, now);
      osc1.frequency.exponentialRampToValueAtTime(500, now + 0.04);
      gain1.gain.setValueAtTime(0.65 * vol, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.045);

      const t2 = now + 0.11;
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(1100, t2);
      osc2.frequency.exponentialRampToValueAtTime(320, t2 + 0.04);
      gain2.gain.setValueAtTime(0.6 * vol, t2);
      gain2.gain.exponentialRampToValueAtTime(0.001, t2 + 0.04);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(t2);
      osc2.stop(t2 + 0.045);
    } else if (type.startsWith('reveal-choice')) {
      const idx = parseInt(type.split(':')[1] || '0', 10) || 0;
      const basePitches = [987.77, 1174.66, 1318.51, 1567.98];
      const targetFreq = basePitches[idx % basePitches.length];

      const dropOsc = ctx.createOscillator();
      const dropGain = ctx.createGain();
      dropOsc.type = 'sine';
      dropOsc.frequency.setValueAtTime(targetFreq * 0.42, now);
      dropOsc.frequency.exponentialRampToValueAtTime(targetFreq, now + 0.016);
      dropOsc.frequency.exponentialRampToValueAtTime(targetFreq * 0.95, now + 0.08);

      dropGain.gain.setValueAtTime(0.001, now);
      dropGain.gain.linearRampToValueAtTime(0.18 * vol, now + 0.008);
      dropGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

      dropOsc.connect(dropGain);
      dropGain.connect(ctx.destination);
      dropOsc.start(now);
      dropOsc.stop(now + 0.13);

      const chimeOsc = ctx.createOscillator();
      const chimeGain = ctx.createGain();
      chimeOsc.type = 'sine';
      chimeOsc.frequency.setValueAtTime(targetFreq * 1.5, now + 0.005);
      chimeGain.gain.setValueAtTime(0.001, now);
      chimeGain.gain.linearRampToValueAtTime(0.06 * vol, now + 0.012);
      chimeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

      chimeOsc.connect(chimeGain);
      chimeGain.connect(ctx.destination);
      chimeOsc.start(now);
      chimeOsc.stop(now + 0.23);

      const echoDelay = 0.075;
      const echoOsc = ctx.createOscillator();
      const echoGain = ctx.createGain();
      echoOsc.type = 'sine';
      echoOsc.frequency.setValueAtTime(targetFreq * 0.85, now + echoDelay);
      echoOsc.frequency.exponentialRampToValueAtTime(targetFreq * 0.92, now + echoDelay + 0.04);

      echoGain.gain.setValueAtTime(0.0001, now + echoDelay);
      echoGain.gain.linearRampToValueAtTime(0.05 * vol, now + echoDelay + 0.008);
      echoGain.gain.exponentialRampToValueAtTime(0.0001, now + echoDelay + 0.14);

      echoOsc.connect(echoGain);
      echoGain.connect(ctx.destination);
      echoOsc.start(now + echoDelay);
      echoOsc.stop(now + echoDelay + 0.15);
    } else if (type === 'reveal-complete') {
      const chimeFreqs = [1174.66, 1567.98];
      chimeFreqs.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t = now + i * 0.05;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.05 * vol, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.22);
      });
    }
      } catch (e) {}
    };

    if (ctx.state === 'suspended') {
      ctx.resume().then(runSynth).catch(() => {});
    } else {
      runSynth();
    }
  } catch (e) {}
}
