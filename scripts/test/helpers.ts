import { spawnSync } from "node:child_process";
import type { SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const temporaryDirectories: string[] = [];

export function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "otemoto-test-"));
  temporaryDirectories.push(dir);
  return dir;
}

// 進行コマンドが Git の一時インデックスを置くフォルダを、テストごとに空のフォルダにする。
// os.tmpdir() は macOS と Linux では TMPDIR を、Windows では TEMP を先に見る
export function isolatedTmpdir(): { dir: string; env: Record<string, string> } {
  const dir = join(makeTempDir(), "progress-tmp");
  mkdirSync(dir);
  return { dir, env: { TMPDIR: dir, TEMP: dir, TMP: dir } };
}

export function removeTempDirs(): void {
  for (const dir of temporaryDirectories.splice(0)) rmSync(dir, { recursive: true, force: true });
}

// 利用者の Git の設定に左右されないよう、空の設定ファイルを指して動かす
const emptyGitConfig = join(mkdtempSync(join(tmpdir(), "otemoto-gitconfig-")), "empty");
writeFileSync(emptyGitConfig, "");
temporaryDirectories.push(dirname(emptyGitConfig));

export function baseEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: emptyGitConfig, GIT_CONFIG_NOSYSTEM: "1", ...extra };
  if (!("OTEMOTO_PROGRESS_FAULT" in extra)) delete env.OTEMOTO_PROGRESS_FAULT;
  return env;
}

// テストの中で部品を直接呼ぶときも、同じ空の設定で Git を動かす
export function isolateGitForThisProcess(): void {
  process.env.GIT_CONFIG_GLOBAL = emptyGitConfig;
  process.env.GIT_CONFIG_NOSYSTEM = "1";
}

const IDENTITY = ["-c", "user.name=Otemoto Test", "-c", "user.email=test@example.invalid"];
const QUIET = ["-c", "init.defaultBranch=main", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", "-c", "advice.detachedHead=false"];

export function git(cwd: string, args: readonly string[]): string {
  const result = spawnSync("git", [...IDENTITY, ...QUIET, ...args], { cwd, encoding: "utf8", env: baseEnv() });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} が失敗した: ${result.stderr}`);
  return result.stdout;
}

export type StorySpec = { id: string; steps: number; versions: readonly string[] };

export type ListEntry = {
  id: string;
  title: string;
  version: string;
  stepCount: number;
  levels: Record<string, { first: string; last: string }>;
};

export function stepFileContent(id: string, version: string, step: string): string {
  return `export const story = "${id}";\nexport const version = "${version}";\nexport const step = "${step}";\n`;
}

function two(value: number): string {
  return String(value).padStart(2, "0");
}

function writeStoryStep(repo: string, spec: StorySpec, version: string, step: string): void {
  const folder = join(repo, "story", spec.id);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "main.ts"), stepFileContent(spec.id, version, step));
  writeFileSync(join(folder, `only-${step}.txt`), `${spec.id} ${version} ${step}\n`);
}

export function addStoryBranch(repo: string, spec: StorySpec): void {
  git(repo, ["switch", "--orphan", `reference/${spec.id}`]);
  for (const version of spec.versions) {
    for (let number = 0; number <= spec.steps; number++) {
      const step = two(number);
      writeStoryStep(repo, spec, version, step);
      git(repo, ["add", "-A", "story"]);
      git(repo, ["commit", "-q", "-m", `${spec.id} ${version} ${step}`]);
      git(repo, ["tag", `${spec.id}/${version}/${step}`]);
    }
  }
  git(repo, ["switch", "-q", "main"]);
}

export function writeStoryList(repo: string, stories: readonly ListEntry[]): void {
  writeFileSync(join(repo, "stories.json"), `${JSON.stringify({ format: 1, stories }, null, 2)}\n`);
}

export const ALPHA: ListEntry = {
  id: "alpha",
  title: "アルファ",
  version: "v1",
  stepCount: 3,
  levels: { beginner: { first: "01", last: "02" }, intermediate: { first: "03", last: "03" } },
};
export const BETA: ListEntry = {
  id: "beta",
  title: "ベータ",
  version: "v1",
  stepCount: 2,
  levels: { beginner: { first: "01", last: "02" } },
};

// main(進行コマンド、package.json、.gitignore、.gitattributes、試験用の一覧)と、空から始めたストーリーのブランチ 2 本
export function createOrigin(): string {
  const origin = join(makeTempDir(), "origin");
  mkdirSync(origin);
  git(origin, ["init", "-q"]);
  cpSync(join(REPO_ROOT, "scripts"), join(origin, "scripts"), {
    recursive: true,
    filter: (source) => !source.split(sep).includes("test"),
  });
  cpSync(join(REPO_ROOT, "package.json"), join(origin, "package.json"));
  cpSync(join(REPO_ROOT, ".gitignore"), join(origin, ".gitignore"));
  cpSync(join(REPO_ROOT, ".gitattributes"), join(origin, ".gitattributes"));
  writeStoryList(origin, [ALPHA, BETA]);
  git(origin, ["add", "-A"]);
  git(origin, ["commit", "-q", "-m", "main"]);
  addStoryBranch(origin, { id: "alpha", steps: 3, versions: ["v1", "v2"] });
  addStoryBranch(origin, { id: "beta", steps: 2, versions: ["v1"] });
  return origin;
}

export function cloneOrigin(origin: string, extraArgs: readonly string[] = []): string {
  const learner = join(makeTempDir(), "learner");
  git(dirname(learner), ["clone", "-q", ...extraArgs, origin, learner]);
  return learner;
}

export type RunResult = { status: number | null; stdout: string; stderr: string };

export function run(
  repo: string,
  command: "start" | "next",
  args: readonly string[],
  extraEnv: Record<string, string> = {},
): RunResult {
  const result: SpawnSyncReturns<string> = spawnSync(process.execPath, [join(repo, "scripts", `${command}.ts`), ...args], {
    cwd: repo,
    encoding: "utf8",
    env: baseEnv(extraEnv),
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

// フォルダの中身をパスごとのハッシュにする。シンボリックリンクはたどらない
export function snapshot(dir: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!existsSync(dir)) return result;
  const walk = (current: string): void => {
    for (const name of readdirSync(current).sort()) {
      const path = join(current, name);
      const key = relative(dir, path).split(sep).join("/");
      const stats = lstatSync(path);
      if (stats.isSymbolicLink()) result[key] = `link:${readlinkSync(path)}`;
      else if (stats.isDirectory()) {
        result[key] = "dir";
        walk(path);
      } else result[key] = `file:${createHash("sha256").update(readFileSync(path)).digest("hex")}`;
    }
  };
  walk(dir);
  return result;
}

export function readText(path: string): string {
  return readFileSync(path, "utf8");
}

export function readProgressJson(repo: string, story: string): Record<string, unknown> {
  const text = readText(join(repo, ".learning", `${story}.md`)).replace(/^﻿/, "");
  const [, json] = text.split(/^---\r?$/m);
  return JSON.parse(json ?? "");
}

export function storyEntries(repo: string): string[] {
  const dir = join(repo, "story");
  return existsSync(dir) ? readdirSync(dir).sort() : [];
}

export function learningEntries(repo: string): string[] {
  const dir = join(repo, ".learning");
  return existsSync(dir) ? readdirSync(dir).sort() : [];
}

// 終わったプロセスの番号
export function deadPid(): number {
  const child = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" });
  return Number(child.stdout);
}
