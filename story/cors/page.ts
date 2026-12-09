const apiUrl = "http://127.0.0.1:8103/carrots";

const lines = [`このページのオリジン: ${location.origin}`, `API: ${apiUrl}`];
document.querySelector("#result")!.textContent = lines.join("\n");
