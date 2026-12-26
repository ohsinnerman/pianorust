/**
 * Sound. Plays recorded grand piano samples through Web Audio.
 *
 * The UI only uses: load, resume, noteOn, noteOff, setPedal, setVolume, allOff.
 * A Rust/WASM engine that offers the same methods can replace this class.
 */

const SAMPLE_NOTES = []; // C, D#, F#, A in octaves 1 to 7
for (let m = 24; m <= 105; m += 3) SAMPLE_NOTES.push(m);
const FILE_NAMES = { 0: "C", 3: "Ds", 6: "Fs", 9: "A" };
const fileFor = (m, layer) => `samples/${FILE_NAMES[m % 12]}${Math.floor(m / 12) - 1}-${layer}.mp3`;

const MAX_VOICES = 48;
const LOUD_FROM = 0.55; // velocity at which the hard-struck recording takes over

export class PianoEngine {
  constructor() {
    const Ctx = window.AudioContext ?? window.webkitAudioContext;
    this.ctx = new Ctx({ latencyHint: "interactive" });
    this.samples = { soft: new Map(), loud: new Map() };
    this.synth = new Map();
    this.voices = new Map(); // midi -> the voice whose key is down or pedalled
    this.live = new Set();   // every voice still making sound
    this.pedal = false;

    const { ctx } = this;
    this.out = ctx.createGain();
    const room = ctx.createConvolver();
    room.buffer = this.#roomImpulse();
    const wet = ctx.createGain();
    wet.gain.value = 0.16;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.2;
    this.out.connect(limiter);
    this.out.connect(room).connect(wet).connect(limiter);
    // The compressor adds make-up gain, so trim it: six hard notes at full volume stay below clipping.
    const trim = ctx.createGain();
    trim.gain.value = 0.6;
    limiter.connect(trim).connect(ctx.destination);
  }

  /** Load samples from the middle of the keyboard outwards. */
  async load(onProgress = () => {}) {
    const jobs = ["loud", "soft"].flatMap((layer) =>
      [...SAMPLE_NOTES]
        .sort((a, b) => Math.abs(a - 60) - Math.abs(b - 60))
        .map((midi) => ({ midi, layer })),
    );
    const total = jobs.length;
    let done = 0, failed = 0;
    const worker = async () => {
      for (let job; (job = jobs.shift()); ) {
        try {
          const res = await fetch(fileFor(job.midi, job.layer));
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const buffer = await this.ctx.decodeAudioData(await res.arrayBuffer());
          this.samples[job.layer].set(job.midi, { buffer, onset: findOnset(buffer) });
        } catch {
          failed++;
        }
        onProgress(++done / total);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    return { failed, total };
  }

  /** Browsers keep audio off until the first click or key press. */
  resume() {
    if (this.ctx.state !== "running") return this.ctx.resume();
  }

  noteOn(midi, velocity = 0.7, delay = 0) {
    const { ctx } = this;
    const t = ctx.currentTime + delay;
    const old = this.voices.get(midi);
    if (old) this.#fade(old, 0.04, t);

    const { buffer, onset, rate, level } = this.#sound(midi, velocity);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = level;
    src.connect(gain).connect(this.out);
    src.start(t, onset);

    const voice = { midi, src, gain, startsAt: t, keyDown: true };
    src.onended = () => {
      this.live.delete(voice);
      gain.disconnect();
      if (this.voices.get(midi) === voice) this.voices.delete(midi);
    };
    this.voices.set(midi, voice);
    this.live.add(voice);
    if (this.live.size > MAX_VOICES) this.#fade(this.live.values().next().value, 0.02);
  }

  noteOff(midi) {
    const voice = this.voices.get(midi);
    if (!voice) return;
    voice.keyDown = false;
    if (!this.pedal) this.#damp(voice);
  }

  setPedal(on) {
    this.pedal = on;
    if (!on) for (const v of [...this.voices.values()]) if (!v.keyDown) this.#damp(v);
  }

  setVolume(v) {
    this.out.gain.setTargetAtTime(v * v * 1.6, this.ctx.currentTime, 0.02);
  }

  allOff() {
    this.pedal = false;
    for (const v of [...this.voices.values()]) this.#damp(v);
  }

  /** Felt stops high strings faster; the top strings on a piano have no dampers. */
  #damp(voice) {
    const { midi } = voice;
    this.#fade(voice, midi >= 90 ? 0.7 : midi < 48 ? 0.13 : 0.085);
  }

  #fade(voice, tau, at = this.ctx.currentTime) {
    // A rolled note let go before it starts still sounds briefly.
    const t = Math.max(at, voice.startsAt + 0.03);
    voice.gain.gain.setTargetAtTime(0, t, tau);
    voice.src.stop(t + tau * 8);
    this.live.delete(voice);
    if (this.voices.get(voice.midi) === voice) this.voices.delete(voice.midi);
  }

  #sound(midi, velocity) {
    const layer = velocity >= LOUD_FROM ? "loud" : "soft";
    const level = layer === "loud" ? 0.35 + 0.65 * velocity : 0.7 + 1.1 * velocity;
    for (const l of [layer, layer === "loud" ? "soft" : "loud"]) {
      let best = null;
      for (const m of this.samples[l].keys()) {
        if (best === null || Math.abs(m - midi) < Math.abs(best - midi)) best = m;
      }
      if (best !== null && Math.abs(best - midi) <= 6) {
        return { ...this.samples[l].get(best), rate: 2 ** ((midi - best) / 12), level };
      }
    }
    return { buffer: this.#synthBuffer(midi), onset: 0, rate: 1, level: 0.3 * (0.3 + velocity) };
  }

  /** Stand-in tone for a note whose recording hasn't loaded. */
  #synthBuffer(midi) {
    if (this.synth.has(midi)) return this.synth.get(midi);
    const sr = this.ctx.sampleRate;
    const f0 = 440 * 2 ** ((midi - 69) / 12);
    const buffer = this.ctx.createBuffer(1, sr * 3, sr);
    const data = buffer.getChannelData(0);
    for (let k = 1; k <= 8; k++) {
      const f = f0 * k * Math.sqrt(1 + 0.0004 * k * k); // strings are slightly inharmonic
      if (f > sr / 2.2) break;
      const amp = 0.6 / k ** 1.4, decay = (0.9 + 0.5 * k) * (0.6 + f0 / 600);
      const w = (2 * Math.PI * f) / sr;
      for (let i = 0; i < data.length; i++) data[i] += amp * Math.exp((-decay * i) / sr) * Math.sin(w * i);
    }
    for (let i = 0; i < 90; i++) data[i] *= i / 90;
    this.synth.set(midi, buffer);
    return buffer;
  }

  /** A short, soft room: decaying noise that loses its highs over time. */
  #roomImpulse() {
    const { ctx } = this;
    const len = Math.floor(ctx.sampleRate * 1.5);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < len; i++) {
        const x = i / len;
        low += (Math.random() * 2 - 1 - low) * (0.5 - 0.42 * x);
        d[i] = low * (1 - x) ** 4;
      }
    }
    return ir;
  }
}

/** Skip silence at the start of a file, so the notes of a chord land together. */
function findOnset(buffer) {
  const d = buffer.getChannelData(0);
  const limit = Math.min(d.length, buffer.sampleRate * 0.12);
  for (let i = 0; i < limit; i++) {
    if (Math.abs(d[i]) > 0.004) return Math.max(0, i / buffer.sampleRate - 0.002);
  }
  return 0;
}
