import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { toRecord } from "../lib/json.ts";
import { STORY_LIST_FILE, parseStoryList } from "../lib/story-list.ts";
import type { StoryEntry } from "../lib/story-list.ts";
import { parseStep, stepFromNumber, stepNumber } from "../lib/step.ts";
import type { Step } from "../lib/step.ts";
import { REPO_ROOT } from "./helpers.ts";

type GuideFile = { name: string; firstLine: string };
type GuideLine = { path: string; line: string };

type GuideRead =
  | { kind: "ok"; guide: GuideLine; title: string }
  | { kind: "missing" }
  | { kind: "duplicate"; guides: GuideLine[] }
  | { kind: "malformed"; guide: GuideLine }
  | { kind: "noFolder" };

type TitleRead = { kind: "ok"; title: string } | { kind: "missing" } | { kind: "invalid"; value: unknown };

const GUIDE_NAME = /^(\d{2})-.+\.md$/;
// 見出しからは番号と残りを分けるだけにする。タイトルが 1 行かは titleText だけが決める
const GUIDE_HEADING = /^# ステップ (\d{2}) /;
const TITLE_RULE = "前後に空白の無い、空でない 1 行の文字列";
// JavaScript の行の区切り。正規表現の . もこれらに合わない
const LINE_BREAK = /[\n\r\u2028\u2029]/;

// 一覧の値もガイドのタイトルも、この 1 つの条件で確かめる。どちらかを写す元として案内する前に通す
function titleText(value: unknown): string | undefined {
  if (typeof value !== "string" || value === "" || value !== value.trim() || LINE_BREAK.test(value)) return undefined;
  return value;
}

// ファイルから取った値は、どの文でも JSON の文字列で書く。空白や " が見え、そのまま stories.json に貼れる。
// JSON.stringify は U+2028 と U+2029 をそのまま出して見えないので、JSON のエスケープで書く
function quoted(value: unknown): string {
  return (JSON.stringify(value) ?? String(value)).replace(/[\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16)}`);
}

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
  const lines = guides
    .filter((guide) => guideStep(guide.name) === step)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((guide) => ({ path: guidePath(storyId, guide.name), line: guide.firstLine }));
  const [only, ...rest] = lines;
  if (!only) return { kind: "missing" };
  if (rest.length > 0) return { kind: "duplicate", guides: lines };
  const heading = GUIDE_HEADING.exec(only.line);
  const title = heading?.[1] === step ? titleText(only.line.slice(heading[0].length)) : undefined;
  return title === undefined ? { kind: "malformed", guide: only } : { kind: "ok", guide: only, title };
}

function readTitle(titles: Record<string, unknown>, step: Step): TitleRead {
  if (!(step in titles)) return { kind: "missing" };
  const title = titleText(titles[step]);
  return title === undefined ? { kind: "invalid", value: titles[step] } : { kind: "ok", title };
}

function sentences(...parts: (string | undefined)[]): string {
  return parts.filter((part) => part !== undefined).join("。");
}

function firstLineOf(guide: GuideLine): string {
  return `${guide.path} の 1 行目は ${quoted(guide.line)}`;
}

function listedTitle(step: Step, title: TitleRead): string | undefined {
  return title.kind === "ok" ? `stories.json の ${quoted(step)} は ${quoted(title.title)} です` : undefined;
}

function guideProblem(story: StoryEntry, step: Step, guide: GuideRead, title: TitleRead): string | undefined {
  const listed = listedTitle(step, title);
  switch (guide.kind) {
    case "missing":
      return sentences(
        `${story.id} のステップ ${step} のステップガイド(${guidePath(story.id, `${step}-*.md`)})がありません`,
        listed,
        "このステップのステップガイドを戻してください",
      );
    case "duplicate":
      return sentences(
        `${story.id} のステップ ${step} のステップガイドが ${guide.guides.length} 枚あります: ${guide.guides.map(firstLineOf).join("、")}`,
        listed,
        "1 枚にしてください",
      );
    case "malformed":
      return sentences(
        `${firstLineOf(guide.guide)} で、「# ステップ ${step} <タイトル>」の形ではありません(タイトルは${TITLE_RULE}にします)`,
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
      return sentences(`${story.id} の stepTitles に ${key} がありません`, `${firstLineOf(guide.guide)} です`, `${key}: ${quoted(guide.title)} を足してください`);
    case "invalid":
      return sentences(
        `${story.id} の stepTitles の ${key} は、${TITLE_RULE}にしてください(いまの値: ${quoted(title.value)})`,
        guide.kind === "ok" ? `${guide.guide.path} の 1 行目のタイトルは ${quoted(guide.title)} です` : undefined,
      );
    case "ok":
      if (guide.kind !== "ok" || guide.title === title.title) return undefined;
      return sentences(
        `${story.id} のステップ ${step} のタイトルが違います`,
        listedTitle(step, title),
        `${firstLineOf(guide.guide)} です`,
        "stories.json をステップガイドに合わせてください(タイトルを変えるときは両方を直す)",
      );
  }
}

// stories.json の stepTitles とステップガイドの 1 行目を照らし、直すことを文で返す。
// guides は guides/<識別名>/ のステップガイドのファイル名と 1 行目。フォルダが無ければ undefined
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

// 読むのは「<2 桁の番号>-<名前>.md」のファイルだけ。ほかの名前のファイルやフォルダは開かない。
// 1 行目はファイルの改行(LF と CRLF)で切る。行に残ったほかの区切りは titleText が不正にする
function readGuides(folder: string): GuideFile[] | undefined {
  let entries;
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
  return entries
    .filter((entry) => entry.isFile() && guideStep(entry.name) !== undefined)
    .map((entry) => ({ name: entry.name, firstLine: readFileSync(join(folder, entry.name), "utf8").split(/\r?\n/)[0] ?? "" }));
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

// 作者が出力から文をそのまま写せるよう、返った文を 1 行ずつ、エスケープし直さずに出す
function assertNoProblems(problems: readonly string[]): void {
  if (problems.length > 0) assert.fail(problems.join("\n"));
}

function failureMessage(problems: readonly string[]): string {
  try {
    assertNoProblems(problems);
  } catch (error) {
    if (error instanceof assert.AssertionError) return error.message;
    throw error;
  }
  return assert.fail("直すことが無く、失敗のメッセージが出ませんでした");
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
      assertNoProblems(checkStepTitles(story, rawStepTitles(listText, story.id), readGuides(join(REPO_ROOT, "guides", story.id))));
    }
  });

  it("正しい組なら直すことは無い", () => {
    assert.deepEqual(checkStepTitles(COMPRESSION, TITLES, GUIDES), []);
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
      'compression の stepTitles に "00" がありません。guides/compression/00-picture.md の 1 行目は "# ステップ 00 白黒の絵は何バイト?" です。"00": "白黒の絵は何バイト?" を足してください',
    );
    assert.equal(
      problems[4],
      'compression の stepTitles に "03" がありません。guides/compression/03-rotate.md の 1 行目は "# ステップ 03 絵を 90 度回すと、大きさはどうなる?" です。"03": "絵を 90 度回すと、大きさはどうなる?" を足してください',
    );
  });

  it("失敗のメッセージから写した値は、\" を含むタイトルでもそのまま JSON として読める", () => {
    const title = '"あ"を描く';
    const message = failureMessage(
      checkStepTitles(COMPRESSION, titlesWithout("02"), replaceGuide("02-decompress.md", `# ステップ 02 ${title}`)),
    );
    const pair = /です。(.*) を足してください$/m.exec(message)?.[1];
    assert.deepEqual(JSON.parse(`{${pair ?? ""}}`), { "02": title });
  });

  it("失敗のメッセージでは、行の区切り U+2028 と U+2029 も見える形で出る", () => {
    const message = failureMessage(
      checkStepTitles(COMPRESSION, { ...TITLES, "02": "縮めた絵を\u2028戻す" }, replaceGuide("02-decompress.md", "# ステップ 02 縮めた絵を\u2029戻す")),
    );
    assert.doesNotMatch(message, /[\u2028\u2029]/);
    assert.match(message, /"縮めた絵を\\u2028戻す"/);
    assert.match(message, /"# ステップ 02 縮めた絵を\\u2029戻す"/);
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
        'compression の stepTitles に "00" がありません。guides/compression/00-picture.md の 1 行目は "# ステップ 00 白黒の絵は何バイト?" です。"00": "白黒の絵は何バイト?" を足してください',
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
        'compression の stepTitles に "02" がありません。guides/compression/02-decompress.md の 1 行目は "# ステップ 02 縮めた絵を、1 画素も違わずに戻す" です。"02": "縮めた絵を、1 画素も違わずに戻す" を足してください',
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
        'compression の stepTitles の "02" は、前後に空白の無い、空でない 1 行の文字列にしてください(いまの値: "縮めた絵を戻す ")。guides/compression/02-decompress.md の 1 行目のタイトルは "縮めた絵を、1 画素も違わずに戻す" です',
      ],
    ],
    [
      "タイトルが文字列でない",
      { ...TITLES, "02": 2 },
      withoutGuide("02-decompress.md"),
      [
        "compression のステップ 02 のステップガイド(guides/compression/02-*.md)がありません。このステップのステップガイドを戻してください",
        'compression の stepTitles の "02" は、前後に空白の無い、空でない 1 行の文字列にしてください(いまの値: 2)',
      ],
    ],
    [
      "タイトルが 2 行ある",
      { ...TITLES, "02": "縮めた絵を\n戻す" },
      GUIDES,
      [
        'compression の stepTitles の "02" は、前後に空白の無い、空でない 1 行の文字列にしてください(いまの値: "縮めた絵を\\n戻す")。guides/compression/02-decompress.md の 1 行目のタイトルは "縮めた絵を、1 画素も違わずに戻す" です',
      ],
    ],
    [
      "タイトルに U+2028 がある(一覧)",
      { ...TITLES, "02": "縮めた絵を\u2028戻す" },
      GUIDES,
      [
        'compression の stepTitles の "02" は、前後に空白の無い、空でない 1 行の文字列にしてください(いまの値: "縮めた絵を\\u2028戻す")。guides/compression/02-decompress.md の 1 行目のタイトルは "縮めた絵を、1 画素も違わずに戻す" です',
      ],
    ],
    [
      "タイトルに U+2028 がある(ガイド)",
      TITLES,
      replaceGuide("02-decompress.md", "# ステップ 02 縮めた絵を\u2028戻す"),
      [
        'guides/compression/02-decompress.md の 1 行目は "# ステップ 02 縮めた絵を\\u2028戻す" で、「# ステップ 02 <タイトル>」の形ではありません(タイトルは前後に空白の無い、空でない 1 行の文字列にします)。stories.json の "02" は "縮めた絵を、1 画素も違わずに戻す" です',
      ],
    ],
    [
      "ガイドのタイトルの後ろに空白がある(一覧は正しい)",
      TITLES,
      replaceGuide("02-decompress.md", "# ステップ 02 縮めた絵を、1 画素も違わずに戻す "),
      [
        'guides/compression/02-decompress.md の 1 行目は "# ステップ 02 縮めた絵を、1 画素も違わずに戻す " で、「# ステップ 02 <タイトル>」の形ではありません(タイトルは前後に空白の無い、空でない 1 行の文字列にします)。stories.json の "02" は "縮めた絵を、1 画素も違わずに戻す" です',
      ],
    ],
    [
      "ガイドのタイトルの後ろに空白があり、一覧にタイトルが無い",
      titlesWithout("02"),
      replaceGuide("02-decompress.md", "# ステップ 02 縮めた絵を、1 画素も違わずに戻す "),
      [
        'guides/compression/02-decompress.md の 1 行目は "# ステップ 02 縮めた絵を、1 画素も違わずに戻す " で、「# ステップ 02 <タイトル>」の形ではありません(タイトルは前後に空白の無い、空でない 1 行の文字列にします)',
        'compression の stepTitles に "02" がありません。写す元のステップガイドも読めないので、先にステップガイドを直してください(ステップガイドの文は別に出ます)',
      ],
    ],
    [
      "ステップガイドが 2 枚ある",
      TITLES,
      guidesWith((guides) => [...guides, { name: "02-copy.md", firstLine: "# ステップ 02 別のタイトル" }]),
      [
        'compression のステップ 02 のステップガイドが 2 枚あります: guides/compression/02-copy.md の 1 行目は "# ステップ 02 別のタイトル"、guides/compression/02-decompress.md の 1 行目は "# ステップ 02 縮めた絵を、1 画素も違わずに戻す"。stories.json の "02" は "縮めた絵を、1 画素も違わずに戻す" です。1 枚にしてください',
      ],
    ],
    [
      "1 行目の形が違う",
      TITLES,
      replaceGuide("02-decompress.md", "# 縮めた絵を戻す"),
      [
        'guides/compression/02-decompress.md の 1 行目は "# 縮めた絵を戻す" で、「# ステップ 02 <タイトル>」の形ではありません(タイトルは前後に空白の無い、空でない 1 行の文字列にします)。stories.json の "02" は "縮めた絵を、1 画素も違わずに戻す" です',
      ],
    ],
    [
      "1 行目の番号がファイル名と違う",
      TITLES,
      replaceGuide("02-decompress.md", "# ステップ 03 縮めた絵を、1 画素も違わずに戻す"),
      [
        'guides/compression/02-decompress.md の 1 行目は "# ステップ 03 縮めた絵を、1 画素も違わずに戻す" で、「# ステップ 02 <タイトル>」の形ではありません(タイトルは前後に空白の無い、空でない 1 行の文字列にします)。stories.json の "02" は "縮めた絵を、1 画素も違わずに戻す" です',
      ],
    ],
    [
      "タイトルが違う",
      { ...TITLES, "02": "縮めた絵を戻す" },
      GUIDES,
      [
        'compression のステップ 02 のタイトルが違います。stories.json の "02" は "縮めた絵を戻す" です。guides/compression/02-decompress.md の 1 行目は "# ステップ 02 縮めた絵を、1 画素も違わずに戻す" です。stories.json をステップガイドに合わせてください(タイトルを変えるときは両方を直す)',
      ],
    ],
    [
      "全角と半角の「?」は別の文字として扱う",
      { ...TITLES, "00": "白黒の絵は何バイト？" },
      GUIDES,
      [
        'compression のステップ 00 のタイトルが違います。stories.json の "00" は "白黒の絵は何バイト？" です。guides/compression/00-picture.md の 1 行目は "# ステップ 00 白黒の絵は何バイト?" です。stories.json をステップガイドに合わせてください(タイトルを変えるときは両方を直す)',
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

describe("ステップガイドの読み込み", () => {
  it("番号の形の .md ファイルだけを読み、ほかのファイルとフォルダは開かない", () => {
    const folder = mkdtempSync(join(tmpdir(), "step-titles-"));
    try {
      writeFileSync(join(folder, "00-picture.md"), "# ステップ 00 白黒の絵は何バイト?\r\n\r\n本文\n");
      writeFileSync(join(folder, "README.md"), "# 圧縮のガイド\n");
      mkdirSync(join(folder, "notes.md"));
      writeFileSync(join(folder, "notes.md", "note.txt"), "メモ\n");
      mkdirSync(join(folder, "01-draft.md"));
      assert.deepEqual(readGuides(folder), [{ name: "00-picture.md", firstLine: "# ステップ 00 白黒の絵は何バイト?" }]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("フォルダが無ければ undefined を返す", () => {
    const folder = mkdtempSync(join(tmpdir(), "step-titles-"));
    try {
      assert.equal(readGuides(join(folder, "compression")), undefined);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
