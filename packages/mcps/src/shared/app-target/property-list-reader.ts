/** Reads the platform keys of an XML or binary property list without macOS tools. */

import type { IPlatformPropertyList } from "./app-target-types.js";

const IPHONE_REQUIRED_KEY = "LSRequiresIPhoneOS";
const SUPPORTED_PLATFORMS_KEY = "CFBundleSupportedPlatforms";

const BINARY_MAGIC = "bplist00";
const TRAILER_LENGTH = 32;
const EXTENDED_COUNT = 0x0f;
const TRUE_MARKER = 0x09;

enum BinaryObjectTypeEnum {
  Ascii = 0x5,
  Utf16 = 0x6,
  Array = 0xa,
  Dictionary = 0xd,
}

type BinaryValue = boolean | string | string[] | null;

class BinaryPropertyList {
  private readonly offsetSize: number;
  private readonly referenceSize: number;
  private readonly topObject: number;
  private readonly offsetTable: number;

  constructor(private readonly data: Buffer) {
    const trailer = data.length - TRAILER_LENGTH;
    this.offsetSize = data.readUInt8(trailer + 6);
    this.referenceSize = data.readUInt8(trailer + 7);
    this.topObject = Number(data.readBigUInt64BE(trailer + 16));
    this.offsetTable = Number(data.readBigUInt64BE(trailer + 24));
  }

  /** Values of the top dictionary's `wantedKeys`; nested containers other than string arrays read as null. */
  readTopValues(wantedKeys: string[]): Map<string, BinaryValue> {
    const values = new Map<string, BinaryValue>();
    const { type, count, start } = this.readHeader(this.topObject);
    if (type !== BinaryObjectTypeEnum.Dictionary) {
      return values;
    }
    for (let index = 0; index < count; index++) {
      const key = this.readText(this.readReference(start, index));
      if (key !== null && wantedKeys.includes(key)) {
        values.set(key, this.readValue(this.readReference(start, count + index)));
      }
    }
    return values;
  }

  private readHeader(object: number): { type: number; count: number; start: number } {
    const offset = this.data.readUIntBE(this.offsetTable + object * this.offsetSize, this.offsetSize);
    const marker = this.data.readUInt8(offset);
    const shortCount = marker & 0x0f;
    if (shortCount !== EXTENDED_COUNT) {
      return { type: marker >> 4, count: shortCount, start: offset + 1 };
    }
    const countSize = 2 ** (this.data.readUInt8(offset + 1) & 0x0f);
    return { type: marker >> 4, count: this.data.readUIntBE(offset + 2, countSize), start: offset + 2 + countSize };
  }

  private readReference(start: number, index: number): number {
    return this.data.readUIntBE(start + index * this.referenceSize, this.referenceSize);
  }

  private readText(object: number): string | null {
    const { type, count, start } = this.readHeader(object);
    if (type === BinaryObjectTypeEnum.Ascii) {
      return this.data.toString("latin1", start, start + count);
    }
    if (type === BinaryObjectTypeEnum.Utf16) {
      return Buffer.from(this.data.subarray(start, start + count * 2)).swap16().toString("utf16le");
    }
    return null;
  }

  private readValue(object: number): BinaryValue {
    const { type, count, start } = this.readHeader(object);
    if (type === 0) {
      return count === TRUE_MARKER;
    }
    if (type !== BinaryObjectTypeEnum.Array) {
      return this.readText(object);
    }
    const items: string[] = [];
    for (let index = 0; index < count; index++) {
      items.push(this.readText(this.readReference(start, index)) ?? "");
    }
    return items;
  }
}

function readBinary(data: Buffer): IPlatformPropertyList | null {
  try {
    const values = new BinaryPropertyList(data).readTopValues([IPHONE_REQUIRED_KEY, SUPPORTED_PLATFORMS_KEY]);
    const platforms = values.get(SUPPORTED_PLATFORMS_KEY);
    return {
      isIphoneRequired: values.get(IPHONE_REQUIRED_KEY) === true,
      supportedPlatforms: Array.isArray(platforms) ? platforms : [],
    };
  } catch {
    return null;
  }
}

function readXml(text: string): IPlatformPropertyList {
  const content = text.replace(/<!--[\s\S]*?-->/g, "");
  const platforms = new RegExp(`<key>${SUPPORTED_PLATFORMS_KEY}</key>\\s*<array>([\\s\\S]*?)</array>`).exec(content);
  return {
    isIphoneRequired: new RegExp(`<key>${IPHONE_REQUIRED_KEY}</key>\\s*<true\\s*/>`).test(content),
    supportedPlatforms: [...(platforms?.[1] ?? "").matchAll(/<string>([^<]*)<\/string>/g)].map((match) => match[1].trim()),
  };
}

/** @returns Null when a binary list is damaged. */
export function readPlatformPropertyList(data: Buffer): IPlatformPropertyList | null {
  return data.toString("latin1", 0, BINARY_MAGIC.length) === BINARY_MAGIC
    ? readBinary(data)
    : readXml(data.toString("utf8"));
}

/** tvOS apps also set the iPhone key, so a list of supported platforms decides when there is one. */
export function isIosPropertyList(data: Buffer): boolean {
  const propertyList = readPlatformPropertyList(data);
  if (propertyList === null) {
    return false;
  }
  return propertyList.supportedPlatforms.length > 0
    ? propertyList.supportedPlatforms.some((platform) => platform.startsWith("iPhone"))
    : propertyList.isIphoneRequired;
}
