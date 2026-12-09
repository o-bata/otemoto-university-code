import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { parseStoryList } from "../lib/story-list.ts";
import { REPO_ROOT } from "./helpers.ts";

const valid = {
  format: 1,
  stories: [
    {
      id: "compression",
      title: "ランレングス圧縮",
      version: "v1",
      stepCount: 8,
      levels: { beginner: { first: "01", last: "04" }, intermediate: { first: "05", last: "08" } },
      siteOnly: "公式サイトが足した項目",
    },
  ],
};

function withStory(change: Record<string, unknown>): string {
  return JSON.stringify({ ...valid, stories: [{ ...valid.stories[0], ...change }] });
}

describe("ストーリー一覧", () => {
  it("正しい一覧を読める。表に無い項目は読まずに通す", () => {
    const list = parseStoryList(JSON.stringify(valid));
    assert.deepEqual(list.stories[0], {
      id: "compression",
      title: "ランレングス圧縮",
      version: "v1",
      stepCount: 8,
      levels: { beginner: { first: "01", last: "04" }, intermediate: { first: "05", last: "08" } },
    });
  });

  it("リポジトリにある stories.json そのものが検査に通る", () => {
    assert.doesNotThrow(() => parseStoryList(readFileSync(join(REPO_ROOT, "stories.json"), "utf8")));
  });

  const broken: [string, string, RegExp][] = [
    ["JSON ではない", "{", /JSON として読めない/],
    ["format が違う", JSON.stringify({ ...valid, format: 2 }), /format が 1 ではない/],
    ["識別名の形が違う", withStory({ id: "Compression" }), /識別名の形/],
    ["識別名に .. を含む", withStory({ id: "../x" }), /識別名の形/],
    ["版の形が違う", withStory({ version: "1" }), /version/],
    ["stepCount が範囲の外", withStory({ stepCount: 100 }), /stepCount/],
    ["知らない難易度", withStory({ levels: { expert: { first: "01", last: "08" } } }), /知らない難易度 expert/],
    ["ステップが 2 桁ではない", withStory({ levels: { beginner: { first: "1", last: "08" } } }), /2 桁のステップ/],
    [
      "難易度の範囲にすき間がある",
      withStory({ levels: { beginner: { first: "01", last: "03" }, intermediate: { first: "05", last: "08" } } }),
      /すき間か重なり/,
    ],
    [
      "難易度の範囲が重なっている",
      withStory({ levels: { beginner: { first: "01", last: "05" }, intermediate: { first: "05", last: "08" } } }),
      /すき間か重なり/,
    ],
    ["難易度の範囲が stepCount を超える", withStory({ levels: { beginner: { first: "01", last: "09" } } }), /stepCount\(8\)で終わっていない/],
    ["難易度の範囲が 01 から始まらない", withStory({ levels: { beginner: { first: "02", last: "08" } } }), /01 から始まっていない/],
    ["難易度が 1 つも無い", withStory({ levels: {} }), /難易度が 1 つも無い/],
    [
      "識別名が重なっている",
      JSON.stringify({ ...valid, stories: [valid.stories[0], valid.stories[0]] }),
      /重なっている/,
    ],
  ];
  for (const [name, text, message] of broken) {
    it(`${name}: 一覧の不備として止まる`, () => {
      assert.throws(() => parseStoryList(text), message);
    });
  }
});
