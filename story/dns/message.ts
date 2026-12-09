export const typeA = 1;
const headerLength = 12;
const responseBit = 0x8000;

export type Query = {
  id: number;
  name: string;
  type: number;
};

export function readQuery(message: Buffer): Query | undefined {
  if (message.length < headerLength) return undefined;
  const flags = message.readUInt16BE(2);
  // 応答にも問いが 1 件あるので、問いの数だけでは問い合わせと見分けられない
  if ((flags & responseBit) !== 0) return undefined;
  const questionCount = message.readUInt16BE(4);
  if (questionCount !== 1) return undefined;
  const labels: string[] = [];
  let offset = headerLength;
  while (true) {
    const length = message[offset];
    // 64 以上は名前の圧縮(前に出た名前を指す印)などで、このサーバーは読まない
    if (length === undefined || length > 63) return undefined;
    offset += 1;
    if (length === 0) break;
    if (offset + length > message.length) return undefined;
    const label = message.toString("latin1", offset, offset + length);
    // 英字、数字、ハイフンだけのラベルを読む。点などを許すと、点でつないだ名前が別の名前と同じになる
    if (!/^[A-Za-z0-9-]+$/.test(label)) return undefined;
    labels.push(label);
    offset += length;
  }
  if (offset + 4 > message.length) return undefined;
  return {
    id: message.readUInt16BE(0),
    name: labels.join("."),
    type: message.readUInt16BE(offset),
  };
}
