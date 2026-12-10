import { buildLesson } from "./lesson.ts";

try {
  console.log(buildLesson().lines.join("\n"));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
