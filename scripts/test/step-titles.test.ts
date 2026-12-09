import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { toRecord } from "../lib/json.ts";
import { STORY_LIST_FILE, parseStoryList } from "../lib/story-list.ts";
import type { StoryEntry } from "../lib/story-list.ts";
import { parseStep, stepFromNumber, stepNumber } from "../lib/step.ts";
import type { Step } from "../lib/step.ts";
import { REPO_ROOT } from "./helpers.ts";

type GuideFile = { name: string; firstLine: string };

type GuideRead =
  | { kind: "ok"; path: string; line: string; title: string }
  | { kind: "missing" }
  | { kind: "duplicate"; paths: string[] }
  | { kind: "malformed"; path: string; line: string }
  | { kind: "noFolder" };

type TitleRead = { kind: "ok"; title: string } | { kind: "missing" } | { kind: "invalid"; value: unknown };

const GUIDE_NAME = /^(\d{2})-.+\.md$/;
const GUIDE_FIRST_LINE = /^# ステップ (\d{2}) (.+)$/;

// 文の中のパスは OS によらず / でつなぐ(進行コマンドの出力と同じ)
function guidePath(storyId: string, name: string): string {
  return `guides/${storyId}/${name}`;
}

function guideStep(name: string): Step | undefined {
  const match = GUIDE_NAME.exec(name);
  return match?.[1] === undefined ? undefined : parseStep(match[1]);
}

function readGuide(storyId: string, step: Step, guides: readonly GuideFile[] | undefined): GuideRead {
  if (!guides) return { kind: "noFolder" };
  const matches = guides.filter((guide) => guideStep(guide.name) === step).sort((a, b) => a.name.localeCompare(b.name));
  const [only, ...rest] = matches;
  if (!only) return { kind: "missing" };
  if (rest.length > 0) return { kind: "duplicate", paths: matches.map((guide) => guidePath(storyId, guide.name)) };
  const path = guidePath(storyId, only.name);
  const match = GUIDE_FIRST_LINE.exec(only.firstLine);
  if (match?.[1] !== step || match[2] === undefined) return { kind: "malformed", path, line: only.firstLine };
  return { kind: "ok", path, line: only.firstLine, title: match[2] };
}

function readTitle(titles: Record<string, unknown>, step: Step): TitleRead {
  if (!(step in titles)) return { kind: "missing" };
  const value = titles[step];
  if (typeof value !== "string" || value === "" || value !== value.trim() || /[\r\n]/.test(value)) {
    return { kind: "invalid", value };
  }
  return { kind: "ok", title: value };
}

function quoted(value: unknown): string {
  return JSON.stringify(value) ?? String(value);
}

function sentences(...parts: (string | undefined)[]): string {
  return parts.filter((part) => part !== undefined).join("。");
}

function guideProblem(story: StoryEntry, step: Step, guide: GuideRead, title: TitleRead): string | undefined {
  const listed = title.kind === "ok" ? `stories.json の ${quoted(step)} は ${quoted(title.title)} です` : undefined;
  switch (guide.kind) {
    case "missing":
      return sentences(
        `${story.id} のステップ ${step} のステップガイド(${guidePath(story.id, `${step}-*.md`)})がありません`,
        listed,
        "このステップのステップガイドを戻してください",
      );
    case "duplicate":
      return `${story.id} のステップ ${step} のステップガイドが ${guide.paths.length} 枚あります: ${guide.paths.join("、")}。1 枚にしてください`;
    case "malformed":
      return sentences(
        `${guide.path} の 1 行目が「# ステップ ${step} <タイトル>」の形ではありません(いまの 1 行目: 「${guide.line}」)`,
        listed,
      );
    case "ok":
    case "noFolder":
      return undefined;
  }
}

function titleProblem(story: StoryEntry, step: Step, guide: GuideRead, title: TitleRead): string | undefined {
  const key = quoted(step);
  switch (title.kind) {
    case "missing":
      if (guide.kind !== "ok") {
        return `${story.id} の stepTitles に ${key} がありません。写す元のステップガイドも読めないので、先にステップガイドを直してください(ステップガイドの文は別に出ます)`;
      }
      return `${story.id} の stepTitles に ${key} がありません。${guide.path} の 1 行目「${guide.line}」から、${key}: ${quoted(guide.title)} を足してください`;
    case "invalid":
      return sentences(
        `${story.id} の stepTitles の ${key} は、前後に空白の無い 1 行の文字列にしてください(いまの値: ${quoted(title.value)})`,
        guide.kind === "ok" ? `${guide.path} の 1 行目のタイトルは ${quoted(guide.title)} です` : undefined,
      );
    case "ok":
      if (guide.kind !== "ok" || guide.title === title.title) return undefined;
      return `${story.id} のステップ ${step} のタイトルが違います: stories.json の ${key} は ${quoted(title.title)}、${guide.path} の 1 行目は「${guide.line}」。stories.json をステップガイドに合わせてください(タイトルを変えるときは両方を直す)`;
  }
}

// stories.json の stepTitles とステップガイドの 1 行目を照らし、直すことを文で返す。
// guides は guides/<識別名>/ の .md のファイル名と 1 行目。フォルダが無ければ undefined
function checkStepTitles(story: StoryEntry, stepTitles: unknown, guides: readonly GuideFile[] | undefined): string[] {
  const steps: Step[] = [];
  for (let number = 0; number <= story.stepCount; number++) {
    const step = stepFromNumber(number);
    if (step) steps.push(step);
  }
  const first = steps[0] ?? "00";
  const last = steps.at(-1) ?? first;
  const range = `${quoted(first)} から ${quoted(last)} まで`;

  const problems: string[] = [];
  const record = toRecord(stepTitles);
  if (stepTitles === undefined) {
    problems.push(`stories.json の ${story.id} の行に stepTitles がありません。下の文のとおり、${range}を stepTitles に書いてください`);
  } else if (!record) {
    problems.push(`stories.json の ${story.id} の stepTitles がオブジェクトではありません。下の文のとおり、${range}を書いてください`);
  }
  const titles = record ?? {};

  if (!guides) {
    problems.push(`${guidePath(story.id, "")} がありません。${first} から ${last} までのステップガイドを置いてください`);
  }
  for (const step of steps) {
    const guide = readGuide(story.id, step, guides);
    const title = readTitle(titles, step);
    for (const problem of [guideProblem(story, step, guide, title), titleProblem(story, step, guide, title)]) {
      if (problem !== undefined) problems.push(problem);
    }
  }

  const keys = Object.keys(titles).sort();
  for (const key of keys) {
    const step = parseStep(key);
    if (step && stepNumber(step) > story.stepCount) {
      problems.push(`${story.id} の stepTitles に ${quoted(key)} がありますが、stepCount は ${story.stepCount} です`);
    }
  }
  for (const guide of [...(guides ?? [])].sort((a, b) => a.name.localeCompare(b.name))) {
    const step = guideStep(guide.name);
    if (step && stepNumber(step) > story.stepCount) {
      problems.push(`${guidePath(story.id, guide.name)} がありますが、${story.id} の stepCount は ${story.stepCount} です`);
    }
  }
  for (const key of keys.filter((key) => !parseStep(key))) {
    problems.push(`${story.id} の stepTitles のキー ${quoted(key)} は、${range}の番号ではありません`);
  }
  return problems;
}

function readGuides(storyId: string): GuideFile[] | undefined {
  const folder = join(REPO_ROOT, "guides", storyId);
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
  return names
    .filter((name) => name.endsWith(".md"))
    .map((name) => ({ name, firstLine: readFileSync(join(folder, name), "utf8").split(/\r?\n/)[0] ?? "" }));
}

// parseStoryList は stepTitles を読まないので、同じ識別名の行から生の値を取る
function rawStepTitles(listText: string, storyId: string): unknown {
  const stories = toRecord(JSON.parse(listText))?.stories;
  if (!Array.isArray(stories)) return undefined;
  for (const entry of stories) {
    const record = toRecord(entry);
    if (record?.id === storyId) return record.stepTitles;
  }
  return undefined;
}

const COMPRESSION: StoryEntry = {
  id: "compression",
  title: "ランレングス圧縮",
  version: "v1",
  stepCount: 3,
  levels: { beginner: { first: "01", last: "03" } },
};

const TITLES = {
  "00": "白黒の絵は何バイト?",
  "01": "64 バイトを 16 バイトに縮める",
  "02": "縮めた絵を、1 画素も違わずに戻す",
  "03": "絵を 90 度回すと、大きさはどうなる?",
};

const GUIDES: GuideFile[] = [
  { name: "00-picture.md", firstLine: "# ステップ 00 白黒の絵は何バイト?" },
  { name: "01-compress.md", firstLine: "# ステップ 01 64 バイトを 16 バイトに縮める" },
  { name: "02-decompress.md", firstLine: "# ステップ 02 縮めた絵を、1 画素も違わずに戻す" },
  { name: "03-rotate.md", firstLine: "# ステップ 03 絵を 90 度回すと、大きさはどうなる?" },
];

function guidesWith(change: (guides: GuideFile[]) => GuideFile[]): GuideFile[] {
  return change(GUIDES.map((guide) => ({ ...guide })));
}

function withoutGuide(name: string): GuideFile[] {
  return guidesWith((guides) => guides.filter((guide) => guide.name !== name));
}

function replaceGuide(name: string, firstLine: string): GuideFile[] {
  return guidesWith((guides) => guides.map((guide) => (guide.name === name ? { name, firstLine } : guide)));
}

function titlesWithout(step: keyof typeof TITLES): Record<string, string> {
  return Object.fromEntries(Object.entries(TITLES).filter(([key]) => key !== step));
}

describe("ステップのタイトル", () => {
  it("リポジトリの stories.json とステップガイドが合う", () => {
    const listText = readFileSync(join(REPO_ROOT, STORY_LIST_FILE), "utf8");
    for (const story of parseStoryList(listText).stories) {
      assert.deepEqual(checkStepTitles(story, rawStepTitles(listText, story.id), readGuides(story.id)), [], story.id);
    }
  });

  it("正しい組なら直すことは無い。番号の形でない名前のファイルは見ない", () => {
    const guides = guidesWith((list) => [...list, { name: "README.md", firstLine: "# 圧縮のガイド" }]);
    assert.deepEqual(checkStepTitles(COMPRESSION, TITLES, guides), []);
  });

  it("stepTitles が丸ごと無いと、番号ごとに写す元と貼れる値を出す", () => {
    const problems = checkStepTitles(COMPRESSION, undefined, GUIDES);
    assert.equal(problems.length, 5);
    assert.equal(
      problems[0],
      'stories.json の compression の行に stepTitles がありません。下の文のとおり、"00" から "03" までを stepTitles に書いてください',
    );
    assert.equal(
      problems[1],
      'compression の stepTitles に "00" がありません。guides/compression/00-picture.md の 1 行目「# ステップ 00 白黒の絵は何バイト?」から、"00": "白黒の絵は何バイト?" を足してください',
    );
    assert.equal(
      problems[4],
      'compression の stepTitles に "03" がありません。guides/compression/03-rotate.md の 1 行目「# ステップ 03 絵を 90 度回すと、大きさはどうなる?」から、"03": "絵を 90 度回すと、大きさはどうなる?" を足してください',
    );
  });

  it("途中のステップガイドが 1 枚だけ無いと、そのステップガイドを戻す文だけを出す", () => {
    assert.deepEqual(checkStepTitles(COMPRESSION, TITLES, withoutGuide("02-decompress.md")), [
      'compression のステップ 02 のステップガイド(guides/compression/02-*.md)がありません。stories.json の "02" は "縮めた絵を、1 画素も違わずに戻す" です。このステップのステップガイドを戻してください',
    ]);
  });

  const cases: [string, unknown, GuideFile[] | undefined, string[]][] = [
    [
      "stepTitles がオブジェクトでない",
      ["白黒の絵は何バイト?"],
      GUIDES.slice(0, 1),
      [
        'stories.json の compression の stepTitles がオブジェクトではありません。下の文のとおり、"00" から "03" までを書いてください',
        'compression の stepTitles に "00" がありません。guides/compression/00-picture.md の 1 行目「# ステップ 00 白黒の絵は何バイト?」から、"00": "白黒の絵は何バイト?" を足してください',
        "compression のステップ 01 のステップガイド(guides/compression/01-*.md)がありません。このステップのステップガイドを戻してください",
        'compression の stepTitles に "01" がありません。写す元のステップガイドも読めないので、先にステップガイドを直してください(ステップガイドの文は別に出ます)',
        "compression のステップ 02 のステップガイド(guides/compression/02-*.md)がありません。このステップのステップガイドを戻してください",
        'compression の stepTitles に "02" がありません。写す元のステップガイドも読めないので、先にステップガイドを直してください(ステップガイドの文は別に出ます)',
        "compression のステップ 03 のステップガイド(guides/compression/03-*.md)がありません。このステップのステップガイドを戻してください",
        'compression の stepTitles に "03" がありません。写す元のステップガイドも読めないので、先にステップガイドを直してください(ステップガイドの文は別に出ます)',
      ],
    ],
    [
      "タイトルが無い(ステップガイドは正しい)",
      titlesWithout("02"),
      GUIDES,
      [
        'compression の stepTitles に "02" がありません。guides/compression/02-decompress.md の 1 行目「# ステップ 02 縮めた絵を、1 画素も違わずに戻す」から、"02": "縮めた絵を、1 画素も違わずに戻す" を足してください',
      ],
    ],
    [
      "タイトルが無い(ステップガイドも無い)",
      titlesWithout("02"),
      withoutGuide("02-decompress.md"),
      [
        "compression のステップ 02 のステップガイド(guides/compression/02-*.md)がありません。このステップのステップガイドを戻してください",
        'compression の stepTitles に "02" がありません。写す元のステップガイドも読めないので、先にステップガイドを直してください(ステップガイドの文は別に出ます)',
      ],
    ],
    [
      "タイトルの後ろに空白がある",
      { ...TITLES, "02": "縮めた絵を戻す " },
      GUIDES,
      [
        'compression の stepTitles の "02" は、前後に空白の無い 1 行の文字列にしてください(いまの値: "縮めた絵を戻す ")。guides/compression/02-decompress.md の 1 行目のタイトルは "縮めた絵を、1 画素も違わずに戻す" です',
      ],
    ],
    [
      "タイトルが文字列でない",
      { ...TITLES, "02": 2 },
      withoutGuide("02-decompress.md"),
      [
        "compression のステップ 02 のステップガイド(guides/compression/02-*.md)がありません。このステップのステップガイドを戻してください",
        'compression の stepTitles の "02" は、前後に空白の無い 1 行の文字列にしてください(いまの値: 2)',
      ],
    ],
    [
      "タイトルが 2 行ある",
      { ...TITLES, "02": "縮めた絵を\n戻す" },
      GUIDES,
      [
        'compression の stepTitles の "02" は、前後に空白の無い 1 行の文字列にしてください(いまの値: "縮めた絵を\\n戻す")。guides/compression/02-decompress.md の 1 行目のタイトルは "縮めた絵を、1 画素も違わずに戻す" です',
      ],
    ],
    [
      "ステップガイドが 2 枚ある",
      TITLES,
      guidesWith((guides) => [...guides, { name: "02-extra.md", firstLine: "# ステップ 02 縮めた絵を、1 画素も違わずに戻す" }]),
      [
        "compression のステップ 02 のステップガイドが 2 枚あります: guides/compression/02-decompress.md、guides/compression/02-extra.md。1 枚にしてください",
      ],
    ],
    [
      "1 行目の形が違う",
      TITLES,
      replaceGuide("02-decompress.md", "# 縮めた絵を戻す"),
      [
        'guides/compression/02-decompress.md の 1 行目が「# ステップ 02 <タイトル>」の形ではありません(いまの 1 行目: 「# 縮めた絵を戻す」)。stories.json の "02" は "縮めた絵を、1 画素も違わずに戻す" です',
      ],
    ],
    [
      "1 行目の番号がファイル名と違う",
      TITLES,
      replaceGuide("02-decompress.md", "# ステップ 03 縮めた絵を、1 画素も違わずに戻す"),
      [
        'guides/compression/02-decompress.md の 1 行目が「# ステップ 02 <タイトル>」の形ではありません(いまの 1 行目: 「# ステップ 03 縮めた絵を、1 画素も違わずに戻す」)。stories.json の "02" は "縮めた絵を、1 画素も違わずに戻す" です',
      ],
    ],
    [
      "タイトルが違う",
      { ...TITLES, "02": "縮めた絵を戻す" },
      GUIDES,
      [
        'compression のステップ 02 のタイトルが違います: stories.json の "02" は "縮めた絵を戻す"、guides/compression/02-decompress.md の 1 行目は「# ステップ 02 縮めた絵を、1 画素も違わずに戻す」。stories.json をステップガイドに合わせてください(タイトルを変えるときは両方を直す)',
      ],
    ],
    [
      "全角と半角の「?」は別の文字として扱う",
      { ...TITLES, "00": "白黒の絵は何バイト？" },
      GUIDES,
      [
        'compression のステップ 00 のタイトルが違います: stories.json の "00" は "白黒の絵は何バイト？"、guides/compression/00-picture.md の 1 行目は「# ステップ 00 白黒の絵は何バイト?」。stories.json をステップガイドに合わせてください(タイトルを変えるときは両方を直す)',
      ],
    ],
    [
      "guides/<識別名>/ が無い",
      TITLES,
      undefined,
      ["guides/compression/ がありません。00 から 03 までのステップガイドを置いてください"],
    ],
    [
      "stepCount より後ろのキーと、番号でないキー",
      { ...TITLES, "04": "おまけ", "4": "おまけ" },
      GUIDES,
      [
        'compression の stepTitles に "04" がありますが、stepCount は 3 です',
        'compression の stepTitles のキー "4" は、"00" から "03" までの番号ではありません',
      ],
    ],
    [
      "stepCount より後ろのステップガイド",
      TITLES,
      guidesWith((guides) => [...guides, { name: "04-extra.md", firstLine: "# ステップ 04 おまけ" }]),
      ["guides/compression/04-extra.md がありますが、compression の stepCount は 3 です"],
    ],
  ];
  for (const [name, stepTitles, guides, expected] of cases) {
    it(`${name}: 直すことを文で返す`, () => {
      assert.deepEqual(checkStepTitles(COMPRESSION, stepTitles, guides), expected);
    });
  }
});
