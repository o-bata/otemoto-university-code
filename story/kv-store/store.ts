// キーと値を覚えておく部品(ストア)。ステップ 01 から中身を作る
export function openStore(dataFile: string) {
  console.log("  [ストア] まだ作っていない。何も覚えない");
  return {
    put(key: string, value: string): void {},
    get(key: string): string | undefined {
      return undefined;
    },
    delete(key: string): void {
      console.log("  [ストア] delete はまだ作っていない");
    },
  };
}
