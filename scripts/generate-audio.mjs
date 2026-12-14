// Génère les effets sonores courts de NeoDrift dans public/audio/ (WAV mono 16 bits, 22 050 Hz).
// Tous les sons sont synthétisés ici, sans aucun fichier extérieur : ils sont libres de droits
// (CC0, voir public/audio/README.md). Le moteur, les pneus, le vent et la musique sont
// synthétisés en direct dans le navigateur (src/core/Audio.js).
// Usage : npm run audio

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 22050;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'audio');

// Générateur pseudo-aléatoire déterministe : les fichiers sont identiques à chaque génération
let seed = 12345;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

const TAU = Math.PI * 2;
const sine = (f, t) => Math.sin(TAU * f * t);
const square = (f, t) => (Math.sin(TAU * f * t) >= 0 ? 1 : -1);
const saw = (f, t) => 2 * ((f * t) % 1) - 1;
const tri = (f, t) => 1 - 4 * Math.abs(((f * t) % 1) - 0.5);

/** Enveloppe attaque / déclin exponentiel. */
const env = (t, attack, decay) => (t < attack ? t / attack : Math.exp(-(t - attack) / decay));

function render(duration, fn) {
  const n = Math.round(duration * RATE);
  const data = new Float32Array(n);
  for (let i = 0; i < n; i++) data[i] = fn(i / RATE, i);
  // fondu de sortie pour éviter les clics
  const fade = Math.min(n, Math.round(0.01 * RATE));
  for (let i = 0; i < fade; i++) data[n - 1 - i] *= i / fade;
  return data;
}

/** Filtre passe-bas simple (un pôle). */
function lowpass(data, cutoff) {
  const a = 1 - Math.exp((-TAU * cutoff) / RATE);
  let y = 0;
  for (let i = 0; i < data.length; i++) {
    y += a * (data[i] - y);
    data[i] = y;
  }
  return data;
}

function normalize(data, peak = 0.85) {
  let max = 0;
  for (const v of data) max = Math.max(max, Math.abs(v));
  if (max > 0) for (let i = 0; i < data.length; i++) data[i] = (data[i] / max) * peak;
  return data;
}

function writeWav(name, data) {
  const bytes = 44 + data.length * 2;
  const buf = Buffer.alloc(bytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(bytes - 8, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(data.length * 2, 40);
  for (let i = 0; i < data.length; i++) {
    const v = Math.max(-1, Math.min(1, data[i]));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  writeFileSync(join(OUT, name), buf);
  return bytes;
}

/** Suite de notes (fréquence, début, durée) avec un timbre donné. */
function notes(list, duration, voice) {
  return render(duration, (t) => {
    let s = 0;
    for (const [f, start, len, vol = 1] of list) {
      const lt = t - start;
      if (lt < 0 || lt > len + 0.6) continue;
      s += voice(f, lt) * env(lt, 0.005, len * 0.45) * vol;
    }
    return s;
  });
}

const bell = (f, t) => sine(f, t) * 0.7 + sine(f * 2, t) * 0.2 + sine(f * 3.01, t) * 0.08;
const pluck = (f, t) => tri(f, t) * 0.6 + sine(f * 2, t) * 0.25;

const SOUNDS = {
  // Pièce : deux notes cristallines montantes
  'coin.wav': () => normalize(notes([[988, 0, 0.08], [1319, 0.07, 0.3]], 0.45, bell), 0.8),
  // Point de passage : arpège vif
  'checkpoint.wav': () => normalize(notes([[784, 0, 0.08], [1047, 0.06, 0.08], [1568, 0.12, 0.25]], 0.5, bell), 0.75),
  // Compte à rebours : bip court
  'countdown.wav': () => normalize(render(0.25, (t) => (sine(660, t) * 0.8 + square(660, t) * 0.1) * env(t, 0.004, 0.08)), 0.7),
  // Départ : bip aigu plus long
  'go.wav': () => normalize(render(0.7, (t) => (sine(1320, t) * 0.75 + square(1320, t) * 0.12) * env(t, 0.004, 0.28)), 0.8),
  // Choc : bruit grave filtré + coup sourd
  'crash.wav': () => {
    const noise = render(0.7, (t) => (rnd() * 2 - 1) * env(t, 0.002, 0.12));
    lowpass(noise, 1800);
    const thump = render(0.7, (t) => sine(58 + 40 * Math.exp(-t * 20), t) * env(t, 0.002, 0.16));
    const metal = render(0.7, (t) => (sine(1730, t) * 0.4 + sine(2410, t) * 0.3) * env(t, 0.001, 0.07));
    return normalize(noise.map((v, i) => v * 0.9 + thump[i] * 0.9 + metal[i] * 0.25), 0.85);
  },
  // Interface : tic discret
  'ui-click.wav': () => normalize(render(0.06, (t) => sine(2100, t) * env(t, 0.001, 0.012)), 0.5),
  // Achat : arpège ascendant scintillant
  'ui-buy.wav': () => normalize(notes([[1047, 0, 0.06], [1319, 0.05, 0.06], [1568, 0.1, 0.06], [2093, 0.15, 0.3]], 0.6, bell), 0.75),
  // Médaille : petite fanfare
  'medal.wav': () => normalize(notes([[523, 0, 0.12], [659, 0.12, 0.12], [784, 0.24, 0.12], [1047, 0.36, 0.6, 1.2]], 1.2, pluck), 0.8),
  // Arrivée : accord qui s'ouvre
  'finish.wav': () =>
    normalize(
      render(1.6, (t) => {
        const e = env(t, 0.05, 0.55);
        return (saw(220, t) * 0.2 + saw(277.2, t) * 0.18 + saw(329.6, t) * 0.18 + sine(440, t) * 0.4 + sine(659, t) * 0.2) * e;
      }),
      0.75,
    ),
  // Klaxons
  'horn-classic.wav': () => normalize(lowpass(render(0.6, (t) => (square(400, t) + square(500, t)) * env(t, 0.01, 2)), 2600), 0.7),
  'horn-double.wav': () =>
    normalize(lowpass(render(0.8, (t) => (t % 0.4 < 0.2 ? square(440, t) + square(554, t) * 0.6 : square(554, t) + square(659, t) * 0.6) * env(t, 0.01, 3)), 2400), 0.7),
  'horn-truck.wav': () => normalize(lowpass(render(1.1, (t) => (saw(155, t) + saw(196, t) + saw(233, t) * 0.7) * env(t, 0.03, 4)), 1400), 0.75),
  'horn-melody.wav': () =>
    normalize(
      lowpass(
        render(1.0, (t) => {
          const seq = [523, 659, 784, 659, 1047];
          const k = Math.min(seq.length - 1, Math.floor(t / 0.18));
          return square(seq[k], t) * env(t - k * 0.18, 0.005, 0.5);
        }),
        3000,
      ),
      0.65,
    ),
};

mkdirSync(OUT, { recursive: true });
let total = 0;
for (const [name, make] of Object.entries(SOUNDS)) {
  const size = writeWav(name, make());
  total += size;
  console.log(`${name.padEnd(18)} ${(size / 1024).toFixed(1)} Ko`);
}
console.log(`Total : ${(total / 1024).toFixed(1)} Ko dans public/audio/`);
