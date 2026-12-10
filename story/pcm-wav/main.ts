import { writeFileSync } from "node:fs";
import { reportSamples } from "./checks.ts";
import { readBack } from "./read-back.ts";
import { makeSamples } from "./samples.ts";
import { encodeWav } from "./wav.ts";

const base = { frequency: 440, amplitude: 2048, sampleRate: 44100, seconds: 1 };
const high = { ...base, frequency: 880 };
const quiet = { ...high, amplitude: 1024 };
const halfRate = { ...quiet, sampleRate: 22050 };
const sounds = [
  { name: "base.wav", tone: base, playbackRate: base.sampleRate },
  { name: "high.wav", tone: high, playbackRate: high.sampleRate },
  { name: "quiet.wav", tone: quiet, playbackRate: quiet.sampleRate },
  { name: "half-rate.wav", tone: halfRate, playbackRate: halfRate.sampleRate },
];

const prepared = sounds.map(({ name, tone, playbackRate }) => {
  const samples = makeSamples(tone);
  return { name, samples, playbackRate, bytes: encodeWav(samples, playbackRate) };
});
for (const { name, samples, playbackRate, bytes } of prepared) {
  const file = new URL(name, import.meta.url);
  writeFileSync(file, bytes);
  console.log(name);
  reportSamples(samples);
  readBack(file, samples, playbackRate);
}
