// Cleaning a user's sound: trim, limits, loudness, the WAV written and read back, the id.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyFades, CEILING_DBFS, cleanSound, decodeFile, downmix, encodeWav, FADE_MS, isProcessError, isTrimCandidate, loudness,
  MAX_DECODED_MS, MAX_FILE_BYTES, MAX_GAIN, MAX_SAMPLES, MAX_WAV_BYTES, matchGain, MIN_GAIN, MIN_SAMPLES, parseWav,
  prepareFile, resample, SOUND_RATE, soundBounds, soundId, soundName, TARGET_RMS_DBFS, TRIM_PAD_MS,
  WAV_HEADER_BYTES, type CleanSound,
} from '../process';

const db = (g: number) => 20 * Math.log10(g);

/** `seconds` of a sine at `amp`, with `before`/`after` seconds of silence around it. */
function tone(seconds: number, amp = 0.3, before = 0, after = 0, rate = SOUND_RATE): Float32Array {
  const n = Math.round(seconds * rate);
  const a = Math.round(before * rate);
  const out = new Float32Array(a + n + Math.round(after * rate));
  for (let i = 0; i < n; i++) out[a + i] = amp * Math.sin((2 * Math.PI * 600 * i) / rate);
  return out;
}

function clean(channels: Float32Array[], rate = SOUND_RATE): CleanSound {
  const result = cleanSound(channels, rate);
  if (isProcessError(result)) throw new Error(result.kind);
  return result;
}

describe('trim and limits', () => {
  it('cuts leading and trailing silence, keeping a short pad', () => {
    const result = clean([tone(1, 0.3, 0.8, 1.5)]);
    const expected = 1000 + 2 * TRIM_PAD_MS;
    expect(Math.abs(result.durationMs - expected)).toBeLessThanOrEqual(12);
  });

  it('treats noise under −45 dBFS as silence', () => {
    const quiet = tone(2, 0.004); // −48 dBFS
    const sound = tone(0.5, 0.3);
    const mixed = new Float32Array(quiet.length + sound.length + quiet.length);
    mixed.set(quiet, 0);
    mixed.set(sound, quiet.length);
    mixed.set(quiet, quiet.length + sound.length);
    const result = clean([mixed]);
    expect(result.durationMs).toBeLessThan(600);
  });

  /** Gaussian noise at `rmsDb` dBFS RMS (seeded): its peaks reach well above the RMS, like a real mic. */
  function noise(seconds: number, rmsDb: number, seed = 7): Float32Array {
    let x = seed;
    const rand = () => ((x = (x * 1103515245 + 12345) % 2147483648) + 0.5) / 2147483648;
    const sigma = 10 ** (rmsDb / 20);
    const out = new Float32Array(Math.round(seconds * SOUND_RATE));
    for (let i = 0; i < out.length; i++) out[i] = sigma * Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());
    return out;
  }

  /** `bed` with `sound` added at `at` seconds. */
  function over(bed: Float32Array, sound: Float32Array, at: number): Float32Array {
    const out = bed.slice();
    const from = Math.round(at * SOUND_RATE);
    for (let i = 0; i < sound.length; i++) out[from + i] += sound[i];
    return out;
  }

  it('treats ordinary room noise (−50 dBFS RMS, louder peaks) as silence', () => {
    const bed = noise(8, -50);
    expect(bed.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeGreaterThan(10 ** (-45 / 20));
    const result = clean([over(bed, tone(1, 0.3), 3)]);
    expect(result.durationMs).toBeLessThan(1200);
  });

  it('keeps a quiet sound above −45 dBFS RMS, drops one below', () => {
    const rmsAmp = (dbRms: number) => 10 ** (dbRms / 20) * Math.SQRT2;
    const kept = clean([tone(1, rmsAmp(-40), 1, 1)]);
    expect(Math.abs(kept.durationMs - (1000 + 2 * TRIM_PAD_MS))).toBeLessThanOrEqual(12);
    expect(cleanSound([tone(1, rmsAmp(-50), 1, 1)], SOUND_RATE)).toEqual({ kind: 'tooShort' });
  });

  it('a DC offset does not count as sound', () => {
    const bed = new Float32Array(8 * SOUND_RATE).fill(0.01); // −40 dBFS
    const result = clean([over(bed, tone(1, 0.3), 3)]);
    expect(result.durationMs).toBeLessThan(1200);
  });

  /** Exactly `n` samples of sound and nothing else: the trim keeps all of it. */
  const loudN = (n: number) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = 0.3 * Math.sin((2 * Math.PI * 600 * i) / SOUND_RATE + 0.5);
    return out;
  };

  it('counts samples at the limits, not rounded milliseconds', () => {
    expect(clean([loudN(MAX_SAMPLES)]).samples).toHaveLength(MAX_SAMPLES);
    for (const n of [MAX_SAMPLES + 1, MAX_SAMPLES + 5, MAX_SAMPLES + 11]) {
      const result = cleanSound([loudN(n)], SOUND_RATE);
      expect(isProcessError(result) && result.kind, `${n}`).toBe('tooLong');
      // Never "5 s, the maximum is 5 s".
      expect((result as { durationMs: number }).durationMs).toBeGreaterThan(5000);
    }
    expect(clean([loudN(MIN_SAMPLES)]).samples).toHaveLength(MIN_SAMPLES);
    for (const n of [MIN_SAMPLES - 1, MIN_SAMPLES - 10]) {
      expect(cleanSound([loudN(n)], SOUND_RATE), `${n}`).toEqual({ kind: 'tooShort' });
    }
    // Whatever cleanSound accepts, the WAV format holds.
    expect(parseWav(encodeWav(clean([loudN(MAX_SAMPLES)]).samples))).not.toBeNull();
  });

  it('refuses silence and sounds shorter than 0.15 s', () => {
    expect(cleanSound([new Float32Array(SOUND_RATE)], SOUND_RATE)).toEqual({ kind: 'tooShort' });
    expect(cleanSound([tone(0.05, 0.3, 1, 1)], SOUND_RATE)).toEqual({ kind: 'tooShort' });
    expect(cleanSound([new Float32Array(0)], SOUND_RATE)).toEqual({ kind: 'tooShort' });
  });

  it('refuses more than 5 s even without the silences, and says how long it is', () => {
    const result = cleanSound([tone(6.2, 0.3, 1, 1)], SOUND_RATE);
    expect(isProcessError(result) && result.kind).toBe('tooLong');
    expect((result as { durationMs: number }).durationMs).toBeGreaterThan(6200);
    // A long file that is mostly silence is fine: the silences go.
    expect(isProcessError(cleanSound([tone(2, 0.3, 4, 4)], SOUND_RATE))).toBe(false);
  });

  it('finds the bounds, or none', () => {
    expect(soundBounds(new Float32Array(100), SOUND_RATE)).toBeNull();
    const b = soundBounds(tone(0.5, 0.3, 0.5, 0.5), SOUND_RATE)!;
    expect(b.start).toBeLessThan(0.5 * SOUND_RATE);
    expect(b.end).toBeGreaterThan(SOUND_RATE);
  });

  it('fades both edges in 5 ms', () => {
    const samples = applyFades(new Float32Array(1000).fill(1), SOUND_RATE);
    const n = Math.round((SOUND_RATE * FADE_MS) / 1000);
    expect(samples[0]).toBe(0);
    expect(samples[999]).toBe(0);
    expect(samples[n]).toBe(1);
    expect(samples[Math.floor(n / 2)]).toBeCloseTo(0.5, 1);
  });
});

describe('format', () => {
  it('downmixes to mono and resamples to 24 kHz', () => {
    const left = new Float32Array([1, 1, 1, 1]);
    const right = new Float32Array([0, 0, 0, 0]);
    expect(Array.from(downmix([left, right]))).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(resample(new Float32Array(48_000), 48_000, SOUND_RATE)).toHaveLength(24_000);
    expect(resample(new Float32Array(44_100), 44_100, SOUND_RATE)).toHaveLength(24_000);
    const stereo = clean([tone(1, 0.3, 0.2, 0.2, 48_000), tone(1, 0.3, 0.2, 0.2, 48_000)], 48_000);
    expect(Math.abs(stereo.durationMs - 1040)).toBeLessThanOrEqual(12);
  });

  it('writes a 16-bit mono 24 kHz WAV and reads it back', () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1, -1, 0.25]);
    const wav = encodeWav(samples);
    expect(wav.byteLength).toBe(WAV_HEADER_BYTES + samples.length * 2);
    const view = new DataView(wav);
    expect(String.fromCharCode(...new Uint8Array(wav, 0, 4))).toBe('RIFF');
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(SOUND_RATE);
    expect(view.getUint16(34, true)).toBe(16);
    const back = parseWav(wav)!;
    samples.forEach((s, i) => expect(back[i]).toBeCloseTo(s, 4));
  });

  it('reads only its own format', () => {
    const wav = encodeWav(new Float32Array(10));
    const broken = wav.slice(0);
    new DataView(broken).setUint32(24, 44_100, true);
    expect(parseWav(broken)).toBeNull();
    expect(parseWav(new TextEncoder().encode('ID3 an mp3 file, really').buffer as ArrayBuffer)).toBeNull();
    expect(parseWav(wav.slice(0, wav.byteLength - 1))).toBeNull();
    expect(parseWav(encodeWav(new Float32Array((MAX_WAV_BYTES - WAV_HEADER_BYTES) / 2 + 1)))).toBeNull();
  });
});

describe('loudness', () => {
  it('measures the loudest 100 ms like split-meows.mjs', () => {
    const { peak, rms } = loudness(tone(1, 0.5), SOUND_RATE);
    expect(peak).toBeCloseTo(0.5, 2);
    expect(rms).toBeCloseTo(0.5 / Math.SQRT2, 2);
  });

  it('brings a quiet sound to the bundled level', () => {
    const quiet = tone(1, 0.1);
    const gain = matchGain(quiet, SOUND_RATE);
    const { rms } = loudness(quiet, SOUND_RATE);
    expect(db(rms * gain)).toBeCloseTo(TARGET_RMS_DBFS, 1);
  });

  it('never lets the peak go over −1 dBFS', () => {
    // A click on a quiet bed: the RMS asks for a lot, the peak allows little.
    const s = tone(1, 0.02);
    s[1000] = 0.9;
    const gain = matchGain(s, SOUND_RATE);
    expect(db(0.9 * gain)).toBeLessThanOrEqual(CEILING_DBFS + 0.01);
  });

  it('stays within 0.1-4', () => {
    expect(matchGain(tone(1, 0.001), SOUND_RATE)).toBe(MAX_GAIN);
    const loud = new Float32Array(SOUND_RATE).fill(1);
    expect(matchGain(loud, SOUND_RATE)).toBeGreaterThanOrEqual(MIN_GAIN);
    expect(matchGain(new Float32Array(100), SOUND_RATE)).toBe(1);
  });
});

describe('id and name', () => {
  it('is the start of the SHA-256: the same sound twice has the same id', async () => {
    const a = encodeWav(tone(0.5));
    const b = encodeWav(tone(0.5));
    const c = encodeWav(tone(0.6));
    expect(await soundId(a)).toMatch(/^[0-9a-f]{16}$/);
    expect(await soundId(a)).toBe(await soundId(b));
    expect(await soundId(a)).not.toBe(await soundId(c));
    expect(await soundId(new TextEncoder().encode('abc').buffer as ArrayBuffer)).toBe('ba7816bf8f01cfea');
  });

  it('names a sound after its file, cleaned', () => {
    expect(soundName('Micio felice.mp3', 'Suono')).toBe('Micio felice');
    expect(soundName('miao_del_gatto.WAV', 'Suono')).toBe('miao del gatto');
    expect(soundName('a‮b\u0007c.ogg', 'Suono')).toBe('a b c');
    expect(soundName('.mp3', 'Suono')).toBe('Suono');
    expect(Array.from(soundName(`${'é'.repeat(60)}.m4a`, 'Suono'))).toHaveLength(40);
    expect(soundName('versione.1.2', 'Suono')).toBe('versione.1');
  });
});

describe('prepareFile', () => {
  const file = (name: string, size = 1000) => ({ name, size, arrayBuffer: async () => new ArrayBuffer(8) });

  afterEach(() => vi.unstubAllGlobals());

  it('refuses a decoded file over a minute before copying its samples', async () => {
    const getChannelData = vi.fn(() => new Float32Array(10));
    class Offline {
      async decodeAudioData() {
        return { duration: MAX_DECODED_MS / 1000 + 1, numberOfChannels: 2, sampleRate: SOUND_RATE, getChannelData };
      }
    }
    vi.stubGlobal('OfflineAudioContext', Offline);
    expect(await prepareFile(file('podcast.mp3'), 'Suono')).toEqual({ kind: 'tooLongFile' });
    expect(getChannelData).not.toHaveBeenCalled();
    await expect(decodeFile(new ArrayBuffer(8))).rejects.toThrow();
  });

  it('refuses a file over 10 MB without reading it', async () => {
    let read = false;
    const big = { name: 'big.wav', size: MAX_FILE_BYTES + 1, arrayBuffer: async () => { read = true; return new ArrayBuffer(0); } };
    expect(await prepareFile(big, 'Suono')).toEqual({ kind: 'tooLarge' });
    expect(read).toBe(false);
  });

  it('says when the platform cannot decode it', async () => {
    expect(await prepareFile(file('x.ogg'), 'Suono', async () => { throw new Error('EncodingError'); }))
      .toEqual({ kind: 'undecodable' });
    expect(await prepareFile(file('x.ogg'), 'Suono', async () => ({ channels: [], rate: 0 })))
      .toEqual({ kind: 'undecodable' });
  });

  it('gives the cleaned WAV, its id, name, duration and gain', async () => {
    const decoded = { channels: [tone(1, 0.1, 0.5, 0.5, 48_000)], rate: 48_000 };
    const result = await prepareFile(file('Fufi.mp3'), 'Suono', async () => decoded);
    if (isProcessError(result) || isTrimCandidate(result)) throw new Error('not prepared');
    expect(result.name).toBe('Fufi');
    expect(parseWav(result.wav)).not.toBeNull();
    expect(result.id).toBe(await soundId(result.wav));
    expect(Math.abs(result.durationMs - 1040)).toBeLessThanOrEqual(12);
    expect(result.gain).toBeGreaterThan(1);
  });
});
