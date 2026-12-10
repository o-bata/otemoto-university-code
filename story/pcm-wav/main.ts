import { writeFileSync } from "node:fs";
import { reportSamples } from "./checks.ts";
import { readBack } from "./read-back.ts";
import { makeSamples } from "./samples.ts";
import { encodeWav } from "./wav.ts";

const base = { frequency: 440, amplitude: 2048, sampleRate: 44100, seconds: 1 };
const samples = makeSamples(base);
const file = new URL("base.wav", import.meta.url);
writeFileSync(file, encodeWav(samples, base.sampleRate));
console.log("base.wav");
reportSamples(samples);
readBack(file, samples, base.sampleRate);
