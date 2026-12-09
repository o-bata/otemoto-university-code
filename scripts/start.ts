import { relative } from "node:path";
import { parseArgs } from "node:util";
import { commonChecks, openRepository, usageStop } from "./lib/common-checks.ts";
import { pathExists } from "./lib/files.ts";
import { listStepTags, listTagProblem, scriptsDirectory, tagName } from "./lib/repo.ts";
import { ACTION_LABEL, currentStepLine, nextResultLines, startResultLines } from "./lib/result-lines.ts";
import { initialBody, readStateFile, stateFilePath } from "./lib/state-file.ts";
import type { Progress } from "./lib/state-file.ts";
import { nextStep, previousStep, stepFromNumber } from "./lib/step.ts";
import type { Step } from "./lib/step.ts";
import { StopError, runCommand } from "./lib/stop.ts";
import { describeLeftovers, replaceStoryFolder } from "./lib/story-folder.ts";
import { LEVEL_LABEL, levelsFor, parseLevel, sortedLevels } from "./lib/story-list.ts";
import type { StoryEntry } from "./lib/story-list.ts";
import { localTimestamp, recover, storyPaths } from "./lib/work-lock.ts";

const USAGE = [
  "使い方:",
  "  node scripts/start.ts <識別名> [--level beginner|intermediate|advanced] [--restart]",
  "  node scripts/start.ts <識別名> --recover",
].join("\n");

const scriptsDir = scriptsDirectory(import.meta.url);

function describeLevels(story: StoryEntry): string {
  return sortedLevels(story.levels)
    .map((level) => {
      const range = story.levels[level];
      return range ? `  ${level}(${LEVEL_LABEL[level]}) ${range.first}〜${range.last}` : "";
    })
    .join("\n");
}

function startingStep(story: StoryEntry, levelText: string | undefined): Step {
  if (levelText === undefined) return "00";
  const level = parseLevel(levelText);
  const range = level ? story.levels[level] : undefined;
  const step = range ? previousStep(range.first) : undefined;
  if (!step) {
    throw new StopError(
      `${story.id} には難易度 ${levelText} がありません。`,
      `次の難易度から選んでください。\n${describeLevels(story)}`,
    );
  }
  return step;
}

function checkTags(root: string, story: StoryEntry): Step {
  const lastStep = stepFromNumber(story.stepCount);
  if (!lastStep) throw listTagProblem(`${story.id} の stepCount が 2 桁のステップにならない`);
  const tags = listStepTags(root, story.id, story.version);
  if (tags.length === 0) {
    throw new StopError(
      `手元に ${story.id}/${story.version}/ のタグがありません。`,
      "git fetch origin --tags を実行してから、もう一度実行してください。",
    );
  }
  const present = new Set(tags);
  const missing: Step[] = [];
  for (let number = 0; number <= story.stepCount; number++) {
    const step = stepFromNumber(number);
    if (step && !present.has(step)) missing.push(step);
  }
  const extra = tags.filter((step) => Number(step) > story.stepCount);
  if (missing.length > 0 || extra.length > 0) {
    const details = [
      missing.length > 0 ? `${missing.join("、")} のタグが無い` : "",
      extra.length > 0 ? `一覧の stepCount(${story.stepCount})より大きい ${extra.join("、")} のタグがある` : "",
    ].filter((detail) => detail !== "");
    throw listTagProblem(`${story.id}/${story.version} の ${details.join("。")}`);
  }
  return lastStep;
}

function start(storyId: string, levelText: string | undefined, restart: boolean): void {
  const { root, story } = commonChecks(scriptsDir, storyId, { lock: true });
  const statePath = stateFilePath(root, story.id);
  const shownStatePath = relative(root, statePath);
  const existing = readStateFile(root, story.id);
  const folder = storyPaths(root, story.id, "").folder;
  const hadFolder = pathExists(folder);

  if (existing.kind === "present" && !restart) {
    const progress = existing.state.progress;
    throw new StopError(
      `${story.id} はもう始めています(版 ${progress.version}、いまのステップ ${progress.currentStep ?? "なし(終えています)"})。`,
      `続きから進めてください。始め直すなら --restart を付けてください(実習フォルダは置き換わります)。`,
    );
  }
  if (existing.kind === "missing" && hadFolder && !restart) {
    throw new StopError(
      `状態ファイル ${shownStatePath} が無いのに、実習フォルダ story/${story.id}/ があります。`,
      `中のコードを残したいなら別の場所に移してから、置き換えてよいなら --restart を付けてから、もう一度実行してください。`,
    );
  }

  const startStep = startingStep(story, levelText);
  const lastStep = checkTags(root, story);
  const currentStep = nextStep(startStep);
  if (!currentStep) throw listTagProblem(`${story.id} の難易度の範囲が正しくない`);

  const before = existing.kind === "present" ? existing.state.progress : null;
  const action = before ? "restart" : "start";
  const after: Progress = {
    format: 2,
    levels: story.levels,
    story: story.id,
    version: story.version,
    startStep,
    lastStep,
    currentStep,
    confirmedSteps: [],
    finished: false,
    log: [...(before?.log ?? []), { at: localTimestamp(), action, version: story.version, step: startStep }],
  };
  const tag = tagName(story.id, story.version, startStep);
  const result = replaceStoryFolder({
    root,
    story: story.id,
    tag,
    action,
    before,
    after,
    hadFolder,
    bodyForNewFile: initialBody(story),
  });

  const lines = startResultLines(after.levels, after, shownStatePath);
  lines.push(...describeLeftovers(root, story.id, result.leftovers, result.lockLeft));
  process.stdout.write(`${lines.join("\n")}\n`);
}

function runRecover(storyId: string): void {
  const { root, story } = commonChecks(scriptsDir, storyId, { lock: false });
  const result = recover(root, story.id);
  if (result.kind === "nothing") {
    process.stdout.write(`${story.id} に復元するものはありません。\n`);
    return;
  }
  const name = ACTION_LABEL[result.action];
  const lines: string[] = [];
  if (result.kind === "finished") {
    const after = result.progress;
    const levels = levelsFor(after, story);
    lines.push(`途中で止まった「${name}」を仕上げました。`);
    if (result.action === "next" && result.before) {
      lines.push(...nextResultLines(levels, result.before, after));
    } else if (result.action === "next") {
      lines.push(currentStepLine(levels, after));
    } else {
      lines.push(...startResultLines(levels, after, relative(root, stateFilePath(root, story.id))));
    }
  } else {
    const progress = result.progress;
    lines.push(`途中で止まった「${name}」を、実行の前に戻しました。`);
    lines.push(progress ? currentStepLine(levelsFor(progress, story), progress) : "いまのステップ: なし(まだ始めていません)");
    if (result.kept) {
      lines.push(`実行の途中で置いた実習フォルダを ${relative(root, result.kept)} に残しました。中を確かめてから、要らなければ消してください。`);
    }
  }
  process.stdout.write(`${lines.join("\n")}\n`);
}

runCommand(() => {
  let parsed;
  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      options: { level: { type: "string" }, restart: { type: "boolean" }, recover: { type: "boolean" } },
      allowPositionals: true,
      strict: true,
    });
  } catch (error) {
    throw usageStop(USAGE, openRepository(scriptsDir).list, error instanceof Error ? error.message : undefined);
  }
  const { values, positionals } = parsed;
  const [storyId] = positionals;
  if (storyId === undefined || positionals.length !== 1) {
    throw usageStop(USAGE, openRepository(scriptsDir).list, positionals.length === 0 ? "識別名がありません。" : undefined);
  }
  if (values.recover) {
    if (values.level !== undefined || values.restart) {
      throw usageStop(USAGE, undefined, "--recover は、ほかのオプションと一緒に使えません。");
    }
    runRecover(storyId);
    return;
  }
  start(storyId, values.level, values.restart ?? false);
});
