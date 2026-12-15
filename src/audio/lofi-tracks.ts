// The tunes of the lo-fi bed, as data: one player (ambient.ts) plays any of them. Nothing here is
// a recording or a transcription: every tune is a short loop of chords written for this app, and
// the performance (answers, melody, ghost notes, velocities) is drawn afresh every bar.
//
// Every tune stays inside one diatonic scale (`scale`, pitch classes, 0 = C). The melody of a bar
// only uses chord tones, or tensions that are not a semitone above a chord tone (no minor-ninth
// rub); the tests check this, and that every note is in a comfortable register.
//
// Loudness is kept alike by construction: the same chord, bass and melody velocities everywhere,
// and the keys level of each patch set from a rough mean-square estimate of how long its notes
// sound (a pad that holds is turned down, a pluck that dies fast is turned up). Nobody listened.
import type { LofiChoice, LofiTrackId } from '@/types';
import type { Rand } from './util';

export interface LofiBar {
  /** The chord as voiced, low to high (MIDI), strummed on the downbeat. Its top three notes answer it. */
  chord: readonly number[];
  bass: number;
  /** The bass's answer later in the bar when it is not the fifth above (`bass + 7`). */
  bassAnswer?: number;
  /** What the melody may play over this bar, low to high: it steps through them. */
  melody: readonly number[];
}

interface PatchCommon {
  /** Low-pass on the keys bus, Hz. */
  cutoff: number;
  /** Amplitude wobble of the keys bus (Hz, ± gain). Depth 0 leaves it out. */
  tremoloHz: number;
  tremoloDepth: number;
  /** Gain of the keys bus. */
  level: number;
}

/** Two-operator FM electric piano: sine carrier, sine modulator at `ratio` × the pitch whose depth
 *  (× the note frequency) falls from `index` to `indexEnd` in the 0.35 s after the attack. */
export interface EpianoPatch extends PatchCommon {
  kind: 'epiano';
  ratio: number;
  index: number;
  indexEnd: number;
}

/** A soft pad: a sine and a triangle a few cents apart, a slow linear attack, held, and a linear
 *  release as long as the attack. */
export interface PadPatch extends PatchCommon {
  kind: 'pad';
  detuneCents: number;
  attack: number;
}

/** A muted pluck: a triangle through its own low-pass, which closes from `brightness` as the note
 *  dies away in `decay` seconds. */
export interface PluckPatch extends PatchCommon {
  kind: 'pluck';
  decay: number;
  brightness: number;
}

export type LofiPatch = EpianoPatch | PadPatch | PluckPatch;

/** The top three notes of the chord again, on `step` (an eighth of the bar), with chance `prob`. */
export interface LofiAnswer {
  step: number;
  prob: number;
  velocity: number;
  beats: number;
}

export interface LofiDrums {
  /** Kicks on every bar: [eighth, velocity]. */
  kick: readonly (readonly [number, number])[];
  /** Kicks that may come: [eighth, chance, velocity]. */
  ghostKick: readonly (readonly [number, number, number])[];
  /** Eighths with a soft rim click. */
  rim: readonly number[];
  /** Hat accent on each of the eight eighths (0 = no hat there). */
  hat: readonly number[];
  /** Chance an off-beat hat is left out. */
  hatSkip: number;
  /** Gain of the drum bus. */
  level: number;
}

export interface LofiTrack {
  id: LofiTrackId;
  /** The pitch classes the whole tune stays in (0 = C). */
  scale: readonly number[];
  bpm: number;
  /** Where the off-beat eighth falls inside the beat (0.5 = straight). */
  swing: number;
  bars: readonly LofiBar[];
  patch: LofiPatch;
  chord: { velocity: number; beats: number; strum: number };
  bass: { velocity: number; beats: number };
  answers: readonly LofiAnswer[];
  /** The bass answers on `step` with chance `prob`; then it is the fifth (or `bassAnswer`) with chance `altProb`. */
  bassAnswer: { step: number; prob: number; altProb: number; velocity: number; beats: number } | null;
  /** On every eighth but the first, a melody note with chance `prob`. */
  melody: { prob: number; velocity: number; beats: number };
  drums: LofiDrums | null;
  /** Tape: delay-time wobble (s) at 0.09 Hz (wow) and 0.55 Hz (flutter), then a low-pass (Hz). */
  tape: { wow: number; flutter: number; tone: number };
  /** Vinyl layer levels: pops and hiss. */
  vinyl: { crackle: number; hiss: number };
  /** Output gain of the bed. */
  out: number;
}

export const STEPS_PER_BAR = 8;

// Scales, as pitch classes.
const C_MAJOR = [0, 2, 4, 5, 7, 9, 11];
const D_MINOR = [2, 4, 5, 7, 9, 10, 0]; // D aeolian
const EB_MAJOR = [3, 5, 7, 8, 10, 0, 2];
const A_MAJOR = [9, 11, 1, 2, 4, 6, 8];
const D_MAJOR = [2, 4, 6, 7, 9, 11, 1];
const E_MINOR = [4, 6, 7, 9, 11, 0, 2]; // E aeolian

/** The hat of the first tune: quiet off-beats, a lift on beats 2 and 4. */
const SOFA_HAT = [0.6, 0.4, 0.9, 0.4, 0.6, 0.4, 0.9, 0.4];

export const LOFI_TRACKS: Record<LofiTrackId, LofiTrack> = {
  // «Sul divano» — the original lo-fi bed, unchanged. 72 bpm, swung eighths, C major heard from F:
  // Fmaj7 – Em7 – Dm9 – Cmaj9 (IV – iii – ii – I). Kick on 1 and 3, hats on every eighth, FM
  // electric piano at ratio 1.
  sofa: {
    id: 'sofa',
    scale: C_MAJOR,
    bpm: 72,
    swing: 0.58,
    bars: [
      { chord: [53, 57, 60, 64], bass: 41, melody: [69, 72, 76, 79] },
      { chord: [52, 55, 59, 62], bass: 40, melody: [67, 71, 74, 76] },
      { chord: [50, 53, 57, 60, 64], bass: 38, melody: [65, 69, 72, 76] },
      { chord: [48, 52, 55, 59, 62], bass: 36, melody: [64, 67, 71, 74] },
    ],
    patch: { kind: 'epiano', ratio: 1, index: 1.4, indexEnd: 0.25, cutoff: 1600, tremoloHz: 4.2, tremoloDepth: 0.02, level: 0.4 },
    chord: { velocity: 0.2, beats: 3.2, strum: 0.018 },
    bass: { velocity: 0.42, beats: 1.7 },
    answers: [
      { step: 3, prob: 0.55, velocity: 0.13, beats: 1.5 },
      { step: 6, prob: 0.35, velocity: 0.12, beats: 1.2 },
    ],
    bassAnswer: { step: 4, prob: 0.5, altProb: 0.5, velocity: 0.3, beats: 1.2 },
    melody: { prob: 0.28, velocity: 0.15, beats: 1.1 },
    drums: {
      kick: [[0, 1], [4, 0.85]],
      ghostKick: [[5, 0.2, 0.45]],
      rim: [],
      hat: SOFA_HAT,
      hatSkip: 0.1,
      level: 0.55,
    },
    tape: { wow: 0.003, flutter: 0.0012, tone: 3200 },
    vinyl: { crackle: 0.05, hiss: 0.006 },
    out: 0.9,
  },

  // «Fusa notturne» — 64 bpm, heavy swing, D minor (aeolian): Dm9 – Bbmaj7 – Gm9 – A7sus4
  // (i – VI – iv – v, the sus keeps it from pulling hard back home). Half-time: one kick on the
  // downbeat, a soft rim on beat 3, hats on the beats only. A darker e-piano (less modulation,
  // lower cutoff, slow tremolo) on a slightly more worn tape.
  purr: {
    id: 'purr',
    scale: D_MINOR,
    bpm: 64,
    swing: 0.62,
    bars: [
      { chord: [53, 57, 60, 64], bass: 38, melody: [69, 72, 74, 76] }, // Dm9: F A C E over D
      { chord: [50, 53, 57, 62], bass: 46, melody: [65, 69, 72, 74] }, // Bbmaj7: D F A D over Bb, the melody adds C
      { chord: [55, 58, 62, 65], bass: 43, melody: [65, 67, 69, 74] }, // Gm9: G Bb D F, the melody adds A
      { chord: [52, 55, 57, 62], bass: 45, melody: [64, 67, 69, 74] }, // A7sus4: E G A D over A
    ],
    patch: { kind: 'epiano', ratio: 1, index: 0.9, indexEnd: 0.2, cutoff: 1250, tremoloHz: 3.1, tremoloDepth: 0.03, level: 0.44 },
    chord: { velocity: 0.2, beats: 3.6, strum: 0.025 },
    bass: { velocity: 0.42, beats: 2.4 },
    answers: [{ step: 5, prob: 0.45, velocity: 0.12, beats: 1.6 }],
    bassAnswer: { step: 6, prob: 0.35, altProb: 0.5, velocity: 0.28, beats: 1.4 },
    melody: { prob: 0.24, velocity: 0.15, beats: 1.4 },
    drums: {
      kick: [[0, 0.95]],
      ghostKick: [[7, 0.3, 0.4]],
      rim: [4],
      hat: [0.55, 0, 0.75, 0, 0.55, 0, 0.75, 0],
      hatSkip: 0.1,
      level: 0.5,
    },
    tape: { wow: 0.0042, flutter: 0.001, tone: 2800 },
    vinyl: { crackle: 0.06, hiss: 0.007 },
    out: 0.9,
  },

  // «Gatto alla finestra» — 84 bpm, almost straight, E-flat major, eight bars:
  // Ebmaj9 – Cm9 – Abmaj7 – Bb9sus4 – Gm7 – Cm9 – Fm9 – Bb9sus4 (I – vi – IV – V, then iii – vi –
  // ii – V). Kick on 1 and 3, a soft rim on 2 and 4, light hats. A muted pluck instead of keys,
  // so the chords are answered more often (it dies away fast). A plucked triangle carries less
  // power than the e-piano's sine and dies away sooner, so its level is higher: by a rough
  // mean-square estimate (lofi-tracks.test.ts) it lands within about 2 dB of «Sul divano». Its
  // peak at the downbeat stays below the sum of the gains: (4 x 0.2 + 0.42) x 0.72 = 0.88.
  window: {
    id: 'window',
    scale: EB_MAJOR,
    bpm: 84,
    swing: 0.54,
    bars: [
      { chord: [55, 58, 62, 65], bass: 39, melody: [67, 70, 72, 74] }, // Ebmaj9: G Bb D F over Eb
      { chord: [51, 55, 58, 62], bass: 36, melody: [67, 70, 72, 75] }, // Cm9: Eb G Bb D over C
      { chord: [51, 55, 60, 63], bass: 44, melody: [67, 70, 72, 75] }, // Abmaj7: Eb G C Eb over Ab
      { chord: [51, 56, 60, 65], bass: 46, melody: [65, 68, 70, 72] }, // Bb9sus4: Eb Ab C F over Bb
      { chord: [53, 58, 62, 65], bass: 43, melody: [67, 70, 74, 77] }, // Gm7: F Bb D F over G
      { chord: [51, 55, 58, 62], bass: 36, melody: [70, 72, 74, 75] }, // Cm9
      { chord: [56, 60, 63, 67], bass: 41, melody: [68, 72, 75, 77] }, // Fm9: Ab C Eb G over F
      { chord: [51, 56, 60, 65], bass: 46, melody: [65, 68, 70, 72] }, // Bb9sus4
    ],
    patch: { kind: 'pluck', decay: 1.7, brightness: 2400, cutoff: 2600, tremoloHz: 5, tremoloDepth: 0.01, level: 0.72 },
    chord: { velocity: 0.2, beats: 2.4, strum: 0.012 },
    bass: { velocity: 0.42, beats: 1.2 },
    answers: [
      { step: 2, prob: 0.5, velocity: 0.14, beats: 0.8 },
      { step: 5, prob: 0.45, velocity: 0.13, beats: 0.8 },
      { step: 7, prob: 0.25, velocity: 0.11, beats: 0.6 },
    ],
    bassAnswer: { step: 4, prob: 0.6, altProb: 0.5, velocity: 0.3, beats: 1 },
    melody: { prob: 0.3, velocity: 0.15, beats: 0.9 },
    drums: {
      kick: [[0, 0.9], [4, 0.75]],
      ghostKick: [[7, 0.25, 0.4]],
      rim: [2, 6],
      hat: [0.5, 0.35, 0.6, 0.35, 0.5, 0.35, 0.6, 0.35],
      hatSkip: 0.15,
      level: 0.5,
    },
    tape: { wow: 0.0018, flutter: 0.0008, tone: 3600 },
    vinyl: { crackle: 0.03, hiss: 0.005 },
    out: 0.9,
  },

  // «Coperta di lana» — 60 bpm, straight, A major: Amaj9 – F#m9 – Dmaj9 – E9sus4 (I – vi – IV –
  // V, the V suspended). No drums at all: a slow pad holds each chord for the whole bar, the bass
  // holds with it, a sparse melody floats on top. Chord and bass last a bar plus the pad's attack
  // (4.9 beats), so each one fades out linearly while the next fades in: no gap at the barline.
  // The pad holds where the e-piano dies away, but its sine + triangle mix is weaker than the
  // e-piano's sine and its envelope ramps in and out: by a rough mean-square estimate
  // (lofi-tracks.test.ts) a level of 0.27 lands within about 1 dB of «Sul divano».
  blanket: {
    id: 'blanket',
    scale: A_MAJOR,
    bpm: 60,
    swing: 0.5,
    bars: [
      { chord: [52, 56, 59, 61], bass: 45, melody: [64, 68, 71, 73] }, // Amaj9: E G# B C# over A
      { chord: [57, 61, 64, 68], bass: 42, melody: [66, 69, 73, 76] }, // F#m9: A C# E G# over F#
      { chord: [54, 57, 61, 64], bass: 38, melody: [66, 69, 71, 73] }, // Dmaj9: F# A C# E over D (B = 13th)
      { chord: [50, 54, 57, 59], bass: 40, melody: [66, 69, 71, 74] }, // E9sus4: D F# A B over E
    ],
    patch: { kind: 'pad', detuneCents: 7, attack: 0.9, cutoff: 1100, tremoloHz: 0.18, tremoloDepth: 0.03, level: 0.27 },
    chord: { velocity: 0.2, beats: 4.9, strum: 0.04 },
    bass: { velocity: 0.38, beats: 4.9 },
    answers: [{ step: 4, prob: 0.2, velocity: 0.1, beats: 2 }],
    bassAnswer: null,
    melody: { prob: 0.18, velocity: 0.15, beats: 1.8 },
    drums: null,
    tape: { wow: 0.0035, flutter: 0.0008, tone: 2600 },
    vinyl: { crackle: 0.045, hiss: 0.008 },
    out: 0.9,
  },

  // «Baffi al sole» — 78 bpm, swung, D major: Em9 – A9sus4 – Dmaj9 – Gmaj13(#11) (ii – V – I – IV,
  // the IV lydian). Kick on 1, on the "and" of 2 and on 3, no snare, hats leaning on the
  // off-beats like a shaker. A brighter, bell-like e-piano (modulator an octave up).
  whiskers: {
    id: 'whiskers',
    scale: D_MAJOR,
    bpm: 78,
    swing: 0.6,
    bars: [
      { chord: [55, 59, 62, 66], bass: 40, melody: [66, 67, 71, 74] }, // Em9: G B D F# over E
      { chord: [55, 59, 62, 64], bass: 45, melody: [64, 67, 69, 71] }, // A9sus4: G B D E over A
      { chord: [54, 57, 61, 64], bass: 38, melody: [66, 69, 73, 76] }, // Dmaj9: F# A C# E over D
      // Gmaj13(#11): F# B C# E over G. The bass answers with the third (B): its fifth (D) would rub
      // against the C#.
      { chord: [54, 59, 61, 64], bass: 43, bassAnswer: 47, melody: [66, 69, 71, 73] },
    ],
    patch: { kind: 'epiano', ratio: 2, index: 0.7, indexEnd: 0.15, cutoff: 1900, tremoloHz: 4.8, tremoloDepth: 0.015, level: 0.38 },
    chord: { velocity: 0.19, beats: 2.8, strum: 0.015 },
    bass: { velocity: 0.42, beats: 1.4 },
    answers: [
      { step: 3, prob: 0.5, velocity: 0.13, beats: 1.2 },
      { step: 7, prob: 0.3, velocity: 0.11, beats: 0.8 },
    ],
    bassAnswer: { step: 5, prob: 0.45, altProb: 0.5, velocity: 0.3, beats: 1 },
    melody: { prob: 0.3, velocity: 0.15, beats: 1 },
    drums: {
      kick: [[0, 1], [3, 0.55], [4, 0.8]],
      ghostKick: [[7, 0.2, 0.4]],
      rim: [],
      hat: [0.4, 0.75, 0.4, 0.75, 0.4, 0.75, 0.4, 0.75],
      hatSkip: 0.08,
      level: 0.5,
    },
    tape: { wow: 0.0025, flutter: 0.0014, tone: 3400 },
    vinyl: { crackle: 0.04, hiss: 0.006 },
    out: 0.9,
  },

  // «Pisolino» — 68 bpm, lazy triplet swing, E minor, eight bars:
  // Em9 – Cmaj9 – Am9 – Bm7 – Em11 – Gmaj13 – Cmaj9(#11) – D6 (i – VI – iv – v, then i – III – VI –
  // VII back to i). Kick on 1 and on the "and" of 3, hats only on the swung off-beats. A glassy
  // e-piano (modulator at three times the pitch) with a deep, vibraphone-like tremolo and the
  // most worn tape of all.
  nap: {
    id: 'nap',
    scale: E_MINOR,
    bpm: 68,
    swing: 0.66,
    bars: [
      { chord: [55, 59, 62, 66], bass: 40, melody: [67, 71, 74, 78] }, // Em9: G B D F# over E
      { chord: [52, 55, 59, 62], bass: 36, melody: [64, 67, 71, 74] }, // Cmaj9: E G B D over C
      { chord: [48, 52, 55, 59], bass: 45, melody: [64, 67, 69, 71] }, // Am9: C E G B over A
      { chord: [50, 54, 57, 62], bass: 47, melody: [66, 69, 71, 74] }, // Bm7: D F# A D over B
      { chord: [54, 57, 59, 62], bass: 40, melody: [71, 74, 76, 78] }, // Em11: F# A B D over E
      { chord: [54, 59, 62, 64], bass: 43, melody: [66, 67, 71, 74] }, // Gmaj13: F# B D E over G
      { chord: [52, 55, 59, 62], bass: 36, melody: [64, 66, 67, 71] }, // Cmaj9, the melody touches F# (#11)
      { chord: [54, 57, 59, 62], bass: 38, melody: [66, 69, 71, 74] }, // D6: F# A B D over D
    ],
    patch: { kind: 'epiano', ratio: 3, index: 0.6, indexEnd: 0.1, cutoff: 1500, tremoloHz: 5.4, tremoloDepth: 0.06, level: 0.42 },
    chord: { velocity: 0.19, beats: 3.4, strum: 0.03 },
    bass: { velocity: 0.42, beats: 2 },
    answers: [
      { step: 3, prob: 0.45, velocity: 0.12, beats: 1.4 },
      { step: 7, prob: 0.25, velocity: 0.11, beats: 1 },
    ],
    bassAnswer: { step: 6, prob: 0.4, altProb: 0.4, velocity: 0.28, beats: 1.2 },
    melody: { prob: 0.24, velocity: 0.15, beats: 1.3 },
    drums: {
      kick: [[0, 0.9], [5, 0.55]],
      ghostKick: [[3, 0.15, 0.35]],
      rim: [],
      hat: [0, 0.6, 0, 0.5, 0, 0.6, 0, 0.5],
      hatSkip: 0.12,
      level: 0.5,
    },
    tape: { wow: 0.005, flutter: 0.0016, tone: 2900 },
    vinyl: { crackle: 0.07, hiss: 0.007 },
    out: 0.9,
  },
};

/** Every tune, in the order of the Settings list. */
export const LOFI_TRACK_IDS: readonly LofiTrackId[] = ['sofa', 'purr', 'window', 'blanket', 'whiskers', 'nap'];

export const DEFAULT_LOFI_CHOICE: LofiChoice = 'random';

export function isLofiTrackId(value: unknown): value is LofiTrackId {
  return typeof value === 'string' && (LOFI_TRACK_IDS as readonly string[]).includes(value);
}

/** The stored choice: 'random' or a tune that exists; anything else is 'random'. */
export function lofiChoicePref(raw: unknown): LofiChoice {
  return isLofiTrackId(raw) ? raw : DEFAULT_LOFI_CHOICE;
}

/** The tune to play for `choice`: that tune, or for 'random' (or anything unknown) one drawn with
 *  `rand` that is not `previous`, the one played last time (when there is another to draw). */
export function pickLofiTrack(choice: LofiChoice, previous: LofiTrackId | null, rand: Rand): LofiTrackId {
  if (isLofiTrackId(choice)) return choice;
  const others = LOFI_TRACK_IDS.filter((id) => id !== previous);
  const pool = others.length ? others : LOFI_TRACK_IDS;
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
}
