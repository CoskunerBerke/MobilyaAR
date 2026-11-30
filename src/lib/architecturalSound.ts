// Synthesized Web Audio architectural sound engine (zero external audio files, Safari/Chrome mobile-safe)
// Used for the cinematic "Odayı Kur" build sequence and Snowdon-style HUD pin interactions.

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    // Gentle pink-ish smoothing for organic architectural dust/air sound
    last = (last + 0.06 * white) / 1.06;
    data[i] = last * 2.8;
  }
  return buffer;
}

export function playPinClickSound(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.055);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  } catch {
    // ignore audio unlock errors
  }
}

export function playModeSwitchSound(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.075);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  } catch {
    // ignore
  }
}

export function playVrayRenderSound(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.55, now);
    master.connect(ctx.destination);

    // Delicate luminous shutter/scan sweep + warm harmonic reveal
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, now);
    lp.frequency.exponentialRampToValueAtTime(2200, now + 0.55);
    lp.frequency.exponentialRampToValueAtTime(880, now + 1.25);
    lp.connect(master);

    [329.63, 493.88, 659.25].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.045 / (1 + idx * 0.2), now + 0.22 + idx * 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0003, now + 1.25);
      osc.connect(gain);
      gain.connect(lp);
      osc.start(now);
      osc.stop(now + 1.3);
    });
  } catch {
    // ignore
  }
}

/**
 * Choreographed 3.6s architectural build soundscape:
 * 0.00s: Concrete foundation thud + air sweep
 * 0.45s: Laser architectural scan sweep + 3 caliper pulses
 * 1.15s: 4 staggered timber/structural placement snaps
 * 2.40s: Warm golden-hour V-Ray reveal chord
 */
export function playBuildSequenceSound(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.75, now);
    master.connect(ctx.destination);

    // 1. Concrete foundation sub-impact (0.0s)
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(92, now);
    subOsc.frequency.exponentialRampToValueAtTime(34, now + 0.42);
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.26, now + 0.02);
    subGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.52);
    subOsc.connect(subGain);
    subGain.connect(master);
    subOsc.start(now);
    subOsc.stop(now + 0.55);

    // Filtered air / architectural dust swoosh (0.04s - 0.95s)
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = createNoiseBuffer(ctx, 1.1);
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.Q.value = 1.8;
    noiseFilter.frequency.setValueAtTime(220, now + 0.04);
    noiseFilter.frequency.exponentialRampToValueAtTime(1450, now + 0.65);
    noiseFilter.frequency.exponentialRampToValueAtTime(420, now + 1.05);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, now + 0.04);
    noiseGain.gain.linearRampToValueAtTime(0.11, now + 0.25);
    noiseGain.gain.exponentialRampToValueAtTime(0.0005, now + 1.05);
    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(master);
    noiseSrc.start(now + 0.04);
    noiseSrc.stop(now + 1.12);

    // 2. Laser measurement ticks (0.48s, 0.72s, 0.96s)
    [0.48, 0.72, 0.96].forEach((offset, idx) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(780 + idx * 140, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.04, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      osc.connect(gain);
      gain.connect(master);
      osc.start(t);
      osc.stop(t + 0.1);
    });

    // 3. Structural 3D geometry placement snaps (1.18s, 1.48s, 1.78s, 2.08s)
    const snapOffsets = [1.18, 1.48, 1.78, 2.08];
    const snapPitches = [180, 220, 265, 315];
    snapOffsets.forEach((offset, i) => {
      const t = now + offset;
      // Low woody body thud
      const body = ctx.createOscillator();
      const bodyGain = ctx.createGain();
      body.type = 'triangle';
      body.frequency.setValueAtTime(snapPitches[i], t);
      body.frequency.exponentialRampToValueAtTime(62, t + 0.12);
      bodyGain.gain.setValueAtTime(0.0001, t);
      bodyGain.gain.linearRampToValueAtTime(0.14, t + 0.008);
      bodyGain.gain.exponentialRampToValueAtTime(0.0005, t + 0.15);
      body.connect(bodyGain);
      bodyGain.connect(master);
      body.start(t);
      body.stop(t + 0.16);

      // Crisp click transient
      const click = ctx.createBufferSource();
      click.buffer = createNoiseBuffer(ctx, 0.06);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1800;
      const cGain = ctx.createGain();
      cGain.gain.setValueAtTime(0.08, t);
      cGain.gain.exponentialRampToValueAtTime(0.0005, t + 0.045);
      click.connect(hp);
      hp.connect(cGain);
      cGain.connect(master);
      click.start(t);
      click.stop(t + 0.055);
    });

    // 4. Warm golden-hour sunlit V-Ray reveal chord (2.38s - 3.95s)
    // Lush warm Cmaj9 voicing (C4, G4, B4, D5) through gentle low-pass filter
    const chordStart = now + 2.38;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, chordStart);
    lp.frequency.exponentialRampToValueAtTime(2400, chordStart + 0.75);
    lp.frequency.exponentialRampToValueAtTime(980, chordStart + 1.65);
    lp.connect(master);

    const freqs = [261.63, 392.0, 493.88, 587.33];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, chordStart);
      gain.gain.setValueAtTime(0.0001, chordStart);
      gain.gain.linearRampToValueAtTime(0.042 / (1 + idx * 0.15), chordStart + 0.35 + idx * 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0003, chordStart + 1.65);
      osc.connect(gain);
      gain.connect(lp);
      osc.start(chordStart);
      osc.stop(chordStart + 1.72);
    });
  } catch {
    // ignore audio playback restrictions
  }
}
