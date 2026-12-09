import { parseArgs } from "node:util";
import { commonChecks, openRepository, usageStop } from "./lib/common-checks.ts";
import { pathExists } from "./lib/files.ts";
import { listStepTags, missingTagStop, scriptsDirectory, tagName } from "./lib/repo.ts";
import { readStateFile } from "./lib/state-file.ts";
import type { LogEntry, Progress } from "./lib/state-file.ts";
import { nextStep, parseStepArgument } from "./lib/step.ts";
import { StopError, runCommand } from "./lib/stop.ts";
import { describeLeftovers, replaceStoryFolder } from "./lib/story-folder.ts";
import { localTimestamp, storyPaths } from "./lib/work-lock.ts";

const USAGE = ["使い方:", "  node scripts/next.ts <識別名> <いまのステップ>"].join("\n");

const scriptsDir = scriptsDirectory(import.meta.url);

function next(storyId: string, stepText: string): void {
  const { root, story } = commonChecks(scriptsDir, storyId, { lock: true });
  const step = parseStepArgument(stepText);
  if (!step) throw usageStop(USAGE, undefined, `ステップ ${stepText} は 0〜99 の数字ではありません。`);

  const existing = readStateFile(root, story.id);
  if (existing.kind === "missing") {
    throw new StopError(`${story.id} はまだ始めていません。`, `先に node scripts/start.ts ${story.id} を実行してください。`);
  }
  const before = existing.state.progress;
  if (before.finished) {
    process.stdout.write(`${story.id}(版 ${before.version})は、最後のステップまで終えています。何も変えていません。\n`);
    return;
  }
  if (step !== before.currentStep) {
    throw new StopError(
      `いまのステップは ${before.currentStep} です(渡されたのは ${step})。何も変えていません。`,
      `いまのステップを確認済みにするなら node scripts/next.ts ${story.id} ${before.currentStep} を実行してください。`,
    );
  }

  const tag = tagName(story.id, before.version, before.currentStep);
  if (!listStepTags(root, story.id, before.version).includes(before.currentStep)) throw missingTagStop(tag);

  const confirmedSteps = [...before.confirmedSteps, before.currentStep];
  const entry: LogEntry = { at: localTimestamp(), action: "next", version: before.version, step: before.currentStep };
  const log = [...before.log, entry];
  const following = nextStep(before.currentStep);
  const after: Progress =
    before.currentStep === before.lastStep || !following
      ? { ...before, confirmedSteps, log, currentStep: null, finished: true }
      : { ...before, confirmedSteps, log, currentStep: following, finished: false };

  const result = replaceStoryFolder({
    root,
    story: story.id,
    tag,
    action: "next",
    before,
    after,
    hadFolder: pathExists(storyPaths(root, story.id, "").folder),
    bodyForNewFile: "",
  });

  const lines = [
    `${before.currentStep} を確認済みにし、story/${story.id}/ を ${tag} に置き換えました。`,
    after.finished ? `${story.id} を最後のステップまで終えました。` : `次のステップ: ${after.currentStep}`,
  ];
  lines.push(...describeLeftovers(root, story.id, result.leftovers, result.lockLeft));
  process.stdout.write(`${lines.join("\n")}\n`);
}

runCommand(() => {
  let parsed;
  try {
    parsed = parseArgs({ args: process.argv.slice(2), options: {}, allowPositionals: true, strict: true });
  } catch (error) {
    throw usageStop(USAGE, openRepository(scriptsDir).list, error instanceof Error ? error.message : undefined);
  }
  const [storyId, stepText] = parsed.positionals;
  if (storyId === undefined || stepText === undefined || parsed.positionals.length !== 2) {
    throw usageStop(USAGE, openRepository(scriptsDir).list);
  }
  next(storyId, stepText);
});
