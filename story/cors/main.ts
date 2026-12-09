import { createServer } from "node:http";
import { handleApi } from "./api.ts";

// serve.ts が動いていてもぶつからないよう、空いているポートで API を一時的に立てる
const server = createServer(handleApi);
server.listen(0, "127.0.0.1", async () => {
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("API のポートが分からない");
  const apiUrl = `http://127.0.0.1:${address.port}/carrots`;

  console.log("端末から API を呼ぶ(main.ts が api.ts で API を一時的に立てる)");
  const response = await fetch(apiUrl);
  console.log(`  状態: ${response.status}`);
  console.log(`  Access-Control-Allow-Origin: ${response.headers.get("access-control-allow-origin") ?? "無い"}`);
  console.log(`  本文: ${await response.text()}`);

  server.close();
});
