import { checkDots, drawRow } from "./screen.ts";

const checker = [
  "#.#.#.#.",
  ".#.#.#.#",
  "#.#.#.#.",
  ".#.#.#.#",
  "#.#.#.#.",
  ".#.#.#.#",
  "#.#.#.#.",
  ".#.#.#.#",
];
const filled = [
  "########",
  "########",
  "########",
  "########",
  "########",
  "########",
  "########",
  "########",
];

checkDots("市松模様", checker);
checkDots("塗りつぶし", filled);
console.log("試し描き(市松模様と塗りつぶし)");
console.log(drawRow([checker, filled]));
