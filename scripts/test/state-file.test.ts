import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import {
  NewerStateFormat,
  ProgressChanged,
  commitStateFile,
  formatProgress,
  parseStateFile,
  serializeStateFile,
} from "../lib/state-file.ts";
import type { Progress, StateFile } from "../lib/state-file.ts";
import type { Levels } from "../lib/story-list.ts";
import { makeTempDir, removeTempDirs } from "./helpers.ts";

after(removeTempDirs);

const progress: Progress = {
  format: 2,
  levels: { beginner: { first: "01", last: "04" } },
  story: "compression",
  version: "v1",
  startStep: "00",
  lastStep: "04",
  currentStep: "03",
  confirmedSteps: ["01", "02"],
  finished: false,
  log: [
    { at: "2026-12-09T20:00:00+09:00", action: "start", version: "v1", step: "00" },
    { at: "2026-12-09T20:40:00+09:00", action: "next", version: "v1", step: "01" },
    { at: "2026-12-10T21:15:00+09:00", action: "next", version: "v1", step: "02" },
  ],
};

const body = "\n# 記録\n\n---\n\n- 記録の中の --- の行も残る\n";

const formatOne: Progress = { ...progress, format: 1, levels: null, currentStep: "03", finished: false };

function jsonOf(value: Progress): Record<string, unknown> {
  return JSON.parse(formatProgress(value).join("\n"));
}

function fileWith(change: Record<string, unknown>, base: Progress = progress): Buffer {
  const json = JSON.stringify({ ...jsonOf(base), ...change }, null, 2);
  return Buffer.from(`---\n${json}\n---\n${body}`);
}

describe("状態ファイル", () => {
  it("作って読み戻すと同じになり、記録の部分がバイト単位で残る", () => {
    const state: StateFile = { progress, body, newline: "\n", bom: false };
    const text = serializeStateFile(state);
    assert.deepEqual(parseStateFile(Buffer.from(text), "compression"), state);
    assert.ok(text.endsWith(body));
  });

  it("進み具合は 1 行に 1 項目で、log の各項目も 1 行になる", () => {
    const text = serializeStateFile({ progress, body: "", newline: "\n", bom: false });
    assert.match(text, /^ {2}"confirmedSteps": \["01", "02"\],$/m);
    assert.match(text, /^ {4}\{"at": "2026-12-09T20:00:00\+09:00", "action": "start", "version": "v1", "step": "00"\},$/m);
  });

  it("級の範囲は lastStep の次の行に 1 行で書き、入門、中級、上級の順に並べる", () => {
    const levels: Levels = { intermediate: { first: "03", last: "04" }, beginner: { first: "01", last: "02" } };
    const text = serializeStateFile({ progress: { ...progress, levels }, body: "", newline: "\n", bom: false });
    assert.match(
      text,
      /^ {2}"lastStep": "04",\n {2}"levels": \{"beginner": \{"first": "01", "last": "02"\}, "intermediate": \{"first": "03", "last": "04"\}\},$/m,
    );
  });

  it("format 1(級の範囲が無い)も読め、format 1 のまま書き戻す", () => {
    const state: StateFile = { progress: formatOne, body, newline: "\n", bom: false };
    const text = serializeStateFile(state);
    assert.doesNotMatch(text, /"levels"/);
    assert.match(text, /^ {2}"format": 1,$/m);
    assert.deepEqual(parseStateFile(Buffer.from(text), "compression"), state);
  });

  it("CRLF と BOM のファイルは、そのまま CRLF と BOM で書き戻す", () => {
    const crlfBody = "\r\n# 記録\r\n---\r\n- Windows で保存した\r\n";
    const state: StateFile = { progress, body: crlfBody, newline: "\r\n", bom: true };
    const bytes = Buffer.from(serializeStateFile(state));
    assert.deepEqual(bytes.subarray(0, 3), Buffer.from([0xef, 0xbb, 0xbf]));
    const parsed = parseStateFile(bytes, "compression");
    assert.deepEqual(parsed, state);
    assert.equal(serializeStateFile(parsed), bytes.toString("utf8"));
  });

  const broken: [string, Buffer, RegExp | typeof NewerStateFormat][] = [
    ["--- が無い", Buffer.from(`${JSON.stringify(progress)}\n`), /先頭の行が --- ではない|--- の行が無い/],
    ["閉じる --- が無い", Buffer.from(`---\n${JSON.stringify(progress)}\n`), /閉じる --- の行が無い/],
    ["JSON が読めない", Buffer.from("---\n{\n---\n"), /JSON として読めない/],
    ["項目が足りない", fileWith({ log: undefined }), /項目 log が無い/],
    ["余計な項目がある", fileWith({ note: "x" }), /余計な項目 note/],
    ["形が違う", fileWith({ confirmedSteps: "01" }), /confirmedSteps が配列ではない/],
    ["story がファイルの名前と違う", fileWith({ story: "dns" }), /story がファイルの名前/],
    ["finished と currentStep が合わない", fileWith({ finished: true }), /finished が true なのに/],
    ["currentStep が範囲の外", fileWith({ currentStep: "05" }), /currentStep の 05/],
    ["confirmedSteps が startStep 以下", fileWith({ confirmedSteps: ["00", "01"] }), /confirmedSteps の 00/],
    ["confirmedSteps にいまのステップが入っている", fileWith({ confirmedSteps: ["01", "02", "03"] }), /confirmedSteps が \[01, 02, 03\] で/],
    ["confirmedSteps に同じステップが重なっている", fileWith({ currentStep: "04", confirmedSteps: ["01", "02", "02"] }), /confirmedSteps が/],
    ["confirmedSteps のステップが飛んでいる", fileWith({ confirmedSteps: ["02"] }), /\[01, 02\] と合わない/],
    [
      "終えたのに confirmedSteps が lastStep まで無い",
      fileWith({ currentStep: null, finished: true }),
      /lastStepまでのステップ \[01, 02, 03, 04\] と合わない/,
    ],
    ["log の項目の形が違う", fileWith({ log: [{ at: "x", action: "jump", version: "v1", step: "00" }] }), /action/],
    ["UTF-8 ではない", Buffer.concat([Buffer.from("---\n"), Buffer.from([0xff, 0xfe]), Buffer.from("\n---\n")]), /UTF-8/],
    ["format が大きい", fileWith({ format: 3 }), NewerStateFormat],
    ["format が 0", fileWith({ format: 0 }), /format が 1 か 2 ではない/],
    ["format 1 に levels がある", fileWith({ levels: progress.levels }, formatOne), /余計な項目 levels/],
    ["format 2 に levels が無い", fileWith({ levels: undefined }), /項目 levels が無い/],
    ["levels に知らない級がある", fileWith({ levels: { expert: { first: "01", last: "04" } } }), /知らない難易度 expert/],
    [
      "levels にすき間がある",
      fileWith({ levels: { beginner: { first: "01", last: "02" }, intermediate: { first: "04", last: "04" } } }),
      /すき間か重なり/,
    ],
    [
      "levels が重なっている",
      fileWith({ levels: { beginner: { first: "01", last: "03" }, intermediate: { first: "03", last: "04" } } }),
      /すき間か重なり/,
    ],
    ["levels が lastStep で終わらない", fileWith({ levels: { beginner: { first: "01", last: "03" } } }), /lastStep\(04\)で終わっていない/],
  ];
  it("途中の難易度から始めたときは、飛ばしたステップの無い確認済みを読める", () => {
    const fromMiddle = { startStep: "02", currentStep: "04", confirmedSteps: ["03"] };
    assert.deepEqual(parseStateFile(fileWith(fromMiddle), "compression").progress.confirmedSteps, ["03"]);
    const finished = { ...fromMiddle, currentStep: null, finished: true, confirmedSteps: ["03", "04"] };
    assert.equal(parseStateFile(fileWith(finished), "compression").progress.finished, true);
  });

  for (const [name, bytes, expected] of broken) {
    it(`${name}: 読めないとして止まる`, () => {
      assert.throws(() => parseStateFile(bytes, "compression"), expected);
    });
  }
});

describe("状態ファイルの書き戻し", () => {
  const story = "compression";
  const advanced: Progress = { ...progress, currentStep: "04", confirmedSteps: ["01", "02", "03"], finished: false };

  function setUp(): string {
    const root = makeTempDir();
    mkdirSync(join(root, ".learning"));
    writeFileSync(join(root, ".learning", `${story}.md`), serializeStateFile({ progress, body, newline: "\n", bom: false }));
    return root;
  }

  it("読んだ後に記録だけを書き換えると、書き換えた記録のまま進み具合が書かれる", () => {
    const root = setUp();
    const edited = `${body}- 実行の途中で保存した記録\n`;
    writeFileSync(join(root, ".learning", `${story}.md`), serializeStateFile({ progress, body: edited, newline: "\n", bom: false }));
    commitStateFile({ root, story, token: "0123456789abcdef", before: progress, after: advanced, bodyForNewFile: "" });
    const written = parseStateFile(readFileSync(join(root, ".learning", `${story}.md`)), story);
    assert.deepEqual(written.progress, advanced);
    assert.equal(written.body, edited);
  });

  it("読んだ後に進み具合を書き換えると、書かずに失敗する", () => {
    const root = setUp();
    const path = join(root, ".learning", `${story}.md`);
    const changed = serializeStateFile({ progress: { ...progress, version: "v2" }, body, newline: "\n", bom: false });
    writeFileSync(path, changed);
    assert.throws(
      () => commitStateFile({ root, story, token: "0123456789abcdef", before: progress, after: advanced, bodyForNewFile: "" }),
      ProgressChanged,
    );
    assert.equal(readFileSync(path, "utf8"), changed);
  });
});
