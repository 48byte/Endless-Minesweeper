import assert from "node:assert/strict";
import { test } from "node:test";

class Gain {
  gain = { value: 1, setTargetAtTime: (value: number) => { this.gain.value = value; }, cancelScheduledValues: () => {} };
  connect(node: unknown) { return node; }
}
class Source {
  buffer: { duration: number } | null = null;
  loop = false;
  playbackRate = { value: 1 };
  stopped = false;
  offset = 0;
  connect() {}
  disconnect() {}
  start(_when = 0, offset = 0) { this.offset = offset; }
  stop() { this.stopped = true; }
}
class Context {
  static instance: Context;
  state = "running";
  currentTime = 0;
  destination = {};
  gains: Gain[] = [];
  sources: Source[] = [];
  constructor() { Context.instance = this; }
  createGain() { const gain = new Gain(); this.gains.push(gain); return gain; }
  createBufferSource() { const source = new Source(); this.sources.push(source); return source; }
  async decodeAudioData() { return { duration: 42 }; }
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

test("audio buffers preserve independent controls, mode, tension and lifecycle", async () => {
  sfx.unlock();
  await flush();
  const ctx = Context.instance;
  assert.equal(ctx.sources.length, 1);
  const menu = ctx.sources[0];
  assert.equal(menu.loop, true);
  sfx.setMusicVolume(0.5);
  sfx.setSfxVolume(0.2);
  assert.equal(ctx.gains[0].gain.value, 0.25);
  assert.ok(Math.abs(ctx.gains[2].gain.value - 0.04) < 1e-10);
  ctx.currentTime = 3;
  sfx.setMusicMode("playing");
  assert.equal(menu.stopped, true);
  assert.equal(ctx.sources[1].offset, 3);
  assert.notEqual(ctx.sources[1].buffer, menu.buffer);
  sfx.setTension(2);
  assert.equal(ctx.sources[1].stopped, true);
  assert.equal(ctx.sources[2].offset, 3);
  assert.notEqual(ctx.sources[2].buffer, ctx.sources[1].buffer);
  sfx.reveal(1);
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
  assert.equal(ctx.sources.at(-1)!.loop, false);
  for (const play of [
    () => sfx.click(), () => sfx.reveal(8), () => sfx.reveal(30), () => sfx.chord(),
    () => sfx.unflag(), () => sfx.boom(), () => sfx.gameOver(), () => sfx.win(), () => sfx.record(),
  ]) {
    const before = ctx.sources.length;
    play();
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
