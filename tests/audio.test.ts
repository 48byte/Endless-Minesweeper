import assert from "node:assert/strict";
import { test } from "node:test";

class Gain {
  ramps: [number, number][] = [];
  gain = {
    value: 1,
    setTargetAtTime: (value: number) => { this.gain.value = value; },
    setValueAtTime: (value: number) => { this.gain.value = value; },
    linearRampToValueAtTime: (value: number, time: number) => { this.ramps.push([value, time]); },
    cancelScheduledValues: () => {},
  };
  connect(node: unknown) { return node; }
  disconnect() {}
}
class Source {
  buffer: { duration: number } | null = null;
  loop = false;
  playbackRate = { value: 1 };
  stopped = false;
  stopTime = 0;
  offset = 0;
  connect(node: unknown) { return node; }
  disconnect() {}
  start(_when = 0, offset = 0) { this.offset = offset; }
  stop(when = 0) { this.stopped = true; this.stopTime = when; }
}
class Context {
  static instance: Context;
  state = "running";
  currentTime = 0;
  destination = {};
  gains: Gain[] = [];
  sources: Source[] = [];
  decodes = 0;
  delayDecode = false;
  pending: (() => void)[] = [];
  constructor() { Context.instance = this; }
  createGain() { const gain = new Gain(); this.gains.push(gain); return gain; }
  createBufferSource() { const source = new Source(); this.sources.push(source); return source; }
  async decodeAudioData() {
    this.decodes++;
    if (this.delayDecode) await new Promise<void>((resolve) => this.pending.push(resolve));
    return { duration: 42 };
  }
  async resume() { this.state = "running"; }
  async suspend() { this.state = "suspended"; }
  async close() { this.state = "closed"; }
}

const listeners: Record<string, () => void> = {};
const doc = { hidden: false, addEventListener: (name: string, fn: () => void) => { listeners[name] = fn; } };
Object.assign(globalThis, {
  window: { AudioContext: Context, localStorage: { getItem: () => null } },
  document: doc,
  fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) }),
});
const { sfx } = await import("../src/game/audio");
const flush = () => new Promise((resolve) => setImmediate(resolve));

test("unlock with music disabled does not decode assets", async () => {
  sfx.setMusicVolume(0);
  sfx.unlock();
  await flush();
  assert.equal(Context.instance.decodes, 0);
});

test("repeated effects awaiting decode play at most once", async () => {
  const ctx = Context.instance;
  ctx.delayDecode = true;
  sfx.click();
  sfx.click();
  sfx.click();
  await flush();
  const before = ctx.sources.length;
  ctx.delayDecode = false;
  for (const resolve of ctx.pending.splice(0)) resolve();
  await flush();
  assert.equal(ctx.sources.length, before + 1);
});

test("stale effects are discarded after a slow decode", async () => {
  const ctx = Context.instance;
  const now = performance.now;
  let time = 0;
  performance.now = () => time;
  ctx.delayDecode = true;
  sfx.flag();
  await flush();
  const before = ctx.sources.length;
  time = 300;
  ctx.delayDecode = false;
  for (const resolve of ctx.pending.splice(0)) resolve();
  await flush();
  performance.now = now;
  assert.equal(ctx.sources.length, before);
});

test("audio buffers preserve independent controls, mode, tension and lifecycle", async () => {
  Context.instance.sources = [];
  const decodedBefore = Context.instance.decodes;
  sfx.setMusicVolume(1);
  sfx.unlock();
  await flush();
  const ctx = Context.instance;
  assert.equal(ctx.decodes, decodedBefore + 1);
  assert.equal(ctx.sources.length, 1);
  const menu = ctx.sources[0];
  assert.equal(menu.loop, true);
  sfx.setMusicVolume(0.5);
  sfx.setSfxVolume(0.2);
  assert.equal(ctx.gains[0].gain.value, 0.25);
  assert.ok(Math.abs(ctx.gains[2].gain.value - 0.04) < 1e-10);
  ctx.currentTime = 3;
  sfx.setMusicMode("playing");
  await flush();
  assert.equal(menu.stopped, true);
  assert.equal(menu.stopTime, 3.05);
  assert.deepEqual(ctx.gains[3].ramps.at(-1), [0, 3.05]);
  assert.equal(ctx.sources[1].offset, 3);
  assert.notEqual(ctx.sources[1].buffer, menu.buffer);
  sfx.setTension(2);
  await flush();
  assert.equal(ctx.sources[1].stopped, true);
  assert.equal(ctx.sources[2].offset, 3);
  assert.notEqual(ctx.sources[2].buffer, ctx.sources[1].buffer);
  sfx.reveal(1);
  await flush();
  sfx.reveal(1);
  assert.ok(ctx.sources.at(-1)!.playbackRate.value > 1);
  sfx.muted = true;
  assert.equal(ctx.gains[0].gain.value, 0);
  assert.equal(ctx.gains[2].gain.value, 0);
  const count = ctx.sources.length;
  sfx.click();
  assert.equal(ctx.sources.length, count);
  sfx.muted = false;
  await flush();
  assert.equal(ctx.sources.length, count + 1);
  doc.hidden = true;
  listeners.visibilitychange();
  assert.equal(ctx.state, "suspended");
  assert.equal(ctx.sources.at(-1)!.stopped, true);
  doc.hidden = false;
  listeners.visibilitychange();
  await flush();
  assert.equal(ctx.state, "running");
  assert.equal(ctx.sources.at(-1)!.loop, true);
  sfx.setMusicVolume(0);
  assert.equal(ctx.sources.at(-1)!.stopped, true);
  sfx.flag();
  await flush();
  assert.equal(ctx.sources.at(-1)!.loop, false);
  for (const play of [
    () => sfx.click(), () => sfx.reveal(8), () => sfx.reveal(30), () => sfx.chord(),
    () => sfx.unflag(), () => sfx.boom(), () => sfx.gameOver(), () => sfx.win(), () => sfx.record(),
  ]) {
    const before = ctx.sources.length;
    play();
    await flush();
    assert.equal(ctx.sources.length, before + 1);
  }
  sfx.setMusicMode("over");
  sfx.setMusicVolume(1);
  await flush();
  assert.equal(ctx.sources.at(-1)!.loop, true);
  assert.notEqual(ctx.sources.at(-1)!.buffer, menu.buffer);
  sfx.setSfxVolume(0);
  const before = ctx.sources.length;
  sfx.click();
  assert.equal(ctx.sources.length, before);
  assert.equal(ctx.gains[0].gain.value, 1);
});
