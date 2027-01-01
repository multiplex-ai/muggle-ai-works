/** Encodes a flat dictionary as a binary property list, so the tests need no macOS tool. */
export function encodeBinaryPlist(dictionary: Record<string, boolean | string | string[]>): Buffer {
  const objects: Buffer[] = [Buffer.alloc(0)];
  const add = (encoded: Buffer): number => objects.push(encoded) - 1;
  const header = (type: number, count: number): Buffer =>
    count < 15 ? Buffer.from([(type << 4) | count]) : Buffer.from([(type << 4) | 0x0f, 0x10, count]);
  const addText = (text: string): number => add(Buffer.concat([header(0x5, text.length), Buffer.from(text, "latin1")]));
  const addValue = (value: boolean | string | string[]): number => {
    if (typeof value === "boolean") {
      return add(Buffer.from([value ? 0x09 : 0x08]));
    }
    if (typeof value === "string") {
      return addText(value);
    }
    const items = value.map(addText);
    return add(Buffer.concat([header(0xa, items.length), Buffer.from(items)]));
  };

  const keys = Object.keys(dictionary).map(addText);
  const values = Object.values(dictionary).map(addValue);
  objects[0] = Buffer.concat([header(0xd, keys.length), Buffer.from(keys), Buffer.from(values)]);

  const magic = Buffer.from("bplist00", "latin1");
  const offsets: number[] = [];
  let position = magic.length;
  for (const encoded of objects) {
    offsets.push(position);
    position += encoded.length;
  }
  const offsetTable = Buffer.alloc(offsets.length * 2);
  offsets.forEach((offset, index) => offsetTable.writeUInt16BE(offset, index * 2));
  const trailer = Buffer.alloc(32);
  trailer[6] = 2;
  trailer[7] = 1;
  trailer.writeBigUInt64BE(BigInt(objects.length), 8);
  trailer.writeBigUInt64BE(BigInt(position), 24);
  return Buffer.concat([magic, ...objects, offsetTable, trailer]);
}
