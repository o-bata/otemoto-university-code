import { appendFileSync, existsSync, readFileSync } from "node:fs";

// キーと値を覚えておく部品(ストア)
export function openStore(dataFile: string) {
  const memory = new Map<string, string>();
  console.log("  [ストア] 空のメモリから始める");
  let missingNewline = false;
  if (existsSync(dataFile)) {
    // エディタで保存すると、先頭に BOM(UTF-8 の印の見えない文字)が付くことがある。付いていたら外して読む
    const text = readFileSync(dataFile, "utf8").replace(/^\uFEFF/, "");
    // 手で書き換えて最後の改行が消えていたら、次に書き足す行が前の行とつながらないように、書き足すときに先に改行を足す。
    // 読むだけ(get だけ)の起動ではファイルを変えない
    missingNewline = text !== "" && !text.endsWith("\n");
    const lines = text.split(/\r?\n/).filter((line) => line !== "");
    for (const line of lines) {
      const [command, key, value, ...extra] = line.split(" ");
      if (command === "put" && key !== undefined && value !== undefined && extra.length === 0) {
        memory.set(key, value);
      } else if (command === "delete" && key !== undefined && value === undefined) {
        memory.delete(key);
      } else {
        console.log(`  [読み直し] 形が崩れていて読めない行: ${line}`);
      }
    }
    console.log(`  [読み直し] data.txt の ${lines.length} 行を読んだ。キーは ${memory.size} 個`);
  } else {
    console.log("  [読み直し] data.txt はまだ無い");
  }
  function appendLine(line: string): void {
    if (missingNewline) appendFileSync(dataFile, "\n");
    appendFileSync(dataFile, `${line}\n`);
    missingNewline = false;
  }
  return {
    put(key: string, value: string): void {
      memory.set(key, value);
      appendLine(`put ${key} ${value}`);
    },
    get(key: string): string | undefined {
      return memory.get(key);
    },
    delete(key: string): void {
      memory.delete(key);
      appendLine(`delete ${key}`);
    },
  };
}
