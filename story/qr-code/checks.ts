// レベル M のバージョン 1 用。1 バイトを有限体の元として掛ける。
function multiply(left: number, right: number) {
  let product = 0;
  while (right > 0) {
    if (right & 1) product ^= left;
    right >>>= 1;
    left <<= 1;
    if (left & 0x100) left ^= 0x11d;
  }
  return product;
}

export function correctionWords(data: number[]) {
  // (x + α⁰) から (x + α⁹) までを順に掛ける。最高次の係数が先頭。
  let generator = [1];
  let root = 1;
  for (let degree = 0; degree < 10; degree++) {
    const next = Array<number>(generator.length + 1).fill(0);
    generator.forEach((value, i) => {
      next[i] = next[i]! ^ value;
      next[i + 1] = next[i + 1]! ^ multiply(value, root);
    });
    generator = next;
    root = multiply(root, 2);
  }

  const dividend = [...data, ...Array<number>(10).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const leading = dividend[i]!;
    generator.forEach((value, j) => {
      dividend[i + j] = dividend[i + j]! ^ multiply(value, leading);
    });
  }
  return dividend.slice(data.length);
}

export function formatBits(maskNumber: number) {
  // レベル M の印は 00。後ろの 3 ビットにマスク番号が入る。
  const message = maskNumber << 10;
  let remainder = message;
  for (let bit = 14; bit >= 10; bit--) {
    if (remainder & (1 << bit)) remainder ^= 0x537 << (bit - 10);
  }
  return (message | remainder) ^ 0x5412;
}

export function compareWords(digits: string, words: number[]) {
  if (digits !== "314159") return "314159 の見本との照合は対象外";
  // 開発時に別実装で得た数字モード・バージョン 1・レベル M の符号語。
  const expected = [16, 25, 58, 39, 192, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17, 236,
    84, 225, 69, 23, 180, 35, 6, 25, 217, 115];
  const matches = expected.filter((value, i) => words[i] === value).length;
  const equal = matches === expected.length && words.length === expected.length;
  return `314159 の符号語: ${equal ? "一致" : "不一致"} ${matches}/26（実際は ${words.length} 個）`;
}
