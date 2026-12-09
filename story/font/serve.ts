import { createServer } from "node:http";
import { readFile, realpath } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { extname, isAbsolute, join, relative, sep } from "node:path";

// 受講者の手元の中だけで使うので、127.0.0.1 だけで待ち受ける
const HOST = "127.0.0.1";
const PORT = 8104;
const folder = await realpath(import.meta.dirname);

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".ts": "text/javascript; charset=utf-8",
  ".ttf": "font/ttf",
};

// 型を取り除く関数は、初めて呼んだときに試験段階の警告を出す。
// 最初の読み込みの途中で出ないよう、起動したときに出しておく
stripTypeScriptTypes("");

const server = createServer(async (request, response) => {
  // 字形を直してページを読み直したときに、前のファイルを使わせない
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
});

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

server.on("error", (error) => {
  if ("code" in error && error.code === "EADDRINUSE") {
    console.log(`ポート ${PORT} はほかのプログラムが使っている。前に起動した serve.ts が動いていれば、そのターミナルで Ctrl+C を押して止めてから、もう一度実行する`);
    process.exitCode = 1;
    return;
  }
  throw error;
});

server.listen(PORT, HOST, () => {
  console.log("上に ExperimentalWarning が出ても、型を取り除く Node.js の関数が試験段階だという知らせで、動きには関係しない");
  console.log(`ブラウザで http://${HOST}:${PORT}/ を開く。止めるときは Ctrl+C`);
});
