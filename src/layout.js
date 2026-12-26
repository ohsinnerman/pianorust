/**
 * What each computer key does. Uses KeyboardEvent.code (the physical key), so
 * Shift and Caps Lock don't break it.
 */
import { chordsInKey, flip } from "./theory.js";

/** Single notes: the Q row is white keys, the number row is black keys. */
export const NOTE_KEYS = Object.fromEntries(
  [
    ["KeyQ", "Q"], ["Digit2", "2"], ["KeyW", "W"], ["Digit3", "3"], ["KeyE", "E"],
    ["KeyR", "R"], ["Digit5", "5"], ["KeyT", "T"], ["Digit6", "6"], ["KeyY", "Y"],
    ["Digit7", "7"], ["KeyU", "U"], ["KeyI", "I"], ["Digit9", "9"], ["KeyO", "O"],
    ["Digit0", "0"], ["KeyP", "P"], ["BracketLeft", "["], ["Equal", "="], ["BracketRight", "]"],
  ].map(([code, cap], i) => [code, { cap, midi: 60 + i }]),
);

/** Chord keys: A to J, and Z to M under them. */
export const CHORD_CODES = [..."ASDFGHJ", ..."ZXCVBNM"].map((c) => "Key" + c);

const maj = (root) => ({ root, quality: "maj" });
const min = (root) => ({ root, quality: "min" });

/** C, Dm, Em, F, G, Am and, on J, B minor. */
const STARTER = [maj("C"), min("D"), min("E"), maj("F"), maj("G"), min("A"), min("B")];

const MAJOR_KEYS = ["C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F"];
const MINOR_KEYS = ["A", "E", "B", "F#", "C#", "G#", "Eb", "Bb", "F", "C", "G", "D"];

export const KEY_OPTIONS = [
  ...MAJOR_KEYS.map((k) => ({ id: `${k}-major`, tonic: k, mode: "major" })),
  ...MINOR_KEYS.map((k) => ({ id: `${k}-minor`, tonic: k, mode: "minor" })),
];

/** 14 chords: seven for the home row, then the same roots flipped. */
export function chordSet(id) {
  const key = KEY_OPTIONS.find((k) => k.id === id);
  const top = key ? chordsInKey(key.tonic, key.mode) : STARTER;
  return [...top, ...top.map(flip)].map((c) => ({ ...c }));
}
