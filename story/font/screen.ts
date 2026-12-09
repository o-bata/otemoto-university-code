export type Dots = readonly string[];

const SIZE = 8;

export function checkDots(label: string, dots: Dots) {
  if (dots.length !== SIZE) {
    throw new Error(`${label}の点の絵は ${SIZE} 行にする(いまは ${dots.length} 行)`);
  }
  dots.forEach((line, i) => {
    if (!/^[#.]{8}$/.test(line)) {
      throw new Error(`${label}の点の絵の ${i + 1} 行目は「#」か「.」を ${SIZE} 文字にする(いまは「${line}」)`);
    }
  });
}

// 端末の 1 文字は縦長なので、1 点を横に 2 文字で描いて正方形に近づける
export function drawRow(cells: readonly Dots[]) {
  const lines = [];
  for (let y = 0; y < SIZE; y++) {
    lines.push(cells.map((dots) => (dots[y] ?? "").replaceAll("#", "##").replaceAll(".", "..")).join("  "));
  }
  return lines.join("\n");
}
