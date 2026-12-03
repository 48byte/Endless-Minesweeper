import { loadSave } from "./storage";
import menu from "./audio/menu.mp3?inline";
import playing0 from "./audio/playing0.mp3?inline";
import playing1 from "./audio/playing1.mp3?inline";
import playing2 from "./audio/playing2.mp3?inline";
import over from "./audio/over.mp3?inline";
import click from "./audio/click.mp3?inline";
import reveal from "./audio/reveal.mp3?inline";
import revealMany from "./audio/reveal-many.mp3?inline";
import revealLarge from "./audio/reveal-large.mp3?inline";
import chord from "./audio/chord.mp3?inline";
import flag from "./audio/flag.mp3?inline";
import unflag from "./audio/unflag.mp3?inline";
import boom from "./audio/boom.mp3?inline";
import gameOver from "./audio/gameOver.mp3?inline";
import win from "./audio/win.mp3?inline";
import record from "./audio/record.mp3?inline";

export type MusicMode = "menu" | "playing" | "over";

const assets = { menu, playing0, playing1, playing2, over, click, reveal, revealMany, revealLarge, chord, flag, unflag, boom, gameOver, win, record };
type Sound = keyof typeof assets;
const comboScale = [65, 67, 69, 72, 74, 77, 79, 81, 84, 86, 89];

class AudioEngine {
  private ctx: AudioContext | null = null;
  private musicGain: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private buffers = new Map<Sound, AudioBuffer>();
  private loading = new Map<Sound, Promise<void>>();
  private music: AudioBufferSourceNode | null = null;
  private musicName: Sound | null = null;
  private musicStarted = 0;
  private musicOffset = 0;
  private unlocked = false;
  private _muted: boolean;
  private _musicVol: number;
  private _sfxVol: number;
  private _mode: MusicMode = "menu";
  private _tension = 0;
  private combo = 0;
  private lastRevealAt = -10;

  constructor() {
    const save = loadSave();
    this._muted = save.muted;
    this._musicVol = save.musicVolume;
    this._sfxVol = save.sfxVolume;
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.stopMusic();
        if (this.ctx?.state === "running") {
          void this.ctx.suspend().then(() => {
            if (!document.hidden && this.unlocked && !this._muted) void this.resumeAndStart();
          }).catch(() => undefined);
        }
      } else if (this.unlocked && !this._muted) {
        void this.resumeAndStart();
      }
    });
  }

  get muted() { return this._muted; }
  set muted(value: boolean) {
    this._muted = value;
    this.syncBusGains();
    if (value) this.stopMusic();
    else if (this.unlocked) { this.ensureContext(); void this.resumeAndStart(); }
  }
  get musicVolume() { return this._musicVol; }
  setMusicVolume(value: number) {
    this._musicVol = Math.min(1, Math.max(0, value));
    this.syncBusGains();
    if (!this._musicVol) this.stopMusic();
    else if (this.unlocked && !this._muted) void this.resumeAndStart();
  }
  get sfxVolume() { return this._sfxVol; }
  setSfxVolume(value: number) {
    this._sfxVol = Math.min(1, Math.max(0, value));
    this.syncBusGains();
  }
  setMusicMode(mode: MusicMode) { this._mode = mode; this.startMusic(); }
  setTension(level: number) { this._tension = Math.min(2, Math.max(0, Math.floor(level))); this.startMusic(); }

  private ensureContext() {
    if (this.ctx || typeof window === "undefined") return this.ctx;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      this.ctx = ctx;
      this.musicGain = ctx.createGain();
      this.duckGain = ctx.createGain();
      this.sfxGain = ctx.createGain();
      this.musicGain.connect(this.duckGain).connect(ctx.destination);
      this.sfxGain.connect(ctx.destination);
      this.syncBusGains();
      for (const [name, url] of Object.entries(assets) as [Sound, string][]) {
        this.loading.set(name, (async () => {
          try {
            const response = await fetch(url);
            if (!response.ok) throw new Error(`Audio asset: ${name}`);
            this.buffers.set(name, await ctx.decodeAudioData(await response.arrayBuffer()));
          } catch (error) { console.warn(`Unable to load audio: ${name}`, error); }
        })());
      }
    } catch {
      void this.ctx?.close().catch(() => undefined);
      this.ctx = null;
    }
    return this.ctx;
  }

  private syncBusGains() {
    if (!this.ctx || !this.musicGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.musicGain.gain.setTargetAtTime(this._muted ? 0 : this._musicVol ** 2, now, 0.08);
    this.sfxGain.gain.setTargetAtTime(this._muted ? 0 : this._sfxVol ** 2, now, 0.015);
  }

  unlock() {
    this.unlocked = true;
    if (this._muted) return;
    if (this.ensureContext()) void this.resumeAndStart();
  }

  private async resumeAndStart() {
    const ctx = this.ctx;
    if (!ctx || document.hidden || this._muted) return;
    try {
      if (ctx.state !== "running") await ctx.resume();
      if (ctx.state === "running" && !document.hidden && !this._muted) this.startMusic();
    } catch { /* The browser may require another user gesture. */ }
  }

  private stopMusic() {
    if (!this.music || !this.ctx) return;
    this.musicOffset = (this.musicOffset + this.ctx.currentTime - this.musicStarted) % this.music.buffer!.duration;
    this.music.stop();
    this.music.disconnect();
    this.music = null;
    this.musicName = null;
  }

  private startMusic() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || document.hidden || this._muted || !this._musicVol || !this.musicGain) return;
    const name: Sound = this._mode === "playing" ? (["playing0", "playing1", "playing2"] as const)[this._tension] : this._mode;
    if (this.musicName === name) return;
    const buffer = this.buffers.get(name);
    if (!buffer) {
      void this.loading.get(name)?.then(() => {
        if (this.buffers.has(name)) this.startMusic();
      });
      return;
    }
    this.stopMusic();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(this.musicGain);
    this.musicOffset %= buffer.duration;
    this.musicStarted = ctx.currentTime;
    source.start(0, this.musicOffset);
    this.music = source;
    this.musicName = name;
  }

  private play(name: Sound, rate = 1) {
    if (this._muted || !this._sfxVol || !this.unlocked) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain || document.hidden) return;
    const play = () => {
      const buffer = this.buffers.get(name);
      if (!buffer || !this.sfxGain || this._muted || !this._sfxVol || document.hidden || ctx.state !== "running") return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      source.connect(this.sfxGain);
      source.start();
    };
    if (ctx.state === "running" && this.buffers.has(name)) play();
    else void (async () => {
      try {
        if (ctx.state !== "running") await ctx.resume();
        await this.loading.get(name);
        play();
      } catch { /* The browser may require another user gesture. */ }
    })();
  }

  private duckMusic(hold: number) {
    if (!this.ctx || !this.duckGain) return;
    const now = this.ctx.currentTime;
    this.duckGain.gain.cancelScheduledValues(now);
    this.duckGain.gain.setTargetAtTime(0.25, now, 0.02);
    this.duckGain.gain.setTargetAtTime(1, now + hold, 0.25);
  }
  click() { this.play("click"); }
  reveal(cells: number) {
    if (this._muted || !this._sfxVol || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.combo = now - this.lastRevealAt < 1.4 ? this.combo + 1 : 0;
    this.lastRevealAt = now;
    if (cells <= 1) this.play("reveal", 2 ** ((comboScale[Math.min(this.combo, comboScale.length - 1)] - comboScale[0]) / 12));
    else this.play(cells > 12 ? "revealLarge" : "revealMany");
  }
  chord() { this.play("chord"); }
  flag() { this.play("flag"); }
  unflag() { this.play("unflag"); }
  boom() { this.duckMusic(0.9); this.combo = 0; this.lastRevealAt = -10; this.play("boom"); }
  gameOver() { this.duckMusic(2.2); this.play("gameOver"); }
  win() { this.duckMusic(2); this.combo = 0; this.lastRevealAt = -10; this.play("win"); }
  record() { this.play("record"); }
}

export const sfx = new AudioEngine();
