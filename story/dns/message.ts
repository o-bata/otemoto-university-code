export const typeA = 1;
const classInternet = 1;
const headerLength = 12;
const responseBit = 0x8000;
const recursionDesiredBit = 0x0100;
const ttlSeconds = 60;
const nameError = 3;

export type Query = {
  id: number;
  recursionDesired: boolean;
  name: string;
  type: number;
  // 名前、種類、クラスのバイト列。応答にそのまま写す
  question: Buffer;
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
    recursionDesired: (flags & recursionDesiredBit) !== 0,
    name: labels.join("."),
    type: message.readUInt16BE(offset),
    question: message.subarray(headerLength, offset + 4),
  };
}

export function writeResponse(query: Query, address: string | undefined): Buffer {
  const header = Buffer.alloc(headerLength);
  header.writeUInt16BE(query.id, 0);
  const responseCode = address === undefined ? nameError : 0;
  header.writeUInt16BE(responseBit | (query.recursionDesired ? recursionDesiredBit : 0) | responseCode, 2);
  header.writeUInt16BE(1, 4);
  header.writeUInt16BE(address === undefined ? 0 : 1, 6);
  if (address === undefined) return Buffer.concat([header, query.question]);
  const name = query.question.subarray(0, query.question.length - 4);
  const record = Buffer.alloc(14);
  record.writeUInt16BE(typeA, 0);
  record.writeUInt16BE(classInternet, 2);
  record.writeUInt32BE(ttlSeconds, 4);
  record.writeUInt16BE(4, 8);
  address.split(".").forEach((part, index) => record.writeUInt8(Number(part), 10 + index));
  return Buffer.concat([header, query.question, name, record]);
}
