import type { IncomingMessage, ServerResponse } from "node:http";

// うさぎのにんじんの数を返す API
export function handleApi(request: IncomingMessage, response: ServerResponse) {
  if (request.method !== "GET" || request.url !== "/carrots") {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "http://127.0.0.1:8102",
  });
  response.end(JSON.stringify({ owner: "うさぎ", carrots: 3 }));
}
