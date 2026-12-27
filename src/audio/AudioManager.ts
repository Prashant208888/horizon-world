import { EngineSoundType, SurfaceType } from '../types';

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineOscSub: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;

  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;

  private windGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private musicGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private musicTimer: number | null = null;
  private musicStep = 0;

  private soundType: EngineSoundType = 'i6_turbo';
  public masterVolume = 0.7;
  public engineVolume = 0.75;
  public sfxVolume = 0.7;
  public musicVolume = 0.35;
  public musicEnabled = true;
  private initialized = false;

  public unlock() {
    if (this.initialized) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.masterVolume;
    this.masterGain.connect(this.ctx.destination);

    // Reusable noise buffer
    const len = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // Engine Synthesizer (3 layered oscillators + warm lowpass filter)
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 600;
    this.engineFilter.Q.value = 2.4;

    const shaper = this.ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i / 128) - 1;
      curve[i] = Math.tanh(x * 2.2);
    }
    shaper.curve = curve;

    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOscSub = this.ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc2.type = 'square';
    this.engineOscSub.type = 'triangle';

    const g1 = this.ctx.createGain();
    g1.gain.value = 0.32;
    const g2 = this.ctx.createGain();
    g2.gain.value = 0.16;
    const gSub = this.ctx.createGain();
    gSub.gain.value = 0.42;

    this.engineOsc1.connect(g1).connect(shaper);
    this.engineOsc2.connect(g2).connect(shaper);
    this.engineOscSub.connect(gSub).connect(shaper);
    shaper.connect(this.engineFilter).connect(this.engineGain).connect(this.masterGain);

    this.engineOsc1.start();
    this.engineOsc2.start();
    this.engineOscSub.start();

    // Turbo Whistle
    this.turboOsc = this.ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboOsc.frequency.value = 2400;
    this.turboGain = this.ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboOsc.connect(this.turboGain).connect(this.masterGain);
    this.turboOsc.start();

    // Tire Squeal / Gravel Noise Loop
    const tireSrc = this.ctx.createBufferSource();
    tireSrc.buffer = this.noiseBuffer;
    tireSrc.loop = true;
    this.tireFilter = this.ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 1450;
    this.tireFilter.Q.value = 5.0;
    this.tireGain = this.ctx.createGain();
    this.tireGain.gain.value = 0;
    tireSrc.connect(this.tireFilter).connect(this.tireGain).connect(this.masterGain);
    tireSrc.start();

    // Wind Noise Loop
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.8;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(windFilter).connect(this.windGain).connect(this.masterGain);
    windSrc.start();

    // Ambient Rain Hiss
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = this.noiseBuffer;
    rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 2200;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    rainSrc.connect(rainFilter).connect(this.rainGain).connect(this.masterGain);
    rainSrc.start();

    // Original Driving Synthwave Soundtrack Bus
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.musicEnabled ? this.musicVolume : 0;
    this.musicGain.connect(this.masterGain);
    this.startSoundtrackLoop();

    this.initialized = true;
    this.setSoundType(this.soundType);
  }

  public setSoundType(type: EngineSoundType) {
    this.soundType = type;
    if (!this.engineOsc1 || !this.engineOsc2) return;
    switch (type) {
      case 'rotary':
        this.engineOsc1.type = 'sawtooth';
        this.engineOsc2.type = 'sawtooth';
        break;
      case 'v8_muscle':
        this.engineOsc1.type = 'sawtooth';
        this.engineOsc2.type = 'square';
        break;
      case 'v10_scream':
      case 'v12_hyper':
        this.engineOsc1.type = 'sawtooth';
        this.engineOsc2.type = 'triangle';
        break;
      default:
        this.engineOsc1.type = 'sawtooth';
        this.engineOsc2.type = 'square';
    }
  }

  private getPitchProfile(): { base: number; harmonic: number } {
    switch (this.soundType) {
      case 'v8_muscle': return { base: 34, harmonic: 1.5 };
      case 'v6_offroad': return { base: 40, harmonic: 1.5 };
      case 'boxer_rally': return { base: 44, harmonic: 1.33 };
      case 'i6_turbo': return { base: 52, harmonic: 1.5 };
      case 'v8_flat': return { base: 58, harmonic: 2.0 };
      case 'rotary': return { base: 72, harmonic: 1.5 };
      case 'v10_scream': return { base: 68, harmonic: 2.0 };
      case 'v12_hyper': return { base: 78, harmonic: 2.0 };
    }
  }

  public update(params: {
    rpm: number;
    redlineRpm: number;
    throttle: number;
    speedKmh: number;
    turboBar: number;
    slip: number;
    surface: SurfaceType;
    rainIntensity: number;
    paused: boolean;
  }) {
    if (!this.initialized || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(params.paused ? this.masterVolume * 0.12 : this.masterVolume, now, 0.08);
    if (this.musicGain) {
      this.musicGain.gain.setTargetAtTime(this.musicEnabled && !params.paused ? this.musicVolume * 0.32 : 0, now, 0.15);
    }

    const rpmNorm = Math.max(0.08, params.rpm / Math.max(1000, params.redlineRpm));
    const prof = this.getPitchProfile();
    const baseHz = prof.base + rpmNorm * prof.base * 3.1;

    this.engineOsc1?.frequency.setTargetAtTime(baseHz, now, 0.03);
    this.engineOsc2?.frequency.setTargetAtTime(baseHz * prof.harmonic, now, 0.03);
    this.engineOscSub?.frequency.setTargetAtTime(baseHz * 0.5, now, 0.03);
    this.engineFilter?.frequency.setTargetAtTime(240 + rpmNorm * 1400 + params.throttle * 650, now, 0.05);
    this.engineGain?.gain.setTargetAtTime((0.11 + params.throttle * 0.15 + rpmNorm * 0.07) * this.engineVolume, now, 0.05);

    // Turbo spool whine
    if (this.turboGain && this.turboOsc) {
      this.turboOsc.frequency.setTargetAtTime(1600 + params.turboBar * 2100, now, 0.05);
      this.turboGain.gain.setTargetAtTime(params.turboBar > 0.05 ? params.turboBar * 0.022 * this.engineVolume : 0, now, 0.06);
    }

    // Tire squeal or gravel crunch
    if (this.tireGain && this.tireFilter) {
      const isGravel = params.surface === 'gravel' || params.surface === 'sand' || params.surface === 'grass';
      this.tireFilter.frequency.setTargetAtTime(isGravel ? 420 : 1480 + params.slip * 260, now, 0.05);
      this.tireFilter.Q.setTargetAtTime(isGravel ? 1.2 : 6.0, now, 0.05);
      const tVol = isGravel
        ? Math.min(1, params.speedKmh / 90) * 0.14
        : Math.max(0, params.slip - 0.34) * Math.min(1, params.speedKmh / 45) * 0.18;
      this.tireGain.gain.setTargetAtTime(tVol * this.sfxVolume, now, 0.04);
    }

    // Wind rush
    this.windGain?.gain.setTargetAtTime(Math.min(1, params.speedKmh / 280) * 0.11 * this.sfxVolume, now, 0.1);
    // Rain ambience
    this.rainGain?.gain.setTargetAtTime(params.rainIntensity * 0.08 * this.sfxVolume, now, 0.25);
  }

  public playBlowOff() {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(3400, now);
    filter.frequency.exponentialRampToValueAtTime(1100, now + 0.22);
    filter.Q.value = 3.0;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.11 * this.sfxVolume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.26);
  }

  public playShift(upshift: boolean) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(upshift ? 130 : 180, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.09);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18 * this.sfxVolume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playImpact(intensity: number) {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const gain = this.ctx.createGain();
    const vol = Math.min(0.45, intensity * 0.03) * this.sfxVolume;
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.25);
  }

  public playUiBeep(freq = 660, dur = 0.07) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.09 * this.sfxVolume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  private startSoundtrackLoop() {
    if (this.musicTimer !== null) return;
    // Original upbeat 122 BPM sunset driving chord & bass arpeggio progression (Am -> F -> C -> G)
    const bassNotes = [55, 55, 55, 55, 43.65, 43.65, 43.65, 43.65, 65.41, 65.41, 65.41, 65.41, 49, 49, 49, 49];
    const arpNotes = [
      220, 261.63, 329.63, 392,
      174.61, 220, 261.63, 349.23,
      261.63, 329.63, 392, 523.25,
      196, 246.94, 293.66, 392,
    ];
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicGain || !this.musicEnabled || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const step = this.musicStep % 16;

      // Kick drum on quarter notes
      if (step % 2 === 0) {
        const kick = this.ctx.createOscillator();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(128, now);
        kick.frequency.exponentialRampToValueAtTime(38, now + 0.14);
        const kg = this.ctx.createGain();
        kg.gain.setValueAtTime(0.32, now);
        kg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        kick.connect(kg).connect(this.musicGain);
        kick.start(now);
        kick.stop(now + 0.2);
      }

      // Warm analog bass pulse
      const bass = this.ctx.createOscillator();
      bass.type = 'sawtooth';
      bass.frequency.setValueAtTime(bassNotes[step], now);
      const bf = this.ctx.createBiquadFilter();
      bf.type = 'lowpass';
      bf.frequency.value = 340;
      const bg = this.ctx.createGain();
      bg.gain.setValueAtTime(0.18, now);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      bass.connect(bf).connect(bg).connect(this.musicGain);
      bass.start(now);
      bass.stop(now + 0.24);

      // Driving horizon synth arpeggio
      const arp = this.ctx.createOscillator();
      arp.type = 'triangle';
      arp.frequency.setValueAtTime(arpNotes[step], now);
      const ag = this.ctx.createGain();
      ag.gain.setValueAtTime(0.09, now);
      ag.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      arp.connect(ag).connect(this.musicGain);
      arp.start(now);
      arp.stop(now + 0.22);

      this.musicStep++;
    }, 246); // ~122 BPM 8th-notes
  }
}
