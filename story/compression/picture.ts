export const SIZE = 8;
export const WHITE = 0;
export const BLACK = 1;

function isInside(n: number) {
  return Number.isInteger(n) && n >= 0 && n < SIZE;
}

// 絵は 1 画素 1 バイトで、左上から右へ、上の行から下の行へ並べる。
// 並びの位置にしてから調べると (8, 0) が次の行の左端に当たるので、x と y を別々に調べる
export function pixelAt(picture: Uint8Array, x: number, y: number) {
  const pixel = isInside(x) && isInside(y) ? picture[y * SIZE + x] : undefined;
  if (pixel === undefined) throw new Error(`(${x}, ${y}) は絵の外`);
  return pixel;
}

// 1 行を白の "." と黒の "#" の 8 文字で書き、8 行並べたものから絵を作る
export function fromRows(rows: string[]) {
  if (rows.length !== SIZE) throw new Error(`絵が ${rows.length} 行ある。${SIZE} 行で書く`);
  const pixels: number[] = [];
  // 行の文字列を消してカンマだけを残すと、配列の空きになる。空きも 1 行として調べるため、行番号で回す
  for (let y = 0; y < SIZE; y++) {
    const row = rows[y];
    if (row === undefined) throw new Error(`${y + 1} 行目が無い`);
    if (row.length !== SIZE || /[^.#]/.test(row)) {
      throw new Error(`${y + 1} 行目の「${row}」が、. と # の ${SIZE} 文字になっていない`);
    }
    for (const char of row) pixels.push(char === "#" ? BLACK : WHITE);
  }
  return Uint8Array.from(pixels);
}

// 端末の 1 文字は縦長なので、1 画素を横に 2 文字で描いて正方形に近づける
export function draw(picture: Uint8Array) {
  const lines: string[] = [];
  for (let y = 0; y < SIZE; y++) {
    let line = "";
    for (let x = 0; x < SIZE; x++) line += pixelAt(picture, x, y) === BLACK ? "##" : "..";
    lines.push(line);
  }
  return lines.join("\n");
}

// 同じ大きさの 2 枚の絵を 1 画素ずつ比べ、違う画素の数を返す
export function countDifferences(a: Uint8Array, b: Uint8Array) {
  let differences = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (pixelAt(a, x, y) !== pixelAt(b, x, y)) differences++;
    }
  }
  return differences;
}

// 右に 90 度回す。回した絵の y 行目は、元の絵の左から y 列目を下から上へ読んだもの
export function rotateRight(picture: Uint8Array) {
  const rotated = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      rotated[y * SIZE + x] = pixelAt(picture, y, SIZE - 1 - x);
    }
  }
  return rotated;
}
