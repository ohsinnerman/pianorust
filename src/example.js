/**
 * The built-in example: the chords of Pachelbel's Canon in D (about 1680),
 * with its first melody line on top. The third chord is B minor.
 */
import { rootPosition, bassNote } from "./theory.js";

const BEAT = 0.95;
const BARS = [
  ["D", "maj", 78], ["A", "maj", 76], ["B", "min", 74], ["F#", "min", 73],
  ["G", "maj", 71], ["D", "maj", 69], ["G", "maj", 71], ["A", "maj", 73],
  ["D", "maj", 74],
];

export function exampleTake() {
  const events = [];
  const add = (t, len, midi, vel) =>
    events.push({ t, on: true, midi, vel }, { t: t + len, on: false, midi });
  BARS.forEach(([root, quality, melody], i) => {
    const t = i * BEAT, last = i === BARS.length - 1;
    const len = last ? 2.4 : BEAT * 0.96;
    const chord = { root, quality };
    add(t, len, bassNote(chord), 0.5);
    rootPosition(chord).forEach((m, k) => add(t + k * 0.012, len - 0.04, m, 0.5));
    add(t, len, melody, 0.78);
  });
  return events.sort((a, b) => a.t - b.t);
}
