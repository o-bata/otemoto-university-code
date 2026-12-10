import { appendFileSync } from "node:fs";

// キーと値を覚えておく部品(ストア)
export function openStore(dataFile: string) {
  const memory = new Map<string, string>();
  console.log("  [ストア] 空のメモリから始める");
  return {
    put(key: string, value: string): void {
      memory.set(key, value);
      appendFileSync(dataFile, `put ${key} ${value}\n`);
    },
    get(key: string): string | undefined {
      return memory.get(key);
    },
    delete(key: string): void {
      console.log("  [ストア] delete はまだ作っていない");
    },
  };
}
