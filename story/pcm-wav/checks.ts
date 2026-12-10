export type Tone = {
  frequency: number;
  amplitude: number;
  sampleRate: number;
  seconds: number;
};

const maxAmplitude = 4096;
const maxSeconds = 2;

export function sampleCount({ frequency, amplitude, sampleRate, seconds }: Tone): number {
  if (!Number.isFinite(frequency) || frequency < 100 || frequency > 2000) {
    throw new Error(`周波数 ${frequency} Hz は 100〜2,000 Hz の範囲外です。`);
  }
  if (!Number.isInteger(amplitude) || amplitude < 0 || amplitude > maxAmplitude) {
    throw new Error(`振幅 ${amplitude} は 0〜4,096 の整数で指定してください。`);
  }
  if (sampleRate !== 44100 && sampleRate !== 22050) {
    throw new Error(`サンプルレート ${sampleRate} は 44,100 か 22,050 を指定してください。`);
  }
  const count = seconds * sampleRate;
  if (!Number.isInteger(count) || count < 1 || seconds > maxSeconds) {
    throw new Error(`長さ ${seconds} 秒では作れません。標本数は正の整数、長さは 2 秒以内です。`);
  }
  return count;
}

export function checkPlayback(count: number, playbackRate: number): void {
  if (!Number.isSafeInteger(playbackRate) || playbackRate < 1 || playbackRate * 2 > 0xffffffff) {
    throw new Error(`再生時のサンプルレート ${playbackRate} をヘッダーに書けません。`);
  }
  if (count / playbackRate > maxSeconds) throw new Error("再生時間の上限は 2 秒です。");
}

export function checkSamples(samples: number[]): void {
  for (const [i, value] of samples.entries()) {
    if (!Number.isInteger(value) || Math.abs(value) > maxAmplitude) {
      throw new Error(`標本 ${i} の値 ${value} は -4,096〜4,096 の整数で指定してください。`);
    }
  }
}

export function reportSamples(samples: number[]): void {
  let peak = -Infinity;
  let lastSign = 0;
  let crossings = 0;
  for (const value of samples) {
    peak = Math.max(peak, value);
    const sign = Math.sign(value);
    if (sign === 0) continue;
    if (lastSign !== 0 && sign !== lastSign) crossings++;
    lastSign = sign;
  }
  console.log(`標本数: ${samples.length} 個 / 先頭 8 個: ${samples.slice(0, 8).join(", ")}`);
  console.log(`最大値: ${peak} / 0 をまたぐ回数: ${crossings}`);
}
