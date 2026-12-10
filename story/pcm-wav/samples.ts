import { checkSamples, sampleCount, type Tone } from "./checks.ts";

export function makeSamples(tone: Tone): number[] {
  const count = sampleCount(tone);
  const { frequency, amplitude, sampleRate } = tone;
  const samples: number[] = [];
  for (let i = 0; i < count; i++) {
    const value = Math.round(amplitude * Math.sin(2 * Math.PI * frequency * i / sampleRate));
    samples.push(value);
  }
  checkSamples(samples);
  return samples;
}
