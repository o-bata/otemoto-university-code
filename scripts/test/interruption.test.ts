import assert from "node:assert/strict";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { FAULT_EXIT_CODE } from "../lib/fault.ts";
import type { FaultStage } from "../lib/fault.ts";
import { lockStop, recover } from "../lib/work-lock.ts";
import {
  ALPHA,
  BETA,
  cloneOrigin,
  createOrigin,
  deadPid,
  holdUnusedPid,
  isolateGitForThisProcess,
  isolatedTmpdir,
  learningEntries,
  readProgressJson,
  readText,
  removeTempDirs,
  run,
  snapshot,
  stepFileContent,
  storyEntries,
  writeStoryList,
} from "./helpers.ts";

after(removeTempDirs);

const PRE_COMMIT: readonly FaultStage[] = ["after-new-written", "after-old-moved", "after-new-moved", "after-state-temp-written"];
const ALL_STAGES: readonly FaultStage[] = [...PRE_COMMIT, "after-state-renamed"];

let origin: string;
before(() => {
  origin = createOrigin();
});

type Learner = { repo: string; folder: Record<string, string>; state: string };

// 01 まで進め、受講者が書き換えたファイルと足したファイルがある形にする
function learnerAtStep02(): Learner {
  const repo = cloneOrigin(origin);
  assert.equal(run(repo, "start", ["alpha"]).status, 0);
  assert.equal(run(repo, "next", ["alpha", "01"]).status, 0);
  writeFileSync(join(repo, "story", "alpha", "main.ts"), "// 受講者が書き換えた\n");
  writeFileSync(join(repo, "story", "alpha", "mine.ts"), "// 受講者が足した\n");
  return { repo, folder: snapshot(join(repo, "story", "alpha")), state: readText(join(repo, ".learning", "alpha.md")) };
}

function assertUnchanged(learner: Learner): void {
  assert.deepEqual(snapshot(join(learner.repo, "story", "alpha")), learner.folder);
  assert.equal(readText(join(learner.repo, ".learning", "alpha.md")), learner.state);
}

function assertNoLeftovers(repo: string, extraStoryEntries: readonly string[] = []): void {
  assert.deepEqual(
    storyEntries(repo).filter((name) => !extraStoryEntries.includes(name)),
    ["alpha"],
  );
  assert.deepEqual(learningEntries(repo), ["alpha.md"]);
}

function keptEntries(repo: string): string[] {
  return storyEntries(repo).filter((name) => name.startsWith("alpha.kept-"));
}

function writeLock(repo: string, content: string): void {
  mkdirSync(join(repo, "story"), { recursive: true });
  writeFileSync(join(repo, "story", ".alpha.lock"), content);
}

function lockFrom(repo: string, change: Record<string, unknown>): string {
  return `${JSON.stringify({ ...JSON.parse(readText(join(repo, "story", ".alpha.lock"))), ...change }, null, 2)}\n`;
}

// next 02 を中断点で止め、作業中の印を残す
function stoppedLearner(stage: FaultStage): Learner {
  const learner = learnerAtStep02();
  const result = run(learner.repo, "next", ["alpha", "02"], { OTEMOTO_PROGRESS_FAULT: `exit:${stage}` });
  assert.equal(result.status, FAULT_EXIT_CODE, result.stderr);
  return learner;
}

describe("確定の前に失敗したとき", () => {
  for (const stage of PRE_COMMIT) {
    it(`${stage} で失敗すると、実習フォルダと状態ファイルがバイト単位で実行の前に戻り、一時的なものが残らない(Git の一時インデックスも)`, () => {
      const learner = learnerAtStep02();
      const tmp = isolatedTmpdir();
      const result = run(learner.repo, "next", ["alpha", "02"], { ...tmp.env, OTEMOTO_PROGRESS_FAULT: `fail:${stage}` });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /置き換えを戻しました/);
      assertUnchanged(learner);
      assertNoLeftovers(learner.repo);
      assert.deepEqual(readdirSync(tmp.dir), []);
    });
  }
});

describe("確定の後に失敗したとき", () => {
  it("終了コード 0 で新しいステップのまま終わり、消せなかった前のフォルダの場所を出す", () => {
    const learner = learnerAtStep02();
    const result = run(learner.repo, "next", ["alpha", "02"], { OTEMOTO_PROGRESS_FAULT: "fail:after-state-renamed" });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readText(join(learner.repo, "story", "alpha", "main.ts")), stepFileContent("alpha", "v1", "02"));
    assert.equal(readProgressJson(learner.repo, "alpha").currentStep, "03");
    const old = storyEntries(learner.repo).filter((name) => name.startsWith(".alpha.old-"));
    assert.equal(old.length, 1);
    assert.ok(result.stdout.includes(`story/${old[0]}`));
    assertNoLeftovers(learner.repo, old);
  });
});

function assertRecoversAfterStop(learner: Learner, stage: FaultStage): void {
  const stopped = learner.repo;
  const leftover = { story: snapshot(join(stopped, "story")), learning: snapshot(join(stopped, ".learning")) };
  for (const [command, args] of [
    ["start", ["alpha", "--restart"]],
    ["next", ["alpha", "02"]],
  ] as const) {
    const result = run(stopped, command, args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /前の実行が途中で止まっています/);
    assert.match(result.stderr, /node scripts\/start\.ts alpha --recover/);
  }
  assert.deepEqual({ story: snapshot(join(stopped, "story")), learning: snapshot(join(stopped, ".learning")) }, leftover);

  const recovered = run(stopped, "start", ["alpha", "--recover"]);
  assert.equal(recovered.status, 0, recovered.stderr);
  if (stage === "after-state-renamed") {
    assert.match(recovered.stdout, /仕上げました/);
    assert.equal(readText(join(stopped, "story", "alpha", "main.ts")), stepFileContent("alpha", "v1", "02"));
    assert.equal(readProgressJson(stopped, "alpha").currentStep, "03");
    assertNoLeftovers(stopped);
    return;
  }
  assert.match(recovered.stdout, /実行の前に戻しました/);
  assertUnchanged(learner);
  const kept = keptEntries(stopped);
  if (stage === "after-new-moved" || stage === "after-state-temp-written") {
    assert.equal(kept.length, 1);
    assert.ok(recovered.stdout.includes(`story/${kept[0]}`));
    assert.equal(readText(join(stopped, "story", kept[0] ?? "", "main.ts")), stepFileContent("alpha", "v1", "02"));
  } else {
    assert.deepEqual(kept, []);
  }
  assertNoLeftovers(stopped, kept);
}

describe("途中で止まったとき", () => {
  for (const stage of ALL_STAGES) {
    it(`${stage} で止まると、始めると次へは --recover を案内し、--recover で戻すか仕上げる`, async () => {
      const learner = stoppedLearner(stage);
      const stopped = learner.repo;
      // Windows では止まった実行の番号がすぐほかのプロセスに使われ、印が「動いている」と読まれることがある。
      // このテストで確かめるのは止まった後に戻せるかなので、どのプロセスにも使われていない番号に書き換える
      const unused = await holdUnusedPid();
      try {
        writeLock(stopped, lockFrom(stopped, { pid: unused.pid }));
        assertRecoversAfterStop(learner, stage);
      } finally {
        await unused.release();
      }
    });
  }

  for (const stage of ALL_STAGES) {
    it(`--restart で版を変えるときに ${stage} で止まっても、--recover で戻すか仕上げる`, () => {
      const learner = learnerAtStep02();
      writeStoryList(learner.repo, [{ ...ALPHA, version: "v2" }, BETA]);
      const result = run(learner.repo, "start", ["alpha", "--restart"], { OTEMOTO_PROGRESS_FAULT: `exit:${stage}` });
      assert.equal(result.status, FAULT_EXIT_CODE, result.stderr);
      const recovered = run(learner.repo, "start", ["alpha", "--recover"]);
      assert.equal(recovered.status, 0, recovered.stderr);
      const kept = keptEntries(learner.repo);
      if (stage === "after-state-renamed") {
        assert.equal(readText(join(learner.repo, "story", "alpha", "main.ts")), stepFileContent("alpha", "v2", "00"));
        assert.equal(readProgressJson(learner.repo, "alpha").version, "v2");
      } else {
        assertUnchanged(learner);
      }
      assertNoLeftovers(learner.repo, kept);
    });
  }

  it("始めるで実習フォルダが無かったときに止まっても、--recover で状態ファイルも実習フォルダも無い形に戻り、置いたフォルダは残す", () => {
    const repo = cloneOrigin(origin);
    const result = run(repo, "start", ["alpha"], { OTEMOTO_PROGRESS_FAULT: "exit:after-new-moved" });
    assert.equal(result.status, FAULT_EXIT_CODE);
    const recovered = run(repo, "start", ["alpha", "--recover"]);
    assert.equal(recovered.status, 0, recovered.stderr);
    assert.match(recovered.stdout, /まだ始めていません/);
    const kept = keptEntries(repo);
    assert.equal(kept.length, 1);
    assert.deepEqual(storyEntries(repo), kept);
    assert.deepEqual(learningEntries(repo), []);
  });

  it("止まった後に書き足したファイルは、残したフォルダに入り、実習フォルダは実行の前に戻る", () => {
    const learner = stoppedLearner("after-new-moved");
    writeFileSync(join(learner.repo, "story", "alpha", "added-after-stop.ts"), "// 止まった後に書いた\n");
    const recovered = run(learner.repo, "start", ["alpha", "--recover"]);
    assert.equal(recovered.status, 0, recovered.stderr);
    const [kept] = keptEntries(learner.repo);
    assert.ok(kept);
    assert.equal(readText(join(learner.repo, "story", kept, "added-after-stop.ts")), "// 止まった後に書いた\n");
    assertUnchanged(learner);
  });

  it("復元の途中で止まっても、復元中の印を消してもう一度 --recover を実行すると、1 回で終えたときと同じになる", () => {
    const learner = stoppedLearner("after-new-moved");
    const interrupted = run(learner.repo, "start", ["alpha", "--recover"], { OTEMOTO_PROGRESS_FAULT: "exit:after-kept" });
    assert.equal(interrupted.status, FAULT_EXIT_CODE);

    const blocked = run(learner.repo, "start", ["alpha", "--recover"]);
    assert.equal(blocked.status, 1);
    assert.match(blocked.stderr, /前の復元が途中で止まっています/);

    rmSync(join(learner.repo, "story", ".alpha.recovering"));
    const recovered = run(learner.repo, "start", ["alpha", "--recover"]);
    assert.equal(recovered.status, 0, recovered.stderr);
    assertUnchanged(learner);
    const kept = keptEntries(learner.repo);
    assert.equal(kept.length, 1);
    assert.equal(readText(join(learner.repo, "story", kept[0] ?? "", "main.ts")), stepFileContent("alpha", "v1", "02"));
    assertNoLeftovers(learner.repo, kept);
  });

  it("残すフォルダの名前がもうあると、何も変えずに止まる", () => {
    const learner = stoppedLearner("after-new-moved");
    const token = JSON.parse(readText(join(learner.repo, "story", ".alpha.lock"))).token;
    mkdirSync(join(learner.repo, "story", `alpha.kept-${token}`));
    const before = snapshot(join(learner.repo, "story"));
    const result = run(learner.repo, "start", ["alpha", "--recover"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /残す場所 .* がもうあります/);
    assert.deepEqual(snapshot(join(learner.repo, "story")), before);
  });
});

describe("作業中の印を確かめる", () => {
  it("別のストーリーの印を写した印、形の違う印では、--recover は何も変えずに止まる", () => {
    const repo = cloneOrigin(origin);
    assert.equal(run(repo, "start", ["alpha"]).status, 0);
    assert.equal(run(repo, "start", ["beta"]).status, 0);
    assert.equal(run(repo, "next", ["beta", "01"], { OTEMOTO_PROGRESS_FAULT: "exit:after-new-moved" }).status, FAULT_EXIT_CODE);
    cpSync(join(repo, "story", ".beta.lock"), join(repo, "story", ".alpha.lock"));
    const before = { story: snapshot(join(repo, "story")), learning: snapshot(join(repo, ".learning")) };

    const copied = run(repo, "start", ["alpha", "--recover"]);
    assert.equal(copied.status, 1);
    assert.match(copied.stderr, /識別名がいまの識別名\(alpha\)と違う/);
    assert.match(copied.stderr, /運営に知らせて/);
    assert.deepEqual({ story: snapshot(join(repo, "story")), learning: snapshot(join(repo, ".learning")) }, before);

    const own = JSON.parse(readText(join(repo, "story", ".beta.lock")));
    const variants: [Record<string, unknown>, RegExp][] = [
      [{ ...own, story: "alpha", token: "../beta" }, /操作の識別子/],
      [{ ...own, story: "alpha", before: { ...own.before, story: "beta" } }, /実行の前の進み具合/],
    ];
    for (const [content, message] of variants) {
      writeLock(repo, `${JSON.stringify(content)}\n`);
      const snapshotBefore = { story: snapshot(join(repo, "story")), learning: snapshot(join(repo, ".learning")) };
      const result = run(repo, "start", ["alpha", "--recover"]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, message);
      assert.deepEqual({ story: snapshot(join(repo, "story")), learning: snapshot(join(repo, ".learning")) }, snapshotBefore);
    }
  });

  it("印のプロセスが動いていると、時間がたっていても、始める、次へ、--recover は何も変えずに止まる", () => {
    const learner = stoppedLearner("after-new-moved");
    for (const createdAt of [undefined, "2026-01-01T00:00:00+09:00"]) {
      writeLock(learner.repo, lockFrom(learner.repo, { pid: process.pid, ...(createdAt ? { createdAt } : {}) }));
      const before = snapshot(join(learner.repo, "story"));
      for (const [command, args] of [
        ["start", ["alpha", "--restart"]],
        ["next", ["alpha", "02"]],
      ] as const) {
        const result = run(learner.repo, command, args);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /別の進行コマンドが動いています/);
      }
      const recover = run(learner.repo, "start", ["alpha", "--recover"]);
      assert.equal(recover.status, 1);
      assert.match(recover.stderr, /プロセス \d+ が動いています/);
      assert.deepEqual(snapshot(join(learner.repo, "story")), before);
    }
  });

  it("印のプロセスが終わっていると、始めると次へは途中で止まったと出し、自動では復元しない", () => {
    const learner = stoppedLearner("after-new-moved");
    writeLock(learner.repo, lockFrom(learner.repo, { pid: deadPid() }));
    const before = snapshot(join(learner.repo, "story"));
    const result = run(learner.repo, "next", ["alpha", "02"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /前の実行が途中で止まっています/);
    assert.deepEqual(snapshot(join(learner.repo, "story")), before);
  });

  it("印の番号がこの実行自身の番号でも、前の実行の印として扱い、--recover で戻せる", () => {
    isolateGitForThisProcess();
    const learner = stoppedLearner("after-new-moved");
    writeLock(learner.repo, lockFrom(learner.repo, { pid: process.pid }));
    assert.match(lockStop(learner.repo, "alpha")?.message ?? "", /前の実行が途中で止まっています/);
    assert.equal(recover(learner.repo, "alpha").kind, "restored");
    assertUnchanged(learner);
  });

  it("復元中の印が先にあると、--recover は何も変えずに止まる", () => {
    const learner = stoppedLearner("after-new-moved");
    writeFileSync(
      join(learner.repo, "story", ".alpha.recovering"),
      `${JSON.stringify({ format: 1, pid: process.pid, createdAt: "2026-12-09T10:00:00+09:00" })}\n`,
    );
    const before = snapshot(join(learner.repo, "story"));
    const result = run(learner.repo, "start", ["alpha", "--recover"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /別の復元が動いています/);
    assert.deepEqual(snapshot(join(learner.repo, "story")), before);
  });

  it("読めない印では、--recover は印を消さずに止まり、運営に知らせるように出す", () => {
    const learner = learnerAtStep02();
    writeLock(learner.repo, "{ 壊れた印");
    assert.match(run(learner.repo, "next", ["alpha", "02"]).stderr, /--recover/);
    const result = run(learner.repo, "start", ["alpha", "--recover"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /中身を確かめられません\(JSON として読めない\)/);
    assert.match(result.stderr, /運営に知らせて/);
    assert.equal(readFileSync(join(learner.repo, "story", ".alpha.lock"), "utf8"), "{ 壊れた印");
    assertUnchanged(learner);
  });

  it("印が無いときの --recover は、復元するものは無いと出して終わる", () => {
    const repo = cloneOrigin(origin);
    const result = run(repo, "start", ["alpha", "--recover"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /復元するものはありません/);
    assert.deepEqual(storyEntries(repo), []);
  });
});

describe("置き換えを戻せなかったとき", () => {
  it("作業中の印と前の実習フォルダを残して --recover を案内し、--recover でバイト単位で実行の前に戻る", () => {
    const learner = learnerAtStep02();
    const result = run(learner.repo, "next", ["alpha", "02"], {
      OTEMOTO_PROGRESS_FAULT: "fail:after-old-moved,fail:rollback-rename",
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /置き換えを戻せませんでした/);
    assert.match(result.stderr, /--recover/);
    const entries = storyEntries(learner.repo);
    assert.ok(entries.includes(".alpha.lock"));
    assert.ok(entries.some((name) => name.startsWith(".alpha.old-")));

    const recovered = run(learner.repo, "start", ["alpha", "--recover"]);
    assert.equal(recovered.status, 0, recovered.stderr);
    assertUnchanged(learner);
    assertNoLeftovers(learner.repo);
  });
});
