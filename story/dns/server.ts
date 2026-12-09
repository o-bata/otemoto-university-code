export function handleQuery(message: Buffer): Buffer | undefined {
  const bytes = [...message].map((byte) => byte.toString(16).padStart(2, "0")).join(" ");
  console.log(`  [サーバー] ${message.length} バイト受け取った: ${bytes}`);
  console.log("  [サーバー] まだ読めないので答えない");
  return undefined;
}
