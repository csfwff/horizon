import type { SeasonId, SurfaceType } from '../types/game';

type ChimeKind =
  | 'stunt'
  | 'checkpoint'
  | 'barn'
  | 'ui'
  | 'season'
  | 'start'
  | 'finish'
  | 'countdown';

interface CarAudioParams {
  rpm: number;
  speedKmh: number;
  drifting: boolean;
  isElectric: boolean;
  boosting: boolean;
  throttle: number;
  surface: SurfaceType;
  inTunnel: boolean;
}

interface RadioStation {
  bpm: number;
  root: number;
  scale: number[];
  melody: number[];
  bass: number[];
  shimmer: number;
  wave: OscillatorType;
}

const STATIONS: Record<SeasonId, RadioStation> = {
  spring: {
    bpm: 92,
    root: 293.66,
    scale: [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24],
    melody: [0, 2, 4, 5, 4, 2, 1, 2, 3, 5, 6, 5, 4, 3, 2, 0, 2, 4, 5, 7, 6, 5, 3, 2],
    bass: [0, 4, 2, 5, 0, 4, 3, 1],
    shimmer: 0.16,
    wave: 'triangle',
  },
  summer: {
    bpm: 106,
    root: 220.0,
    scale: [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24],
    melody: [0, 1, 3, 2, 4, 3, 1, 0, 2, 4, 5, 4, 3, 1, 0, 1, 3, 2, 4, 6, 5, 3, 2, 0],
    bass: [0, 3, 2, 4, 0, 5, 3, 1],
    shimmer: 0.09,
    wave: 'sawtooth',
  },
  autumn: {
    bpm: 82,
    root: 196.0,
    scale: [0, 2, 5, 7, 9, 12, 14, 17, 19, 21, 24],
    melody: [0, 2, 4, 3, 5, 4, 2, 1, 0, 3, 5, 6, 4, 3, 2, 0, 2, 4, 5, 4, 3, 2, 1, 0],
    bass: [0, 3, 4, 2, 0, 4, 5, 3],
    shimmer: 0.2,
    wave: 'triangle',
  },
  winter: {
    bpm: 70,
    root: 261.63,
    scale: [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24],
    melody: [4, 2, 1, 3, 2, 0, 1, 2, 5, 4, 3, 1, 2, 0, 1, 3, 4, 3, 2, 1, 0, 2, 3, 2],
    bass: [0, 2, 4, 3, 0, 2, 5, 4],
    shimmer: 0.28,
    wave: 'sine',
  },
};

const SURFACE_AUDIO: Record<SurfaceType, { roadFreq: number; roadLevel: number }> = {
  asphalt: { roadFreq: 760, roadLevel: 0.055 },
  wet_asphalt: { roadFreq: 1250, roadLevel: 0.07 },
  bridge: { roadFreq: 520, roadLevel: 0.068 },
  dirt: { roadFreq: 320, roadLevel: 0.085 },
  grass: { roadFreq: 270, roadLevel: 0.055 },
  ice: { roadFreq: 1850, roadLevel: 0.035 },
  snow: { roadFreq: 1000, roadLevel: 0.035 },
  water: { roadFreq: 260, roadLevel: 0.12 },
  tunnel: { roadFreq: 640, roadLevel: 0.075 },
};

export class SoundEngine {
  public muted = false;
  public radioEnabled = true;

  private ctx: AudioContext | null = null;
  private initialized = false;
  private seasonId: SeasonId = 'spring';
  private tunnelActive = false;
  private paused = false;

  private master!: GainNode;
  private compressor!: DynamicsCompressorNode;
  private noiseBuffer!: AudioBuffer;

  private engineBus!: GainNode;
  private roadBus!: GainNode;
  private windBus!: GainNode;
  private ambienceBus!: GainNode;
  private sfxBus!: GainNode;
  private radioFilter!: BiquadFilterNode;
  private radioBus!: GainNode;

  // combustion engine
  private combustionGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private engineNoiseGain!: GainNode;
  private engOsc1!: OscillatorNode;
  private engOsc2!: OscillatorNode;
  private engOsc3!: OscillatorNode;

  // electric drive
  private electricGain!: GainNode;
  private electricFilter!: BiquadFilterNode;
  private elecOsc1!: OscillatorNode;
  private elecOsc2!: OscillatorNode;

  // wind / road / drift
  private windFilter!: BiquadFilterNode;
  private windGain!: GainNode;
  private windBaseline = 0.02;
  private roadFilter!: BiquadFilterNode;
  private roadGain!: GainNode;
  private driftGain!: GainNode;

  // ambience
  private ambienceHigh!: BiquadFilterNode;
  private ambienceLow!: BiquadFilterNode;
  private ambienceGain!: GainNode;
  private insectsGain!: GainNode;

  // tunnel
  private tunnelWet!: GainNode;
  private tunnelStaticGain!: GainNode;

  // radio scheduler
  private radioNextTime = 0;
  private radioStep = 0;

  public init(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;

    const ctx = new AudioCtor();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.62;
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -16;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 3.5;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.22;
    this.master.connect(this.compressor);
    this.compressor.connect(ctx.destination);

    this.noiseBuffer = this.createNoiseBuffer(ctx, 2.4);

    // ---- buses -----------------------------------------------------------
    this.engineBus = this.makeBus();
    this.roadBus = this.makeBus();
    this.windBus = this.makeBus();
    this.ambienceBus = this.makeBus();
    this.sfxBus = this.makeBus();

    this.radioFilter = ctx.createBiquadFilter();
    this.radioFilter.type = 'lowpass';
    this.radioFilter.frequency.value = 9000;
    this.radioFilter.Q.value = 0.5;
    this.radioBus = ctx.createGain();
    this.radioBus.gain.value = this.radioEnabled ? 0.22 : 0;
    this.radioFilter.connect(this.radioBus);
    this.radioBus.connect(this.master);

    // tunnel convolution send
    const tunnelInput = ctx.createGain();
    const convolver = ctx.createConvolver();
    convolver.buffer = this.createImpulse(ctx, 1.75, 2.6);
    this.tunnelWet = ctx.createGain();
    this.tunnelWet.gain.value = 0;
    this.engineBus.connect(tunnelInput);
    this.roadBus.connect(tunnelInput);
    tunnelInput.connect(convolver);
    convolver.connect(this.tunnelWet);
    this.tunnelWet.connect(this.master);

    // ---- combustion engine ----------------------------------------------
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineFilter.Q.value = 0.8;

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.createDriveCurve(1024);
    shaper.oversample = '2x';
    shaper.connect(this.engineFilter);

    const engineMix = ctx.createGain();
    engineMix.gain.value = 0.42;
    engineMix.connect(shaper);

    this.engOsc1 = ctx.createOscillator();
    this.engOsc1.type = 'sawtooth';
    this.engOsc1.frequency.value = 58;
    const g1 = ctx.createGain();
    g1.gain.value = 0.72;
    this.engOsc1.connect(g1);
    g1.connect(engineMix);

    this.engOsc2 = ctx.createOscillator();
    this.engOsc2.type = 'square';
    this.engOsc2.frequency.value = 29;
    const g2 = ctx.createGain();
    g2.gain.value = 0.36;
    this.engOsc2.connect(g2);
    g2.connect(engineMix);

    this.engOsc3 = ctx.createOscillator();
    this.engOsc3.type = 'triangle';
    this.engOsc3.frequency.value = 87;
    const g3 = ctx.createGain();
    g3.gain.value = 0.3;
    this.engOsc3.connect(g3);
    g3.connect(engineMix);

    this.engineNoiseGain = ctx.createGain();
    this.engineNoiseGain.gain.value = 0.0;
    const exhaustNoise = this.makeNoiseSource(ctx);
    const exhaustFilter = ctx.createBiquadFilter();
    exhaustFilter.type = 'bandpass';
    exhaustFilter.frequency.value = 155;
    exhaustFilter.Q.value = 0.7;
    exhaustNoise.connect(exhaustFilter);
    exhaustFilter.connect(this.engineNoiseGain);
    this.engineNoiseGain.connect(shaper);

    this.combustionGain = ctx.createGain();
    this.combustionGain.gain.value = 0.13;
    this.engineFilter.connect(this.combustionGain);
    this.combustionGain.connect(this.engineBus);

    // ---- electric motor --------------------------------------------------
    this.electricFilter = ctx.createBiquadFilter();
    this.electricFilter.type = 'lowpass';
    this.electricFilter.frequency.value = 2100;
    this.electricFilter.Q.value = 0.4;

    this.elecOsc1 = ctx.createOscillator();
    this.elecOsc1.type = 'sine';
    this.elecOsc1.frequency.value = 180;
    this.elecOsc1.connect(this.electricFilter);

    this.elecOsc2 = ctx.createOscillator();
    this.elecOsc2.type = 'triangle';
    this.elecOsc2.frequency.value = 360;
    const eg2 = ctx.createGain();
    eg2.gain.value = 0.24;
    this.elecOsc2.connect(eg2);
    eg2.connect(this.electricFilter);

    this.electricGain = ctx.createGain();
    this.electricGain.gain.value = 0;
    this.electricFilter.connect(this.electricGain);
    this.electricGain.connect(this.engineBus);

    // ---- wind, road, drift ----------------------------------------------
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 680;
    this.windFilter.Q.value = 0.42;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.windNoiseSource(ctx).connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.windBus);

    this.roadFilter = ctx.createBiquadFilter();
    this.roadFilter.type = 'lowpass';
    this.roadFilter.frequency.value = 760;
    this.roadFilter.Q.value = 0.5;
    this.roadGain = ctx.createGain();
    this.roadGain.gain.value = 0;
    this.windNoiseSource(ctx).connect(this.roadFilter);
    this.roadFilter.connect(this.roadGain);
    this.roadGain.connect(this.roadBus);

    const driftFilter = ctx.createBiquadFilter();
    driftFilter.type = 'bandpass';
    driftFilter.frequency.value = 1380;
    driftFilter.Q.value = 2.4;
    this.driftGain = ctx.createGain();
    this.driftGain.gain.value = 0;
    this.windNoiseSource(ctx).connect(driftFilter);
    driftFilter.connect(this.driftGain);
    this.driftGain.connect(this.roadBus);

    // ---- season ambience -------------------------------------------------
    this.ambienceHigh = ctx.createBiquadFilter();
    this.ambienceHigh.type = 'highpass';
    this.ambienceHigh.frequency.value = 1400;
    this.ambienceLow = ctx.createBiquadFilter();
    this.ambienceLow.type = 'lowpass';
    this.ambienceLow.frequency.value = 6000;
    this.ambienceGain = ctx.createGain();
    this.ambienceGain.gain.value = 0;
    this.windNoiseSource(ctx).connect(this.ambienceHigh);
    this.ambienceHigh.connect(this.ambienceLow);
    this.ambienceLow.connect(this.ambienceGain);
    this.ambienceGain.connect(this.ambienceBus);

    this.insectsGain = ctx.createGain();
    this.insectsGain.gain.value = 0;
    this.insectsGain.connect(this.ambienceBus);
    this.createCrickets(ctx, 4080, 14.0, 0.5, this.insectsGain);
    this.createCrickets(ctx, 4470, 17.5, 0.35, this.insectsGain);

    // radio static / tunnel signal loss
    const staticFilter = ctx.createBiquadFilter();
    staticFilter.type = 'bandpass';
    staticFilter.frequency.value = 1900;
    staticFilter.Q.value = 0.55;
    this.tunnelStaticGain = ctx.createGain();
    this.tunnelStaticGain.gain.value = 0;
    this.windNoiseSource(ctx).connect(staticFilter);
    staticFilter.connect(this.tunnelStaticGain);
    this.tunnelStaticGain.connect(this.sfxBus);

    this.engOsc1.start();
    this.engOsc2.start();
    this.engOsc3.start();
    this.elecOsc1.start();
    this.elecOsc2.start();

    this.initialized = true;
    this.applyAmbience();
    this.applyBusRouting();
    this.radioNextTime = ctx.currentTime + 0.12;
    window.setInterval(() => this.scheduleRadio(), 26);
    if (ctx.state === 'suspended') void ctx.resume();
  }

  private makeBus(): GainNode {
    const ctx = this.ctx as AudioContext;
    const bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(this.master);
    return bus;
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      brown = (brown + 0.018 * white) / 1.018;
      data[i] = white * 0.62 + brown * 2.1;
    }
    return buffer;
  }

  private createImpulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = impulse.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const noise = (Math.random() * 2 - 1) * (1 - t) ** decay;
        const echo = i > ctx.sampleRate * 0.045 ? (Math.random() * 2 - 1) * 0.35 : 0;
        data[i] = (noise + echo) * (c === 0 ? 0.9 : 0.72);
      }
    }
    return impulse;
  }

  private createDriveCurve(steps: number): Float32Array<ArrayBuffer> {
    const curve = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const x = (i * 2) / (steps - 1) - 1;
      curve[i] = Math.tanh(x * 2.15) * 0.82;
    }
    return curve;
  }

  private makeNoiseSource(ctx: AudioContext): AudioBufferSourceNode {
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    return src;
  }

  private windNoiseSource(ctx: AudioContext): AudioBufferSourceNode {
    const src = this.makeNoiseSource(ctx);
    src.start();
    return src;
  }

  private createCrickets(
    ctx: AudioContext,
    hz: number,
    trillHz: number,
    depth: number,
    dest: AudioNode,
  ): void {
    const carrier = ctx.createOscillator();
    carrier.type = 'triangle';
    carrier.frequency.value = hz;
    const carrierGain = ctx.createGain();
    carrierGain.gain.value = 0.24;

    const trill = ctx.createOscillator();
    trill.type = 'sine';
    trill.frequency.value = trillHz;
    const trillGain = ctx.createGain();
    trillGain.gain.value = 0.5 * depth;

    trill.connect(trillGain);
    trillGain.connect(carrierGain.gain);
    carrier.connect(carrierGain);
    carrierGain.connect(dest);
    carrier.start();
    trill.start();
  }

  private applyAmbience(): void {
    if (!this.ctx || !this.initialized) return;
    const now = this.ctx.currentTime;
    const smooth = (param: AudioParam, value: number, time = 0.35) =>
      param.setTargetAtTime(value, now, time);

    const configs: Record<
      SeasonId,
      {
        high: number;
        low: number;
        gain: number;
        insects: number;
        wind: number;
      }
    > = {
      spring: { high: 1400, low: 5600, gain: 0.058, insects: 0, wind: 0.015 },
      summer: { high: 240, low: 1000, gain: 0.024, insects: 0.011, wind: 0.022 },
      autumn: { high: 500, low: 2600, gain: 0.032, insects: 0.0032, wind: 0.029 },
      winter: { high: 130, low: 740, gain: 0.07, insects: 0, wind: 0.044 },
    };
    const c = configs[this.seasonId];
    smooth(this.ambienceHigh.frequency, c.high);
    smooth(this.ambienceLow.frequency, c.low);
    smooth(this.ambienceGain.gain, c.gain);
    smooth(this.insectsGain.gain, c.insects, 0.55);
    this.windBaseline = c.wind;
  }

  private scheduleRadio(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (!this.radioEnabled) return;
    if (this.radioNextTime < ctx.currentTime - 0.25) {
      this.radioNextTime = ctx.currentTime + 0.06;
    }
    const station = STATIONS[this.seasonId];
    const stepDur = 60 / station.bpm / 2;
    while (this.radioNextTime < ctx.currentTime + 0.16) {
      const step = this.radioStep;
      const t = this.radioNextTime;
      const melodyIdx = station.melody[step % station.melody.length];
      const melodyOffset = station.scale[melodyIdx % station.scale.length];
      const freq = station.root * Math.pow(2, melodyOffset / 12);
      const isRest = step % 16 === 15 && this.seasonId === 'winter';
      if (!isRest) {
        this.radioPluck(t, freq, stepDur * 1.55, 0.115, station.wave, Math.sin(step * 1.7) * 0.24);
      }
      if (step % 8 === 4 || step % 8 === 7) {
        this.radioPluck(t + stepDur * 0.5, freq * 2, stepDur * 0.8, 0.032, 'sine', -Math.sin(step) * 0.35);
      }
      if (step % 4 === 0) {
        const bassIdx = station.bass[(step / 4) % station.bass.length];
        const bassFreq = station.root * 0.5 * Math.pow(2, station.scale[bassIdx % station.scale.length] / 12);
        this.radioBass(t, bassFreq, stepDur * 3.2, 0.14);
      }
      if (step % 8 === 0 || step % 8 === 3) {
        const chordRoot = station.root * Math.pow(2, station.scale[station.bass[(Math.floor(step / 8) % station.bass.length)] % station.scale.length] / 12);
        this.radioPad(t, chordRoot, stepDur * 9.5, station.shimmer);
      }
      if (step % 2 === 1) {
        this.radioShaker(t, 0.024 + (step % 4 === 3 ? 0.012 : 0));
      }
      this.radioStep++;
      this.radioNextTime += stepDur;
    }
  }

  private connectRadioVoice(node: AudioNode): void {
    node.connect(this.radioFilter);
  }

  private radioPluck(
    when: number,
    freq: number,
    dur: number,
    gainValue: number,
    wave: OscillatorType,
    pan: number,
  ): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, when);
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(Math.min(4200, freq * 7), when);
    filt.frequency.exponentialRampToValueAtTime(Math.max(300, freq * 2.2), when + dur);
    filt.Q.value = 1.6;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.exponentialRampToValueAtTime(gainValue, when + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(filt);
    filt.connect(env);
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    env.connect(panner);
    this.connectRadioVoice(panner);
    osc.start(when);
    osc.stop(when + dur + 0.05);
  }

  private radioBass(when: number, freq: number, dur: number, gainValue: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, when);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.exponentialRampToValueAtTime(gainValue, when + 0.03);
    env.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(env);
    this.connectRadioVoice(env);
    osc.start(when);
    osc.stop(when + dur + 0.05);
  }

  private radioPad(when: number, freq: number, dur: number, gainValue: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    for (const [detune, mult, pan] of [
      [-7, 1, -0.3],
      [6, 1.5, 0.3],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * mult, when);
      osc.detune.setValueAtTime(detune, when);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, when);
      env.gain.linearRampToValueAtTime(gainValue * 0.42, when + Math.min(1.2, dur * 0.35));
      env.gain.linearRampToValueAtTime(0.0001, when + dur);
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      osc.connect(env);
      env.connect(panner);
      this.connectRadioVoice(panner);
      osc.start(when);
      osc.stop(when + dur + 0.1);
    }
  }

  private radioShaker(when: number, gainValue: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const src = this.makeNoiseSource(ctx);
    const filt = ctx.createBiquadFilter();
    filt.type = 'highpass';
    filt.frequency.value = 5200;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.exponentialRampToValueAtTime(gainValue, when + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, when + 0.055);
    src.connect(filt);
    filt.connect(env);
    this.connectRadioVoice(env);
    src.start(when);
    src.stop(when + 0.08);
  }

  public updateCarAudio(p: CarAudioParams): void {
    const ctx = this.ctx;
    if (!ctx || !this.initialized) return;
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const smooth = (param: AudioParam, value: number, time = 0.06) =>
      param.setTargetAtTime(value, now, time);

    const rpmNorm = Math.min(1, Math.max(0, (p.rpm - 900) / 7600));
    const speedNorm = Math.min(1, Math.max(0, p.speedKmh / 320));
    const throttle = Math.min(1, Math.max(0, p.throttle));
    const boost = p.boosting ? 1 : 0;

    if (p.isElectric) {
      const eBase = 130 + rpmNorm * 980 + boost * 110;
      smooth(this.elecOsc1.frequency, eBase, 0.045);
      smooth(this.elecOsc2.frequency, eBase * 2.41, 0.045);
      smooth(this.electricFilter.frequency, 1200 + rpmNorm * 1800 + boost * 1000, 0.06);
      smooth(this.electricGain.gain, 0.075 + throttle * 0.075 + boost * 0.045, 0.08);
      smooth(this.combustionGain.gain, 0, 0.08);
      smooth(this.engineNoiseGain.gain, 0, 0.08);
    } else {
      const baseHz = 36 + rpmNorm * 224 + boost * 12;
      smooth(this.engOsc1.frequency, baseHz, 0.045);
      smooth(this.engOsc2.frequency, baseHz * 0.5, 0.05);
      smooth(this.engOsc3.frequency, baseHz * 1.5, 0.045);
      smooth(this.engineFilter.frequency, 250 + throttle * 480 + rpmNorm * 1100 + boost * 750, 0.06);
      smooth(this.combustionGain.gain, 0.11 + throttle * 0.13 + rpmNorm * 0.1 + boost * 0.035, 0.07);
      smooth(this.engineNoiseGain.gain, 0.035 + throttle * 0.08 + rpmNorm * 0.055, 0.07);
      smooth(this.electricGain.gain, 0, 0.08);
    }

    smooth(this.windGain.gain, this.windBaseline + Math.pow(speedNorm, 1.35) * 0.16 + boost * 0.03, 0.1);
    smooth(this.windFilter.frequency, 520 + speedNorm * 900 + boost * 250, 0.1);

    const surface = SURFACE_AUDIO[p.surface] ?? SURFACE_AUDIO.asphalt;
    smooth(this.roadFilter.frequency, surface.roadFreq + speedNorm * 140, 0.1);
    smooth(
      this.roadGain.gain,
      Math.pow(speedNorm, 0.78) * surface.roadLevel + 0.002,
      0.1,
    );
    smooth(this.driftGain.gain, p.drifting && p.speedKmh > 24 ? 0.055 + speedNorm * 0.085 : 0, 0.05);

    this.applyTunnel(p.inTunnel, now);
  }

  private applyTunnel(inTunnel: boolean, now: number): void {
    if (inTunnel === this.tunnelActive) return;
    this.tunnelActive = inTunnel;
    if (!this.initialized) return;
    this.tunnelWet.gain.setTargetAtTime(inTunnel ? 0.34 : 0, now, 0.22);
    this.radioFilter.frequency.setTargetAtTime(inTunnel ? 560 : 9000, now, 0.25);
    this.tunnelStaticGain.gain.setTargetAtTime(inTunnel ? 0.02 : 0, now, 0.25);
    this.radioBus.gain.setTargetAtTime(
      this.radioEnabled ? (inTunnel ? 0.105 : 0.22) : 0,
      now,
      0.25,
    );
  }

  private applyBusRouting(): void {
    if (!this.ctx || !this.initialized) return;
    const now = this.ctx.currentTime;
    const value = this.paused ? 0 : 1;
    for (const bus of [this.engineBus, this.roadBus, this.windBus]) {
      bus.gain.setTargetAtTime(value, now, 0.08);
    }
  }

  public setSeason(seasonId: SeasonId): void {
    if (seasonId === this.seasonId) return;
    this.seasonId = seasonId;
    this.applyAmbience();
    this.radioStep = 0;
    if (this.ctx && this.initialized) {
      this.radioNextTime = this.ctx.currentTime + 0.08;
    }
  }

  public setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.applyBusRouting();
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx && this.initialized) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.62, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  public toggleRadio(): boolean {
    this.radioEnabled = !this.radioEnabled;
    if (this.ctx && this.initialized) {
      const now = this.ctx.currentTime;
      const inTunnel = this.tunnelActive;
      this.radioBus.gain.setTargetAtTime(this.radioEnabled ? (inTunnel ? 0.105 : 0.22) : 0, now, 0.12);
      if (this.radioEnabled) {
        this.radioNextTime = now + 0.08;
        this.radioStep = 0;
      }
    }
    return this.radioEnabled;
  }

  public playChime(kind: ChimeKind): void {
    const ctx = this.ctx;
    if (!ctx || !this.initialized || this.muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const notes: Record<ChimeKind, number[]> = {
      stunt: [587.33, 739.99, 880],
      checkpoint: [523.25, 659.25],
      barn: [440, 554.37, 659.25, 880],
      ui: [783.99],
      season: [392, 523.25, 659.25],
      start: [523.25, 659.25, 783.99, 1046.5],
      finish: [523.25, 659.25, 783.99, 1046.5, 1318.5],
      countdown: [440],
    };
    const freqs = notes[kind];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = kind === 'countdown' ? 'sine' : 'triangle';
      const t0 = now + idx * (kind === 'finish' || kind === 'barn' ? 0.082 : 0.06);
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(kind === 'ui' ? 0.06 : 0.13, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
      osc.connect(g);
      g.connect(this.sfxBus);
      osc.start(t0);
      osc.stop(t0 + 0.56);
    });
  }

  public playImpact(intensity: number, kind: 'landing' | 'collision'): void {
    const ctx = this.ctx;
    if (!ctx || !this.initialized || ctx.state !== 'running') return;
    const amount = Math.min(1, Math.max(0, intensity));
    if (amount < 0.04) return;
    const now = ctx.currentTime;

    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(kind === 'collision' ? 92 : 76, now);
    thump.frequency.exponentialRampToValueAtTime(kind === 'collision' ? 38 : 34, now + 0.16);
    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.0001, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.18 * amount + 0.015, now + 0.01);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    thump.connect(thumpGain);
    thumpGain.connect(this.sfxBus);
    thump.start(now);
    thump.stop(now + 0.25);

    const burst = this.makeNoiseSource(ctx);
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = kind === 'collision' ? 880 : 520;
    filt.Q.value = 0.7;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.09 * amount + 0.008, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    burst.connect(filt);
    filt.connect(env);
    env.connect(this.sfxBus);
    burst.start(now);
    burst.stop(now + 0.16);
  }

  public playBoost(on: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.initialized || ctx.state !== 'running') return;
    if (!this.sfxBus) return;
    const now = ctx.currentTime;
    const src = this.makeNoiseSource(ctx);
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(on ? 480 : 2300, now);
    filt.frequency.exponentialRampToValueAtTime(on ? 2500 : 480, now + 0.32);
    filt.Q.value = 0.75;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(on ? 0.085 : 0.05, now + 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
    src.connect(filt);
    filt.connect(env);
    env.connect(this.sfxBus);
    src.start(now);
    src.stop(now + 0.4);
  }

  public playShift(): void {
    const ctx = this.ctx;
    if (!ctx || !this.initialized || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.055);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.038, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    osc.connect(g);
    g.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public getAudioState(): { initialized: boolean; running: boolean; radio: boolean; muted: boolean } {
    return {
      initialized: this.initialized,
      running: this.ctx?.state === 'running',
      radio: this.radioEnabled,
      muted: this.muted,
    };
  }
}
