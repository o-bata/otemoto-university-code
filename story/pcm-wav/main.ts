import { sampleCount } from "./checks.ts";

const base = { frequency: 440, amplitude: 2048, sampleRate: 44100, seconds: 1 };
console.log(`${base.seconds} 秒 × ${base.sampleRate} 標本/秒 = ${sampleCount(base)} 個`);
