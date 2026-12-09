import { randomBytes } from "node:crypto";
import { linkSync, mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fault } from "./fault.ts";
import { pathExists, renameWithRetry } from "./files.ts";
import { toRecord } from "./json.ts";
import { indexDirectory } from "./repo.ts";
import { formatProgress, parseProgress, progressOf, readStateFile, sameProgress, stateFilePath, stateTempPath } from "./state-file.ts";
import type { Action, Progress } from "./state-file.ts";
import { StopError, errorCode } from "./stop.ts";

export type WorkLock = {
  format: 1;
  story: string;
  token: string;
  pid: number;
  createdAt: string;
  action: Action;
  before: Progress | null;
  after: Progress;
  hadFolder: boolean;
};

export type RecoveryLock = { format: 1; pid: number; createdAt: string };

const TOKEN_PATTERN = /^[0-9a-f]{16}$/;
const ACTIONS: readonly Action[] = ["start", "restart", "next"];

export function newToken(): string {
  return randomBytes(8).toString("hex");
}

// パスは印に書かず、いまの識別名と操作の識別子から組み立てる。
// 別のストーリーの印や壊れた印を読んでも、そのストーリーの外を動かさないため。
export function storyPaths(root: string, story: string, token: string) {
  const storyDir = join(root, "story");
  return {
    storyDir,
    learningDir: join(root, ".learning"),
    folder: join(storyDir, story),
    lock: join(storyDir, `.${story}.lock`),
    lockTemp: join(storyDir, `.${story}.lock-${token}.tmp`),
    recovering: join(storyDir, `.${story}.recovering`),
    recoveringTemp: join(storyDir, `.${story}.recovering-${token}.tmp`),
    newDir: join(storyDir, `.${story}.new-${token}`),
    newDirFromRoot: `story/.${story}.new-${token}/`,
    oldDir: join(storyDir, `.${story}.old-${token}`),
    kept: join(storyDir, `${story}.kept-${token}`),
    stateFile: stateFilePath(root, story),
    stateTemp: stateTempPath(root, story, token),
    indexDir: indexDirectory(tmpdir(), token),
  };
}

export function localTimestamp(date: Date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const hours = pad(Math.floor(Math.abs(offset) / 60));
  const minutes = pad(Math.abs(offset) % 60);
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${hours}:${minutes}`
  );
}

// 書き終えた一時ファイルをハードリンクで公開するので、印は書き終えた形でしか現れない。
// 同じ名前があればリンクは EEXIST で失敗し、先にあった印の中身は変わらない。
export function publishByLink(target: string, temp: string, content: string): boolean {
  writeFileSync(temp, content, { flag: "wx" });
  try {
    linkSync(temp, target);
  } catch (error) {
    rmSync(temp, { force: true });
    if (errorCode(error) === "EEXIST") return false;
    throw error;
  }
  rmSync(temp, { force: true });
  return true;
}

export function serializeWorkLock(lock: WorkLock): string {
  const progress = (value: Progress | null): unknown => (value === null ? null : JSON.parse(formatProgress(value).join("\n")));
  return `${JSON.stringify({ ...lock, before: progress(lock.before), after: progress(lock.after) }, null, 2)}\n`;
}

export class LockProblem extends Error {}

export function parseWorkLock(text: string, story: string): WorkLock {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new LockProblem("JSON として読めない");
  }
  const record = toRecord(value);
  if (!record) throw new LockProblem("JSON のオブジェクトではない");
  for (const key of ["format", "story", "token", "pid", "createdAt", "action", "before", "after", "hadFolder"]) {
    if (!(key in record)) throw new LockProblem(`項目 ${key} が無い`);
  }
  if (record.format !== 1) throw new LockProblem("format が 1 ではない");
  if (record.story !== story) throw new LockProblem(`識別名がいまの識別名(${story})と違う`);
  if (typeof record.token !== "string" || !TOKEN_PATTERN.test(record.token)) {
    throw new LockProblem("操作の識別子が 16 桁の 16 進数ではない");
  }
  if (typeof record.pid !== "number" || !Number.isInteger(record.pid) || record.pid <= 0) {
    throw new LockProblem("プロセスの番号が正の整数ではない");
  }
  if (typeof record.createdAt !== "string") throw new LockProblem("作った時刻が文字列ではない");
  const action = ACTIONS.find((candidate) => candidate === record.action);
  if (!action) throw new LockProblem("action が start、restart、next のどれでもない");
  if (typeof record.hadFolder !== "boolean") throw new LockProblem("hadFolder が真偽値ではない");
  let before: Progress | null;
  let after: Progress;
  try {
    before = record.before === null ? null : parseProgress(record.before, story);
  } catch (error) {
    throw new LockProblem(`実行の前の進み具合が読めない(${error instanceof Error ? error.message : String(error)})`);
  }
  try {
    after = parseProgress(record.after, story);
  } catch (error) {
    throw new LockProblem(`実行の後の進み具合が読めない(${error instanceof Error ? error.message : String(error)})`);
  }
  return {
    format: 1,
    story,
    token: record.token,
    pid: record.pid,
    createdAt: record.createdAt,
    action,
    before,
    after,
    hadFolder: record.hadFolder,
  };
}

// 権限が無くて確かめられないときも、プロセスはあるとみなす
export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return errorCode(error) === "EPERM";
  }
}

// 印はどれも、それを確かめる実行より前の実行が書いたもの。Windows は終わったプロセスの番号をすぐ次のプロセスに使うので、
// 印の番号がこの実行自身の番号なら、前の実行は終わっている
function isEarlierProcessAlive(pid: number): boolean {
  return pid !== process.pid && isProcessAlive(pid);
}

function pidIn(text: string): number | undefined {
  try {
    const record = toRecord(JSON.parse(text));
    const pid = record?.pid;
    return typeof pid === "number" && Number.isInteger(pid) && pid > 0 ? pid : undefined;
  } catch {
    return undefined;
  }
}

function readTextIfExists(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") return undefined;
    throw error;
  }
}

function recoverCommand(story: string): string {
  return `node scripts/start.ts ${story} --recover`;
}

export function lockStop(root: string, story: string): StopError | undefined {
  const { lock } = storyPaths(root, story, "");
  const text = readTextIfExists(lock);
  if (text === undefined) return undefined;
  const pid = pidIn(text);
  if (pid !== undefined && isEarlierProcessAlive(pid)) {
    return new StopError(
      `別の進行コマンドが動いています(作業中の印 ${lock}、プロセス ${pid})。何も変えていません。`,
      "その進行コマンドが終わってから、もう一度実行してください。",
    );
  }
  return new StopError(
    `前の実行が途中で止まっています(作業中の印 ${lock})。何も変えていません。`,
    `${recoverCommand(story)} を実行してください。`,
  );
}

export function createWorkLock(paths: ReturnType<typeof storyPaths>, lock: WorkLock, root: string): void {
  if (!publishByLink(paths.lock, paths.lockTemp, serializeWorkLock(lock))) {
    throw lockStop(root, lock.story) ?? new StopError("作業中の印を作れませんでした。", "もう一度実行してください。");
  }
}

export type RecoverResult =
  | { kind: "nothing" }
  | { kind: "restored"; action: Action; progress: Progress | null; kept: string | undefined }
  | { kind: "finished"; action: Action; before: Progress | null; progress: Progress };

function listingOf(storyDir: string, story: string): string {
  let names: string[];
  try {
    names = readdirSync(storyDir).filter((name) => name.startsWith(`.${story}.`) || name.startsWith(`${story}.kept-`));
  } catch {
    names = [];
  }
  return names.length === 0 ? "(なし)" : names.sort().map((name) => `  story/${name}`).join("\n");
}

function removeAll(targets: readonly string[]): void {
  for (const target of targets) rmSync(target, { recursive: true, force: true });
}

export function recover(root: string, story: string): RecoverResult {
  const token = newToken();
  const paths = storyPaths(root, story, token);
  mkdirSync(paths.storyDir, { recursive: true });
  const recoveryLock: RecoveryLock = { format: 1, pid: process.pid, createdAt: localTimestamp() };
  if (!publishByLink(paths.recovering, paths.recoveringTemp, `${JSON.stringify(recoveryLock, null, 2)}\n`)) {
    const pid = pidIn(readTextIfExists(paths.recovering) ?? "");
    const alive = pid !== undefined && isEarlierProcessAlive(pid);
    throw new StopError(
      alive
        ? `別の復元が動いています(復元中の印 ${paths.recovering}、プロセス ${pid})。何も変えていません。`
        : `前の復元が途中で止まっています(復元中の印 ${paths.recovering}${pid === undefined ? "" : `、プロセス ${pid} は動いていません`})。何も変えていません。`,
      alive
        ? "その復元が終わってから、もう一度実行してください。"
        : `ほかに --recover を動かしていないことを確かめてから、${paths.recovering} を消して、もう一度実行してください。`,
    );
  }
  try {
    return recoverWithLock(root, story, paths);
  } finally {
    rmSync(paths.recovering, { force: true });
  }
}

function recoverWithLock(root: string, story: string, ownPaths: ReturnType<typeof storyPaths>): RecoverResult {
  const text = readTextIfExists(ownPaths.lock);
  if (text === undefined) return { kind: "nothing" };

  const pid = pidIn(text);
  if (pid !== undefined && isEarlierProcessAlive(pid)) {
    throw new StopError(
      `作業中の印 ${ownPaths.lock} のプロセス ${pid} が動いています。何も変えていません。`,
      "別の進行コマンドが終わるのを待ってから、もう一度実行してください。ほかに進行コマンドを動かしていないのに続くなら、番号を別のプログラムが使っているので、パソコンを再起動してから実行してください。",
    );
  }

  let lock: WorkLock;
  try {
    lock = parseWorkLock(text, story);
  } catch (error) {
    if (!(error instanceof LockProblem)) throw error;
    throw new StopError(
      `作業中の印 ${ownPaths.lock} の中身を確かめられません(${error.message})。何も変えていません。\n印の中身:\n${text}\nstory/ の中の ${story} の一時的なもの:\n${listingOf(ownPaths.storyDir, story)}`,
      "印は消さずに、上の内容を運営に知らせてください。",
    );
  }

  const paths = storyPaths(root, story, lock.token);
  const current = progressOf(readStateFile(root, story));

  if (sameProgress(current, lock.before)) {
    let kept: string | undefined;
    const oldExists = pathExists(paths.oldDir);
    if (oldExists || !lock.hadFolder) {
      if (pathExists(paths.folder)) {
        if (pathExists(paths.kept)) {
          throw new StopError(
            `いまの実習フォルダを残す場所 ${paths.kept} がもうあります。何も変えていません。`,
            "中を確かめて別の場所に移すか消してから、もう一度実行してください。",
          );
        }
        renameWithRetry(paths.folder, paths.kept);
        fault("after-kept");
      }
      if (oldExists) renameWithRetry(paths.oldDir, paths.folder);
    }
    if (pathExists(paths.kept)) kept = paths.kept;
    removeAll([paths.newDir, paths.stateTemp, paths.lockTemp, paths.indexDir]);
    unlinkSync(paths.lock);
    return { kind: "restored", action: lock.action, progress: lock.before, kept };
  }

  if (sameProgress(current, lock.after)) {
    removeAll([paths.oldDir, paths.newDir, paths.stateTemp, paths.lockTemp, paths.indexDir]);
    unlinkSync(paths.lock);
    return { kind: "finished", action: lock.action, before: lock.before, progress: lock.after };
  }

  throw new StopError(
    `状態ファイルの進み具合が、作業中の印 ${paths.lock} にある実行の前とも後とも違います。何も変えていません。\n印の中身:\n${text}`,
    "印は消さずに、上の内容を運営に知らせてください。",
  );
}
