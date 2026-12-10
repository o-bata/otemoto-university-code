export function numericBits(digits: string) {
  if (digits.length === 0) throw new Error("数字を 1 桁以上入れてください");
  if (/[^0-9]/.test(digits)) throw new Error("半角の数字だけを入れてください");
  if (digits.length > 34) throw new Error("レベル M のバージョン 1 に入るのは 34 桁までです");

  const count = digits.length.toString(2).padStart(10, "0");
  let bits = "0001" + count;
  for (let start = 0; start < digits.length; start += 3) {
    const group = digits.slice(start, start + 3);
    // 3 桁なら 10 ビット、2 桁なら 7 ビット、1 桁なら 4 ビット。
    const width = group.length * 3 + 1;
    bits += Number(group).toString(2).padStart(width, "0");
  }
  return bits;
}

export function dataWords(bits: string) {
  const capacity = 16 * 8;
  bits += "0".repeat(Math.min(4, capacity - bits.length));
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, "0");
  const words: number[] = [];
  for (let start = 0; start < bits.length; start += 8) {
    words.push(parseInt(bits.slice(start, start + 8), 2));
  }
  let pad = 236;
  while (words.length < 16) {
    words.push(pad);
    pad = pad === 236 ? 17 : 236;
  }
  return words;
}
