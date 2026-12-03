import { loadSave } from "./storage";

export type MusicMode = "menu" | "playing" | "over";

/**
 * Procedural Web Audio engine with a 16-bar, 92 BPM loop, adaptive tension,
 * pitch-based reveal combos, stereo echo, reverb, and master compression.
 */

const BPM = 92;
const STEP_SEC = 60 / BPM / 4; // Sixteenth-note grid.
const SWING = STEP_SEC * 0.16;
const COMBO_WINDOW = 1.4;
const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

interface Bar {
  bass: number;
  keys: readonly number[];
  lead: ReadonlyArray<readonly [step: number, midi: number]>;
}

const SONG: readonly Bar[] = [
  // Section A: main theme.
  { bass: 38, keys: [53, 57, 60, 64], lead: [[0, 69], [3, 72], [6, 74], [10, 76], [12, 74]] },
  { bass: 34, keys: [53, 57, 58, 62], lead: [[2, 77], [4, 74], [8, 72], [14, 69]] },
  { bass: 41, keys: [52, 57, 60, 67], lead: [[0, 72], [3, 76], [6, 79], [10, 76], [12, 72]] },
  { bass: 36, keys: [52, 55, 60, 62], lead: [[2, 74], [6, 72], [8, 67]] },
  { bass: 38, keys: [53, 57, 60, 64], lead: [[0, 69], [3, 72], [6, 74], [10, 76], [12, 81]] },
  { bass: 34, keys: [53, 57, 58, 62], lead: [[2, 79], [4, 77], [8, 74], [11, 72], [14, 74]] },
  { bass: 41, keys: [52, 57, 60, 67], lead: [[0, 76], [4, 72], [7, 69], [10, 72]] },
  { bass: 36, keys: [52, 55, 58, 62], lead: [[0, 74], [12, 67], [14, 69]] },
  // Section B: opens up before returning to the main theme.
  { bass: 43, keys: [53, 58, 62, 69], lead: [[0, 82], [6, 81], [8, 77], [12, 74]] },
  { bass: 36, keys: [52, 58, 62, 69], lead: [[0, 79], [3, 76], [6, 74], [10, 76]] },
  { bass: 41, keys: [53, 57, 60, 64], lead: [[0, 81], [6, 79], [8, 76], [12, 72]] },
  { bass: 38, keys: [53, 57, 60, 64], lead: [[2, 74], [4, 76], [6, 77], [10, 69]] },
  { bass: 43, keys: [53, 58, 62, 69], lead: [[0, 82], [3, 81], [6, 77], [8, 79], [12, 81]] },
  { bass: 36, keys: [52, 58, 62, 69], lead: [[0, 84], [6, 79], [10, 76], [12, 74]] },
  { bass: 34, keys: [53, 57, 58, 62], lead: [[0, 77], [4, 74], [8, 70], [12, 72]] },
  { bass: 33, keys: [55, 57, 62, 64], lead: [[0, 76], [8, 73], [12, 69], [14, 73]] },
];

const COMBO_SCALE = [65, 67, 69, 72, 74, 77, 79, 81, 84, 86, 89] as const;

class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private delaySend: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private sfxVerb: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;

  private _muted: boolean;
  private _musicVol: number;
  private _sfxVol: number;
  private _mode: MusicMode = "menu";
  private _tension = 0;

  private schedulerId = 0;
  private nextStepAt = 0;
  private stepIndex = 0;
  private unlocked = false;
  private resumePromise: Promise<void> | null = null;
  private combo = 0;
  private lastRevealAt = -10;

  constructor() {
    const save = loadSave();
    this._muted = save.muted;
    this._musicVol = save.musicVolume;
    this._sfxVol = save.sfxVolume;

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          this.stopScheduler();
          if (this.ctx && this.ctx.state === "running") {
            void this.ctx.suspend().catch(() => undefined);
          }
        } else if (!this._muted && this.unlocked) {
          void this.resumeAndStart();
        }
      });
    }
  }

  get muted() {
    return this._muted;
  }

  set muted(v: boolean) {
    this._muted = v;
    this.syncBusGains();
    if (v) {
      this.stopScheduler();
    } else if (this.unlocked) {
      void this.resumeAndStart();
    }
  }

  get musicVolume() {
    return this._musicVol;
  }

  setMusicVolume(v: number) {
    this._musicVol = Math.min(1, Math.max(0, v));
    this.syncBusGains();
    if (this._musicVol <= 0) {
      this.stopScheduler();
    } else if (!this._muted && this.unlocked && !this.schedulerId) {
      void this.resumeAndStart();
    }
  }

  get sfxVolume() {
    return this._sfxVol;
  }

  setSfxVolume(v: number) {
    this._sfxVol = Math.min(1, Math.max(0, v));
    this.syncBusGains();
  }

  setMusicMode(mode: MusicMode) {
    this._mode = mode;
    this.syncBusGains();
  }

  setTension(level: number) {
    this._tension = Math.min(2, Math.max(0, level));
  }

  private createGraph(ctx: AudioContext) {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 6;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;

    const master = ctx.createGain();
    const duck = ctx.createGain();
    const music = ctx.createGain();
    const sfxBus = ctx.createGain();

    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = STEP_SEC * 3;
    const fb = ctx.createGain();
    fb.gain.value = 0.3;
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = "lowpass";
    delayFilter.frequency.value = 2200;
    const send = ctx.createGain();
    send.gain.value = 0.3;

    send.connect(delay);
    delay.connect(delayFilter);
    delayFilter.connect(fb);
    fb.connect(delay);
    delayFilter.connect(music);

    // Separate wet returns keep the music and SFX volume sliders independent.
    const irLen = Math.floor(ctx.sampleRate * 1.8);
    const impulse = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < irLen; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 3);
    }
    const makeVerb = (out: AudioNode, level: number) => {
      const input = ctx.createGain();
      input.gain.value = level;
      const convolver = ctx.createConvolver();
      convolver.buffer = impulse;
      input.connect(convolver).connect(out);
      return input;
    };
    this.reverbSend = makeVerb(music, 0.5);
    this.sfxVerb = makeVerb(sfxBus, 0.45);

    music.connect(duck);
    duck.connect(master);
    sfxBus.connect(master);
    master.connect(comp);
    comp.connect(ctx.destination);

    this.masterGain = master;
    this.duckGain = duck;
    this.musicGain = music;
    this.sfxGain = sfxBus;
    this.delaySend = send;

    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    this.syncBusGains();
  }

  private syncBusGains() {
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const m = this._muted ? 0 : this._musicVol * this._musicVol;
    const s = this._muted ? 0 : this._sfxVol * this._sfxVol;
    const modeScale = this._mode === "menu" ? 0.85 : this._mode === "over" ? 0.6 : 1.0;

    this.masterGain.gain.setTargetAtTime(this._muted ? 0 : 0.95, now, 0.02);
    this.musicGain.gain.setTargetAtTime(m * 1.5 * modeScale, now, 0.08);
    this.sfxGain.gain.setTargetAtTime(s * 0.95, now, 0.015);
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      try {
        this.ctx = new Ctor();
        this.createGraph(this.ctx);
      } catch {
        void this.ctx?.close().catch(() => undefined);
        this.ctx = null;
      }
    }
    return this.ctx;
  }

  unlock() {
    this.unlocked = true;
    if (this._muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state !== "running") {
      try {
        const silent = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
      } catch {
        /* ignore */
      }
      void this.resumeAndStart();
    } else if (this._musicVol > 0 && !this.schedulerId) {
      this.startScheduler();
    }
  }

  private async resumeAndStart() {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      if (ctx.state !== "running") await ctx.resume();
    } catch {
      return;
    }
    this.syncBusGains();
    if (!this._muted && this._musicVol > 0 && !document.hidden) {
      this.startScheduler();
    }
  }

  private withSfx(fn: (ctx: AudioContext, bus: GainNode) => void) {
    if (this._muted || this._sfxVol <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const bus = this.sfxGain;
    if (ctx.state === "running") {
      fn(ctx, bus);
      return;
    }
    if (!this.resumePromise) {
      this.resumePromise = ctx
        .resume()
        .then(() => {
          this.syncBusGains();
          if (!this._muted && ctx.state === "running") fn(ctx, bus);
        })
        .catch(() => undefined)
        .finally(() => {
          this.resumePromise = null;
        });
    }
  }

  // ---- Adaptive Music Scheduler ----
  private startScheduler() {
    if (this.schedulerId || !this.ctx || this._muted || this._musicVol <= 0) return;
    this.nextStepAt = this.ctx.currentTime + 0.06;
    this.tickMusic();
    this.schedulerId = window.setInterval(() => this.tickMusic(), 60);
  }

  private stopScheduler() {
    if (this.schedulerId) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = 0;
    }
  }

  private tickMusic() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || this._muted || this._musicVol <= 0) return;
    // Avoid scheduling a burst of old notes after the main thread stalls.
    if (this.nextStepAt < ctx.currentTime) this.nextStepAt = ctx.currentTime + 0.02;
    const horizon = ctx.currentTime + 0.28;
    while (this.nextStepAt < horizon) {
      this.scheduleStep(ctx, this.stepIndex, this.nextStepAt);
      this.nextStepAt += STEP_SEC;
      this.stepIndex++;
    }
  }

  private scheduleStep(ctx: AudioContext, step: number, time: number) {
    const music = this.musicGain;
    if (!music) return;
    const loop = Math.floor(step / (16 * SONG.length));
    const bar = SONG[Math.floor(step / 16) % SONG.length];
    const s = step % 16;
    const t = time + (s % 2 === 1 ? SWING : 0);
    const playing = this._mode === "playing";
    const over = this._mode === "over";
    const tension = playing ? this._tension : 0;

    if (s === 0) {
      bar.keys.forEach((n, i) => this.pad(ctx, hz(n), t, STEP_SEC * 16, 0.022, i % 2 ? 0.5 : -0.5));
    }
    if (over) {
      if (s === 0 || s === 8) this.marimba(ctx, hz(bar.keys[s === 0 ? 3 : 1] + 12), t, 0.07, 0.2);
      return;
    }
    if (s === 0 || s === 7 || (playing && s === 10)) {
      const amp = s === 0 ? 0.06 : 0.04;
      bar.keys.forEach((n, i) =>
        this.keys(ctx, hz(n), t + i * 0.012, s === 0 ? 1.0 : 0.45, amp, -0.35 + i * 0.23),
      );
    }
    for (const [at, midi] of bar.lead) {
      if (at !== s || (!playing && at % 4 !== 0)) continue;
      this.marimba(ctx, hz(midi), t, playing ? 0.13 : 0.085, 0.18);
      if (playing && loop % 2 === 1 && s % 8 === 0) this.marimba(ctx, hz(midi + 12), t + STEP_SEC, 0.04, -0.4);
    }
    if (!playing) {
      if (s % 4 === 2) this.marimba(ctx, hz(bar.keys[(s >> 2) % 4] + 12), t, 0.035, -0.3);
      return;
    }

    if (s === 0) this.bass(ctx, hz(bar.bass), t, 0.42, 0.2);
    if (s === 6) this.bass(ctx, hz(bar.bass), t, 0.18, 0.13);
    if (s === 10) this.bass(ctx, hz(bar.bass + 12), t, 0.2, 0.11);
    if (s === 14) this.bass(ctx, hz(bar.bass + 7), t, 0.2, 0.12);
    if (s === 0 || s === 10 || (tension >= 1 && s === 7)) this.kick(ctx, music, t, 0.3);
    if (s === 4 || s === 12) this.noiseHit(ctx, music, t, "bandpass", 1800, 0.13, 0.12, 0.05);
    if (s % 2 === 0 || tension >= 1) {
      this.noiseHit(ctx, music, t, "highpass", 7500, s % 4 === 2 ? 0.07 : 0.035, 0.045, 0.3);
    }
    if (tension >= 1 && s % 2 === 1) {
      this.keys(ctx, hz(bar.keys[(s >> 1) % 4] + 12), t, 0.14, 0.03, s % 4 === 1 ? 0.6 : -0.6);
    }
    if (tension >= 2) {
      if (s % 8 === 0) this.kick(ctx, music, t, 0.34);
      if (s % 8 === 2) this.kick(ctx, music, t, 0.22);
      if (s % 4 === 0) this.tone(ctx, music, hz(s % 8 === 0 ? 93 : 88), t, 0.05, 0.035, "square", 0.45);
    }
  }

  private route(ctx: AudioContext, node: AudioNode, bus: AudioNode, pan: number, verb: number) {
    let output = node;
    if (typeof ctx.createStereoPanner === "function") {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      output = node.connect(panner);
    }
    output.connect(bus);
    const input = bus === this.musicGain ? this.reverbSend : this.sfxVerb;
    if (verb > 0 && input) {
      const send = ctx.createGain();
      send.gain.value = verb;
      output.connect(send).connect(input);
    }
  }

  private envelope(ctx: AudioContext, t: number, amp: number, attack: number, dur: number) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(amp, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    return gain;
  }

  private pad(ctx: AudioContext, freq: number, t: number, dur: number, amp: number, pan: number) {
    if (!this.musicGain) return;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = this._mode === "over" ? 500 : 900;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(amp, t + 0.5);
    gain.gain.setValueAtTime(amp, t + dur - 0.3);
    gain.gain.linearRampToValueAtTime(0.0001, t + dur + 0.35);
    for (const detune of [-7, 7]) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = freq;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + dur + 0.4);
    }
    filter.connect(gain);
    this.route(ctx, gain, this.musicGain, pan, 0.4);
  }

  private keys(ctx: AudioContext, freq: number, t: number, dur: number, amp: number, pan: number) {
    if (!this.musicGain) return;
    const carrier = ctx.createOscillator();
    const modulator = ctx.createOscillator();
    const depth = ctx.createGain();
    carrier.frequency.value = freq;
    modulator.frequency.value = freq;
    depth.gain.setValueAtTime(freq * 1.4, t);
    depth.gain.exponentialRampToValueAtTime(freq * 0.1, t + dur);
    modulator.connect(depth).connect(carrier.frequency);
    const gain = this.envelope(ctx, t, amp, 0.008, dur);
    carrier.connect(gain);
    this.route(ctx, gain, this.musicGain, pan, 0.3);
    for (const osc of [carrier, modulator]) {
      osc.start(t);
      osc.stop(t + dur + 0.03);
    }
  }

  private marimba(ctx: AudioContext, freq: number, t: number, amp: number, pan: number) {
    if (!this.musicGain) return;
    this.tone(ctx, this.musicGain, freq, t, 0.5, amp, "sine", pan, 0.35);
    this.tone(ctx, this.musicGain, freq * 4, t, 0.07, amp * 0.28, "sine", pan, 0.1);
    if (this.delaySend) this.tone(ctx, this.delaySend, freq, t, 0.2, amp * 0.8, "sine", pan, 0);
  }

  private bass(ctx: AudioContext, freq: number, t: number, dur: number, amp: number) {
    if (!this.musicGain) return;
    this.tone(ctx, this.musicGain, freq, t, dur, amp, "sine", 0, 0);
    // Keep the bass audible on phone speakers.
    this.tone(ctx, this.musicGain, freq * 2, t, dur, amp * 0.35, "triangle", 0, 0);
  }

  private kick(ctx: AudioContext, bus: GainNode, t: number, amp: number) {
    this.tone(ctx, bus, 130, t, 0.22, amp, "sine", 0, 0, 44);
  }

  private duckMusic(holdSec: number) {
    if (!this.ctx || !this.duckGain) return;
    const now = this.ctx.currentTime;
    this.duckGain.gain.cancelScheduledValues(now);
    this.duckGain.gain.setTargetAtTime(0.25, now, 0.02);
    this.duckGain.gain.setTargetAtTime(1.0, now + holdSec, 0.25);
  }

  private tone(
    ctx: AudioContext,
    bus: GainNode,
    freq: number,
    t: number,
    dur: number,
    amp: number,
    type: OscillatorType = "sine",
    pan = 0,
    verb = 0.15,
    glideTo?: number,
  ) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
    const gain = this.envelope(ctx, t, amp, 0.005, dur);
    osc.connect(gain);
    this.route(ctx, gain, bus, pan, verb);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noiseHit(
    ctx: AudioContext,
    bus: GainNode,
    t: number,
    type: BiquadFilterType,
    freq: number,
    amp: number,
    dur: number,
    pan = 0,
    verb = 0.15,
    sweepTo?: number,
  ) {
    if (!this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    filter.Q.value = type === "bandpass" ? 1.4 : 0.7;
    const gain = this.envelope(ctx, t, amp, 0.002, dur);
    src.connect(filter).connect(gain);
    this.route(ctx, gain, bus, pan, verb);
    src.start(t, Math.random() * Math.max(0, 1.9 - dur), dur + 0.02);
  }

  // ---- Public SFX Events ----
  click() {
    this.withSfx((ctx, bus) => {
      const t = ctx.currentTime;
      this.tone(ctx, bus, 520, t, 0.06, 0.2, "sine", 0, 0.1, 260);
      this.noiseHit(ctx, bus, t, "bandpass", 2400, 0.18, 0.018);
    });
  }

  reveal(cells: number) {
    this.withSfx((ctx, bus) => {
      const t = ctx.currentTime;
      this.combo = t - this.lastRevealAt < COMBO_WINDOW ? this.combo + 1 : 0;
      this.lastRevealAt = t;
      const base = Math.min(this.combo, COMBO_SCALE.length - 1);
      if (cells <= 1) {
        const freq = hz(COMBO_SCALE[base]);
        this.tone(ctx, bus, freq * 0.7, t, 0.04, 0.16, "sine", 0, 0, freq);
        this.tone(ctx, bus, freq, t + 0.012, 0.16, 0.24, "triangle", 0, 0.2);
        this.noiseHit(ctx, bus, t, "bandpass", 3200, 0.12, 0.015);
        return;
      }
      const count = Math.min(10, 2 + Math.floor(Math.sqrt(cells)));
      for (let i = 0; i < count; i++) {
        const midi = COMBO_SCALE[i] + 7;
        const pan = -0.6 + (1.2 * i) / (count - 1);
        this.tone(ctx, bus, hz(midi), t + i * 0.038, 0.24, 0.14, "sine", pan, 0.35);
      }
      if (cells > 12) {
        this.noiseHit(ctx, bus, t, "bandpass", 700, 0.12, 0.45, 0, 0.5, 6000);
        for (const note of [77, 81, 84]) {
          this.tone(ctx, bus, hz(note), t + count * 0.038, 0.6, 0.07, "triangle", 0, 0.5);
        }
      }
    });
  }

  chord() {
    this.withSfx((ctx, bus) => {
      const t = ctx.currentTime;
      [69, 72, 77].forEach((n, i) =>
        this.tone(ctx, bus, hz(n), t + i * 0.022, 0.18, 0.16, "triangle", -0.4 + i * 0.4, 0.25),
      );
      this.noiseHit(ctx, bus, t, "bandpass", 2100, 0.16, 0.025);
    });
  }

  flag() {
    this.withSfx((ctx, bus) => {
      const t = ctx.currentTime;
      this.noiseHit(ctx, bus, t, "bandpass", 600, 0.2, 0.09, 0, 0.1, 3500);
      this.tone(ctx, bus, 180, t + 0.06, 0.09, 0.28, "sine", 0, 0.1, 90);
      this.tone(ctx, bus, hz(84), t + 0.07, 0.22, 0.16, "sine", 0.2, 0.35);
      this.tone(ctx, bus, hz(91), t + 0.12, 0.26, 0.11, "sine", -0.2, 0.35);
    });
  }

  unflag() {
    this.withSfx((ctx, bus) => {
      const t = ctx.currentTime;
      this.noiseHit(ctx, bus, t, "bandpass", 3000, 0.18, 0.09, 0, 0.1, 600);
      this.tone(ctx, bus, hz(81), t, 0.08, 0.15, "sine", 0, 0.2);
      this.tone(ctx, bus, hz(74), t + 0.06, 0.12, 0.09, "sine", 0, 0.2);
    });
  }

  boom() {
    this.duckMusic(0.9);
    this.combo = 0;
    this.lastRevealAt = -10;
    this.withSfx((ctx, bus) => {
      const t = ctx.currentTime;
      this.noiseHit(ctx, bus, t, "highpass", 2000, 0.5, 0.07, 0, 0.3);
      this.noiseHit(ctx, bus, t, "lowpass", 3200, 0.75, 1.1, 0, 0.6, 80);
      this.tone(ctx, bus, 140, t, 0.7, 0.65, "sine", 0, 0.1, 30);
      this.tone(ctx, bus, 220, t, 0.22, 0.22, "triangle", 0, 0.2, 55);
      for (let i = 0; i < 16; i++) {
        const delay = 0.1 + Math.random() * 0.75;
        const amp = 0.2 * (1 - delay);
        this.noiseHit(ctx, bus, t + delay, "bandpass", 900 + Math.random() * 3500, amp, 0.03, Math.random() * 1.6 - 0.8, 0.4);
      }
    });
  }

  gameOver() {
    this.duckMusic(2.2);
    this.withSfx((ctx, bus) => {
      const t = ctx.currentTime + 0.55;
      [69, 65, 62].forEach((n, i) =>
        this.tone(ctx, bus, hz(n), t + i * 0.24, 0.35, 0.2, "sine", -0.45 + i * 0.45, 0.35),
      );
      this.tone(ctx, bus, hz(61), t + 0.74, 0.9, 0.22, "triangle", 0, 0.45, hz(57));
      this.tone(ctx, bus, hz(38), t + 0.74, 1.0, 0.22, "sine", 0, 0.2);
    });
  }

  win() {
    this.duckMusic(2);
    this.combo = 0;
    this.lastRevealAt = -10;
    this.withSfx((ctx, bus) => {
      const t = ctx.currentTime;
      [65, 69, 72, 77].forEach((n, i) => {
        this.tone(ctx, bus, hz(n), t + i * 0.11, 0.25, 0.2, "triangle", -0.45 + i * 0.3, 0.35);
        this.tone(ctx, bus, hz(n + 12), t + i * 0.11, 0.08, 0.09, "sine", 0, 0.3);
      });
      [65, 69, 72, 79, 81].forEach((n, i) =>
        this.tone(ctx, bus, hz(n), t + 0.5, 1.3, 0.1, "triangle", -0.45 + i * 0.23, 0.6),
      );
      this.kick(ctx, bus, t + 0.5, 0.3);
      this.noiseHit(ctx, bus, t + 0.5, "highpass", 6000, 0.14, 0.9, 0, 0.45);
      for (let i = 0; i < 12; i++) {
        this.tone(ctx, bus, hz(84 + (i % 6) * 2), t + 0.6 + i * 0.075, 0.18, 0.055, "sine", 0, 0.5);
      }
    });
  }

  record() {
    this.withSfx((ctx, bus) => {
      const t = ctx.currentTime;
      [77, 81, 84, 89, 84, 89].forEach((n, i) => {
        this.tone(ctx, bus, hz(n), t + i * 0.09, i === 5 ? 0.8 : 0.2, 0.18, "sine", 0, 0.3);
        this.tone(ctx, bus, hz(n) * 2.76, t + i * 0.09, 0.09, 0.04, "sine", 0, 0.45);
      });
    });
  }
}

export const sfx = new AudioEngine();
