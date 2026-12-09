import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { ALPHA, BETA, cloneOrigin, createOrigin, readProgressJson, removeTempDirs, run, writeStoryList } from "./helpers.ts";
import type { RunResult } from "./helpers.ts";

after(removeTempDirs);

// start.ts は OS の区切り文字で相対パスを出す
const ALPHA_STATE_LINE = `状態ファイル: ${join(".learning", "alpha.md")}`;

let origin: string;
before(() => {
  origin = createOrigin();
});

function ok(result: RunResult): string[] {
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trimEnd().split("\n");
}

function started(story: string, extra: readonly string[] = []): string {
  const learner = cloneOrigin(origin);
  ok(run(learner, "start", [story, ...extra]));
  return learner;
}

function nextLines(learner: string, story: string, step: string): string[] {
  return ok(run(learner, "next", [story, step]));
}

function confirmedLine(step: string, story: string, tag: string): string {
  return `${step}を確認済みにし、story/${story}/ を ${tag} に置き換えました。`;
}

// 状態ファイルを、このリポジトリが format 2 を書く前の形(format 1、級の範囲なし)に書き換える
function toFormatOne(learner: string, story: string): void {
  const path = join(learner, ".learning", `${story}.md`);
  const text = readFileSync(path, "utf8").replace('"format": 2,', '"format": 1,').replace(/^ {2}"levels": .*\n/m, "");
  writeFileSync(path, text);
}

describe("ステップの番号に級を添える", () => {
  it("始めると、いまのステップに級が付き、状態ファイルに format 2 と一覧と同じ級の範囲が入る", () => {
    const learner = cloneOrigin(origin);
    assert.deepEqual(ok(run(learner, "start", ["alpha"])), [
      "alpha/v1/00 を story/alpha/ に出しました。",
      ALPHA_STATE_LINE,
      "いまのステップ: 01(入門)",
    ]);
    const progress = readProgressJson(learner, "alpha");
    assert.equal(progress.format, 2);
    assert.deepEqual(progress.levels, ALPHA.levels);
    assert.equal(progress.currentStep, "01");
  });

  it("途中の級から始めると、開始地点のタグの名前には級を付けず、いまのステップに中級が付く", () => {
    const learner = cloneOrigin(origin);
    assert.deepEqual(ok(run(learner, "start", ["alpha", "--level", "intermediate"])), [
      "alpha/v1/02 を story/alpha/ に出しました。",
      ALPHA_STATE_LINE,
      "いまのステップ: 03(中級)",
    ]);
    assert.deepEqual(readProgressJson(learner, "alpha").levels, ALPHA.levels);
  });

  it("始め直しても format 2 と級の範囲を書く", () => {
    const learner = started("alpha");
    toFormatOne(learner, "alpha");
    ok(run(learner, "start", ["alpha", "--restart"]));
    const progress = readProgressJson(learner, "alpha");
    assert.equal(progress.format, 2);
    assert.deepEqual(progress.levels, ALPHA.levels);
  });
});

describe("級の完了", () => {
  it("入門と中級があるストーリーでは、級の最後で完了を出し、最後のステップでは完了と終えたことをこの順に出す", () => {
    const learner = started("alpha");
    assert.deepEqual(nextLines(learner, "alpha", "01"), [confirmedLine("01(入門)", "alpha", "alpha/v1/01"), "次のステップ: 02(入門)"]);
    assert.deepEqual(nextLines(learner, "alpha", "02"), [
      confirmedLine("02(入門)", "alpha", "alpha/v1/02"),
      "ここまでで入門編は完了です。",
      "次のステップ: 03(中級)",
    ]);
    assert.deepEqual(nextLines(learner, "alpha", "03"), [
      confirmedLine("03(中級)", "alpha", "alpha/v1/03"),
      "ここまでで中級編は完了です。",
      "alpha を最後のステップまで終えました。",
    ]);
    assert.deepEqual(nextLines(learner, "alpha", "03"), ["alpha(版 v1)は、最後のステップまで終えています。何も変えていません。"]);
  });

  it("入門だけのストーリーでは、最後のステップで入門編の完了と終えたことが出る", () => {
    const learner = started("beta");
    nextLines(learner, "beta", "01");
    assert.deepEqual(nextLines(learner, "beta", "02"), [
      confirmedLine("02(入門)", "beta", "beta/v1/02"),
      "ここまでで入門編は完了です。",
      "beta を最後のステップまで終えました。",
    ]);
  });

  it("中級から始めると、中級編の完了だけが出る", () => {
    const learner = started("alpha", ["--level", "intermediate"]);
    const lines = nextLines(learner, "alpha", "03");
    assert.deepEqual(lines, [
      confirmedLine("03(中級)", "alpha", "alpha/v1/03"),
      "ここまでで中級編は完了です。",
      "alpha を最後のステップまで終えました。",
    ]);
  });

  it("一覧の版と範囲が変わっても、状態ファイルの範囲で級を添え、完了を出す", () => {
    const learner = started("alpha");
    writeStoryList(learner, [
      { ...ALPHA, version: "v2", levels: { beginner: { first: "01", last: "01" }, intermediate: { first: "02", last: "03" } } },
      BETA,
    ]);
    assert.deepEqual(nextLines(learner, "alpha", "01"), [confirmedLine("01(入門)", "alpha", "alpha/v1/01"), "次のステップ: 02(入門)"]);
    assert.deepEqual(nextLines(learner, "alpha", "02"), [
      confirmedLine("02(入門)", "alpha", "alpha/v1/02"),
      "ここまでで入門編は完了です。",
      "次のステップ: 03(中級)",
    ]);
  });

  it("format 1 の状態ファイルは、一覧の版が同じなら一覧の範囲を使い、format 1 のまま書き戻す", () => {
    const learner = started("alpha");
    toFormatOne(learner, "alpha");
    assert.deepEqual(nextLines(learner, "alpha", "01"), [confirmedLine("01(入門)", "alpha", "alpha/v1/01"), "次のステップ: 02(入門)"]);
    const progress = readProgressJson(learner, "alpha");
    assert.equal(progress.format, 1);
    assert.equal("levels" in progress, false);
  });

  it("format 1 の状態ファイルは、一覧の版が違えば級を添えず、完了も出さない", () => {
    const learner = started("alpha");
    toFormatOne(learner, "alpha");
    nextLines(learner, "alpha", "01");
    writeStoryList(learner, [{ ...ALPHA, version: "v2" }, BETA]);
    assert.deepEqual(nextLines(learner, "alpha", "02"), [confirmedLine("02 ", "alpha", "alpha/v1/02"), "次のステップ: 03"]);
  });
});

describe("--recover の出力", () => {
  const stop = { OTEMOTO_PROGRESS_FAULT: "exit:after-state-renamed" };

  it("「始める」を状態ファイルを置いた後で止めて仕上げると、止まった操作の名前に続けて「始める」と同じ行を出す", () => {
    const learner = cloneOrigin(origin);
    assert.equal(run(learner, "start", ["alpha"], stop).status, 99);
    assert.deepEqual(ok(run(learner, "start", ["alpha", "--recover"])), [
      "途中で止まった「始める」を仕上げました。",
      "alpha/v1/00 を story/alpha/ に出しました。",
      ALPHA_STATE_LINE,
      "いまのステップ: 01(入門)",
    ]);
  });

  it("中級からの「始め直す」を止めて仕上げると、「始め直す」と中級のいまのステップが出て、log の件数は変わらない", () => {
    const learner = started("alpha");
    assert.equal(run(learner, "start", ["alpha", "--level", "intermediate", "--restart"], stop).status, 99);
    const logBefore = readProgressJson(learner, "alpha").log;
    assert.deepEqual(ok(run(learner, "start", ["alpha", "--recover"])), [
      "途中で止まった「始め直す」を仕上げました。",
      "alpha/v1/02 を story/alpha/ に出しました。",
      ALPHA_STATE_LINE,
      "いまのステップ: 03(中級)",
    ]);
    assert.deepEqual(readProgressJson(learner, "alpha").log, logBefore);
  });

  it("級の最後の「次へ」を止めて仕上げると、級の完了も出し、消せなかったものの行は出さない", () => {
    const learner = started("alpha");
    nextLines(learner, "alpha", "01");
    assert.equal(run(learner, "next", ["alpha", "02"], stop).status, 99);
    assert.deepEqual(ok(run(learner, "start", ["alpha", "--recover"])), [
      "途中で止まった「次へ」を仕上げました。",
      confirmedLine("02(入門)", "alpha", "alpha/v1/02"),
      "ここまでで入門編は完了です。",
      "次のステップ: 03(中級)",
    ]);
  });

  it("「次へ」を状態ファイルを置く前に止めて戻すと、止まった操作の名前と級の付いたいまのステップを出し、級の完了は出さない", () => {
    const learner = started("alpha");
    nextLines(learner, "alpha", "01");
    assert.equal(run(learner, "next", ["alpha", "02"], { OTEMOTO_PROGRESS_FAULT: "exit:after-new-written" }).status, 99);
    assert.deepEqual(ok(run(learner, "start", ["alpha", "--recover"])), [
      "途中で止まった「次へ」を、実行の前に戻しました。",
      "いまのステップ: 02(入門)",
    ]);
  });

  it("最初の「始める」を止めて戻すと、まだ始めていないと出る", () => {
    const learner = cloneOrigin(origin);
    assert.equal(run(learner, "start", ["alpha"], { OTEMOTO_PROGRESS_FAULT: "exit:after-new-written" }).status, 99);
    assert.deepEqual(ok(run(learner, "start", ["alpha", "--recover"])), [
      "途中で止まった「始める」を、実行の前に戻しました。",
      "いまのステップ: なし(まだ始めていません)",
    ]);
  });
});
