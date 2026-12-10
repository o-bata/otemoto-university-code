import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { extractStoryFromTag, listStepTags, tagName } from "./lib/repo.ts";
import { readStoryList } from "./lib/story-list.ts";
import { parseStep, type Step } from "./lib/step.ts";
import { checkPageServer, pageServers, validatePorts, type PageServer } from "./lib/check-page-server.ts";

const root = resolve(import.meta.dirname, "..");
type Entry = { mode: string; oid: string };
type Target = { story: string; step: Step; sha: string; label: string; config: PageServer; entries: Map<string, Entry> };

function git(cwd: string, ...args: string[]): Buffer {
  return execFileSync("git", args, { cwd, env: { ...process.env, GIT_NO_LAZY_FETCH: "1" }, maxBuffer: 64 * 1024 * 1024 });
}

function target(story: string, step: Step, ref: string, candidate: boolean): Target | undefined {
  const label = candidate ? `候補コミット ${ref}（${story} ${step}）` : `タグ ${ref}`;
  const revision = candidate ? ref : `refs/tags/${ref}`;
  const sha = git(root, "rev-parse", "--verify", `${revision}^{commit}`).toString().trim();
  if (candidate) assert.equal(sha, ref, `${label} はコミットの SHA ではありません`);
  const entries = new Map<string, Entry>();
  const prefix = `story/${story}/`;
  const tree = git(root, "ls-tree", "-rz", sha, "--", prefix).toString("utf8");
  assert(tree, `${label} に ${prefix} がありません`);
  for (const record of tree.split("\0")) {
    if (!record) continue;
    const tab = record.indexOf("\t");
    const [mode, type, oid] = record.slice(0, tab).split(" ");
    assert(mode && type === "blob" && oid, `${label}: 展開できない項目 ${record}`);
    entries.set(record.slice(tab + 1 + prefix.length), { mode, oid });
  }
  const config = pageServers.get(story);
  const serve = entries.get("serve.ts");
  if (!config) {
    assert(!serve, `${label}: ${story} のページ用ポートと種類を検査側の表に加えてください`);
    return undefined;
  }
  assert(serve?.mode.startsWith("100"), `${label}: 通常のファイル story/${story}/serve.ts が必要です`);
  return { story, step, sha, label, config, entries };
}

function targets(args: string[]): Target[] {
  if (args.length) {
    const [flag, story, number, sha] = args;
    const step = number && parseStep(number);
    assert(args.length === 4 && flag === "--candidate" && story && pageServers.has(story) && step && sha && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha),
      "使い方: npm run test:serve -- --candidate <登録済みの識別名> <2 桁のステップ> <コミットの完全な SHA>");
    const item = target(story, step, sha, true);
    assert(item);
    return [item];
  }
  const result: Target[] = [];
  for (const { id, version, stepCount } of readStoryList(root).stories) {
    const steps = listStepTags(root, id, version);
    const expected = Array.from({ length: stepCount + 1 }, (_, n) => String(n).padStart(2, "0"));
    assert.deepEqual(steps, expected, `${id}/${version}: タグの番号が一覧と一致しません（実際 ${steps.join(",")}、期待 ${expected.join(",")}）`);
    for (const step of steps) {
      const item = target(id, step, tagName(id, version, step), false);
      if (item) result.push(item);
    }
  }
  return result;
}

async function main() {
  validatePorts();
  const selected = targets(process.argv.slice(2));
  const planned = selected.reduce((n, item) => n + item.config.pages.length, 0);
  assert(planned > 0, "検査するページ用ポートがありません");
  const temp = mkdtempSync(join(tmpdir(), "story-serve-"));
  const clone = join(temp, "repo");
  const canceled = new AbortController();
  const interrupt = () => canceled.abort(new Error("検査を中断しました"));
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  const counts = { started: 0, passed: 0, linksSkipped: 0 };
  try {
    git(root, "clone", "--quiet", "--shared", "--no-checkout", root, clone);
    git(clone, "checkout", "--quiet", "--detach", git(root, "rev-parse", "HEAD").toString().trim());
    for (const [n, item] of selected.entries()) {
      canceled.signal.throwIfAborted();
      console.log(`${item.label}（ページ ${item.config.pages.join("、")} / 題材 ${item.config.subject.join("、") || "なし"}）`);
      // 教材や配布側に同じ名前があっても上書きしない専用の展開先。
      const stage = mkdtempSync(join(clone, ".serve-"));
      const folder = join(stage, "story", item.story);
      mkdirSync(folder, { recursive: true });
      extractStoryFromTag({ root: clone, story: item.story, tag: item.sha, sourceLabel: item.label,
        indexFile: join(temp, `index-${n}`), repoRelativeDestination: relative(clone, folder).split(sep).join("/") + "/" });
      for (const [name, { mode, oid }] of item.entries) {
        if (!mode.startsWith("100")) continue;
        const path = join(folder, name);
        assert(lstatSync(path).isFile(), `${name}: 通常ファイルがありません`);
        const actual = readFileSync(path);
        const expected = git(clone, "cat-file", "blob", oid);
        assert(actual.equals(expected), `${item.label}: ${name} の展開結果が異なります（Git ${expected.length} バイト、展開後 ${actual.length} バイト）`);
      }
      await checkPageServer(folder, item.config, (name) => {
        const entry = item.entries.get(name);
        return entry && git(clone, "cat-file", "blob", entry.oid);
      }, canceled.signal, counts);
    }
    assert.equal(counts.passed, planned);
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
    rmSync(temp, { recursive: true, force: true, maxRetries: 4 });
    console.log(`ページ用ポート ${counts.passed}/${planned} 組成功（実行 ${counts.started} 組）。リンク検査を見送った組 ${counts.linksSkipped}`);
  }
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
