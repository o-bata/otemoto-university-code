import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { openStore } from "./store.ts";

const mainFile = fileURLToPath(import.meta.url);
const dataFile = fileURLToPath(new URL("data.txt", import.meta.url));

// 確かめの筋書き。1 つの並びが 1 回の起動で、起動ごとに別のプロセスになる
const launches = [
  ["put", "売上", "1200", "get", "売上"],
  ["get", "売上"],
  ["put", "売上", "1500", "put", "売上", "1800"],
  ["get", "売上"],
  ["delete", "売上"],
  ["get", "売上"],
];

// put <キー> <値>、get <キー>、delete <キー> を、並んだ順に 1 つずつ実行する
function runCommands(words: string[]): void {
  const store = openStore(dataFile);
  let rest = words;
  while (rest.length > 0) {
    const [command, key, value] = rest;
    if (command === "put" && key !== undefined && value !== undefined) {
      console.log(`  put ${key} ${value}`);
      store.put(key, value);
      rest = rest.slice(3);
    } else if (command === "get" && key !== undefined) {
      console.log(`  get ${key} → ${store.get(key) ?? "無い"}`);
      rest = rest.slice(2);
    } else if (command === "delete" && key !== undefined) {
      console.log(`  delete ${key}`);
      store.delete(key);
      rest = rest.slice(2);
    } else {
      console.log(`  読めない指示: ${rest.join(" ")}`);
      console.log("  使い方: put <キー> <値>、get <キー>、delete <キー>");
      process.exitCode = 1;
      return;
    }
  }
}

function runScenario(): void {
  rmSync(dataFile, { force: true });
  console.log("data.txt を消して、空から始める");
  for (const [index, words] of launches.entries()) {
    console.log(`${index + 1} 回目の起動: ${words.join(" ")}`);
    try {
      execFileSync(process.execPath, [mainFile, ...words], { stdio: "inherit" });
    } catch {
      console.log(`${index + 1} 回目の起動が途中で止まった。上の誤りを見る`);
      process.exitCode = 1;
      return;
    }
  }
  if (!existsSync(dataFile)) {
    console.log("データのファイル story/kv-store/data.txt は無い");
    return;
  }
  console.log("データのファイル story/kv-store/data.txt の中身:");
  for (const line of readFileSync(dataFile, "utf8").split(/\r?\n/)) {
    if (line !== "") console.log(`  ${line}`);
  }
}

const words = process.argv.slice(2);
if (words.length === 0) {
  runScenario();
} else {
  runCommands(words);
}
