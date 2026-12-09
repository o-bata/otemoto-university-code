import { readFileSync } from "node:fs";
import { join } from "node:path";
import { toRecord } from "./json.ts";
import { isVersion, parseStep, stepFromNumber, stepNumber } from "./step.ts";
import type { Step } from "./step.ts";
import { StopError, errorCode } from "./stop.ts";

export type Level = "beginner" | "intermediate" | "advanced";
export type StepRange = { first: Step; last: Step };

export type StoryEntry = {
  id: string;
  title: string;
  version: string;
  stepCount: number;
  levels: Partial<Record<Level, StepRange>>;
};
export type StoryList = { format: 1; stories: StoryEntry[] };

export const STORY_LIST_FILE = "stories.json";
export const STORY_ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// 難易度の範囲は入門、中級、上級の順につながる
const LEVEL_RANK: Record<Level, number> = { beginner: 1, intermediate: 2, advanced: 3 };
const LEVEL_BY_TEXT = new Map<string, Level>([
  ["beginner", "beginner"],
  ["intermediate", "intermediate"],
  ["advanced", "advanced"],
]);
export const LEVEL_LABEL: Record<Level, string> = { beginner: "入門", intermediate: "中級", advanced: "上級" };

export function parseLevel(text: string): Level | undefined {
  return LEVEL_BY_TEXT.get(text);
}

export function sortedLevels(levels: Partial<Record<Level, StepRange>>): Level[] {
  const present: Level[] = [];
  for (const level of LEVEL_BY_TEXT.values()) {
    if (levels[level]) present.push(level);
  }
  return present.sort((a, b) => LEVEL_RANK[a] - LEVEL_RANK[b]);
}

class ListProblem extends Error {}

function readStepField(value: unknown, where: string): Step {
  const step = typeof value === "string" ? parseStep(value) : undefined;
  if (!step) throw new ListProblem(`${where} が 2 桁のステップ("00"〜"99")ではない`);
  return step;
}

function readEntry(value: unknown, index: number): StoryEntry {
  const where = `stories[${index}]`;
  const record = toRecord(value);
  if (!record) throw new ListProblem(`${where} がオブジェクトではない`);
  const { id, title, version, stepCount } = record;
  const levels = toRecord(record.levels);
  if (typeof id !== "string" || !STORY_ID_PATTERN.test(id)) {
    throw new ListProblem(`${where}.id が識別名の形(小文字の英数字とハイフン)ではない`);
  }
  if (typeof title !== "string" || title.trim() === "") throw new ListProblem(`${id} の title が空か文字列ではない`);
  if (typeof version !== "string" || !isVersion(version)) {
    throw new ListProblem(`${id} の version が v と 1 以上の数字ではない`);
  }
  if (typeof stepCount !== "number" || !Number.isInteger(stepCount) || stepCount < 1 || stepCount > 99) {
    throw new ListProblem(`${id} の stepCount が 1〜99 の整数ではない`);
  }
  if (!levels) throw new ListProblem(`${id} の levels がオブジェクトではない`);

  const ranges: Partial<Record<Level, StepRange>> = {};
  for (const [key, rangeValue] of Object.entries(levels)) {
    const level = parseLevel(key);
    if (!level) throw new ListProblem(`${id} の levels に知らない難易度 ${key} がある`);
    const range = toRecord(rangeValue);
    if (!range) throw new ListProblem(`${id} の levels.${key} がオブジェクトではない`);
    ranges[level] = {
      first: readStepField(range.first, `${id} の levels.${key}.first`),
      last: readStepField(range.last, `${id} の levels.${key}.last`),
    };
  }

  const order = sortedLevels(ranges);
  if (order.length === 0) throw new ListProblem(`${id} の levels に難易度が 1 つも無い`);
  let expectedFirst = 1;
  for (const level of order) {
    const range = ranges[level];
    if (!range) continue;
    if (stepNumber(range.first) !== expectedFirst) {
      throw new ListProblem(
        `${id} の levels.${level} が ${stepFromNumber(expectedFirst) ?? expectedFirst} から始まっていない(すき間か重なりがある)`,
      );
    }
    if (stepNumber(range.last) < stepNumber(range.first)) {
      throw new ListProblem(`${id} の levels.${level} の last が first より前にある`);
    }
    expectedFirst = stepNumber(range.last) + 1;
  }
  if (expectedFirst - 1 !== stepCount) {
    throw new ListProblem(`${id} の難易度の範囲が stepCount(${stepCount})で終わっていない`);
  }

  return { id, title, version, stepCount, levels: ranges };
}

export function parseStoryList(text: string): StoryList {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ListProblem("JSON として読めない");
  }
  const record = toRecord(value);
  if (!record) throw new ListProblem("一覧がオブジェクトではない");
  if (record.format !== 1) throw new ListProblem("format が 1 ではない");
  if (!Array.isArray(record.stories)) throw new ListProblem("stories が配列ではない");

  const stories = record.stories.map((entry, index) => readEntry(entry, index));
  const seen = new Set<string>();
  for (const story of stories) {
    if (seen.has(story.id)) throw new ListProblem(`識別名 ${story.id} が重なっている`);
    seen.add(story.id);
  }
  return { format: 1, stories };
}

export function readStoryList(root: string): StoryList {
  const path = join(root, STORY_LIST_FILE);
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    throw new StopError(
      `一覧の不備: ${STORY_LIST_FILE} を読めません(${errorCode(error) ?? "読み込みの失敗"})。`,
      "main を pull し直してください。直らなければ運営に知らせてください。",
    );
  }
  try {
    return parseStoryList(text);
  } catch (error) {
    if (error instanceof ListProblem) {
      throw new StopError(
        `一覧の不備: ${STORY_LIST_FILE} の ${error.message}。`,
        "main を pull し直してください。直らなければ運営に知らせてください。",
      );
    }
    throw error;
  }
}

export function describeStories(list: StoryList): string {
  if (list.stories.length === 0) return "  (いま選べるストーリーはありません)";
  return list.stories.map((story) => `  ${story.id}  ${story.title}`).join("\n");
}

export function findStory(list: StoryList, id: string): StoryEntry {
  const story = list.stories.find((entry) => entry.id === id);
  if (!story) {
    throw new StopError(
      `識別名 ${id} は一覧にありません。`,
      `次の識別名から選んでください。\n${describeStories(list)}`,
    );
  }
  return story;
}
