import { chmodSync, lstatSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fault } from "./fault.ts";
import { renameWithRetry } from "./files.ts";
import { missingKeys, toRecord, unexpectedKeys } from "./json.ts";
import { isVersion, parseStep, stepFromNumber, stepNumber } from "./step.ts";
import type { Step } from "./step.ts";
import { StopError, errorCode } from "./stop.ts";
import { parseLevels, sortedLevels } from "./story-list.ts";
import type { Levels, StoryEntry } from "./story-list.ts";

export type Action = "start" | "restart" | "next";
export type LogEntry = { at: string; action: Action; version: string; step: Step };
type ProgressBase = {
  story: string;
  version: string;
  startStep: Step;
  lastStep: Step;
  confirmedSteps: Step[];
  log: LogEntry[];
};
// format 1 は級の範囲を持たない(このリポジトリが format 2 を書く前に始めた状態ファイル)。
// levels: null は JSON には書かない
type FormatPart = { format: 1; levels: null } | { format: 2; levels: Levels };
type StepPart = { currentStep: Step; finished: false } | { currentStep: null; finished: true };
export type Progress = ProgressBase & FormatPart & StepPart;

export type Newline = "\n" | "\r\n";
export type StateFile = { progress: Progress; body: string; newline: Newline; bom: boolean };

const PROGRESS_KEYS_FORMAT_1 = [
  "format",
  "story",
  "version",
  "startStep",
  "lastStep",
  "currentStep",
  "confirmedSteps",
  "finished",
  "log",
] as const;
const PROGRESS_KEYS_FORMAT_2 = [...PROGRESS_KEYS_FORMAT_1, "levels"] as const;
export const NEWEST_STATE_FORMAT = 2;
const LOG_KEYS = ["at", "action", "version", "step"] as const;
const ACTION_BY_TEXT = new Map<string, Action>([
  ["start", "start"],
  ["restart", "restart"],
  ["next", "next"],
]);
const BOM = "﻿";
const FENCE = "---";

export class StateProblem extends Error {}

export class NewerStateFormat extends Error {}

export function stateFilePath(root: string, story: string): string {
  return join(root, ".learning", `${story}.md`);
}

export function stateTempPath(root: string, story: string, token: string): string {
  return join(root, ".learning", `.${story}.md.tmp-${token}`);
}

function readStep(value: unknown, name: string): Step {
  const step = typeof value === "string" ? parseStep(value) : undefined;
  if (!step) throw new StateProblem(`${name} が 2 桁のステップではない`);
  return step;
}

function readLogEntry(value: unknown, index: number): LogEntry {
  const name = `log[${index}]`;
  const record = toRecord(value);
  if (!record) throw new StateProblem(`${name} がオブジェクトではない`);
  const missing = missingKeys(record, LOG_KEYS);
  if (missing.length > 0) throw new StateProblem(`${name} に ${missing.join("、")} が無い`);
  const extra = unexpectedKeys(record, LOG_KEYS);
  if (extra.length > 0) throw new StateProblem(`${name} に余計な項目 ${extra.join("、")} がある`);
  if (typeof record.at !== "string") throw new StateProblem(`${name}.at が文字列ではない`);
  const action = typeof record.action === "string" ? ACTION_BY_TEXT.get(record.action) : undefined;
  if (!action) throw new StateProblem(`${name}.action が start、restart、next のどれでもない`);
  if (typeof record.version !== "string" || !isVersion(record.version)) {
    throw new StateProblem(`${name}.version が v と 1 以上の数字ではない`);
  }
  return { at: record.at, action, version: record.version, step: readStep(record.step, `${name}.step`) };
}

// 状態ファイルの進み具合と、作業中の印の before と after の両方をこれで確かめる
export function parseProgress(value: unknown, story: string): Progress {
  const record = toRecord(value);
  if (!record) throw new StateProblem("進み具合が JSON のオブジェクトではない");
  if (typeof record.format === "number" && record.format > NEWEST_STATE_FORMAT) {
    throw new NewerStateFormat(`format が ${record.format}`);
  }
  if (record.format !== 1 && record.format !== 2) throw new StateProblem("format が 1 か 2 ではない");
  const keys = record.format === 1 ? PROGRESS_KEYS_FORMAT_1 : PROGRESS_KEYS_FORMAT_2;
  const missing = missingKeys(record, keys);
  if (missing.length > 0) throw new StateProblem(`項目 ${missing.join("、")} が無い`);
  const extra = unexpectedKeys(record, keys);
  if (extra.length > 0) throw new StateProblem(`余計な項目 ${extra.join("、")} がある`);
  if (record.story !== story) throw new StateProblem(`story がファイルの名前(${story})と違う`);
  if (typeof record.version !== "string" || !isVersion(record.version)) {
    throw new StateProblem("version が v と 1 以上の数字ではない");
  }
  const startStep = readStep(record.startStep, "startStep");
  const lastStep = readStep(record.lastStep, "lastStep");
  if (stepNumber(lastStep) <= stepNumber(startStep)) throw new StateProblem("lastStep が startStep より後にない");
  const inRange = (step: Step): boolean =>
    stepNumber(step) > stepNumber(startStep) && stepNumber(step) <= stepNumber(lastStep);

  if (!Array.isArray(record.confirmedSteps)) throw new StateProblem("confirmedSteps が配列ではない");
  const confirmedSteps = record.confirmedSteps.map((value, index) => readStep(value, `confirmedSteps[${index}]`));
  for (const step of confirmedSteps) {
    if (!inRange(step)) throw new StateProblem(`confirmedSteps の ${step} が startStep と lastStep の範囲の外にある`);
  }

  if (!Array.isArray(record.log)) throw new StateProblem("log が配列ではない");
  const log = record.log.map((entry, index) => readLogEntry(entry, index));

  let formatPart: FormatPart;
  if (record.format === 1) {
    formatPart = { format: 1, levels: null };
  } else {
    const levels = parseLevels(record.levels, { number: stepNumber(lastStep), name: `lastStep(${lastStep})` });
    if (!levels.ok) throw new StateProblem(levels.problem);
    formatPart = { format: 2, levels: levels.levels };
  }
  const base = { ...formatPart, story, version: record.version, startStep, lastStep, confirmedSteps, log };
  let progress: Progress;
  if (record.finished === true) {
    if (record.currentStep !== null) throw new StateProblem("finished が true なのに currentStep が null ではない");
    progress = { ...base, currentStep: null, finished: true };
  } else {
    if (record.finished !== false) throw new StateProblem("finished が true でも false でもない");
    const currentStep = readStep(record.currentStep, "currentStep");
    if (!inRange(currentStep)) throw new StateProblem(`currentStep の ${currentStep} が startStep と lastStep の範囲の外にある`);
    progress = { ...base, currentStep, finished: false };
  }
  checkConfirmedSteps(progress);
  return progress;
}

// 進行コマンドは startStep の次から 1 つずつ確認済みにするので、確認済みは startStep の次から
// currentStep の 1 つ前まで(終えたときは lastStep まで)の続いたステップにしかならない
function checkConfirmedSteps(progress: Progress): void {
  const lastConfirmed = progress.finished ? stepNumber(progress.lastStep) : stepNumber(progress.currentStep) - 1;
  const expected: Step[] = [];
  for (let number = stepNumber(progress.startStep) + 1; number <= lastConfirmed; number++) {
    const step = stepFromNumber(number);
    if (step) expected.push(step);
  }
  if (progress.confirmedSteps.join(",") === expected.join(",")) return;
  const until = progress.finished ? "lastStep" : "currentStep の 1 つ前";
  throw new StateProblem(
    `confirmedSteps が [${progress.confirmedSteps.join(", ")}] で、startStep の次から${until}までのステップ [${expected.join(", ")}] と合わない`,
  );
}

function formatLevels(levels: Levels): string {
  const text = (value: string): string => JSON.stringify(value);
  const ranges = sortedLevels(levels).map((level) => {
    const range = levels[level];
    return range ? `${text(level)}: {"first": ${text(range.first)}, "last": ${text(range.last)}}` : "";
  });
  return `{${ranges.filter((range) => range !== "").join(", ")}}`;
}

export function formatProgress(progress: Progress): string[] {
  const text = (value: string): string => JSON.stringify(value);
  const lines = [
    "{",
    `  "format": ${progress.format},`,
    `  "story": ${text(progress.story)},`,
    `  "version": ${text(progress.version)},`,
    `  "startStep": ${text(progress.startStep)},`,
    `  "lastStep": ${text(progress.lastStep)},`,
    ...(progress.format === 2 ? [`  "levels": ${formatLevels(progress.levels)},`] : []),
    `  "currentStep": ${progress.currentStep === null ? "null" : text(progress.currentStep)},`,
    `  "confirmedSteps": [${progress.confirmedSteps.map(text).join(", ")}],`,
    `  "finished": ${progress.finished},`,
  ];
  if (progress.log.length === 0) {
    lines.push(`  "log": []`);
  } else {
    lines.push(`  "log": [`);
    progress.log.forEach((entry, index) => {
      const comma = index < progress.log.length - 1 ? "," : "";
      lines.push(
        `    {"at": ${text(entry.at)}, "action": ${text(entry.action)}, "version": ${text(entry.version)}, "step": ${text(entry.step)}}${comma}`,
      );
    });
    lines.push("  ]");
  }
  lines.push("}");
  return lines;
}

export function sameProgress(a: Progress | null, b: Progress | null): boolean {
  if (a === null || b === null) return a === b;
  return formatProgress(a).join("\n") === formatProgress(b).join("\n");
}

export function parseStateFile(bytes: Buffer, story: string): StateFile {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new StateProblem("UTF-8 として読めない");
  }
  const bom = text.startsWith(BOM);
  if (bom) text = text.slice(BOM.length);

  const firstBreak = text.indexOf("\n");
  if (firstBreak < 0) throw new StateProblem("先頭の --- の行が無い");
  const newline: Newline = text[firstBreak - 1] === "\r" ? "\r\n" : "\n";
  if (text.slice(0, firstBreak + 1) !== `${FENCE}${newline}`) throw new StateProblem("先頭の行が --- ではない");

  // JSON の文字列は改行を含めないので、進み具合の中に --- だけの行は現れない
  const rest = text.slice(firstBreak + 1);
  const lines = rest.split("\n");
  const closing = lines.findIndex((line) => line.replace(/\r$/, "") === FENCE);
  if (closing < 0) throw new StateProblem("進み具合を閉じる --- の行が無い");
  const json = lines.slice(0, closing).join("\n");
  const body = lines.slice(closing + 1).join("\n");

  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new StateProblem("--- で囲んだ部分が JSON として読めない");
  }
  return { progress: parseProgress(value, story), body, newline, bom };
}

export function serializeStateFile(state: StateFile): string {
  const { newline } = state;
  const head = [FENCE, ...formatProgress(state.progress), FENCE].join(newline);
  return `${state.bom ? BOM : ""}${head}${newline}${state.body}`;
}

export type StateRead = { kind: "missing" } | { kind: "present"; state: StateFile };

function unreadable(path: string, detail: string): StopError {
  return new StopError(
    `状態ファイル ${path} が読めません: ${detail}。`,
    "直すか、ファイルの名前を変えてから --restart を付けて始め直してください(実習フォルダは置き換わります)。",
  );
}

export function readStateFile(root: string, story: string): StateRead {
  const path = stateFilePath(root, story);
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    if (errorCode(error) === "ENOENT") return { kind: "missing" };
    throw unreadable(path, errorCode(error) ?? "読み込みの失敗");
  }
  try {
    return { kind: "present", state: parseStateFile(bytes, story) };
  } catch (error) {
    if (error instanceof NewerStateFormat) {
      throw new StopError(
        `状態ファイル ${path} は、いまより新しい進行コマンドが作ったものです(${error.message})。`,
        "main を pull してから、もう一度実行してください。",
      );
    }
    if (error instanceof StateProblem) throw unreadable(path, error.message);
    throw error;
  }
}

export function progressOf(read: StateRead): Progress | null {
  return read.kind === "present" ? read.state.progress : null;
}

export function initialBody(story: StoryEntry, newline: Newline = "\n"): string {
  return [
    "",
    `# ${story.title}(${story.id})の学習の記録`,
    "",
    "上の --- で囲んだ部分は、進行コマンドが書き換えます。手で直さないでください。",
    "この下は、アシスタントと受講者が書きます。進行コマンドは書き換えません。",
    "",
    "## いまのステップの途中経過",
    "",
    "## 次にすること",
    "",
    "## ステップごとの記録",
    "",
  ].join(newline);
}

export class ProgressChanged extends StopError {
  constructor(path: string) {
    super(
      `実行の途中で、状態ファイル ${path} の進み具合が書き換えられました。置き換えを戻しました。`,
      "もう一度実行してください。",
    );
  }
}

// 名前の付け替えが成功した時点を実行の確定とする。
// 記録は付け替えの直前に読み直したものを使うので、実行の途中で保存された記録も残る。
export function commitStateFile(options: {
  root: string;
  story: string;
  token: string;
  before: Progress | null;
  after: Progress;
  bodyForNewFile: string;
}): void {
  const { root, story, token, before, after } = options;
  const path = stateFilePath(root, story);
  const latest = readStateFile(root, story);
  if (!sameProgress(before, progressOf(latest))) throw new ProgressChanged(path);

  const next: StateFile =
    latest.kind === "present"
      ? { ...latest.state, progress: after }
      : { progress: after, body: options.bodyForNewFile, newline: "\n", bom: false };
  const temp = stateTempPath(root, story, token);
  // 受講者が狭めた読み書きの権限を、書き直しの途中でも広げない。作るときから元の権限以下にし
  // (本人の読み書きだけは足す)、書き終えてから元の権限にそろえる
  const mode = latest.kind === "present" ? lstatSync(path).mode & 0o7777 : undefined;
  writeFileSync(temp, serializeStateFile(next), {
    flag: "wx",
    ...(mode === undefined ? {} : { mode: (mode & 0o777) | 0o600 }),
  });
  try {
    fault("after-state-temp-written");
    if (mode !== undefined) chmodSync(temp, mode);
    renameWithRetry(temp, path);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}
