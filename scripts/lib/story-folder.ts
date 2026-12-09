import { mkdirSync, rmSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fault } from "./fault.ts";
import { isBusyError, pathExists, renameWithRetry, repoRelativePath } from "./files.ts";
import { extractStoryFromTag } from "./repo.ts";
import { commitStateFile, progressOf, readStateFile, sameProgress } from "./state-file.ts";
import type { Action, Progress } from "./state-file.ts";
import { StopError, errorCode, notWritableStop } from "./stop.ts";
import { createWorkLock, localTimestamp, newToken, storyPaths } from "./work-lock.ts";

export type Replacement = {
  root: string;
  story: string;
  tag: string;
  action: Action;
  before: Progress | null;
  after: Progress;
  hadFolder: boolean;
  bodyForNewFile: string;
};

export type ReplaceResult = { leftovers: string[]; lockLeft: string | undefined };

export function replaceStoryFolder(replacement: Replacement): ReplaceResult {
  const { root, story, tag, action, before, after, hadFolder } = replacement;
  const token = newToken();
  const paths = storyPaths(root, story, token);
  mkdirSync(paths.storyDir, { recursive: true });
  mkdirSync(paths.learningDir, { recursive: true });

  createWorkLock(
    paths,
    { format: 1, story, token, pid: process.pid, createdAt: localTimestamp(), action, before, after, hadFolder },
    root,
  );

  // 進み具合を読んでから印を作るまでの間に、別の実行が終わっていることがある
  let unchanged: boolean;
  try {
    unchanged =
      sameProgress(before, progressOf(readStateFile(root, story))) && pathExists(paths.folder) === hadFolder;
  } catch (error) {
    unlinkSync(paths.lock);
    throw error;
  }
  if (!unchanged) {
    unlinkSync(paths.lock);
    throw new StopError(
      "作業中の印を作る前に、別の実行が状態ファイルか実習フォルダを変えていました。何も変えていません。",
      "もう一度実行してください。",
    );
  }

  let movedOld = false;
  let movedNew = false;
  try {
    mkdirSync(paths.indexDir);
    extractStoryFromTag({
      root,
      story,
      tag,
      indexFile: join(paths.indexDir, "index"),
      repoRelativeDestination: paths.newDirFromRoot,
    });
    // タグの中身が空のフォルダでも、置き換えの先は作る
    mkdirSync(paths.newDir, { recursive: true });
    fault("after-new-written");
    if (hadFolder) {
      renameStoryFolder(paths.folder, paths.oldDir);
      movedOld = true;
      fault("after-old-moved");
    }
    renameStoryFolder(paths.newDir, paths.folder);
    movedNew = true;
    fault("after-new-moved");
    commitStateFile({ root, story, token, before, after, bodyForNewFile: replacement.bodyForNewFile });
  } catch (error) {
    rollBack(paths, story, movedOld, movedNew);
    if (error instanceof StopError) throw error;
    const notWritable = notWritableStop(error);
    if (notWritable) throw new StopError(`${notWritable.message}置き換えを戻しました。`, notWritable.next);
    throw new StopError(
      `置き換えの途中で失敗したので、置き換えを戻しました(${error instanceof Error ? error.message : String(error)})。`,
      "もう一度実行してください。",
    );
  }

  const leftovers: string[] = [];
  try {
    fault("after-state-renamed");
    if (hadFolder) rmSync(paths.oldDir, { recursive: true, force: true });
  } catch {
    if (hadFolder) leftovers.push(paths.oldDir);
  }
  try {
    rmSync(paths.indexDir, { recursive: true, force: true });
  } catch {
    leftovers.push(paths.indexDir);
  }
  let lockLeft: string | undefined;
  try {
    unlinkSync(paths.lock);
  } catch {
    lockLeft = paths.lock;
  }
  return { leftovers, lockLeft };
}

// 「ほかのプログラムが使っている」と案内するのは実習フォルダの付け替えだけにする。
// 状態ファイルの書き込みなど、ほかの失敗は失敗したパスで案内する
function renameStoryFolder(from: string, to: string): void {
  try {
    renameWithRetry(from, to);
  } catch (error) {
    if (!isBusyError(error)) throw error;
    throw new StopError(
      `実習フォルダの名前を付け替えられませんでした(${errorCode(error)}。ほかのプログラムが中のファイルを使っているか、${dirname(to)} に書き込みの権限がありません)。置き換えを戻しました。`,
      `使っているプログラムを閉じ、${dirname(to)} に書き込めるかを確かめてから、もう一度実行してください。`,
    );
  }
}

function rollBack(paths: ReturnType<typeof storyPaths>, story: string, movedOld: boolean, movedNew: boolean): void {
  try {
    rmSync(paths.stateTemp, { force: true });
    if (movedNew) {
      fault("rollback-rename");
      renameWithRetry(paths.folder, paths.newDir);
    }
    if (movedOld) {
      fault("rollback-rename");
      renameWithRetry(paths.oldDir, paths.folder);
    }
    rmSync(paths.newDir, { recursive: true, force: true });
    rmSync(paths.indexDir, { recursive: true, force: true });
  } catch (error) {
    // 印を消すと、--recover が残ったフォルダをこの操作と結び付けられなくなる
    throw new StopError(
      [
        `置き換えを戻せませんでした(${error instanceof Error ? error.message : String(error)})。`,
        `作業中の印 ${paths.lock} と、残ったフォルダをそのままにしています。`,
        ...[paths.folder, paths.oldDir, paths.newDir].filter(pathExists).map((path) => `  ${path}`),
      ].join("\n"),
      `使っているプログラムを閉じてから、node scripts/start.ts ${story} --recover を実行してください。`,
    );
  }
  unlinkSync(paths.lock);
}

export function describeLeftovers(root: string, storyId: string, leftovers: string[], lockLeft: string | undefined): string[] {
  const lines: string[] = [];
  if (leftovers.length > 0) {
    lines.push("次のものを消せませんでした。中を確かめてから消してください。");
    lines.push(...leftovers.map((path) => `  ${repoRelativePath(root, path)}`));
  }
  if (lockLeft) {
    lines.push(`作業中の印 ${repoRelativePath(root, lockLeft)} を消せませんでした。次の実行で node scripts/start.ts ${storyId} --recover を案内されます。`);
  }
  return lines;
}
