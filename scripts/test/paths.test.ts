import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { pathForDisplay } from "../lib/files.ts";
import { isTopLevelAnswer } from "../lib/repo.ts";

describe("最上位かを Git の答えで決める", () => {
  it("true の行と空の行だけなら最上位", () => {
    assert.equal(isTopLevelAnswer("true\n\n"), true);
    assert.equal(isTopLevelAnswer("true\r\n\r\n"), true);
  });

  it("最上位より下、作業ツリーの外、名前が改行で始まるフォルダは最上位ではない", () => {
    assert.equal(isTopLevelAnswer("true\nsub/\n"), false);
    assert.equal(isTopLevelAnswer("false\n\n"), false);
    // 名前が改行で始まるフォルダ(\nsub)で git rev-parse --is-inside-work-tree --show-prefix が出す答え
    assert.equal(isTopLevelAnswer("true\n\nsub/\n"), false);
  });
});

describe("出力に出すパス", () => {
  const root = resolve("repo-root");

  it("リポジトリの中は、最上位からの場所を / で区切る", () => {
    assert.equal(pathForDisplay(root, join(root, ".learning", "alpha.md")), ".learning/alpha.md");
  });

  it("リポジトリの外は、OS の書き方の絶対パスのまま出す", () => {
    const outside = resolve("elsewhere", "otemoto-progress-index-0123");
    assert.equal(pathForDisplay(root, outside), outside);
  });

  // 別のドライブでは relative が ..\ で始まらない絶対パスを返すので、同じドライブの外とは別の分かれ道を通る。
  // ドライブは文字列で書くだけで、実在しなくてよい
  it("リポジトリと別のドライブの場所も、OS の書き方の絶対パスのまま出す", { skip: process.platform === "win32" ? false : "Windows でだけ、パスにドライブがある" }, () => {
    const otherDrive = root.toUpperCase().startsWith("Z:") ? "Y:" : "Z:";
    const outside = `${otherDrive}\\Temp\\otemoto-progress-index-0123`;
    assert.equal(pathForDisplay(root, outside), outside);
  });
});
