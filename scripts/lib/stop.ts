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

export function runCommand(main: () => void): void {
  try {
    checkNodeVersion();
    main();
  } catch (error) {
    if (error instanceof StopError) {
      process.stderr.write(`止まりました: ${error.message}\n次の操作: ${error.next}\n`);
      process.exitCode = 1;
      return;
    }
    throw error;
  }
}
