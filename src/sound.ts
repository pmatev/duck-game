/**
 * The game's sounds, made as they're needed instead of played from files, so there is nothing to download: a rubber
 * squeak, splashes, running water, bubbles and little tunes. src/heard.ts decides what is heard and when.
 *
 * Browsers keep a page silent until the player first taps or presses a key, so the sound starts then.
 */
import type { Running, Sound } from "./heard";

export const SOUND = {
  /** Everything together, and the running water next to the rest. */
  volume: 0.55,
  water: 0.32,
  /** How quickly the water follows what's going on (s). */
  follow: 0.12,
};

/** Notes that sound well in any order, for things collected one after another (Hz). */
const LADDER = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];

type Way = [at: number, value: number][];

/** The sounds, on any audio context: the live one, or one that writes a clip's soundtrack. */
export class Instrument {
  private readonly out: GainNode;
  private readonly noise: AudioBuffer;
  private readonly waterGain: GainNode;
  private readonly waterTone: BiquadFilterNode;

  constructor(private readonly ctx: BaseAudioContext, private readonly random: () => number = Math.random) {
    // Many sounds at once are squeezed rather than distorted
    const squeeze = ctx.createDynamicsCompressor();
    squeeze.threshold.value = -14;
    squeeze.ratio.value = 6;
    this.out = ctx.createGain();
    this.out.gain.value = SOUND.volume;
    this.out.connect(squeeze).connect(ctx.destination);

    this.noise = ctx.createBuffer(1, 3 * ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = 2 * random() - 1;

    // Running water: a low rush, with a slow swell so it doesn't sound like a radio between stations
    const rush = ctx.createBufferSource(), low = ctx.createBiquadFilter(), swell = ctx.createOscillator(), depth = ctx.createGain(), swelling = ctx.createGain();
    rush.buffer = this.noise;
    rush.loop = true;
    low.type = "highpass";
    low.frequency.value = 180;
    this.waterTone = ctx.createBiquadFilter();
    this.waterTone.type = "lowpass";
    this.waterTone.frequency.value = 600;
    this.waterGain = ctx.createGain();
    this.waterGain.gain.value = 0;
    swell.frequency.value = 0.6;
    depth.gain.value = 0.18;
    swell.connect(depth).connect(swelling.gain);
    rush.connect(low).connect(this.waterTone).connect(swelling).connect(this.waterGain).connect(this.out);
    rush.start();
    swell.start();
  }

  water({ loud, bright }: Running, at = this.ctx.currentTime) {
    this.waterGain.gain.setTargetAtTime(SOUND.water * loud, at, SOUND.follow);
    this.waterTone.frequency.setTargetAtTime(450 + 2400 * bright, at, SOUND.follow);
  }

  /** Follow a line of values from `at`; pitches glide evenly to the ear. */
  private along(param: AudioParam, at: number, way: Way, pitch = false) {
    way.forEach(([t, v], i) => { if (!i) param.setValueAtTime(v, at + t); else if (pitch) param.exponentialRampToValueAtTime(v, at + t); else param.linearRampToValueAtTime(v, at + t); });
  }

  /** A note: its shape, pitch and loudness over time, through a filter if it has one. */
  private tone(type: OscillatorType, at: number, pitch: Way, loud: Way, filter?: { type: BiquadFilterType; at: number; q?: number }) {
    const osc = this.ctx.createOscillator(), gain = this.ctx.createGain(), end = at + loud[loud.length - 1][0];
    osc.type = type;
    this.along(osc.frequency, at, pitch, true);
    this.along(gain.gain, at, loud);
    if (filter) {
      const f = this.ctx.createBiquadFilter();
      f.type = filter.type;
      f.frequency.value = filter.at;
      f.Q.value = filter.q ?? 0.7;
      osc.connect(f).connect(gain);
    } else osc.connect(gain);
    gain.connect(this.out);
    osc.start(at);
    osc.stop(end + 0.02);
    return osc;
  }

  /** A hiss of water or air. */
  private hiss(at: number, tone: Way, loud: Way, type: BiquadFilterType = "bandpass", q = 0.8) {
    const src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), gain = this.ctx.createGain();
    src.buffer = this.noise;
    f.type = type;
    f.Q.value = q;
    this.along(f.frequency, at, tone, true);
    this.along(gain.gain, at, loud);
    src.connect(f).connect(gain).connect(this.out);
    src.start(at, this.random() * 2);
    src.stop(at + loud[loud.length - 1][0] + 0.02);
  }

  /** The rubber duck: a squeeze that slides up, then a softer one as it breathes back in. */
  private squeak(at: number, high = 1, loud = 1) {
    const p = high * (0.94 + 0.12 * this.random()), reed = { type: "bandpass", at: 2100 * high, q: 0.9 } as const;
    const flutter = this.ctx.createOscillator(), depth = this.ctx.createGain();
    flutter.frequency.value = 38;
    depth.gain.value = 45 * p;
    flutter.connect(depth);
    const press = this.tone("sawtooth", at, [[0, 640 * p], [0.05, 1240 * p], [0.15, 1080 * p]], [[0, 0], [0.012, 0.5 * loud], [0.11, 0.42 * loud], [0.16, 0]], reed);
    const breath = this.tone("sawtooth", at + 0.19, [[0, 900 * p], [0.09, 690 * p]], [[0, 0], [0.015, 0.2 * loud], [0.09, 0]], reed);
    depth.connect(press.frequency);
    depth.connect(breath.frequency);
    flutter.start(at);
    flutter.stop(at + 0.3);
  }

  private bubble(at: number, pitch: number, loud: number) {
    this.tone("sine", at, [[0, pitch], [0.07, 2.3 * pitch]], [[0, 0], [0.006, loud], [0.08, 0]]);
  }

  /** A soft wooden bar being struck. */
  private bar(at: number, pitch: number, loud: number) {
    this.tone("sine", at, [[0, pitch]], [[0, 0], [0.005, loud], [0.12, 0.35 * loud], [0.5, 0]]);
    this.tone("sine", at, [[0, 4 * pitch]], [[0, 0], [0.003, 0.22 * loud], [0.07, 0]]);
  }

  play({ what, hard, count = 1 }: Sound, at = this.ctx.currentTime) {
    const r = this.random;
    switch (what) {
      case "squeak": this.squeak(at); break;
      case "cheep": this.squeak(at, 1.8, 0.5); this.squeak(at + 0.16, 2, 0.45); break;
      case "splash": {
        const long = 0.2 + 0.4 * hard;
        this.hiss(at, [[0, 1900], [long, 480]], [[0, 0], [0.015, 0.25 + 0.55 * hard], [long, 0]]);
        for (let i = 0; i < 2 + Math.round(4 * hard); i++) this.bubble(at + 0.08 + 0.3 * r(), 420 + 700 * r(), 0.12);
        break;
      }
      case "bump": this.tone("triangle", at, [[0, 330], [0.1, 150]], [[0, 0], [0.005, 0.35 + 0.35 * hard], [0.14, 0]]); break;
      case "knock": this.tone("triangle", at, [[0, 760 + 160 * r()], [0.05, 520]], [[0, 0], [0.003, 0.25 + 0.3 * hard], [0.08, 0]]); break;
      case "pop": this.bubble(at, 520 + 60 * (count % 6), 0.3); break;
      case "ding": this.bar(at, LADDER[(count - 1) % LADDER.length], 0.42); break;
      case "cheer": [0, 2, 3, 5].forEach((note, i) => this.bar(at + 0.1 * i, LADDER[note], 0.4)); break;
      case "glug": for (let i = 0; i < 3; i++) this.tone("sine", at + 0.1 * i, [[0, 190 + 40 * i], [0.08, 420 + 60 * i]], [[0, 0], [0.015, 0.4], [0.09, 0]]); break;
      case "burp": {
        const wobble = this.tone("sawtooth", at, [[0, 95], [0.2, 135], [0.6, 80]], [[0, 0], [0.04, 0.42], [0.45, 0.35], [0.62, 0]], { type: "lowpass", at: 750, q: 3 });
        const shake = this.ctx.createOscillator(), depth = this.ctx.createGain();
        shake.frequency.value = 23;
        depth.gain.value = 16;
        shake.connect(depth).connect(wobble.frequency);
        shake.start(at);
        shake.stop(at + 0.64);
        break;
      }
      case "boing": this.tone("triangle", at, [[0, 210], [0.07, 480], [0.15, 260], [0.23, 420], [0.32, 280]], [[0, 0], [0.01, 0.5], [0.34, 0]]); break;
      case "whoosh": this.hiss(at, [[0, 400], [0.25, 1700], [0.6, 500]], [[0, 0], [0.2, 0.25 + 0.3 * hard], [0.6, 0]], "bandpass", 1.4); break;
    }
  }
}

/** The live sound: starts at the first tap or key, stops while the page is hidden, and can be turned off. */
export class SoundBox {
  private ctx?: AudioContext;
  private instrument?: Instrument;
  private wokenAt = -Infinity;
  /** The water as last set, so it's only touched when it changes. */
  private running: Running = { loud: 0, bright: 0 };

  constructor(private off = false) {
    // (a finger going down doesn't count as a tap yet for the browser, lifting it does)
    for (const type of ["pointerdown", "pointerup", "keydown"]) addEventListener(type, () => this.wake(), true);
    document.addEventListener("visibilitychange", () => { if (document.hidden) void this.ctx?.suspend(); else this.resume(); });
  }

  get muted() { return this.off; }
  set muted(off: boolean) {
    this.off = off;
    if (off) void this.ctx?.suspend(); else this.wake();
  }

  private wake() {
    if (this.off || typeof AudioContext === "undefined") return;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.instrument = new Instrument(this.ctx);
    }
    if (this.ctx.state !== "running") { this.wokenAt = performance.now(); this.resume(); }
  }

  private resume() { if (!this.off && !document.hidden) this.ctx?.resume().catch(() => { /* not until the next tap */ }); }

  /** Once a frame. */
  hear(sounds: Sound[], water: Running) {
    const { ctx, instrument } = this;
    // (while the browser still keeps it silent, sounds would pile up and all start together)
    if (this.off || !ctx || !instrument || (ctx.state !== "running" && performance.now() - this.wokenAt > 300)) return;
    const { running } = this;
    if (Math.abs(water.loud - running.loud) + Math.abs(water.bright - running.bright) > 0.01) instrument.water(this.running = water);
    for (const s of sounds) instrument.play(s);
  }
}

/** What was heard in one filmed frame, for a clip's soundtrack. */
export interface Taped { sounds: Sound[]; water: Running }

/** The soundtrack of a run of 60 Hz frames, as a WAV file. */
export async function soundtrack(frames: Taped[], random: () => number): Promise<Uint8Array> {
  const rate = 44100, ctx = new OfflineAudioContext(1, Math.max(1, Math.round((frames.length / 60) * rate)), rate), instrument = new Instrument(ctx, random);
  frames.forEach(({ sounds, water }, i) => { instrument.water(water, i / 60); for (const s of sounds) instrument.play(s, i / 60); });
  const data = (await ctx.startRendering()).getChannelData(0), wav = new DataView(new ArrayBuffer(44 + 2 * data.length));
  const text = (at: number, s: string) => [...s].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); wav.setUint32(4, 36 + 2 * data.length, true); text(8, "WAVEfmt ");
  wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, rate, true);
  wav.setUint32(28, 2 * rate, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); text(36, "data"); wav.setUint32(40, 2 * data.length, true);
  data.forEach((v, i) => wav.setInt16(44 + 2 * i, 32767 * Math.max(-1, Math.min(1, v)), true));
  return new Uint8Array(wav.buffer);
}
