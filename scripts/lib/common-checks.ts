import { lstatSync } from "node:fs";
import { join } from "node:path";
import { checkNotPartialClone, findRepoRoot } from "./repo.ts";
import { stateFilePath } from "./state-file.ts";
import { StopError, errorCode } from "./stop.ts";
import { describeStories, findStory, readStoryList } from "./story-list.ts";
import type { StoryEntry, StoryList } from "./story-list.ts";
import { lockStop } from "./work-lock.ts";

export type Context = { root: string; list: StoryList; story: StoryEntry };

function checkPlain(path: string, kind: "directory" | "file"): void {
  let stats;
  try {
    stats = lstatSync(path);
  } catch (error) {
    if (errorCode(error) === "ENOENT") return;
    throw error;
  }
  const plain = kind === "directory" ? stats.isDirectory() : stats.isFile();
  if (stats.isSymbolicLink() || !plain) {
    const expected = kind === "directory" ? "ふつうのフォルダ" : "ふつうのファイル";
    throw new StopError(
      `${path} が${stats.isSymbolicLink() ? "シンボリックリンク" : `${expected}ではないもの`}なので、実行しません。リポジトリの外や、別のクローンの記録を書き換えないためです。`,
      `${path} を${expected}にしてから、もう一度実行してください。`,
    );
  }
}

export function openRepository(scriptsDir: string): { root: string; list: StoryList } {
  const root = findRepoRoot(scriptsDir);
  return { root, list: readStoryList(root) };
}

// 読むだけで、何も書き換えない
export function commonChecks(scriptsDir: string, storyId: string, options: { lock: boolean }): Context {
  const { root, list } = openRepository(scriptsDir);
  const story = findStory(list, storyId);
  checkPlain(join(root, "story"), "directory");
  checkPlain(join(root, ".learning"), "directory");
  checkPlain(stateFilePath(root, story.id), "file");
  checkNotPartialClone(root);
  if (options.lock) {
    const stop = lockStop(root, story.id);
    if (stop) throw stop;
  }
  return { root, list, story };
}

export function usageStop(usage: string, list: StoryList | undefined, detail?: string): StopError {
  const stories = list ? `\n選べるストーリー:\n${describeStories(list)}` : "";
  return new StopError(detail ?? "引数が違います。", `${usage}${stories}`);
}
