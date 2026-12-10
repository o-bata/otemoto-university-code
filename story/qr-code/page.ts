import { buildLesson } from "./lesson.ts";

const canvas = document.querySelector("canvas")!;
const report = document.querySelector("#report")!;
const pixels = 12;

try {
  const { lines, rows, quietZone } = buildLesson();
  report.textContent = lines.join("\n");
  canvas.width = (Math.max(...rows.map(row => row.length)) + 2 * quietZone) * pixels;
  canvas.height = (rows.length + 2 * quietZone) * pixels;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "black";
  rows.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) ctx.fillRect((x + quietZone) * pixels, (y + quietZone) * pixels, pixels, pixels);
  }));
} catch (error) {
  canvas.hidden = true;
  canvas.width = 0;
  report.textContent = error instanceof Error ? error.message : String(error);
}
