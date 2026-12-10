import { reportSamples } from "./checks.ts";
import { makeSamples } from "./samples.ts";

const base = { frequency: 440, amplitude: 2048, sampleRate: 44100, seconds: 1 };
const samples = makeSamples(base);
reportSamples(samples);
