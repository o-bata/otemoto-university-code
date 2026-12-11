import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { basename, dirname, extname, isAbsolute, join, relative, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { errorCode } from "./stop.ts";

export type PageServer = { pages: number[]; subject: number[]; extraTypes: Record<string, string> };
export const pageServers = new Map<string, PageServer>([
  ["cors", { pages: [8102, 8105], subject: [8103], extraTypes: {} }],
  ["font", { pages: [8104], subject: [], extraTypes: { ".ttf": "font/ttf" } }],
  ["qr-code", { pages: [8106], subject: [], extraTypes: {} }],
]);

export function validatePorts() {
  const owners = new Map<number, string>();
  for (const [id, config] of pageServers) {
    for (const [kind, ports] of [["ページ", config.pages], ["題材", config.subject]] as const) {
      for (const port of ports) {
        const owner = `${id} の${kind}`;
        assert(!owners.has(port), `ポート ${port} が重複しています: ${owners.get(port)}、${owner}`);
        owners.set(port, owner);
      }
    }
  }
}

const html = "text/html; charset=utf-8";
const js = "text/javascript; charset=utf-8";
type Check = { path: string; status: number; type?: string; body?: Buffer };
type ReadBlob = (name: string) => Buffer | undefined;

function rootCheck(folder: string, config: PageServer, blob: ReadBlob): Check {
  const missing = { path: "/", status: 404 };
  if (!blob("index.html")) return missing;
  let path: string;
  try {
    path = realpathSync(join(folder, "index.html"));
  } catch (error) {
    if (errorCode(error) === "ENOENT") return missing;
    throw error;
  }
  const name = relative(realpathSync(folder), path);
  const types: Record<string, string> = { ".html": html, ".ts": js, ...config.extraTypes };
  const type = types[extname(name)];
  if (name === ".." || name.startsWith(`..${sep}`) || isAbsolute(name) || !type) return missing;
  const bytes = blob(name.split(sep).join("/"));
  assert(bytes, `index.html の実ファイル ${name} が Git にありません`);
  return { path: "/", status: 200, type, body: type === js ? Buffer.from(stripTypeScriptTypes(bytes.toString("utf8"))) : bytes };
}

function fixtures(folder: string, config: PageServer, blob: ReadBlob) {
  const dir = mkdtempSync(join(folder, "serve-check-"));
  const prefix = `/${basename(dir)}/`;
  const marker = Buffer.from(`<!doctype html><title>${randomUUID()}</title>\n`);
  const script = Buffer.from("export const n         = 1;\n");
  writeFileSync(join(dir, "..sample.html"), marker);
  writeFileSync(join(dir, "sample.ts"), "export const n: number = 1;\n");
  writeFileSync(join(dir, "invalid.ts"), "enum Label { Sample }\n");
  writeFileSync(join(dir, "empty.txt"), "");
  const markerCheck = { path: prefix + "..sample.html", status: 200, type: html, body: marker };
  const normal: Check[] = [markerCheck, rootCheck(folder, config, blob),
    { path: prefix + "sample.ts", status: 200, type: js, body: script },
    { path: prefix + "missing.html", status: 404 }, { path: prefix + "empty.txt", status: 404 },
    { path: prefix + "%", status: 400 }, { path: prefix + "invalid.ts", status: 500 }, markerCheck];
  for (const [extension, type] of Object.entries(config.extraTypes)) {
    const bytes = Buffer.from([0, 255, 13, 10, 0, 128]);
    writeFileSync(join(dir, `sample${extension}`), bytes);
    normal.push({ path: `${prefix}sample${extension}`, status: 200, type, body: bytes });
  }

  const links: Check[] = [];
  // Windows でリンクを作れるかを 1 回確かめる。以後の作成エラーは検査の失敗。
  try { symlinkSync("sample.ts", join(dir, "script.html"), "file"); }
  catch (error) {
    if (process.platform === "win32" && errorCode(error) === "EPERM") return { normal, links, prefix };
    throw error;
  }
  links.push({ path: prefix + "script.html", status: 200, type: js, body: script });
  symlinkSync("..sample.html", join(dir, "page.ts"), "file");
  links.push({ path: prefix + "page.ts", status: 200, type: html, body: marker });
  // 拒否を確かめる入力には、この検査が作った空のファイルだけを使う。
  const outside = join(dirname(folder), "empty.html");
  writeFileSync(outside, "", { flag: "wx" });
  for (const [name, target] of [["outside.html", outside], ["blocked.html", "empty.txt"], ["request.txt", "..sample.html"]] as const) {
    symlinkSync(target, join(dir, name), "file");
    links.push({ path: prefix + name, status: 404 });
  }
  return { normal, links, prefix };
}

async function checkResponse(port: number, check: Check, signal: AbortSignal) {
  const url = `http://127.0.0.1:${port}${check.path}`;
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]), redirect: "manual" });
  const body = Buffer.from(await response.arrayBuffer());
  assert.equal(response.status, check.status, `${url}: HTTP ${response.status}（期待 ${check.status}）`);
  assert.equal(response.headers.get("cache-control"), "no-store", `${url}: Cache-Control`);
  if (check.type) assert.equal(response.headers.get("content-type"), check.type, `${url}: Content-Type`);
  if (check.body) assert(body.equals(check.body), `${url}: 本文が一致しません（受信 ${body.length}、期待 ${check.body.length} バイト）`);
  const length = response.headers.get("content-length");
  if (length !== null) assert.equal(length, String(body.length), `${url}: Content-Length`);
}

type PortCounts = { started: number; passed: number; linksSkipped: number };

export async function checkPageServer(folder: string, config: PageServer, blob: ReadBlob, signal: AbortSignal, counts: PortCounts) {
  const { normal, links, prefix } = fixtures(folder, config, blob);
  signal.throwIfAborted();
  const child = spawn(process.execPath, [join(folder, "serve.ts")], { cwd: folder, stdio: ["ignore", "pipe", "pipe"] });
  const closed = once(child, "close");
  let output = "";
  const collect = (part: string) => { output += part; };
  child.stdout.setEncoding("utf8").on("data", collect);
  child.stderr.setEncoding("utf8").on("data", collect);
  const lifetime = new AbortController();
  const running = AbortSignal.any([signal, lifetime.signal]);
  void closed.then(() => lifetime.abort(new Error("子プロセスが終了しました")), (error) => lifetime.abort(error));
  try {
    const ready = `ブラウザで http://127.0.0.1:${config.pages[0]}/ を開く。止めるときは Ctrl+C`;
    const startup = AbortSignal.any([running, AbortSignal.timeout(15_000)]);
    while (!output.includes(ready)) await delay(20, undefined, { signal: startup });
    for (const port of config.pages) {
      counts.started++;
      let completed = 0;
      try {
        const logStart = output.length;
        for (const item of [...normal, ...links]) {
          await checkResponse(port, item, running);
          completed++;
        }
        const errorLine = `${prefix.slice(1)}invalid.ts`.split("/").join(sep) + " を返せなかった: ";
        const logWait = AbortSignal.any([running, AbortSignal.timeout(5_000)]);
        while (!output.slice(logStart).split(/\r?\n/).some(line => line.startsWith(errorLine) && line.slice(errorLine.length).trim())) {
          await delay(20, undefined, { signal: logWait });
        }
      } catch (error) {
        console.error(`${port}: 失敗（${completed}/${normal.length + links.length} 項目を確認済み）`);
        throw error;
      }
      console.log(`${port}: 通常 ${normal.length}/${normal.length} 成功、リンク ${links.length ? `${links.length}/${links.length} 成功` : "見送り（Windows でリンク作成権限がありません）"}`);
      counts.passed++;
      if (!links.length) counts.linksSkipped++;
    }
  } catch (error) {
    console.error(output.trimEnd());
    throw error;
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    const timeout = setTimeout(() => child.kill("SIGKILL"), 5_000);
    try { await closed; } finally { clearTimeout(timeout); }
  }
}
