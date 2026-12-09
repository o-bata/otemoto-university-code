import { lstatSync, renameSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";
import { errorCode } from "./stop.ts";

// Windows では、エディタやサーバーがフォルダの中のファイルを開いていると名前の付け替えが一時的に失敗する
const BUSY_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);
const RENAME_ATTEMPTS = 5;
const RENAME_WAIT_MS = 200;

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function isBusyError(error: unknown): boolean {
  const code = errorCode(error);
  return code !== undefined && BUSY_CODES.has(code);
}

export function renameWithRetry(from: string, to: string): void {
  for (let attempt = 1; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      if (!isBusyError(error) || attempt >= RENAME_ATTEMPTS) throw error;
      sleep(RENAME_WAIT_MS * attempt);
    }
  }
}

// シンボリックリンクはリンク先をたどらずに、リンクそのものがあるかを見る
export function pathExists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (errorCode(error) === "ENOENT") return false;
    throw error;
  }
}

// リポジトリの中の場所は、story/alpha/ のように文字列で書いた場所とそろえて、Windows でも / で区切る。
// リポジトリの外(OS の一時フォルダなど)は、受講者がそのまま写して使えるよう OS の書き方の絶対パスにする
export function pathForDisplay(root: string, path: string): string {
  const fromRoot = relative(root, path);
  const outside = fromRoot === "" || isAbsolute(fromRoot) || fromRoot === ".." || fromRoot.startsWith(`..${sep}`);
  return outside ? path : fromRoot.split(sep).join("/");
}
