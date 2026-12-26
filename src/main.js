/** Page wiring: draws the piano and pads, reads input, drives the engine. */
import * as T from "./theory.js";
import { CHORD_CODES, KEY_OPTIONS, NOTE_KEYS, chordSet } from "./layout.js";
import { PianoEngine } from "./engine.js";
import { exampleTake } from "./example.js";

const $ = (id) => document.getElementById(id);
const VELOCITY = { soft: 0.4, medium: 0.68, hard: 0.95 };
const ROLL_GAP = 0.045; // seconds between the notes of a rolled chord

/* ---------- State, remembered in this browser ---------- */

const STORE = "pianorust.v1";
const defaults = {
  volume: 82, touch: "medium", shift: 0, labels: "keys", voicing: "root",
  sustain: false, bass: false, roll: false, seventh: false,
  set: "starter", pads: chordSet("starter"), take: null,
};
function restore() {
  try {
    const s = { ...defaults, ...JSON.parse(localStorage.getItem(STORE)) };
    const ok = s.pads?.length === 14 && s.pads.every((p) => T.QUALITIES[p.quality] && /^[A-G][#b]?$/.test(p.root));
    return ok ? s : { ...s, set: "starter", pads: chordSet("starter") };
  } catch {
    return { ...defaults };
  }
}
const state = restore();
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { /* private mode: fine without */ }
}

const engine = new PianoEngine();
engine.setVolume(state.volume / 100);

/* ---------- Pressing and releasing notes ---------- */

const pressed = new Map(); // midi -> how many things hold it (key, pad, finger)
const holds = new Map();   // source id -> { midis, chord, pad }
let lastVoicing = null;
let shiftKey = false, spaceKey = false;

function press(source, midis, { velocity = VELOCITY[state.touch], chord = null, pad = null, gap = 0 } = {}) {
  if (holds.has(source)) release(source);
  engine.resume();
  holds.set(source, { midis, chord, pad });
  midis.forEach((midi, i) => {
    pressed.set(midi, (pressed.get(midi) ?? 0) + 1);
    engine.noteOn(midi, velocity, i * gap);
    log({ on: true, midi, vel: velocity }, i * gap);
    keyEls.get(midi)?.classList.add("on");
  });
  if (pad !== null) padEls[pad].classList.add("on");
  showReadout();
}

function release(source) {
  const hold = holds.get(source);
  if (!hold) return;
  holds.delete(source);
  for (const midi of hold.midis) {
    const left = pressed.get(midi) - 1;
    if (left > 0) { pressed.set(midi, left); continue; }
    pressed.delete(midi);
    engine.noteOff(midi);
    log({ on: false, midi });
    keyEls.get(midi)?.classList.remove("on");
  }
  if (hold.pad !== null && ![...holds.values()].some((h) => h.pad === hold.pad)) padEls[hold.pad].classList.remove("on");
  showReadout();
}

const releaseAll = () => [...holds.keys()].forEach(release);

function pressPad(source, i, velocity) {
  let chord = state.pads[i];
  if (shiftKey || state.seventh) chord = T.withSeventh(chord);
  const base = 48 + 12 * state.shift;
  const notes = state.voicing === "smooth" ? T.smoothVoicing(chord, lastVoicing, base) : T.rootPosition(chord, base);
  lastVoicing = notes;
  const midis = state.bass ? [...new Set([T.bassNote(chord, base), ...notes])] : notes;
  press(source, midis, { chord, pad: i, velocity, gap: state.roll ? ROLL_GAP : 0 });
  if (editing) pickPad(i);
}

function updatePedal() {
  const on = state.sustain || spaceKey;
  if (on !== engine.pedal) { engine.setPedal(on); log({ pedal: on }); }
  $("sustain").setAttribute("aria-pressed", on);
}

/* ---------- Readout ---------- */

let loading = 0; // 0 to 1
let failedToLoad = false;
function showReadout() {
  const all = [...holds.values()];
  const chord = all.findLast((h) => h.chord)?.chord ?? T.detectChord([...pressed.keys()]);
  const midis = [...pressed.keys()].sort((a, b) => a - b);
  document.querySelector(".readout").classList.toggle("idle", !midis.length);
  if (chord) {
    $("chord").textContent = T.chordName(chord);
    $("notes").textContent = T.chordNotes(chord).map(T.pretty).join("  ");
  } else if (midis.length) {
    $("chord").textContent = midis.length < 4 ? midis.map(T.noteName).join(" ") : `${midis.length} notes`;
    $("notes").textContent = midis.map((m) => T.noteName(m) + T.octaveOf(m)).join("  ");
  } else {
    $("notes").textContent =
      loading < 1 ? `Loading piano, ${Math.round(loading * 100)}%`
      : !document.hasFocus() ? "Click the piano, then press J"
      : failedToLoad ? "Some recordings didn't load"
      : "Ready";
  }
}

/* ---------- The keyboard ---------- */

const keysEl = $("keys");
let keyEls = new Map();

/** How many octaves fit, and which C they start on. */
function range() {
  const w = keysEl.parentElement.clientWidth, s = state.shift;
  if (w >= 980) return [s < 0 ? 24 : s > 1 ? 48 : 36, 5];
  if (w >= 560) return [36 + 12 * s, 4];
  return [48 + 12 * s, 2];
}

let drawn = "";
function drawKeys() {
  const [low, octaves] = range();
  const id = [low, octaves, state.labels, state.shift].join();
  if (id === drawn) return;
  drawn = id;
  const caps = new Map(Object.values(NOTE_KEYS).map((k) => [k.midi + 12 * state.shift, k.cap]));
  const label = (m) =>
    state.labels === "keys" ? caps.get(m) ?? ""
    : state.labels === "notes" ? T.noteName(m) + (m % 12 === 0 ? T.octaveOf(m) : "") : "";
  const midis = Array.from({ length: octaves * 12 + 1 }, (_, i) => low + i);
  const unit = 100 / (octaves * 7 + 1);
  // Real black keys aren't centred on the gap: they lean away from D, G and A.
  const lean = { 1: -0.09, 3: 0.09, 6: -0.12, 8: 0, 10: 0.12 };
  let whites = 0;
  keysEl.innerHTML = midis.map((m) => {
    const text = `<b>${label(m)}</b>`;
    if (!T.isBlack(m)) { whites++; return `<div class="white" data-midi="${m}">${text}</div>`; }
    const left = (whites - 0.3 + lean[m % 12]) * unit;
    return `<div class="black" data-midi="${m}" style="left:${left}%;width:${unit * 0.6}%">${text}</div>`;
  }).join("");
  keyEls = new Map([...keysEl.children].map((el) => [+el.dataset.midi, el]));
  for (const m of pressed.keys()) keyEls.get(m)?.classList.add("on");
}

/** Which key is under the pointer, and how hard: nearer the front edge is louder. */
function keyAt(e) {
  const el = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-midi]");
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const depth = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
  return { midi: +el.dataset.midi, velocity: Math.min(1, VELOCITY[state.touch] * (0.7 + 0.45 * depth)) };
}
const fingers = new Map(); // pointerId -> midi, so several fingers work at once
keysEl.addEventListener("pointerdown", (e) => {
  if (e.button) return;
  const key = keyAt(e);
  if (!key) return;
  fingers.set(e.pointerId, key.midi);
  press(`finger${e.pointerId}`, [key.midi], key);
});
keysEl.addEventListener("pointermove", (e) => {
  if (!fingers.has(e.pointerId)) return;
  const key = keyAt(e);
  if (key?.midi === fingers.get(e.pointerId)) return;
  release(`finger${e.pointerId}`);
  fingers.set(e.pointerId, key?.midi ?? null);
  if (key) press(`finger${e.pointerId}`, [key.midi], key);
});
for (const type of ["pointerup", "pointercancel"]) {
  addEventListener(type, (e) => {
    fingers.delete(e.pointerId);
    release(`finger${e.pointerId}`);
    release(`pad${e.pointerId}`);
  });
}

/* ---------- Chord pads and the chord editor ---------- */

let padEls = [];
let editing = false, picked = 6; // J

const hasMinorThird = (c) => T.QUALITIES[c.quality].semis.includes(3);
function drawPads() {
  const pad = (c, i) => `<button type="button" class="pad${hasMinorThird(c) ? " minor" : ""}${editing && i === picked ? " picked" : ""}" data-pad="${i}">
    <span>${T.chordName(c)}</span><small>${T.chordNotes(c).map(T.pretty).join(" ")}</small><kbd>${CHORD_CODES[i].slice(3)}</kbd></button>`;
  const html = state.pads.map(pad);
  $("pads").innerHTML = `<div class="padrow">${html.slice(0, 7).join("")}</div><div class="padrow">${html.slice(7).join("")}</div>`;
  padEls = [...$("pads").querySelectorAll(".pad")];
  for (const h of holds.values()) if (h.pad !== null) padEls[h.pad].classList.add("on");
}
$("pads").addEventListener("pointerdown", (e) => {
  const el = e.target.closest(".pad");
  if (!el || e.button) return;
  pressPad(`pad${e.pointerId}`, +el.dataset.pad);
});
// Enter or a screen reader click has no pointer, so play a short chord.
$("pads").addEventListener("click", (e) => {
  const el = e.target.closest(".pad");
  if (!el || e.detail) return;
  pressPad("click", +el.dataset.pad);
  setTimeout(() => release("click"), 500);
});

function pickPad(i) {
  picked = i;
  padEls.forEach((el, k) => el.classList.toggle("picked", editing && k === i));
  $("editor").hidden = !editing;
  if (!editing) return;
  const c = state.pads[i];
  $("editing").textContent = `${CHORD_CODES[i].slice(3)} plays ${T.chordName(c)}. Press another chord key to change that one.`;
  // Keep the pad's own spelling (D♭ or C♯) for the root it already has.
  const roots = T.ROOTS.map((r) => (T.pitchClass(r) === T.pitchClass(c.root) ? c.root : r));
  $("roots").innerHTML = roots.map((r) => `<button type="button" data-v="${r}" aria-pressed="${r === c.root}">${T.pretty(r)}</button>`).join("");
  $("qualities").innerHTML = Object.entries(T.QUALITIES).map(([id, q]) => `<button type="button" data-v="${id}" aria-pressed="${id === c.quality}">${q.label}</button>`).join("");
}
for (const [id, prop] of [["roots", "root"], ["qualities", "quality"]]) {
  $(id).addEventListener("click", (e) => {
    const v = e.target.closest("button")?.dataset.v;
    if (!v) return;
    state.pads[picked] = { ...state.pads[picked], [prop]: v };
    state.set = "custom";
    save(); drawSets(); drawPads(); pickPad(picked);
    if (!e.detail) $(id).querySelector(`[data-v="${v}"]`).focus(); // keyboard users keep their place
    pressPad("preview", picked);
    setTimeout(() => release("preview"), 600);
  });
}
$("edit").addEventListener("click", () => {
  editing = !editing;
  $("edit").setAttribute("aria-pressed", editing);
  $("edit").textContent = editing ? "Done" : "Change chords";
  pickPad(picked);
});

function drawSets() {
  const group = (mode) => KEY_OPTIONS.filter((k) => k.mode === mode)
    .map((k) => `<option value="${k.id}">${T.pretty(k.tonic)} ${mode}</option>`).join("");
  $("songkey").innerHTML = `<option value="starter">C major with Bm</option>
    ${state.set === "custom" ? '<option value="custom">Your own set</option>' : ""}
    <optgroup label="Major keys">${group("major")}</optgroup><optgroup label="Minor keys">${group("minor")}</optgroup>`;
  $("songkey").value = state.set;
}
$("songkey").addEventListener("change", (e) => {
  releaseAll();
  state.set = e.target.value;
  if (state.set !== "custom") state.pads = chordSet(state.set);
  lastVoicing = null;
  save(); drawSets(); drawPads(); pickPad(picked);
  e.target.blur(); // so the letter keys play again instead of searching the list
});

/* ---------- Computer keyboard ---------- */

const typing = (el) => el?.matches?.("select, input:not([type=range]), textarea");
addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
  if (e.key === "Shift") { shiftKey = true; showSeventh(); return; }
  if (e.code === "Space") {
    // A button reached with Tab still answers to Space.
    if (e.target.matches?.("button:focus-visible")) return;
    e.preventDefault();
    spaceKey = true;
    updatePedal();
    return;
  }
  if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !e.target.matches?.("input")) {
    e.preventDefault();
    if (!e.repeat) setShift(state.shift + (e.key === "ArrowLeft" ? -1 : 1));
    return;
  }
  const note = NOTE_KEYS[e.code], pad = CHORD_CODES.indexOf(e.code);
  if (!note && pad < 0) return;
  e.preventDefault();
  if (e.repeat || holds.has(e.code)) return;
  if (note) press(e.code, [note.midi + 12 * state.shift]);
  else pressPad(e.code, pad);
});
addEventListener("keyup", (e) => {
  if (e.key === "Shift") { shiftKey = false; showSeventh(); }
  if (e.code === "Space") { spaceKey = false; updatePedal(); }
  release(e.code);
});
addEventListener("blur", () => { // keyup never arrives once the window loses focus
  shiftKey = spaceKey = false;
  fingers.clear();
  if (!playing) releaseAll();
  updatePedal(); showSeventh(); showReadout();
});
addEventListener("focus", showReadout);
// A mouse click shouldn't leave focus on a button, or Space would press it again.
addEventListener("click", (e) => { if (e.detail) e.target.closest?.("button")?.blur(); });

/* ---------- Settings ---------- */

function setShift(n) {
  state.shift = Math.max(-1, Math.min(2, n));
  releaseAll();
  lastVoicing = null;
  $("octave").textContent = state.shift > 0 ? `+${state.shift}` : String(state.shift).replace("-", "−");
  $("down").disabled = state.shift === -1;
  $("up").disabled = state.shift === 2;
  drawKeys(); save();
}
$("down").onclick = () => setShift(state.shift - 1);
$("up").onclick = () => setShift(state.shift + 1);

function segment(id, options, after = () => {}) {
  const draw = () => {
    $(id).innerHTML = Object.entries(options)
      .map(([v, text]) => `<button type="button" data-v="${v}" aria-pressed="${state[id] === v}">${text}</button>`).join("");
  };
  $(id).setAttribute("role", "group");
  $(id).setAttribute("aria-label", $(id).previousElementSibling.textContent);
  $(id).addEventListener("click", (e) => {
    const v = e.target.closest("button")?.dataset.v;
    if (!v) return;
    state[id] = v;
    for (const b of $(id).children) b.setAttribute("aria-pressed", b.dataset.v === v);
    save(); after();
  });
  draw();
}
segment("touch", { soft: "Soft", medium: "Medium", hard: "Hard" });
segment("labels", { keys: "Keyboard", notes: "Notes", none: "None" }, () => drawKeys());
segment("voicing", { root: "Root position", smooth: "Closest" }, () => { lastVoicing = null; });

const showSeventh = () => $("seventh").setAttribute("aria-pressed", state.seventh || shiftKey);
for (const id of ["sustain", "bass", "roll", "seventh"]) {
  $(id).setAttribute("aria-pressed", state[id]);
  $(id).addEventListener("click", () => {
    state[id] = !state[id];
    $(id).setAttribute("aria-pressed", state[id]);
    updatePedal(); save();
  });
}
$("volume").value = state.volume;
$("volume").addEventListener("input", (e) => {
  state.volume = +e.target.value;
  engine.setVolume(state.volume / 100);
  save();
});

/* ---------- Record and play ---------- */

const MAX_EVENTS = 20000;
let recording = null; // { start, events }
let playing = null;   // timer ids

function log(event, delay = 0) {
  if (!recording || playing) return;
  const now = performance.now() / 1000;
  recording.start ??= now; // the take starts at the first note, not at the click
  if (recording.events.length < MAX_EVENTS) recording.events.push({ t: now - recording.start + delay, ...event });
}

function showTake() {
  $("record").setAttribute("aria-pressed", !!recording);
  $("record").lastElementChild.textContent = recording ? "Stop" : "Record";
  $("play").setAttribute("aria-pressed", !!playing);
  $("play").textContent = playing ? "Stop" : state.take ? "Play take" : "Play example";
  $("play").disabled = !!recording;
  $("clear").hidden = !state.take || !!recording;
}

$("record").addEventListener("click", () => {
  if (recording) {
    releaseAll();
    const events = recording.events.sort((a, b) => a.t - b.t);
    recording = null;
    if (events.some((e) => e.on)) { state.take = events; save(); }
  } else {
    stopPlaying();
    recording = { start: null, events: [] };
  }
  showTake();
});

function stopPlaying() {
  if (!playing) return;
  playing.forEach(clearTimeout);
  playing = null;
  for (const id of [...holds.keys()]) if (id.startsWith("take")) release(id);
  engine.setPedal(state.sustain || spaceKey);
  showTake();
}

$("play").addEventListener("click", async () => {
  if (playing) return stopPlaying();
  await engine.resume();
  const events = state.take ?? exampleTake();
  const end = events.at(-1).t;
  playing = events.map((e) => setTimeout(() => {
    if ("pedal" in e) engine.setPedal(e.pedal);
    else if (e.on) press(`take${e.midi}`, [e.midi], { velocity: e.vel });
    else release(`take${e.midi}`);
  }, e.t * 1000));
  playing.push(setTimeout(stopPlaying, end * 1000 + 100));
  showTake();
});
$("clear").addEventListener("click", () => { stopPlaying(); state.take = null; save(); showTake(); });

/* ---------- Start ---------- */

drawKeys(); drawSets(); drawPads(); setShift(state.shift); updatePedal(); showTake(); showReadout();
const resize = new ResizeObserver(() => drawKeys());
resize.observe(keysEl.parentElement);
engine.load((p) => { loading = p; showReadout(); }).then(({ failed }) => { failedToLoad = failed > 0; showReadout(); });
