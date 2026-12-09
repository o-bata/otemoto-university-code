import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { checkNotPartialClone } from "../lib/repo.ts";
import { serializeStateFile } from "../lib/state-file.ts";
import type { Progress } from "../lib/state-file.ts";
import { StopError } from "../lib/stop.ts";
import { replaceStoryFolder } from "../lib/story-folder.ts";
import { LockProblem, parseWorkLock, publishByLink, serializeWorkLock, storyPaths } from "../lib/work-lock.ts";
import type { WorkLock } from "../lib/work-lock.ts";
import { cloneOrigin, createOrigin, git, isolateGitForThisProcess, makeTempDir, removeTempDirs, storyEntries } from "./helpers.ts";

after(removeTempDirs);

const afterProgress: Progress = {
  format: 2,
  levels: { beginner: { first: "01", last: "02" }, intermediate: { first: "03", last: "03" } },
  story: "alpha",
  version: "v1",
  startStep: "00",
  lastStep: "03",
  currentStep: "01",
  confirmedSteps: [],
  finished: false,
  log: [{ at: "2026-12-09T20:00:00+09:00", action: "start", version: "v1", step: "00" }],
};

const lock: WorkLock = {
  format: 1,
  story: "alpha",
  token: "0123456789abcdef",
  pid: 12345,
  createdAt: "2026-12-09T20:00:00+09:00",
  action: "start",
  before: null,
  after: afterProgress,
  hadFolder: false,
};

describe("作業中の印", () => {
  it("作った印を読み戻すと同じになる", () => {
    assert.deepEqual(parseWorkLock(serializeWorkLock(lock), "alpha"), lock);
    const restarted: WorkLock = { ...lock, action: "restart", before: afterProgress, hadFolder: true };
    assert.deepEqual(parseWorkLock(serializeWorkLock(restarted), "alpha"), restarted);
  });

  it("一時フォルダと一時ファイルのパスを、識別名と操作の識別子から組み立てる", () => {
    const paths = storyPaths("/repo", "alpha", "0123456789abcdef");
    assert.equal(paths.lock, join("/repo", "story", ".alpha.lock"));
    assert.equal(paths.lockTemp, join("/repo", "story", ".alpha.lock-0123456789abcdef.tmp"));
    assert.equal(paths.newDir, join("/repo", "story", ".alpha.new-0123456789abcdef"));
    assert.equal(paths.oldDir, join("/repo", "story", ".alpha.old-0123456789abcdef"));
    assert.equal(paths.kept, join("/repo", "story", "alpha.kept-0123456789abcdef"));
    assert.equal(paths.stateTemp, join("/repo", ".learning", ".alpha.md.tmp-0123456789abcdef"));
  });

  const text = serializeWorkLock(lock);
  const broken: [string, string, string, RegExp][] = [
    ["JSON が読めない", "{", "alpha", /JSON として読めない/],
    ["項目が足りない", JSON.stringify({ ...JSON.parse(text), hadFolder: undefined }), "alpha", /項目 hadFolder が無い/],
    ["識別名がいまのものと違う", text, "beta", /識別名がいまの識別名/],
    ["操作の識別子の形が違う", JSON.stringify({ ...JSON.parse(text), token: "../../x" }), "alpha", /操作の識別子/],
    ["実行の後の進み具合の story が違う", JSON.stringify({ ...JSON.parse(text), after: { ...afterProgress, story: "beta" } }), "alpha", /実行の後の進み具合/],
    ["実行の前の進み具合の story が違う", JSON.stringify({ ...JSON.parse(text), before: { ...afterProgress, story: "beta" } }), "alpha", /実行の前の進み具合/],
  ];
  for (const [name, content, story, message] of broken) {
    it(`${name}: 印の不備として見分ける`, () => {
      assert.throws(() => parseWorkLock(content, story), (error: unknown) => error instanceof LockProblem && message.test(error.message));
    });
  }

  it("同じ名前の印があると作れず、先にあった印の中身は変わらない", () => {
    const dir = makeTempDir();
    const target = join(dir, ".alpha.lock");
    assert.equal(publishByLink(target, join(dir, "first.tmp"), "first\n"), true);
    assert.equal(publishByLink(target, join(dir, "second.tmp"), "second\n"), false);
    assert.equal(readFileSync(target, "utf8"), "first\n");
  });

  it("作った印は、書き終えた中身で現れ、一時ファイルは残らない", () => {
    const dir = makeTempDir();
    const target = join(dir, ".alpha.lock");
    assert.equal(publishByLink(target, join(dir, "lock.tmp"), serializeWorkLock(lock)), true);
    assert.deepEqual(parseWorkLock(readFileSync(target, "utf8"), "alpha"), lock);
    assert.deepEqual(readdirSync(dir), [".alpha.lock"]);
  });
});

describe("部分クローンの設定", () => {
  before(isolateGitForThisProcess);
  const settings: [string, string, string][] = [
    ["extensions.partialClone", "extensions.partialClone", "origin"],
    ["remote.<名前>.promisor", "remote.origin.promisor", "true"],
    ["remote.<名前>.partialCloneFilter", "remote.origin.partialCloneFilter", "blob:none"],
  ];
  for (const [name, key, value] of settings) {
    it(`${name} だけがあっても止まる`, () => {
      const repo = makeTempDir();
      git(repo, ["init", "-q"]);
      assert.doesNotThrow(() => checkNotPartialClone(repo));
      git(repo, ["config", key, value]);
      assert.throws(() => checkNotPartialClone(repo), StopError);
    });
  }
});

describe("印を作る前に別の実行が終わったとき", () => {
  before(isolateGitForThisProcess);

  it("状態ファイルの進み具合が変わっていたら、何も変えずに止まり、印も一時ファイルも残らない", () => {
    const learner = cloneOrigin(createOrigin());
    mkdirSync(join(learner, ".learning"));
    const statePath = join(learner, ".learning", "alpha.md");
    const other = serializeStateFile({ progress: afterProgress, body: "\n", newline: "\n", bom: false });
    writeFileSync(statePath, other);
    assert.throws(
      () =>
        replaceStoryFolder({
          root: learner,
          story: "alpha",
          tag: "alpha/v1/00",
          action: "start",
          before: null,
          after: afterProgress,
          hadFolder: false,
          bodyForNewFile: "\n",
        }),
      /作業中の印を作る前に/,
    );
    assert.equal(readFileSync(statePath, "utf8"), other);
    assert.deepEqual(storyEntries(learner), []);
  });

  it("実習フォルダができていたら、何も変えずに止まり、印も一時ファイルも残らない", () => {
    const learner = cloneOrigin(createOrigin());
    mkdirSync(join(learner, "story", "alpha"), { recursive: true });
    writeFileSync(join(learner, "story", "alpha", "mine.ts"), "// 受講者のコード\n");
    assert.throws(
      () =>
        replaceStoryFolder({
          root: learner,
          story: "alpha",
          tag: "alpha/v1/00",
          action: "start",
          before: null,
          after: afterProgress,
          hadFolder: false,
          bodyForNewFile: "\n",
        }),
      /作業中の印を作る前に/,
    );
    assert.deepEqual(storyEntries(learner), ["alpha"]);
    assert.equal(readFileSync(join(learner, "story", "alpha", "mine.ts"), "utf8"), "// 受講者のコード\n");
  });
});
