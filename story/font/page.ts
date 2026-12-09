import { glyphOf } from "./font.ts";
import { buildFontFile, fontFiles } from "./font-files.ts";
import { reportPage, type LoadedFont } from "./compare.ts";

const loaded: LoadedFont[] = [];
for (const { path, postScriptName, font } of fontFiles) {
  loaded.push({
    name: font.name,
    path,
    bytes: await loadFont(font.name, path),
    build: () => buildFontFile({ path, postScriptName, font }).bytes,
    cmap: font.cmap,
    dotsOf: (glyphId) => glyphOf(font, glyphId),
  });
}
document.querySelector("#result")!.textContent = reportPage(loaded);

// フォントファイルを読み、その名前の書体としてブラウザに渡す。読み込めなければ undefined
async function loadFont(name: string, path: string) {
  try {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`${response.status}`);
    const buffer = await response.arrayBuffer();
    const bytes = new Uint8Array(buffer.slice(0));
    const face = new FontFace(name, buffer);
    await face.load();
    document.fonts.add(face);
    return bytes;
  } catch {
    return undefined;
  }
}
