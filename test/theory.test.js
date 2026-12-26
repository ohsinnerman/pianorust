import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "../src/theory.js";
import { CHORD_CODES, KEY_OPTIONS, NOTE_KEYS, chordSet } from "../src/layout.js";
import { exampleTake } from "../src/example.js";

test("J is B minor and presses exactly B3, D4 and F#4", () => {
  const j = chordSet("starter")[CHORD_CODES.indexOf("KeyJ")];
  assert.equal(T.chordName(j), "Bm");
  assert.deepEqual(T.chordNotes(j), ["B", "D", "F#"]);
  assert.deepEqual(T.rootPosition(j), [59, 62, 66]);
});

test("chords are spelled with the right letters", () => {
  const notes = (root, quality) => T.chordNotes({ root, quality }).join(" ");
  assert.equal(notes("Eb", "maj"), "Eb G Bb");
  assert.equal(notes("F", "min"), "F Ab C");
  assert.equal(notes("E#", "dim"), "E# G# B");
  assert.equal(notes("Db", "min"), "Db Fb Ab");
  assert.equal(notes("C", "dim"), "C Eb Gb");
  assert.equal(notes("G", "dom7"), "G B D F");
});

test("every spelled chord matches its semitones", () => {
  for (const root of T.ROOTS)
    for (const quality of Object.keys(T.QUALITIES)) {
      const c = { root, quality };
      assert.deepEqual(T.chordNotes(c).map(T.pitchClass), T.rootPosition(c).map((m) => m % 12));
    }
});

test("chords in a key", () => {
  const names = (t, m) => T.chordsInKey(t, m).map(T.chordName).join(" ");
  assert.equal(names("C", "major"), "C Dm Em F G Am B°");
  assert.equal(names("D", "major"), "D Em F♯m G A Bm C♯°");
  assert.equal(names("A", "minor"), "Am B° C Dm Em F G");
});

test("every key gives 14 chords on 7 different letters", () => {
  for (const { id } of KEY_OPTIONS) {
    const set = chordSet(id);
    assert.equal(set.length, CHORD_CODES.length);
    assert.equal(new Set(set.slice(0, 7).map((c) => c.root[0])).size, 7, id);
  }
});

test("smooth voicing keeps the chord and moves less than root position", () => {
  const g = { root: "G", quality: "maj" };
  const c = T.rootPosition({ root: "C", quality: "maj" });
  const v = T.smoothVoicing(g, c);
  assert.deepEqual(v, [47, 50, 55]);
  const pcs = (x) => x.map((m) => m % 12).sort().join();
  for (const root of T.ROOTS)
    for (const quality of Object.keys(T.QUALITIES)) {
      const chord = { root, quality };
      assert.equal(pcs(T.smoothVoicing(chord, c)), pcs(T.rootPosition(chord)));
    }
});

test("smooth voicing doesn't drift over a long progression", () => {
  let prev = null;
  for (let i = 0; i < 400; i++) {
    prev = T.smoothVoicing({ root: T.ROOTS[(i * 7) % 12], quality: i % 3 ? "maj" : "min7" }, prev);
    assert.ok(prev[0] >= 43 && prev.at(-1) <= 72, String(prev));
  }
});

test("chord detection finds inversions and ignores non-chords", () => {
  assert.equal(T.chordName(T.detectChord([62, 66, 71])), "Bm");
  assert.equal(T.chordName(T.detectChord([60, 64, 67, 69])), "C6");
  assert.equal(T.chordName(T.detectChord([57, 60, 64, 67])), "Am7");
  assert.equal(T.detectChord([60, 64]), null);
  assert.equal(T.detectChord([60, 61, 62]), null);
});

test("sevenths and flips", () => {
  assert.equal(T.chordName(T.withSeventh({ root: "B", quality: "min" })), "Bm7");
  assert.equal(T.chordName(T.flip({ root: "B", quality: "min" })), "B");
});

test("note keys follow the piano's black and white pattern", () => {
  for (const { cap, midi } of Object.values(NOTE_KEYS))
    assert.equal(T.isBlack(midi), /[0-9=]/.test(cap), cap);
});

test("the example releases every note it plays", () => {
  const held = new Map();
  for (const e of exampleTake()) held.set(e.midi, (held.get(e.midi) ?? 0) + (e.on ? 1 : -1));
  assert.ok([...held.values()].every((n) => n === 0));
});
