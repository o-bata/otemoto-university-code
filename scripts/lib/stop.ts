export class StopError extends Error {
  readonly next: string;

  constructor(reason: string, next: string) {
    super(reason);
    this.name = "StopError";
    this.next = next;
  }
}

export const MINIMUM_NODE_MAJOR = 24;

export function checkNodeVersion(version: string = process.versions.node): void {
  const major = Number(version.split(".")[0]);
  if (!(major >= MINIMUM_NODE_MAJOR)) {
    throw new StopError(
      `Node.js ${version} では動きません。`,
      `Node.js ${MINIMUM_NODE_MAJOR} 以降を入れてから、もう一度実行してください。`,
    );
  }
}

export function errorCode(error: unknown): string | undefined {
  if (error instanceof Error && "code" in error && typeof error.code === "string") return error.code;
  return undefined;
}

const NOT_WRITABLE_CODES = new Set(["EACCES", "EPERM", "EROFS", "ENOSPC", "EDQUOT"]);

// 権限や空きの不足は受講者が直せるので、どこに書けなかったかと直し方を出す。
// 作業中の印を作った後に起きたときは、次の実行で --recover が案内される
export function notWritableStop(error: unknown): StopError | undefined {
  const code = errorCode(error);
  if (code === undefined || !NOT_WRITABLE_CODES.has(code)) return undefined;
  const path = error instanceof Error && "path" in error && typeof error.path === "string" ? error.path : undefined;
  const target = path ?? "リポジトリの中のファイル";
  return new StopError(
    `${target} に書き込めませんでした(${code})。`,
    `${target} と、それを入れるフォルダに書き込めるか(読み取り専用になっていないか、ディスクに空きがあるか)を確かめてから、もう一度実行してください。`,
  );
}

export function runCommand(main: () => void): void {
  try {
    checkNodeVersion();
    main();
  } catch (error) {
    const stop = error instanceof StopError ? error : notWritableStop(error);
    if (stop) {
      process.stderr.write(`止まりました: ${stop.message}\n次の操作: ${stop.next}\n`);
      process.exitCode = 1;
      return;
    }
    throw error;
  }
}
