// フォントファイル(TrueType)の書き出し。表の並べ方、長さ、チェックサムなど、
// 字形と cmap のほかの決まりごとだけを受け持つ

export type Point = readonly [x: number, y: number];
export type Contour = readonly Point[];

// 1 点を 128 単位にし、8 点で 1 em。ベースラインの上に 7 点、下に 1 点
export const DOT = 128;
export const ASCENT = DOT * 7;
const DESCENT = DOT;
const UNITS_PER_EM = DOT * 8;
// 字の右に 1 点分の空きを置く
const ADVANCE = DOT * 9;

export type FontFileInput = {
  postScriptName: string;
  glyphs: ReadonlyMap<number, readonly Contour[]>;
  cmap: Readonly<Record<string, number>>;
};

class ByteWriter {
  readonly bytes: number[] = [];
  uint8(value: number) {
    this.bytes.push(value & 0xff);
  }
  uint16(value: number) {
    this.uint8(value >> 8);
    this.uint8(value);
  }
  int16(value: number) {
    this.uint16(value < 0 ? value + 0x10000 : value);
  }
  uint32(value: number) {
    this.uint16(Math.floor(value / 0x10000));
    this.uint16(value % 0x10000);
  }
  tag(name: string) {
    for (const char of name) this.uint8(char.charCodeAt(0));
  }
  padTo4() {
    while (this.bytes.length % 4 !== 0) this.uint8(0);
  }
}

function checksum(bytes: readonly number[]) {
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 4) {
    const word = ((bytes[i] ?? 0) * 0x1000000) + ((bytes[i + 1] ?? 0) << 16) + ((bytes[i + 2] ?? 0) << 8) + (bytes[i + 3] ?? 0);
    sum = (sum + word) % 0x100000000;
  }
  return sum;
}

function codePointsOf(cmap: Readonly<Record<string, number>>) {
  return Object.entries(cmap)
    .map(([char, glyphId]) => {
      const codePoints = [...char];
      if (codePoints.length !== 1) {
        throw new Error(`cmap の「${char}」は符号位置が ${codePoints.length} つあるので、フォントファイルの cmap に入れられない`);
      }
      return { codePoint: char.codePointAt(0) ?? 0, glyphId };
    })
    .sort((a, b) => a.codePoint - b.codePoint);
}

function glyfEntry(contours: readonly Contour[]) {
  const out = new ByteWriter();
  const points = contours.flat();
  if (points.length === 0) return { bytes: out.bytes, points: 0, xMin: 0 };
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  out.int16(contours.length);
  out.int16(Math.min(...xs));
  out.int16(Math.min(...ys));
  out.int16(Math.max(...xs));
  out.int16(Math.max(...ys));
  let end = -1;
  for (const contour of contours) {
    end += contour.length;
    out.uint16(end);
  }
  out.uint16(0);
  // すべての点を輪郭の上の点(曲線の制御点ではない)にする
  for (let i = 0; i < points.length; i++) out.uint8(0x01);
  let previous = 0;
  for (const [x] of points) {
    out.int16(x - previous);
    previous = x;
  }
  previous = 0;
  for (const [, y] of points) {
    out.int16(y - previous);
    previous = y;
  }
  return { bytes: out.bytes, points: points.length, xMin: Math.min(...xs) };
}

function cmapTable(entries: readonly { codePoint: number; glyphId: number }[]) {
  const bmp = entries.filter(({ codePoint }) => codePoint <= 0xffff);
  const segments = [...bmp.map(({ codePoint, glyphId }) => ({ start: codePoint, end: codePoint, delta: (glyphId - codePoint + 0x10000) % 0x10000 })), { start: 0xffff, end: 0xffff, delta: 1 }];
  const format4 = new ByteWriter();
  const searchRange = 2 * 2 ** Math.floor(Math.log2(segments.length));
  format4.uint16(4);
  format4.uint16(16 + segments.length * 8);
  format4.uint16(0);
  format4.uint16(segments.length * 2);
  format4.uint16(searchRange);
  format4.uint16(Math.log2(searchRange / 2));
  format4.uint16(segments.length * 2 - searchRange);
  for (const { end } of segments) format4.uint16(end);
  format4.uint16(0);
  for (const { start } of segments) format4.uint16(start);
  for (const { delta } of segments) format4.uint16(delta);
  for (let i = 0; i < segments.length; i++) format4.uint16(0);

  // U+10000 から先の字(「𠮷」など)は format 12 でしか引けない
  const format12 = new ByteWriter();
  format12.uint16(12);
  format12.uint16(0);
  format12.uint32(16 + entries.length * 12);
  format12.uint32(0);
  format12.uint32(entries.length);
  for (const { codePoint, glyphId } of entries) {
    format12.uint32(codePoint);
    format12.uint32(codePoint);
    format12.uint32(glyphId);
  }

  const out = new ByteWriter();
  out.uint16(0);
  out.uint16(2);
  out.uint16(3);
  out.uint16(1);
  out.uint32(4 + 8 * 2);
  out.uint16(3);
  out.uint16(10);
  out.uint32(4 + 8 * 2 + format4.bytes.length);
  out.bytes.push(...format4.bytes, ...format12.bytes);
  return out.bytes;
}

function nameTable(postScriptName: string) {
  const records: [number, string][] = [[1, postScriptName], [2, "Regular"], [3, postScriptName], [4, postScriptName], [6, postScriptName]];
  const out = new ByteWriter();
  const strings = new ByteWriter();
  out.uint16(0);
  out.uint16(records.length);
  out.uint16(6 + records.length * 12);
  for (const [nameId, text] of records) {
    out.uint16(3);
    out.uint16(1);
    out.uint16(0x409);
    out.uint16(nameId);
    out.uint16(text.length * 2);
    out.uint16(strings.bytes.length);
    for (const char of text) strings.uint16(char.charCodeAt(0));
  }
  out.bytes.push(...strings.bytes);
  return out.bytes;
}

export function buildTrueType({ postScriptName, glyphs, cmap }: FontFileInput) {
  if (!glyphs.has(0)) throw new Error("字形 0 が無い。フォントファイルの字形 0 は表に無い文字の代わりに使う");
  const glyphCount = Math.max(...glyphs.keys()) + 1;
  const entries = codePointsOf(cmap);

  const glyf = new ByteWriter();
  const loca = new ByteWriter();
  const hmtx = new ByteWriter();
  let maxPoints = 0;
  let maxContours = 0;
  for (let glyphId = 0; glyphId < glyphCount; glyphId++) {
    const contours = glyphs.get(glyphId) ?? [];
    const entry = glyfEntry(contours);
    loca.uint32(glyf.bytes.length);
    glyf.bytes.push(...entry.bytes);
    glyf.padTo4();
    maxPoints = Math.max(maxPoints, entry.points);
    maxContours = Math.max(maxContours, contours.length);
    // 左の余白は字形の左端と同じにする。違うと、ブラウザが字形を横にずらして描く
    hmtx.uint16(ADVANCE);
    hmtx.int16(entry.xMin);
  }
  loca.uint32(glyf.bytes.length);

  const head = new ByteWriter();
  head.uint32(0x10000);
  head.uint32(0x10000);
  head.uint32(0);
  head.uint32(0x5f0f3cf5);
  head.uint16(0b1011);
  head.uint16(UNITS_PER_EM);
  for (let i = 0; i < 4; i++) head.uint32(0);
  head.int16(0);
  head.int16(-DESCENT);
  head.int16(UNITS_PER_EM);
  head.int16(ASCENT);
  head.uint16(0);
  head.uint16(8);
  head.int16(2);
  head.int16(1);
  head.int16(0);

  const hhea = new ByteWriter();
  hhea.uint32(0x10000);
  hhea.int16(ASCENT);
  hhea.int16(-DESCENT);
  hhea.int16(0);
  hhea.uint16(ADVANCE);
  hhea.int16(0);
  hhea.int16(0);
  hhea.int16(UNITS_PER_EM);
  hhea.int16(1);
  hhea.int16(0);
  hhea.int16(0);
  for (let i = 0; i < 4; i++) hhea.int16(0);
  hhea.int16(0);
  hhea.uint16(glyphCount);

  const maxp = new ByteWriter();
  maxp.uint32(0x10000);
  maxp.uint16(glyphCount);
  maxp.uint16(maxPoints);
  maxp.uint16(maxContours);
  maxp.uint16(0);
  maxp.uint16(0);
  maxp.uint16(2);
  for (let i = 0; i < 8; i++) maxp.uint16(0);

  const os2 = new ByteWriter();
  os2.uint16(4);
  os2.int16(ADVANCE);
  os2.uint16(400);
  os2.uint16(5);
  os2.uint16(0);
  for (let i = 0; i < 11; i++) os2.int16(0);
  for (let i = 0; i < 10; i++) os2.uint8(0);
  for (let i = 0; i < 4; i++) os2.uint32(0);
  os2.tag("NONE");
  os2.uint16(0x40);
  os2.uint16(Math.min(entries[0]?.codePoint ?? 0, 0xffff));
  os2.uint16(Math.min(entries.at(-1)?.codePoint ?? 0, 0xffff));
  os2.int16(ASCENT);
  os2.int16(-DESCENT);
  os2.int16(0);
  os2.uint16(ASCENT);
  os2.uint16(DESCENT);
  os2.uint32(0);
  os2.uint32(0);
  os2.int16(0);
  os2.int16(0);
  os2.uint16(0);
  os2.uint16(0x20);
  os2.uint16(1);

  const post = new ByteWriter();
  post.uint32(0x30000);
  post.uint32(0);
  post.int16(-DOT);
  post.int16(DOT / 2);
  post.uint32(0);
  for (let i = 0; i < 4; i++) post.uint32(0);

  // 表の目録は名前の順に並べる決まり
  const tables: [string, number[]][] = [
    ["OS/2", os2.bytes],
    ["cmap", cmapTable(entries)],
    ["glyf", glyf.bytes],
    ["head", head.bytes],
    ["hhea", hhea.bytes],
    ["hmtx", hmtx.bytes],
    ["loca", loca.bytes],
    ["maxp", maxp.bytes],
    ["name", nameTable(postScriptName)],
    ["post", post.bytes],
  ];
  const directory = new ByteWriter();
  const body = new ByteWriter();
  const entrySelector = Math.floor(Math.log2(tables.length));
  const searchRange = 2 ** entrySelector * 16;
  directory.uint32(0x10000);
  directory.uint16(tables.length);
  directory.uint16(searchRange);
  directory.uint16(entrySelector);
  directory.uint16(tables.length * 16 - searchRange);
  const bodyStart = 12 + tables.length * 16;
  let headOffset = 0;
  for (const [tag, bytes] of tables) {
    const offset = bodyStart + body.bytes.length;
    if (tag === "head") headOffset = offset;
    directory.tag(tag);
    directory.uint32(checksum(bytes));
    directory.uint32(offset);
    directory.uint32(bytes.length);
    body.bytes.push(...bytes);
    body.padTo4();
  }
  const file = new Uint8Array([...directory.bytes, ...body.bytes]);
  const adjustment = (0xb1b0afba - checksum([...file]) + 0x100000000) % 0x100000000;
  new DataView(file.buffer).setUint32(headOffset + 8, adjustment);
  return { bytes: file, tableTags: tables.map(([tag]) => tag) };
}
