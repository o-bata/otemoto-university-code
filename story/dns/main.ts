import { createSocket } from "node:dgram";
import { Resolver } from "node:dns/promises";
import { parseArgs } from "node:util";
import { handleQuery } from "./server.ts";

const host = "127.0.0.1";
const port = 1053;
const defaultNames = ["rabbit.test", "friend.test", "rabit.test"];
// 答えを返さないステップでも長く待たないよう、0.5 秒で時間切れにする
const timeoutMs = 500;

function readArgs() {
  try {
    const { values, positionals } = parseArgs({
      options: { serve: { type: "boolean", default: false } },
      allowPositionals: true,
    });
    if (values.serve && positionals.length > 0) return undefined;
    return { serve: values.serve, names: positionals.length > 0 ? positionals : defaultNames };
  } catch {
    return undefined;
  }
}

const args = readArgs();
if (args === undefined) {
  console.error("使い方: node story/dns/main.ts [名前 ...]");
  console.error("        node story/dns/main.ts --serve");
  process.exit(1);
}

const server = createSocket("udp4");

server.on("message", (message, sender) => {
  const response = handleQuery(message);
  if (response !== undefined) server.send(response, sender.port, sender.address);
});

server.on("error", (error) => {
  if ("code" in error && error.code === "EADDRINUSE") {
    console.error(`${host}:${port} を別のプログラムが使っているので、DNS サーバーを起動できない`);
    console.error("起動したままの DNS サーバー(--serve)があれば、Ctrl+C で止めてから、もう一度実行する");
    process.exit(1);
  }
  throw error;
});

async function askAll(names: string[]) {
  const resolver = new Resolver({ timeout: timeoutMs, tries: 1 });
  resolver.setServers([`${host}:${port}`]);
  for (const name of names) {
    console.log(`${name} を問い合わせる`);
    try {
      const addresses = await resolver.resolve4(name);
      console.log(`  [問い合わせた側] 答え: ${addresses.join(", ")}`);
    } catch (error) {
      const code = error instanceof Error && "code" in error ? String(error.code) : String(error);
      console.log(`  [問い合わせた側] 答えを得られなかった: ${code}`);
    }
  }
}

server.bind(port, host, async () => {
  console.log(`DNS サーバーを ${host}:${port} で起動した`);
  if (args.serve) {
    console.log("問い合わせを待っている(Ctrl+C で止める)");
    return;
  }
  await askAll(args.names);
  server.close();
  console.log("DNS サーバーを止めた");
});
