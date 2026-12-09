import type { Font } from "./font.ts";

export const regularFont: Font = {
  name: "細い書体",
  glyphs: {
    1: [
      "..#.....",
      "#######.",
      "..#.....",
      "..#.###.",
      ".####..#",
      "#.#.#..#",
      "#.##...#",
      ".#...##.",
    ],
  },
  cmap: {
    "あ": 1,
  },
};
