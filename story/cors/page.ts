const apiUrl = "http://127.0.0.1:8103/carrots";

const lines = [`このページのオリジン: ${location.origin}`, `API: ${apiUrl}`];
try {
  const response = await fetch(apiUrl);
  lines.push(`読めた(状態 ${response.status}): ${await response.text()}`);
} catch (error) {
  lines.push(`読めなかった: ${String(error)}`);
}
document.querySelector("#result")!.textContent = lines.join("\n");
