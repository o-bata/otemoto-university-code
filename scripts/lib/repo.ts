import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseStep } from "./step.ts";
import type { Step } from "./step.ts";
import { StopError, errorCode } from "./stop.ts";

export type GitResult = { status: number; stdout: string; stderr: string };

// 部分クローンで手元に無いオブジェクトを、Git がリモートへ取りに行かないようにする
export function runGit(
  root: string,
  args: readonly string[],
  extraEnv: Record<string, string> = {},
  input?: string,
): GitResult {
  const result = spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, GIT_NO_LAZY_FETCH: "1", ...extraEnv },
    input,
  });
  if (result.error) {
    if (errorCode(result.error) === "ENOENT") {
      throw new StopError("Git が見つかりません。", "Git を入れてから、もう一度実行してください。");
    }
    throw result.error;
  }
  return { status: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
}

// パスの前後の空白はパスの一部なので、trim() ではなく行の終わりだけを外す
function withoutLineEnd(text: string): string {
  return text.replace(/\r?\n$/, "");
}

// 最上位の答えは「true の行」と「空の行」だけ。2 行目より後も見るのは、名前が改行で始まるフォルダの prefix が
// 行を分けて出るため(先頭の 2 行だけでは最上位と見分けられない)
export function isTopLevelAnswer(stdout: string): boolean {
  return /^true\r?\n\r?\n$/.test(stdout);
}

export function scriptsDirectory(moduleUrl: string): string {
  return resolve(dirname(fileURLToPath(moduleUrl)));
}

// リポジトリの最上位は、進行コマンドの置き場所(scripts/ の 1 つ上)で決める。
// パスの文字列は比べない。大文字と小文字や Windows の短い名前(RUNNER~1 など)の書き方の違いで、同じフォルダが食い違うため。
// --show-prefix は作業ツリーの外でも空を返すので、--is-inside-work-tree も一緒に見る
export function findRepoRoot(scriptsDir: string): string {
  const root = resolve(scriptsDir, "..");
  const result = runGit(root, ["rev-parse", "--is-inside-work-tree", "--show-prefix"]);
  if (result.status !== 0) {
    throw new StopError(
      `${root} は Git のリポジトリではありません(ZIP でダウンロードしたものでは進められません)。`,
      "git clone でリポジトリを取り直してください。",
    );
  }
  if (!isTopLevelAnswer(result.stdout)) {
    const top = runGit(root, ["rev-parse", "--show-toplevel"]);
    const where = top.status === 0 ? `リポジトリの最上位(${withoutLineEnd(top.stdout)})` : "リポジトリの最上位";
    throw new StopError(
      `進行コマンドの置き場所(${scriptsDir})が、${where}の scripts/ ではありません。`,
      "進行コマンドの置き場所を変えずに、リポジトリの最上位の scripts/ から実行してください。",
    );
  }
  return root;
}

export const PARTIAL_CLONE_KEY_PATTERN = "^remote\\..+\\.(promisor|partialclonefilter)$";

export function partialCloneSettings(root: string): string[] {
  const found: string[] = [];
  const extension = runGit(root, ["config", "--get", "extensions.partialClone"]);
  if (extension.status === 0) found.push(`extensions.partialClone=${extension.stdout.trim()}`);
  const remotes = runGit(root, ["config", "--get-regexp", PARTIAL_CLONE_KEY_PATTERN]);
  if (remotes.status === 0) {
    found.push(...remotes.stdout.split("\n").filter((line) => line.trim() !== ""));
  }
  return found;
}

export function checkNotPartialClone(root: string): void {
  const settings = partialCloneSettings(root);
  if (settings.length === 0) return;
  throw new StopError(
    `${root} は部分クローン(--filter を付けたクローン)です(${settings.join("、")})。進行コマンドは、手元に無いファイルをリモートへ取りに行かないので、ここでは進められません。`,
    [
      `いまのクローン(${root})はそのまま残し、--filter を付けずに別の場所へ git clone し直してください。`,
      "続きから進めるなら、いまのクローンの .learning/ と story/ を、どちらもそのまま新しいクローンに写してください(どちらも Git の管理の外なので、clone では入りません)。",
    ].join("\n"),
  );
}

export function tagName(story: string, version: string, step: Step): string {
  return `${story}/${version}/${step}`;
}

export function listStepTags(root: string, story: string, version: string): Step[] {
  const prefix = `refs/tags/${story}/${version}/`;
  const result = runGit(root, ["for-each-ref", "--format=%(refname)", prefix]);
  if (result.status !== 0) throw new Error(`git for-each-ref が失敗した: ${result.stderr.trim()}`);
  const steps: Step[] = [];
  for (const line of result.stdout.split("\n")) {
    if (!line.startsWith(prefix)) continue;
    const step = parseStep(line.slice(prefix.length));
    if (step) steps.push(step);
  }
  return steps.sort();
}

export function missingTagStop(tag: string): StopError {
  return new StopError(
    `手元にタグ ${tag} がありません。`,
    `git fetch origin --tags を実行してから、もう一度実行してください。`,
  );
}

export function listTagProblem(detail: string): StopError {
  return new StopError(`一覧とタグの不備: ${detail}。`, "運営に知らせてください。");
}

// repoRelativeDestination は最上位から見たパスで、末尾に / を付ける(checkout-index の --prefix)
export function extractStoryFromTag(options: {
  root: string;
  story: string;
  tag: string;
  sourceLabel?: string;
  indexFile: string;
  repoRelativeDestination: string;
}): void {
  const { root, story, tag, indexFile, repoRelativeDestination } = options;
  const sourceLabel = options.sourceLabel ?? `タグ ${tag}`;
  const treeish = `${tag}:story/${story}`;
  const object = runGit(root, ["rev-parse", "--verify", "--quiet", treeish]);
  const tree = object.status === 0 ? runGit(root, ["rev-parse", "--verify", "--quiet", `${object.stdout.trim()}^{tree}`]) : object;
  if (tree.status !== 0) throw listTagProblem(`${sourceLabel} に story/${story}/ がありません`);

  const env = { GIT_INDEX_FILE: indexFile };
  const read = runGit(root, ["read-tree", treeish], env);
  if (read.status !== 0) throw new Error(`git read-tree が失敗した: ${read.stderr.trim()}`);
  checkNoFilter(root, env, `${sourceLabel} の story/${story}/`);
  const checkout = runGit(root, ["checkout-index", "-a", `--prefix=${repoRelativeDestination}`], env);
  if (checkout.status !== 0) throw new Error(`git checkout-index が失敗した: ${checkout.stderr.trim()}`);
}

// filter 属性の付いたファイルを取り出すと、Git LFS などの外のプログラムが動き、リモートへ取りに行くことがある。
// 取り出しで読む属性は作業ツリーの .gitattributes とインデックスの両方なので、どちらの読み方でも確かめる
function checkNoFilter(root: string, env: Record<string, string>, where: string): void {
  const files = runGit(root, ["ls-files", "-z"], env);
  if (files.status !== 0) throw new Error(`git ls-files が失敗した: ${files.stderr.trim()}`);
  if (files.stdout === "") return;
  for (const source of [[], ["--cached"]]) {
    const result = runGit(root, ["check-attr", "-z", "--stdin", ...source, "filter"], env, files.stdout);
    if (result.status !== 0) throw new Error(`git check-attr が失敗した: ${result.stderr.trim()}`);
    const fields = result.stdout.split("\0");
    for (let index = 0; index + 2 < fields.length; index += 3) {
      const value = fields[index + 2];
      if ((value === "unspecified" || value === "unset") && !hasFilterDriver(root, value)) continue;
      throw new StopError(
        `${where} の ${fields[index]} に Git の filter 属性(${value})が付いています。進行コマンドは、外のプログラムを動かす filter を通して取り出しません。`,
        "自分で .gitattributes や .git/info/attributes、Git の設定に filter を足したときは、それを外してから、もう一度実行してください。足していなければ、運営に知らせてください。",
      );
    }
  }
}

// check-attr は、filter=unspecified や filter=unset と書いた値を、属性が無いときと同じ表示にする。
// その名前の filter が設定されていなければ、どちらでも外のプログラムは動かない
function hasFilterDriver(root: string, name: string): boolean {
  return runGit(root, ["config", "--get-regexp", `^filter\\.${name}\\.`]).status === 0;
}

export function indexDirectory(tmpRoot: string, token: string): string {
  return join(tmpRoot, `otemoto-progress-index-${token}`);
}
