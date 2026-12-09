import type { Dots } from "./screen.ts";

// 08 のページで、読み込んだフォントファイルとブラウザが描いた字を確かめる部品。
// 00 にはまだ書体のコードが無いので、書体ごとの引き方は関数で受け取る
export type LoadedFont = {
  name: string;
  path: string;
  // 読み込めなかったときは undefined
  bytes: Uint8Array | undefined;
  // いまのコードから作るフォントファイル
  build: () => Uint8Array;
  cmap: Readonly<Record<string, number>>;
  dotsOf: (glyphId: number) => Dots;
};

// 読み込んだファイルが、いまのコードから作るファイルと同じか。
// 違うか作れなければ、ブラウザが描いた字は前に書いたファイルのもの
type FileState = "same" | "different" | "unbuildable";

export function reportPage(fonts: readonly LoadedFont[]) {
  const lines: string[] = [];
  const states = new Map<string, FileState>();

  for (const { name, path, bytes, build } of fonts) {
    if (bytes === undefined) {
      lines.push(`${name}: story/font/${path} を読み込めなかった。node story/font/main.ts を実行してから、ページを読み直す`);
      continue;
    }
    try {
      const expected = build();
      const same = expected.length === bytes.length && expected.every((byte, i) => byte === bytes[i]);
      states.set(name, same ? "same" : "different");
      lines.push(
        same
          ? `${name}: story/font/${path} を読み込めた。いまのコードから作るファイルと同じ`
          : `${name}: story/font/${path} を読み込めたが、いまのコードから作るファイルと違う。node story/font/main.ts を実行してから、ページを読み直す`,
      );
    } catch (error) {
      states.set(name, "unbuildable");
      lines.push(`${name}: story/font/${path} を読み込めたが、いまのコードからはファイルを作れない(${messageOf(error)})。node story/font/main.ts を実行して、端末のエラーを見る`);
    }
  }

  document.querySelectorAll<HTMLElement>(".sample").forEach((element, i) => {
    const family = getComputedStyle(element).fontFamily.replaceAll('"', "");
    const text = element.textContent ?? "";
    lines.push("");
    lines.push(`${i + 1} 行目「${text}」(${family})`);
    const font = fonts.find(({ name }) => name === family);
    const state = font === undefined ? undefined : states.get(font.name);
    if (font === undefined || state === undefined) {
      lines.push("  読み込んだフォントではないので、点の絵と比べない");
      return;
    }
    if (state === "unbuildable") {
      lines.push("  いまのコードからファイルを作れないので、点の絵と比べない");
      return;
    }
    for (const char of new Set(text)) {
      try {
        const glyphId = font.cmap[char];
        if (glyphId === undefined) {
          lines.push(
            state === "same"
              ? `  ${char}: ${font.name}の cmap に無い。ブラウザはほかのフォントで描いた`
              : `  ${char}: いまのコードの cmap に無い。読み込んだファイルが違うので、ブラウザが何で描いたかは分からない`,
          );
          continue;
        }
        const same = countSameDots(font.name, char, font.dotsOf(glyphId));
        lines.push(`  ${char}: 字形 ${glyphId} の点の絵と 64 点中 ${same} 点が同じ`);
      } catch (error) {
        lines.push(`  ${char}: 点の絵と比べられない(${messageOf(error)})`);
      }
    }
  });

  return lines.join("\n");
}

// ブラウザがその字をどの形で描いたかを、点の絵と 1 点ずつ比べる。
// 1 点を 8 ピクセルにして描き、各点の真ん中のピクセルが塗られたかを見る
const PIXELS_PER_DOT = 8;

export function countSameDots(fontFamily: string, char: string, dots: Dots) {
  const canvas = document.createElement("canvas");
  canvas.width = PIXELS_PER_DOT * 9;
  canvas.height = PIXELS_PER_DOT * 8;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) throw new Error("Canvas が使えない");
  context.font = `${PIXELS_PER_DOT * 8}px "${fontFamily}"`;
  context.textBaseline = "alphabetic";
  context.fillText(char, 0, PIXELS_PER_DOT * 7);
  let same = 0;
  dots.forEach((line, row) => {
    [...line].forEach((dot, column) => {
      const x = column * PIXELS_PER_DOT + PIXELS_PER_DOT / 2;
      const y = row * PIXELS_PER_DOT + PIXELS_PER_DOT / 2;
      const painted = (context.getImageData(x, y, 1, 1).data[3] ?? 0) > 128;
      if (painted === (dot === "#")) same++;
    });
  });
  return same;
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
