# Pianorust

A piano in the browser. One computer key presses a whole chord: hold **J** and
B, D and F♯ go down together.

## Run it

```sh
npm start        # serves on http://localhost:5173 (needs python3)
npm test         # theory and layout tests (Node 20+)
```

There is no build step or dependency. Any static host works, such as Vercel or
GitHub Pages. It needs a server: opening `index.html` as a file won't load the
modules or samples.

## Keys

| Keys | What they do |
| --- | --- |
| `A S D F G H J` | C, Dm, Em, F, G, Am, **Bm** |
| `Z X C V B N M` | The same roots with major and minor swapped |
| `Q` to `]` and the number row | Single notes, white and black |
| `Shift` | Adds a 7th to the chord |
| `Space` | Sustain pedal |
| `←` `→` | Octave down, up |

"Change chords" puts any of 12 chord types on any chord key. "Chords from"
fills the keys with the chords of any major or minor key. Choices are
remembered in the browser.

## Code

| File | Job |
| --- | --- |
| `src/theory.js` | Chords, spelling, voicings, chord detection. Pure functions. |
| `src/layout.js` | Which computer key plays what |
| `src/engine.js` | Samples, pedal, release, room sound |
| `src/example.js` | The built-in Canon in D example |
| `src/main.js` | Drawing and input |

To change the default chords, edit `STARTER` in `src/layout.js`.

## Moving to Rust

1. Port `theory.js` to a `piano-core` crate. It has no DOM or audio, and
   `test/theory.test.js` is the list of cases to match.
2. Build it with `wasm-pack` and import it in `main.js` in place of `theory.js`.
3. Write the audio engine in Rust, running in an `AudioWorklet`, with the
   methods `main.js` calls on `PianoEngine`: `load`, `resume`, `noteOn`,
   `noteOff`, `setPedal`, `setVolume`, and the `pedal` flag.

The page and its CSS stay as they are.

## Credits

Piano recordings: [Salamander Grand Piano V3](https://archive.org/details/SalamanderGrandPianoV3)
by Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
Two of its velocity layers are used, shortened and compressed. Keep this credit
if you publish the site.
