/**
 * Music theory. Pure functions, no DOM and no audio, so this file can be
 * ported to a Rust crate one function at a time (see README, "Moving to Rust").
 *
 * Notes are MIDI numbers: 60 is middle C (C4), one semitone per step.
 * A chord is plain data: { root: "Bb", quality: "min" }.
 */

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];

/** One common name per pitch class, used when no key gives a better one. */
export const ROOTS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

/**
 * semis: distance of each note from the root, in semitones.
 * steps: how many letters above the root each note is spelled.
 */
export const QUALITIES = {
  maj:  { suffix: "",     label: "major",       semis: [0, 4, 7],     steps: [0, 2, 4] },
  min:  { suffix: "m",    label: "minor",       semis: [0, 3, 7],     steps: [0, 2, 4] },
  dom7: { suffix: "7",    label: "7",           semis: [0, 4, 7, 10], steps: [0, 2, 4, 6] },
  maj7: { suffix: "maj7", label: "major 7",     semis: [0, 4, 7, 11], steps: [0, 2, 4, 6] },
  min7: { suffix: "m7",   label: "minor 7",     semis: [0, 3, 7, 10], steps: [0, 2, 4, 6] },
  dim:  { suffix: "°",    label: "diminished",  semis: [0, 3, 6],     steps: [0, 2, 4] },
  hdim: { suffix: "m7♭5", label: "minor 7 ♭5",  semis: [0, 3, 6, 10], steps: [0, 2, 4, 6] },
  aug:  { suffix: "+",    label: "augmented",   semis: [0, 4, 8],     steps: [0, 2, 4] },
  sus2: { suffix: "sus2", label: "sus2",        semis: [0, 2, 7],     steps: [0, 1, 4] },
  sus4: { suffix: "sus4", label: "sus4",        semis: [0, 5, 7],     steps: [0, 3, 4] },
  add9: { suffix: "add9", label: "add9",        semis: [0, 4, 7, 14], steps: [0, 2, 4, 1] },
  six:  { suffix: "6",    label: "6",           semis: [0, 4, 7, 9],  steps: [0, 2, 4, 5] },
};

export const mod = (n, m) => ((n % m) + m) % m;

/** "F#" -> 6, "Bb" -> 10, "Cb" -> 11 */
export function pitchClass(name) {
  const letter = LETTERS.indexOf(name[0]);
  if (letter < 0) throw new Error(`Not a note name: ${name}`);
  let pc = LETTER_PC[letter];
  for (const c of name.slice(1)) {
    if (c === "#") pc++;
    else if (c === "b") pc--;
    else throw new Error(`Not a note name: ${name}`);
  }
  return mod(pc, 12);
}

/** "F#" -> "F♯" for display. */
export const pretty = (name) => name[0] + name.slice(1).replaceAll("#", "♯").replaceAll("b", "♭");

/** Name the note `semis` above `root`, spelled `steps` letters above it. */
function spell(root, semis, steps) {
  const letter = mod(LETTERS.indexOf(root[0]) + steps, 7);
  const diff = mod(pitchClass(root) + semis - LETTER_PC[letter] + 6, 12) - 6;
  return LETTERS[letter] + (diff < 0 ? "b".repeat(-diff) : "#".repeat(diff));
}

export const chordName = (c) => pretty(c.root) + QUALITIES[c.quality].suffix;

/** Correctly spelled notes: B minor -> ["B", "D", "F#"]. */
export function chordNotes({ root, quality }) {
  const q = QUALITIES[quality];
  return q.semis.map((s, i) => spell(root, s, q.steps[i]));
}

/** Root position, with the root in the octave that starts at `base`. */
export function rootPosition({ root, quality }, base = 48) {
  const r = base + mod(pitchClass(root) - base, 12);
  return QUALITIES[quality].semis.map((s) => r + s);
}

/**
 * The inversion that moves the hand least from the previous chord.
 * With no previous chord this is root position.
 */
export function smoothVoicing(chord, prev, base = 48) {
  const start = rootPosition(chord, base);
  if (!prev?.length) return start;
  const options = [];
  for (const shift of [-12, 0, 12]) {
    let v = start.map((n) => n + shift).sort((a, b) => a - b);
    for (let i = 0; i < v.length; i++) {
      if (v[0] >= base - 5 && v.at(-1) <= base + 24) options.push(v);
      v = [...v.slice(1), v[0] + 12].sort((a, b) => a - b);
    }
  }
  const near = (n, set) => Math.min(...set.map((m) => Math.abs(m - n)));
  const cost = (v) =>
    v.reduce((s, n) => s + near(n, prev), 0) + prev.reduce((s, n) => s + near(n, v), 0);
  return options.reduce((best, v) => (cost(v) < cost(best) ? v : best), options[0] ?? start);
}

/** Left-hand root, in the octave below the chord. */
export const bassNote = ({ root }, base = 48) => base - 12 + mod(pitchClass(root) - base, 12);

const SEVENTH = { maj: "dom7", min: "min7", dim: "hdim" };
/** C -> C7, Dm -> Dm7, B° -> Bm7♭5. Other chords stay as they are. */
export const withSeventh = (c) => ({ ...c, quality: SEVENTH[c.quality] ?? c.quality });

/** Swap major and minor on the same root. A diminished chord becomes minor. */
export const flip = (c) => ({ ...c, quality: c.quality === "min" ? "maj" : "min" });

const SCALES = {
  major: { semis: [0, 2, 4, 5, 7, 9, 11], q: ["maj", "min", "min", "maj", "maj", "min", "dim"] },
  minor: { semis: [0, 2, 3, 5, 7, 8, 10], q: ["min", "dim", "maj", "min", "min", "maj", "maj"] },
};

/** The seven chords that belong to a key, starting on its first note. */
export function chordsInKey(tonic, mode) {
  const s = SCALES[mode];
  return s.semis.map((n, i) => ({ root: spell(tonic, n, i), quality: s.q[i] }));
}

export const isBlack = (midi) => [1, 3, 6, 8, 10].includes(mod(midi, 12));
export const noteName = (midi) => pretty(ROOTS[mod(midi, 12)]);
export const octaveOf = (midi) => Math.floor(midi / 12) - 1;

/** Name a set of sounding notes, or null if it isn't a chord we know. */
export function detectChord(midis) {
  const pcs = [...new Set(midis.map((m) => mod(m, 12)))];
  if (pcs.length < 3) return null;
  const bass = mod(Math.min(...midis), 12);
  // Try the lowest note as the root first, so C6 and Am7 are told apart.
  for (const root of [bass, ...pcs.filter((p) => p !== bass)]) {
    const shape = pcs.map((p) => mod(p - root, 12)).sort((a, b) => a - b).join();
    for (const [quality, q] of Object.entries(QUALITIES)) {
      if (q.semis.map((s) => s % 12).sort((a, b) => a - b).join() === shape) {
        return { root: ROOTS[root], quality };
      }
    }
  }
  return null;
}
