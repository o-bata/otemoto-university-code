import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { LEVEL_LABEL, parseStoryList, sortedLevels } from "../lib/story-list.ts";
import type { StoryEntry, StoryList } from "../lib/story-list.ts";
import { REPO_ROOT } from "./helpers.ts";

const TABLE_HEADING = "## ストーリー一覧";
const COLUMNS = { id: "識別名", title: "題名", levels: "難易度" } as const;
const COLUMN_KEYS = ["id", "title", "levels"] as const;
// Antigravity が 1 つのファイルから読む上限(https://antigravity.google/docs/rules/)
const AGENTS_MAX_BYTES = 24_000;
const MESSAGES_FILE = "docs/assistant-messages.md";

function levelsText(story: StoryEntry): string {
  return sortedLevels(story.levels)
    .map((level) => {
      const range = story.levels[level];
      return range ? `${LEVEL_LABEL[level]} ${range.first}〜${range.last}` : "";
    })
    .join("、");
}

// セルの値は GitHub での表示どおりにする(表の中で書いた \| は | として出る)
function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replaceAll("\\|", "|"));
}

function isDelimiterRow(line: string, columnCount: number): boolean {
  const row = cells(line);
  return row.length === columnCount && row.every((cell) => /^:?-+:?$/.test(cell));
}

function tableUnderHeading(readme: string): string[] | undefined {
  const lines = readme.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === TABLE_HEADING);
  if (start < 0) return undefined;
  const section: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,2} /.test(line)) break;
    section.push(line);
  }
  const first = section.findIndex((line) => line.trim().startsWith("|"));
  if (first < 0) return undefined;
  const table: string[] = [];
  for (const line of section.slice(first)) {
    if (!line.trim().startsWith("|")) break;
    table.push(line);
  }
  return table;
}

// README の表と stories.json を照らし、直すことを文で返す。並び順は照らさない
function checkReadmeTable(readme: string, list: StoryList): string[] {
  const table = tableUnderHeading(readme);
  if (!table || table.length < 2) return [`README の「${TABLE_HEADING}」の下に表がありません`];
  const header = cells(table[0] ?? "");
  const index = {
    id: header.indexOf(COLUMNS.id),
    title: header.indexOf(COLUMNS.title),
    levels: header.indexOf(COLUMNS.levels),
  };
  if (!isDelimiterRow(table[1] ?? "", header.length)) {
    return [`README の表の 2 行目が、見出しと同じ列の数の区切り行(| --- | --- | のような行)ではありません`];
  }
  const missingColumns = COLUMN_KEYS.filter((key) => index[key] < 0).map((key) => `README の表に「${COLUMNS[key]}」の列がありません`);
  if (missingColumns.length > 0) return missingColumns;

  const problems: string[] = [];
  const rows = new Map<string, string[]>();
  for (const line of table.slice(2)) {
    const row = cells(line);
    const id = (row[index.id] ?? "").replace(/^`(.*)`$/, "$1");
    if (rows.has(id)) {
      problems.push(`README の表に ${id} の行が 2 つあります`);
      continue;
    }
    rows.set(id, row);
  }

  const listed = new Set(list.stories.map((story) => story.id));
  for (const id of rows.keys()) {
    if (!listed.has(id)) problems.push(`README の表に ${id} の行がありますが、stories.json にはありません`);
  }
  for (const story of list.stories) {
    const row = rows.get(story.id);
    if (!row) {
      problems.push(`README の表に ${story.id} の行がありません(stories.json にはあります)`);
      continue;
    }
    const title = row[index.title] ?? "";
    if (title !== story.title) {
      problems.push(`${story.id} の題名が違います: README「${title}」、stories.json「${story.title}」`);
    }
    const levels = row[index.levels] ?? "";
    const expected = levelsText(story);
    if (levels !== expected) {
      problems.push(`${story.id} の難易度が違います: README「${levels}」、stories.json から作ると「${expected}」`);
    }
  }
  return problems;
}

function readRepoFile(path: string): string {
  return readFileSync(join(REPO_ROOT, path), "utf8");
}

const COMPRESSION: StoryEntry = {
  id: "compression",
  title: "ランレングス圧縮",
  version: "v1",
  stepCount: 3,
  levels: { beginner: { first: "01", last: "03" } },
};
const FONT: StoryEntry = {
  id: "font",
  title: "文字の形",
  version: "v1",
  stepCount: 8,
  levels: { beginner: { first: "01", last: "04" }, intermediate: { first: "05", last: "08" } },
};

function readmeWith(rows: readonly string[], header = "| 識別名 | 題名 | 難易度 | できあがり |"): string {
  return ["# x", "", TABLE_HEADING, "", header, "| --- | --- | --- | --- |", ...rows, "", "## 必要なもの", ""].join("\n");
}

const compressionRow = "| `compression` | ランレングス圧縮 | 入門 01〜03 | 圧縮して戻す |";
const fontRow = "| `font` | 文字の形 | 入門 01〜04、中級 05〜08 | 字形を描く |";

describe("README の表と stories.json", () => {
  it("リポジトリの README の表が stories.json と合う", () => {
    const list = parseStoryList(readRepoFile("stories.json"));
    assert.deepEqual(checkReadmeTable(readRepoFile("README.md"), list), []);
  });

  it("行がそろっていれば誤りは無く、並び順は照らさない", () => {
    assert.deepEqual(checkReadmeTable(readmeWith([fontRow, compressionRow]), { format: 1, stories: [COMPRESSION, FONT] }), []);
  });

  it("列は見出しの名前で探す", () => {
    const readme = readmeWith(["| ランレングス圧縮 | `compression` | 圧縮して戻す | 入門 01〜03 |"], "| 題名 | 識別名 | できあがり | 難易度 |");
    assert.deepEqual(checkReadmeTable(readme, { format: 1, stories: [COMPRESSION] }), []);
  });

  it("題名の中の縦棒は、表の中の書き方(\\|)で書けば一覧と同じとみなす", () => {
    const story: StoryEntry = { ...COMPRESSION, title: "A|B" };
    const readme = readmeWith(["| `compression` | A\\|B | 入門 01〜03 | 圧縮して戻す |"], "| 識別名 | 題名 | 難易度 | できあがり |");
    assert.deepEqual(checkReadmeTable(readme, { format: 1, stories: [story] }), []);
  });

  it("区切り行は左寄せなどの印(:---:)を付けても通る", () => {
    const readme = ["# x", "", TABLE_HEADING, "", "| 識別名 | 題名 | 難易度 | できあがり |", "|:---|:---:|---:|---|", compressionRow, ""].join("\n");
    assert.deepEqual(checkReadmeTable(readme, { format: 1, stories: [COMPRESSION] }), []);
  });

  it("一覧が空なら、見出しだけの表で通る", () => {
    assert.deepEqual(checkReadmeTable(readmeWith([]), { format: 1, stories: [] }), []);
  });

  const cases: [string, string, StoryEntry[], string[]][] = [
    ["行が足りない", readmeWith([compressionRow]), [COMPRESSION, FONT], ["README の表に font の行がありません(stories.json にはあります)"]],
    ["余分な行がある", readmeWith([compressionRow, fontRow]), [COMPRESSION], ["README の表に font の行がありますが、stories.json にはありません"]],
    [
      "題名が違う",
      readmeWith(["| `compression` | ランレングスの圧縮 | 入門 01〜03 | 圧縮して戻す |"]),
      [COMPRESSION],
      ["compression の題名が違います: README「ランレングスの圧縮」、stories.json「ランレングス圧縮」"],
    ],
    [
      "難易度の範囲が違う",
      readmeWith(["| `font` | 文字の形 | 入門 01〜04 | 字形を描く |"]),
      [FONT],
      ["font の難易度が違います: README「入門 01〜04」、stories.json から作ると「入門 01〜04、中級 05〜08」"],
    ],
    ["同じ識別名が 2 行ある", readmeWith([compressionRow, compressionRow]), [COMPRESSION], ["README の表に compression の行が 2 つあります"]],
    ["表が無い", "# x\n\n## ストーリー一覧\n\nまだありません。\n", [COMPRESSION], ["README の「## ストーリー一覧」の下に表がありません"]],
    ["列が無い", readmeWith([], "| 識別名 | 名前 | 難易度 | できあがり |"), [], ["README の表に「題名」の列がありません"]],
    [
      "区切り行の代わりにストーリーの行がある",
      ["# x", "", TABLE_HEADING, "", "| 識別名 | 題名 | 難易度 | できあがり |", compressionRow, ""].join("\n"),
      [],
      ["README の表の 2 行目が、見出しと同じ列の数の区切り行(| --- | --- | のような行)ではありません"],
    ],
    [
      "区切り行の列の数が見出しと違う",
      ["# x", "", TABLE_HEADING, "", "| 識別名 | 題名 | 難易度 | できあがり |", "| --- | --- | --- |", ""].join("\n"),
      [],
      ["README の表の 2 行目が、見出しと同じ列の数の区切り行(| --- | --- | のような行)ではありません"],
    ],
  ];
  for (const [name, readme, stories, expected] of cases) {
    it(`${name}: 直すことを文で返す`, () => {
      assert.deepEqual(checkReadmeTable(readme, { format: 1, stories }), expected);
    });
  }
});

describe("AGENTS.md", () => {
  it(`${AGENTS_MAX_BYTES} バイト以下に収まっている`, () => {
    const size = Buffer.byteLength(readRepoFile("AGENTS.md"), "utf8");
    assert.ok(
      size <= AGENTS_MAX_BYTES,
      `AGENTS.md が ${size} バイトで、${AGENTS_MAX_BYTES.toLocaleString("en-US")} バイトを超えています。メッセージの形などを ${MESSAGES_FILE} に移してください`,
    );
  });

  it(`指している ${MESSAGES_FILE} がある`, () => {
    assert.ok(readRepoFile("AGENTS.md").includes(MESSAGES_FILE));
    assert.ok(existsSync(join(REPO_ROOT, MESSAGES_FILE)), `${MESSAGES_FILE} がありません`);
  });
});
