import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import { appendFileSync, chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import type { TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import { extractStoryFromTag } from "../lib/repo.ts";
import { errorCode } from "../lib/stop.ts";
import {
  ALPHA,
  BETA,
  addStoryBranch,
  cloneOrigin,
  createOrigin,
  git,
  isolateGitForThisProcess,
  isolatedTmpdir,
  learningEntries,
  makeTempDir,
  readProgressJson,
  readText,
  removeTempDirs,
  run,
  snapshot,
  stepFileContent,
  storyEntries,
  writeStoryList,
} from "./helpers.ts";

after(removeTempDirs);

function trackedFiles(repo: string): Record<string, string> {
  const all = snapshot(repo);
  const tracked = new Set(git(repo, ["ls-files"]).split("\n").filter((line) => line !== ""));
  return Object.fromEntries(Object.entries(all).filter(([path]) => tracked.has(path)));
}

function learnerState(repo: string): { story: Record<string, string>; learning: Record<string, string> } {
  return { story: snapshot(join(repo, "story")), learning: snapshot(join(repo, ".learning")) };
}

function assertStep(repo: string, story: string, version: string, step: string): void {
  assert.equal(readText(join(repo, "story", story, "main.ts")), stepFileContent(story, version, step));
  assert.ok(existsSync(join(repo, "story", story, `only-${step}.txt`)));
}

// Windows では、シンボリックリンクを作るのに管理者か開発者モードが要る。作れなかったときだけ飛ばす
function symlinkOrSkip(t: TestContext, target: string, path: string): boolean {
  try {
    symlinkSync(target, path);
    return true;
  } catch (error) {
    if (process.platform === "win32" && errorCode(error) === "EPERM") {
      t.skip("Windows でシンボリックリンクを作る権限が無い");
      return false;
    }
    throw error;
  }
}

// Windows では、名前が空白で終わる場所を Git が作れずにクローンが失敗する。
// その名前のせいで作れなかったと Git の出力で分かったときだけ false を返し、ほかの失敗はそのまま落とす。
// 作れたときは、名前の空白が取り除かれていないかも一覧で確かめる
function cloneIntoFolderNamedExactly(path: string): boolean {
  try {
    git(origin, ["clone", "-q", origin, path]);
  } catch (error) {
    const invalidName = `could not create work tree dir '${path}': Invalid argument`;
    if (process.platform === "win32" && error instanceof Error && error.message.includes(invalidName)) return false;
    throw error;
  }
  return readdirSync(dirname(path)).includes(basename(path));
}

let origin: string;
before(() => {
  origin = createOrigin();
});

describe("始めると次へ", () => {
  it("始めると、タグ 00 の中身が実習フォルダに出て状態ファイルができ、main のファイルと git status は変わらない", () => {
    const learner = cloneOrigin(origin);
    const mainBefore = trackedFiles(learner);
    const result = run(learner, "start", ["alpha"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /alpha\/v1\/00 を story\/alpha\/ に出しました/);
    assertStep(learner, "alpha", "v1", "00");
    const progress = readProgressJson(learner, "alpha");
    assert.equal(progress.startStep, "00");
    assert.equal(progress.lastStep, "03");
    assert.equal(progress.currentStep, "01");
    assert.deepEqual(progress.confirmedSteps, []);
    assert.match(readText(join(learner, ".learning", "alpha.md")), /# アルファ\(alpha\)の学習の記録/);
    assert.equal(git(learner, ["status", "--porcelain"]), "");
    assert.deepEqual(trackedFiles(learner), mainBefore);
    assert.deepEqual(storyEntries(learner), ["alpha"]);
  });

  it("次へで、受講者が足したファイルと前のステップにしか無いファイルが消え、最後のステップで終える", () => {
    const learner = cloneOrigin(origin);
    run(learner, "start", ["alpha"]);
    writeFileSync(join(learner, "story", "alpha", "mine.ts"), "// 受講者が足した\n");

    const first = run(learner, "next", ["alpha", "1"]);
    assert.equal(first.status, 0, first.stderr);
    assertStep(learner, "alpha", "v1", "01");
    assert.ok(!existsSync(join(learner, "story", "alpha", "mine.ts")));
    assert.ok(!existsSync(join(learner, "story", "alpha", "only-00.txt")));

    assert.equal(run(learner, "next", ["alpha", "02"]).status, 0);
    const last = run(learner, "next", ["alpha", "03"]);
    assert.equal(last.status, 0, last.stderr);
    assert.match(last.stdout, /最後のステップまで終えました/);
    assertStep(learner, "alpha", "v1", "03");
    const progress = readProgressJson(learner, "alpha");
    assert.equal(progress.finished, true);
    assert.equal(progress.currentStep, null);
    assert.deepEqual(progress.confirmedSteps, ["01", "02", "03"]);

    const finished = learnerState(learner);
    const again = run(learner, "next", ["alpha", "03"]);
    assert.equal(again.status, 0);
    assert.match(again.stdout, /終えています/);
    assert.deepEqual(learnerState(learner), finished);
    assert.equal(git(learner, ["status", "--porcelain"]), "");
  });

  it("中級から始めると、その範囲の最初のステップの 1 つ前が出て、飛ばしたステップは確認済みにならない", () => {
    const learner = cloneOrigin(origin);
    const result = run(learner, "start", ["alpha", "--level", "intermediate"]);
    assert.equal(result.status, 0, result.stderr);
    assertStep(learner, "alpha", "v1", "02");
    assert.equal(readProgressJson(learner, "alpha").startStep, "02");
    assert.equal(run(learner, "next", ["alpha", "03"]).status, 0);
    const progress = readProgressJson(learner, "alpha");
    assert.equal(progress.finished, true);
    assert.deepEqual(progress.confirmedSteps, ["03"]);
  });

  it("ほかのストーリーの実習フォルダと状態ファイルは変わらない", () => {
    const learner = cloneOrigin(origin);
    run(learner, "start", ["beta"]);
    writeFileSync(join(learner, "story", "beta", "mine.ts"), "// ベータで書いた\n");
    const betaFolder = snapshot(join(learner, "story", "beta"));
    const betaState = readText(join(learner, ".learning", "beta.md"));
    const mainBefore = trackedFiles(learner);

    run(learner, "start", ["alpha"]);
    run(learner, "next", ["alpha", "01"]);
    run(learner, "start", ["alpha", "--restart"]);

    assert.deepEqual(snapshot(join(learner, "story", "beta")), betaFolder);
    assert.equal(readText(join(learner, ".learning", "beta.md")), betaState);
    assert.deepEqual(trackedFiles(learner), mainBefore);
  });

  it("状態ファイルがあると始めるは止まり、--restart で始め直すと log と記録が残る", () => {
    const learner = cloneOrigin(origin);
    run(learner, "start", ["alpha"]);
    run(learner, "next", ["alpha", "01"]);
    appendFileSync(join(learner, ".learning", "alpha.md"), "- 01 で試した実験\n");

    const stopped = run(learner, "start", ["alpha"]);
    assert.equal(stopped.status, 1);
    assert.match(stopped.stderr, /もう始めています\(版 v1、いまのステップ 02\)/);

    const restarted = run(learner, "start", ["alpha", "--restart"]);
    assert.equal(restarted.status, 0, restarted.stderr);
    assertStep(learner, "alpha", "v1", "00");
    const progress = readProgressJson(learner, "alpha");
    assert.equal(progress.currentStep, "01");
    assert.deepEqual(progress.confirmedSteps, []);
    assert.ok(Array.isArray(progress.log));
    assert.deepEqual(
      progress.log.map((entry: { action: string }) => entry.action),
      ["start", "next", "restart"],
    );
    assert.match(readText(join(learner, ".learning", "alpha.md")), /- 01 で試した実験\n$/);
  });

  it("新しい版のタグを打った後も、途中の受講者は始めた版で進み、新しい受講者と --restart は新しい版になる", () => {
    const midway = cloneOrigin(origin);
    run(midway, "start", ["alpha"]);
    writeStoryList(midway, [{ ...ALPHA, version: "v2" }, BETA]);
    assert.equal(run(midway, "next", ["alpha", "01"]).status, 0);
    assertStep(midway, "alpha", "v1", "01");

    const fresh = cloneOrigin(origin);
    writeStoryList(fresh, [{ ...ALPHA, version: "v2" }, BETA]);
    assert.equal(run(fresh, "start", ["alpha"]).status, 0);
    assertStep(fresh, "alpha", "v2", "00");

    assert.equal(run(midway, "start", ["alpha", "--restart"]).status, 0);
    assertStep(midway, "alpha", "v2", "00");
    assert.equal(readProgressJson(midway, "alpha").version, "v2");
  });

  it("状態ファイルが無く実習フォルダがあると、始めるは止まって中を残し、--restart で置き換わる", () => {
    const learner = cloneOrigin(origin);
    mkdirSync(join(learner, "story", "alpha"), { recursive: true });
    writeFileSync(join(learner, "story", "alpha", "mine.ts"), "// 書きかけ\n");
    const stopped = run(learner, "start", ["alpha"]);
    assert.equal(stopped.status, 1);
    assert.match(stopped.stderr, /状態ファイル .* が無いのに、実習フォルダ story\/alpha\/ があります/);
    assert.equal(readText(join(learner, "story", "alpha", "mine.ts")), "// 書きかけ\n");
    assert.deepEqual(learningEntries(learner), []);

    const restarted = run(learner, "start", ["alpha", "--restart"]);
    assert.equal(restarted.status, 0, restarted.stderr);
    assertStep(learner, "alpha", "v1", "00");
    assert.ok(!existsSync(join(learner, "story", "alpha", "mine.ts")));
    assert.equal(readProgressJson(learner, "alpha").currentStep, "01");
  });

  it("最後のタグだけが手元に無いとき、1 つ前のステップで終えたことにならず、タグを取ると終えられる", () => {
    const learner = cloneOrigin(origin);
    run(learner, "start", ["alpha"]);
    writeStoryList(learner, [{ ...ALPHA, version: "v2" }, BETA]);
    git(learner, ["tag", "-d", "alpha/v1/03"]);
    assert.equal(run(learner, "next", ["alpha", "01"]).status, 0);
    assert.equal(run(learner, "next", ["alpha", "02"]).status, 0);
    const progress = readProgressJson(learner, "alpha");
    assert.equal(progress.finished, false);
    assert.equal(progress.currentStep, "03");

    const stopped = run(learner, "next", ["alpha", "03"]);
    assert.equal(stopped.status, 1);
    assert.match(stopped.stderr, /手元にタグ alpha\/v1\/03 がありません/);
    assert.match(stopped.stderr, /git fetch origin --tags/);

    git(learner, ["fetch", "-q", "origin", "--tags"]);
    assert.equal(run(learner, "next", ["alpha", "03"]).status, 0);
    assert.equal(readProgressJson(learner, "alpha").finished, true);
  });
});

function rewriteProgress(repo: string, story: string, change: Record<string, unknown>): void {
  const path = join(repo, ".learning", `${story}.md`);
  const text = readText(path);
  const [, json, rest] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text) ?? [];
  assert.ok(json !== undefined && rest !== undefined);
  writeFileSync(path, `---\n${JSON.stringify({ ...JSON.parse(json), ...change }, null, 2)}\n---\n${rest}`);
}

describe("止まる場面", () => {
  it("確認済みといまのステップが合わない状態ファイルでは、「次へ」は実習フォルダも状態ファイルも変えずに止まる", () => {
    const learner = cloneOrigin(origin);
    run(learner, "start", ["alpha"]);
    run(learner, "next", ["alpha", "01"]);
    rewriteProgress(learner, "alpha", { confirmedSteps: ["01", "02"] });
    const before = learnerState(learner);
    const result = run(learner, "next", ["alpha", "02"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /状態ファイル .* が読めません: confirmedSteps が \[01, 02\] で/);
    assert.deepEqual(learnerState(learner), before);

    const middle = cloneOrigin(origin);
    run(middle, "start", ["alpha", "--level", "intermediate"]);
    rewriteProgress(middle, "alpha", { confirmedSteps: ["03"] });
    const middleBefore = learnerState(middle);
    assert.equal(run(middle, "next", ["alpha", "03"]).status, 1);
    assert.deepEqual(learnerState(middle), middleBefore);
  });

  it("書き込めない story/ では、OS のエラーのままではなく、書き込めない場所と次の操作を出して止まる", { skip: process.platform === "win32" || process.getuid?.() === 0 }, () => {
    const learner = cloneOrigin(origin);
    mkdirSync(join(learner, "story"));
    chmodSync(join(learner, "story"), 0o555);
    try {
      const result = run(learner, "start", ["alpha"]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /^止まりました: .*story.* に書き込めませんでした\(EACCES\)。$/m);
      assert.match(result.stderr, /^次の操作: .*書き込めるか/m);
      assert.deepEqual(storyEntries(learner), []);
      assert.deepEqual(learningEntries(learner), []);
    } finally {
      chmodSync(join(learner, "story"), 0o755);
    }
  });

  it("引数が無いときは、使い方と一覧にある識別名と題名を出す", () => {
    const learner = cloneOrigin(origin);
    const result = run(learner, "start", []);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /使い方/);
    assert.match(result.stderr, /alpha {2}アルファ/);
    assert.match(result.stderr, /beta {2}ベータ/);
  });

  it("一覧に無い識別名、知らないオプション、無い難易度では、何も変えずに止まる", () => {
    const learner = cloneOrigin(origin);
    run(learner, "start", ["alpha"]);
    const before = learnerState(learner);
    const unknown = run(learner, "start", ["gamma"]);
    assert.equal(unknown.status, 1);
    assert.match(unknown.stderr, /gamma は一覧にありません/);
    assert.match(unknown.stderr, /alpha {2}アルファ/);
    assert.equal(run(learner, "start", ["alpha", "--force"]).status, 1);
    const level = run(learner, "start", ["beta", "--level", "advanced"]);
    assert.equal(level.status, 1);
    assert.match(level.stderr, /beginner\(入門\) 01〜02/);
    assert.equal(run(learner, "start", ["alpha", "--recover", "--restart"]).status, 1);
    assert.deepEqual(learnerState(learner), before);
  });

  it("手元にタグが無いと、git fetch origin --tags を案内して止まる", () => {
    const learner = cloneOrigin(origin);
    for (const step of ["00", "01", "02", "03"]) git(learner, ["tag", "-d", `alpha/v1/${step}`]);
    const result = run(learner, "start", ["alpha"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /git fetch origin --tags/);
    assert.deepEqual(storyEntries(learner), []);
    assert.deepEqual(learningEntries(learner), []);
  });

  it("タグの番号が飛んでいると、一覧とタグの不備として止まる", () => {
    const learner = cloneOrigin(origin);
    git(learner, ["tag", "-d", "alpha/v1/02"]);
    const result = run(learner, "start", ["alpha"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /一覧とタグの不備: .*02 のタグが無い/);
    assert.deepEqual(storyEntries(learner), []);
  });

  it("壊れた状態ファイルでは、--restart を付けても「次へ」でも、何も変えずに止まる", () => {
    const learner = cloneOrigin(origin);
    run(learner, "start", ["alpha"]);
    writeFileSync(join(learner, ".learning", "alpha.md"), "---\n{ 壊れた\n---\n");
    const before = learnerState(learner);
    for (const [command, args] of [
      ["start", ["alpha"]],
      ["start", ["alpha", "--restart"]],
      ["next", ["alpha", "01"]],
    ] as const) {
      const result = run(learner, command, args);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /状態ファイル .* が読めません: --- で囲んだ部分が JSON として読めない/);
    }
    assert.deepEqual(learnerState(learner), before);
  });

  it("「次へ」のステップがいまのステップと違うと、何も変えずに止まる", () => {
    const learner = cloneOrigin(origin);
    run(learner, "start", ["alpha"]);
    const before = learnerState(learner);
    const result = run(learner, "next", ["alpha", "02"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /いまのステップは 01 です/);
    assert.deepEqual(learnerState(learner), before);
    assert.match(run(learner, "next", ["beta", "01"]).stderr, /まだ始めていません/);
  });

  it("Git のリポジトリの外では、git clone を案内して止まる", () => {
    const outside = makeTempDir();
    cpSync(join(origin, "scripts"), join(outside, "scripts"), { recursive: true });
    cpSync(join(origin, "stories.json"), join(outside, "stories.json"));
    cpSync(join(origin, "package.json"), join(outside, "package.json"));
    const result = run(outside, "start", ["alpha"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Git のリポジトリではありません/);
    assert.deepEqual(storyEntries(outside), []);
  });

  it("scripts/ がリポジトリの最上位に無いと止まる", () => {
    const learner = cloneOrigin(origin);
    const nested = join(learner, "nested");
    mkdirSync(nested);
    cpSync(join(learner, "scripts"), join(nested, "scripts"), { recursive: true });
    cpSync(join(learner, "stories.json"), join(nested, "stories.json"));
    const result = run(nested, "start", ["alpha"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /リポジトリの最上位/);
    assert.deepEqual(storyEntries(learner), []);
  });

  for (const [how, setUp] of [
    ["core.worktree", (learner: string, elsewhere: string) => {
      git(learner, ["config", "core.worktree", elsewhere]);
      return {};
    }],
    ["環境変数 GIT_WORK_TREE", (_learner: string, elsewhere: string) => ({ GIT_WORK_TREE: elsewhere })],
  ] as const) {
    it(`${how} で作業ツリーが別のフォルダだと、どちらのフォルダにも書き込まずに止まる`, () => {
      const learner = cloneOrigin(origin);
      const elsewhere = makeTempDir();
      const result = run(learner, "start", ["alpha"], setUp(learner, elsewhere));
      assert.equal(result.status, 1);
      assert.match(result.stderr, /リポジトリの最上位/);
      for (const repo of [learner, elsewhere]) {
        assert.ok(!existsSync(join(repo, "story")), `${repo} に story/ ができた`);
        assert.ok(!existsSync(join(repo, ".learning")), `${repo} に .learning/ ができた`);
      }
    });
  }
});

describe("ファイルの権限とパス", () => {
  it("状態ファイルの読み書きの権限は、書き直しても変わらない", { skip: process.platform === "win32" }, () => {
    const learner = cloneOrigin(origin);
    run(learner, "start", ["alpha"]);
    const path = join(learner, ".learning", "alpha.md");
    chmodSync(path, 0o600);
    assert.equal(run(learner, "next", ["alpha", "01"]).status, 0);
    assert.equal(lstatSync(path).mode & 0o777, 0o600);
  });

  it("状態ファイルの書き直しの一時ファイルも、作ったときから元の権限より広くならない", { skip: process.platform === "win32" }, () => {
    const learner = cloneOrigin(origin);
    run(learner, "start", ["alpha"]);
    chmodSync(join(learner, ".learning", "alpha.md"), 0o600);
    const umask = process.umask(0o022);
    try {
      const result = run(learner, "next", ["alpha", "01"], { OTEMOTO_PROGRESS_FAULT: "exit:after-state-temp-written" });
      assert.equal(result.status, 99, result.stderr);
    } finally {
      process.umask(umask);
    }
    const temps = learningEntries(learner).filter((name) => name.startsWith(".alpha.md.tmp-"));
    assert.equal(temps.length, 1);
    assert.equal(lstatSync(join(learner, ".learning", temps[0] ?? "")).mode & 0o777, 0o600);
  });

  it("書き込めない .learning/ では、.learning/ の中の書き込めなかった場所を出し、何も変えずに止まる", { skip: process.platform === "win32" || process.getuid?.() === 0 }, () => {
    const learner = cloneOrigin(origin);
    run(learner, "start", ["alpha"]);
    const before = learnerState(learner);
    chmodSync(join(learner, ".learning"), 0o555);
    try {
      const result = run(learner, "next", ["alpha", "01"]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /^止まりました: .*\.learning\/\.alpha\.md\.tmp-[0-9a-f]+ に書き込めませんでした\(EACCES\)。置き換えを戻しました。$/m);
      assert.doesNotMatch(result.stderr, /ほかのプログラム|story\/ に書き込めるか/);
      assert.deepEqual(learnerState(learner), before);
      assert.deepEqual(storyEntries(learner), ["alpha"]);
    } finally {
      chmodSync(join(learner, ".learning"), 0o755);
    }
  });

  it("クローンの場所の名前が空白で終わっていても進められる", (t) => {
    const learner = join(makeTempDir(), "learner ");
    if (!cloneIntoFolderNamedExactly(learner)) {
      if (process.platform !== "win32") assert.fail("名前が空白で終わる場所にクローンを作れなかった");
      t.skip("Windows では名前が空白で終わる場所にクローンを作れない(Git for Windows が作れずに失敗する)");
      return;
    }
    const result = run(learner, "start", ["alpha"]);
    assert.equal(result.status, 0, result.stderr);
    assertStep(learner, "alpha", "v1", "00");
  });

  it("クローンの場所を大文字と小文字を変えて書いても進められる", (t) => {
    const learner = cloneOrigin(origin);
    const differentCase = join(dirname(learner), basename(learner).toUpperCase());
    if (!existsSync(differentCase)) {
      t.skip("大文字と小文字を区別するファイルシステムでは、同じフォルダを別の書き方で指せない");
      return;
    }
    const result = run(differentCase, "start", ["alpha"]);
    assert.equal(result.status, 0, result.stderr);
    assertStep(learner, "alpha", "v1", "00");
  });
});

describe("シンボリックリンク", () => {
  it("story が別のフォルダへのリンクだと止まり、リンク先は変わらない", (t) => {
    const learner = cloneOrigin(origin);
    const elsewhere = makeTempDir();
    writeFileSync(join(elsewhere, "keep.txt"), "x\n");
    const elsewhereBefore = snapshot(elsewhere);
    if (!symlinkOrSkip(t, elsewhere, join(learner, "story"))) return;
    const result = run(learner, "start", ["alpha"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /シンボリックリンク/);
    assert.deepEqual(snapshot(elsewhere), elsewhereBefore);
  });

  it(".learning が別のクローンの .learning へのリンクだと止まり、そのクローンの状態ファイルと実習フォルダは変わらない", (t) => {
    const other = cloneOrigin(origin);
    run(other, "start", ["alpha"]);
    const otherBefore = learnerState(other);
    const learner = cloneOrigin(origin);
    if (!symlinkOrSkip(t, join(other, ".learning"), join(learner, ".learning"))) return;
    for (const [command, args] of [
      ["start", ["alpha", "--restart"]],
      ["next", ["alpha", "01"]],
    ] as const) {
      const result = run(learner, command, args);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /シンボリックリンク/);
    }
    assert.deepEqual(learnerState(other), otherBefore);
  });

  it("状態ファイルがリンクだと止まり、リンク先は変わらない", (t) => {
    const other = cloneOrigin(origin);
    run(other, "start", ["alpha"]);
    const otherBefore = learnerState(other);
    const learner = cloneOrigin(origin);
    mkdirSync(join(learner, ".learning"));
    if (!symlinkOrSkip(t, join(other, ".learning", "alpha.md"), join(learner, ".learning", "alpha.md"))) return;
    const result = run(learner, "next", ["alpha", "01"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /シンボリックリンク/);
    assert.deepEqual(learnerState(other), otherBefore);
  });

  it("story/<識別名> がリンクなら、リンクそのものを置き換え、リンク先は消えない", (t) => {
    const learner = cloneOrigin(origin);
    const elsewhere = makeTempDir();
    writeFileSync(join(elsewhere, "keep.txt"), "x\n");
    const elsewhereBefore = snapshot(elsewhere);
    mkdirSync(join(learner, "story"));
    if (!symlinkOrSkip(t, elsewhere, join(learner, "story", "alpha"))) return;
    const result = run(learner, "start", ["alpha", "--restart"]);
    assert.equal(result.status, 0, result.stderr);
    assertStep(learner, "alpha", "v1", "00");
    assert.deepEqual(snapshot(elsewhere), elsewhereBefore);
  });
});

describe("Git の使い方とネットワーク", () => {
  it("クローンした後に、ストーリーのブランチ、タグ、一覧の 1 行が足されたら、main で git pull するだけで始められる", () => {
    const growing = createOrigin();
    const learner = cloneOrigin(growing);
    addStoryBranch(growing, { id: "gamma", steps: 1, versions: ["v1"] });
    writeStoryList(growing, [
      ALPHA,
      BETA,
      { id: "gamma", title: "ガンマ", version: "v1", stepCount: 1, levels: { beginner: { first: "01", last: "01" } } },
    ]);
    git(growing, ["commit", "-q", "-am", "gamma を足す"]);
    git(learner, ["pull", "-q", "--ff-only"]);
    const result = run(learner, "start", ["gamma"]);
    assert.equal(result.status, 0, result.stderr);
    assertStep(learner, "gamma", "v1", "00");
  });

  it("浅いクローンではタグが無いので止まり、git fetch origin --tags の後に始められる", () => {
    const learner = cloneOrigin(pathToFileURL(origin).href, ["--depth", "1"]);
    const stopped = run(learner, "start", ["alpha"]);
    assert.equal(stopped.status, 1);
    assert.match(stopped.stderr, /git fetch origin --tags/);
    git(learner, ["fetch", "-q", "origin", "--tags"]);
    const started = run(learner, "start", ["alpha"]);
    assert.equal(started.status, 0, started.stderr);
    assertStep(learner, "alpha", "v1", "00");
  });

  for (const name of ["unspecified", "unset"]) {
    it(`filter=${name} と書かれ、その名前の filter が設定されていると、外のプログラムを動かさずに止まる`, () => {
      const learner = cloneOrigin(origin);
      const marker = join(makeTempDir(), "called");
      const smudge = join(makeTempDir(), "smudge.sh");
      writeFileSync(smudge, `#!/bin/sh\ntouch '${marker}'\ncat\n`);
      chmodSync(smudge, 0o755);
      git(learner, ["config", `filter.${name}.smudge`, smudge]);
      writeFileSync(join(learner, ".git", "info", "attributes"), `main.ts filter=${name}\n`);
      const result = run(learner, "start", ["alpha"]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, new RegExp(`Git の filter 属性\\(${name}\\)が付いています`));
      assert.ok(!existsSync(marker));
      assert.deepEqual(storyEntries(learner), []);
    });
  }

  for (const [where, place] of [
    [".git/info/attributes", (repo: string) => join(repo, ".git", "info", "attributes")],
    ["作業ツリーの .gitattributes", (repo: string) => join(repo, ".gitattributes")],
  ] as const) {
    it(`${where} で filter 属性が付いていると、外のプログラムを動かさずに止まる`, () => {
      const learner = cloneOrigin(origin);
      const marker = join(makeTempDir(), "called");
      const smudge = join(makeTempDir(), "smudge.sh");
      writeFileSync(smudge, `#!/bin/sh\ntouch '${marker}'\ncat\n`);
      chmodSync(smudge, 0o755);
      git(learner, ["config", "filter.marker.smudge", smudge]);
      writeFileSync(place(learner), "main.ts filter=marker\n");
      const result = run(learner, "start", ["alpha"]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /タグ alpha\/v1\/00 の story\/alpha\/ の main\.ts に Git の filter 属性\(marker\)が付いています/);
      assert.ok(!existsSync(marker));
      assert.deepEqual(storyEntries(learner), []);
      assert.deepEqual(learningEntries(learner), []);
    });
  }

  it("origin の URL が存在しない場所でも動く", () => {
    const learner = cloneOrigin(origin);
    git(learner, ["remote", "set-url", "origin", join(makeTempDir(), "missing")]);
    assert.equal(run(learner, "start", ["alpha"]).status, 0);
    assert.equal(run(learner, "next", ["alpha", "01"]).status, 0);
    assertStep(learner, "alpha", "v1", "01");
  });

  it("部分クローンでは止まり、リモートへ取りに行かない。取り出しの部品を直接呼んでも取りに行かずに失敗する", () => {
    isolateGitForThisProcess();
    const bare = join(makeTempDir(), "bare.git");
    git(origin, ["clone", "-q", "--bare", origin, bare]);
    git(bare, ["config", "uploadpack.allowFilter", "true"]);
    const learner = cloneOrigin(pathToFileURL(bare).href, ["--filter=blob:none"]);

    const marker = join(makeTempDir(), "called");
    const uploadPack = join(makeTempDir(), "upload-pack.sh");
    writeFileSync(uploadPack, `#!/bin/sh\ntouch '${marker}'\nexec git-upload-pack "$@"\n`);
    chmodSync(uploadPack, 0o755);
    git(learner, ["config", "remote.origin.uploadpack", uploadPack]);

    const result = run(learner, "start", ["alpha"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /部分クローン/);
    assert.match(result.stderr, /\.learning\/ と story\//);
    assert.ok(!existsSync(marker));

    mkdirSync(join(learner, "story"), { recursive: true });
    const indexDir = makeTempDir();
    assert.throws(() =>
      extractStoryFromTag({
        root: learner,
        story: "alpha",
        tag: "alpha/v1/00",
        indexFile: join(indexDir, "index"),
        repoRelativeDestination: "story/.alpha.new-0000000000000000/",
      }),
      /git checkout-index が失敗した/,
    );
    assert.ok(!existsSync(marker));
    rmSync(join(learner, "story"), { recursive: true, force: true });
  });

  it("core.autocrlf=true の手元でも、取り出したファイルはタグの中身とバイト単位で同じ", () => {
    const learner = cloneOrigin(origin);
    git(learner, ["config", "core.autocrlf", "true"]);
    const mainTs = join(learner, "story", "alpha", "main.ts");
    assert.equal(run(learner, "start", ["alpha"]).status, 0);
    assert.deepEqual(readFileSync(mainTs), Buffer.from(stepFileContent("alpha", "v1", "00")));
    assert.equal(run(learner, "next", ["alpha", "01"]).status, 0);
    assert.deepEqual(readFileSync(mainTs), Buffer.from(stepFileContent("alpha", "v1", "01")));
  });
});

// story/alpha/main.ts をほかのプロセスとの共有を許さずに開き、標準入力が閉じられるまで開いたままにする。
// メソッドの例外は PowerShell の次の文を止めないので、開けなかったら合図を出さずに失敗で終わる
const HOLD_FILE_SCRIPT = [
  "try { $file = [System.IO.File]::Open($env:OTEMOTO_HELD_FILE, 'Open', 'Read', 'None') } catch { [Console]::Error.WriteLine($_); exit 1 }",
  "[Console]::Out.WriteLine('opened')",
  "[Console]::Out.Flush()",
  "[void][Console]::In.ReadToEnd()",
  "$file.Close()",
].join("; ");

function waitUntilOpened(holder: ChildProcessWithoutNullStreams): Promise<void> {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    holder.stdout.on("data", (chunk) => {
      stdout += String(chunk);
      if (stdout.includes("opened")) resolve();
    });
    holder.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    holder.once("error", reject);
    holder.once("exit", (code) => reject(new Error(`PowerShell がファイルを開く前に終わった(${code}): ${stderr}`)));
  });
}

// 終わらせないと、後片付けで一時フォルダを消せない
async function stopHolder(holder: ChildProcessWithoutNullStreams): Promise<void> {
  if (holder.exitCode !== null || holder.signalCode !== null) return;
  const exited = once(holder, "exit");
  holder.stdin.end();
  const timer = setTimeout(() => holder.kill(), 10_000);
  await exited;
  clearTimeout(timer);
}

describe("ほかのプログラムがファイルを開いているとき", () => {
  it(
    "実習フォルダの中のファイルが開かれていると、次へは案内を出して止まり、何も変えない",
    { skip: process.platform === "win32" ? false : "Windows でだけ、中のファイルが開かれているフォルダの名前を付け替えられない", timeout: 60_000 },
    async () => {
      const learner = cloneOrigin(origin);
      assert.equal(run(learner, "start", ["alpha"]).status, 0);
      // 共有を許さずに開いたファイルは読むことも拒まれるので、開く前に中身を取っておく
      const before = learnerState(learner);
      const tmp = isolatedTmpdir();
      const holder = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", HOLD_FILE_SCRIPT], {
        cwd: learner,
        env: { ...process.env, OTEMOTO_HELD_FILE: join(learner, "story", "alpha", "main.ts") },
      });
      try {
        await waitUntilOpened(holder);
        const result = run(learner, "next", ["alpha", "01"], tmp.env);
        assert.equal(result.status, 1, result.stdout);
        assert.match(result.stderr, /実習フォルダの名前を付け替えられませんでした/);
        assert.match(result.stderr, /使っているプログラムを閉じ/);
      } finally {
        await stopHolder(holder);
      }
      assert.deepEqual(learnerState(learner), before);
      assert.deepEqual(readdirSync(tmp.dir), []);
      assert.equal(run(learner, "next", ["alpha", "01"]).status, 0);
      assertStep(learner, "alpha", "v1", "01");
    },
  );
});
