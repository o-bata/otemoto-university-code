import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile, realpath, stat } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { extname, isAbsolute, join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

// 受講者の手元の中だけで使うので、127.0.0.1 だけで待ち受ける
const HOST = "127.0.0.1";
const PAGE_PORT = 8102;
// ページを別のオリジンから開くためのポート(03 で、カラスのページを開く)
const OTHER_ORIGIN_PORT = 8105;
const API_PORT = 8103;
const folder = await realpath(import.meta.dirname);
const apiFile = join(folder, "api.ts");

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".ts": "text/javascript; charset=utf-8",
};

// 型を取り除く関数は、初めて呼んだときに試験段階の警告を出す。
// 最初の読み込みの途中で出ないよう、起動したときに出しておく
stripTypeScriptTypes("");

async function servePage(request: IncomingMessage, response: ServerResponse) {
  // ファイルを直してページを読み直したときに、前の応答を使わせない(400、404、500 の応答も)
  response.setHeader("cache-control", "no-store");
  const pathname = pathnameOf(request.url ?? "/");
  if (pathname === undefined) {
    response.writeHead(400).end();
    return;
  }
  const requested = join(folder, pathname === "/" ? "index.html" : pathname);
  if (contentTypeOf(requested) === undefined) {
    response.writeHead(404).end();
    return;
  }
  try {
    // リンク先も同じ決まりで確かめ、実際に読むファイルの種類で返す
    const file = await realpath(requested);
    const type = contentTypeOf(file);
    if (type === undefined) {
      response.writeHead(404).end();
      return;
    }
    const bytes = await readFile(file);
    const body = extname(file) === ".ts" ? stripTypeScriptTypes(bytes.toString("utf8")) : bytes;
    response.writeHead(200, { "content-type": type }).end(body);
  } catch (error) {
    const notFound = error instanceof Error && "code" in error && error.code === "ENOENT";
    console.log(`${relative(folder, requested)} を返せなかった: ${error instanceof Error ? error.message : String(error)}`);
    response.writeHead(notFound ? 404 : 500).end();
  }
}

// 形の正しくない URL は undefined
function pathnameOf(url: string) {
  try {
    const pathname = decodeURIComponent(new URL(url, `http://${HOST}`).pathname);
    return pathname.includes("\0") ? undefined : pathname;
  } catch {
    return undefined;
  }
}

function contentTypeOf(file: string) {
  const inside = relative(folder, file);
  if (inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) return undefined;
  return contentTypes[extname(file)];
}

// api.ts を直したら、serve.ts を起動し直さなくても次の要求から使われるよう、変わったときに読み直す
type Api = typeof import("./api.ts");
let loaded: { api: Api; modified: number } | undefined;
async function loadApi() {
  const { mtimeMs } = await stat(apiFile);
  if (loaded?.modified !== mtimeMs) {
    const api: Api = await import(`${pathToFileURL(apiFile).href}?modified=${mtimeMs}`);
    loaded = { api, modified: mtimeMs };
  }
  return loaded.api;
}

async function serveApi(request: IncomingMessage, response: ServerResponse) {
  // 許すオリジンを変えて読み直したときに、前の応答を使わせない(404 と 500 の応答も)
  response.setHeader("cache-control", "no-store");
  response.on("finish", () => {
    const allowOrigin = response.getHeader("access-control-allow-origin") ?? "無い";
    console.log(`API が ${request.method} ${request.url} を受けた。Origin: ${request.headers.origin ?? "無い"}`);
    console.log(`  → ${response.statusCode} を返した。Access-Control-Allow-Origin: ${allowOrigin}`);
  });
  try {
    const { handleApi } = await loadApi();
    handleApi(request, response);
  } catch (error) {
    console.log(`API の応答を作れなかった: ${error instanceof Error ? error.message : String(error)}`);
    if (!response.headersSent) response.writeHead(500);
    response.end();
  }
}

const servers: { port: number; server: Server }[] = [
  { port: PAGE_PORT, server: createServer(servePage) },
  { port: OTHER_ORIGIN_PORT, server: createServer(servePage) },
  { port: API_PORT, server: createServer(serveApi) },
];

// 待ち受けられなかったときは、その理由を返す
function listen(server: Server, port: number) {
  return new Promise<unknown>((resolve) => {
    server.once("error", resolve);
    server.listen(port, HOST, () => {
      server.off("error", resolve);
      resolve(undefined);
    });
  });
}

const failures: { port: number; error: unknown }[] = [];
await Promise.all(
  servers.map(async ({ server, port }) => {
    const error = await listen(server, port);
    if (error !== undefined) failures.push({ port, error });
  }),
);
if (failures.length > 0) {
  // ほかのポートだけで動き続けないよう、待ち受けを始めたポートも閉じる
  for (const { server } of servers) if (server.listening) server.close();
  const other = failures.find(({ error }) => !(error instanceof Error && "code" in error && error.code === "EADDRINUSE"));
  if (other !== undefined) throw other.error;
  const ports = failures.map(({ port }) => port).sort((a, b) => a - b);
  console.log(`ポート ${ports.join("、")} はほかのプログラムが使っている。前に起動した serve.ts が動いていれば、そのターミナルで Ctrl+C を押して止めてから、もう一度実行する`);
  process.exitCode = 1;
} else {
  console.log("上に ExperimentalWarning が出ても、型を取り除く Node.js の関数が試験段階だという知らせで、動きには関係しない");
  console.log(`ブラウザで http://${HOST}:${PAGE_PORT}/ を開く。止めるときは Ctrl+C`);
}
