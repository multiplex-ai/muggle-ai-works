import { createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, type KeyObject } from "crypto";
import {
  ENVELOPE_CIPHER,
  ENVELOPE_FORMAT_BYTE,
  ENVELOPE_HKDF_INFO,
  ENVELOPE_KEY_BYTES,
  ENVELOPE_NONCE_BYTES,
  ENVELOPE_TAG_BYTES,
  X25519_PKCS8_PREFIX,
} from "../constants.js";
import type { EnvelopeKeyPair, EnvelopeSealOverrides } from "../types.js";

const HEADER_BYTES = 1 + ENVELOPE_KEY_BYTES + ENVELOPE_NONCE_BYTES;

function publicKeyObject(rawPublicKey: Buffer): KeyObject {
  return createPublicKey({ key: { kty: "OKP", crv: "X25519", x: rawPublicKey.toString("base64url") }, format: "jwk" });
}

function privateKeyObject(rawPrivateKey: Buffer): KeyObject {
  return createPrivateKey({ key: Buffer.concat([X25519_PKCS8_PREFIX, rawPrivateKey]), format: "der", type: "pkcs8" });
}

function rawPublicKeyOf(rawPrivateKey: Buffer): string {
  const jwk = createPublicKey(privateKeyObject(rawPrivateKey)).export({ format: "jwk" });
  return Buffer.from(jwk.x as string, "base64url").toString("base64");
}

function envelopeKey(sharedSecret: Buffer, ephemeralPublicKey: Buffer, recipientPublicKey: Buffer): Buffer {
  const salt = Buffer.concat([ephemeralPublicKey, recipientPublicKey]);
  return Buffer.from(hkdfSync("sha256", sharedSecret, salt, ENVELOPE_HKDF_INFO, ENVELOPE_KEY_BYTES));
}

/** Makes a new X25519 key pair, both halves as base64 of their raw 32 bytes. */
export function generateEnvelopeKeyPair(): EnvelopeKeyPair {
  const { privateKey } = generateKeyPairSync("x25519");
  const jwk = privateKey.export({ format: "jwk" });
  return {
    publicKey: Buffer.from(jwk.x as string, "base64url").toString("base64"),
    privateKey: Buffer.from(jwk.d as string, "base64url").toString("base64"),
  };
}

/** The base64 public half of a base64 raw X25519 private key. */
export function publicKeyOf(privateKey: string): string {
  return rawPublicKeyOf(Buffer.from(privateKey, "base64"));
}

/**
 * Seals a plaintext so only the holder of the recipient's private key can open it: X25519 with a fresh ephemeral key,
 * HKDF-SHA256 over the shared secret (salt ephemeral ‖ recipient public key), then AES-256-GCM.
 *
 * Output shape: `0x01 ‖ ephemeral public key (32) ‖ nonce (12) ‖ ciphertext ‖ tag (16)`.
 */
export function sealEnvelope(plaintext: Buffer, recipientPublicKey: string, overrides: EnvelopeSealOverrides = {}): Buffer {
  const recipientRawKey = Buffer.from(recipientPublicKey, "base64");
  const ephemeralRawPrivateKey = overrides.ephemeralPrivateKey === undefined
    ? Buffer.from(generateEnvelopeKeyPair().privateKey, "base64")
    : Buffer.from(overrides.ephemeralPrivateKey, "base64");
  const ephemeralRawPublicKey = Buffer.from(rawPublicKeyOf(ephemeralRawPrivateKey), "base64");
  const sharedSecret = diffieHellman({ privateKey: privateKeyObject(ephemeralRawPrivateKey), publicKey: publicKeyObject(recipientRawKey) });
  const nonce = overrides.nonce ?? randomBytes(ENVELOPE_NONCE_BYTES);
  const cipher = createCipheriv(ENVELOPE_CIPHER, envelopeKey(sharedSecret, ephemeralRawPublicKey, recipientRawKey), nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([Buffer.from([ENVELOPE_FORMAT_BYTE]), ephemeralRawPublicKey, nonce, ciphertext, cipher.getAuthTag()]);
}

/**
 * Opens an envelope sealed to the given private key.
 * @throws When the envelope is malformed, of another format, or sealed to another key.
 */
export function openEnvelope(envelope: Buffer, recipientPrivateKey: string): Buffer {
  if (envelope.length < HEADER_BYTES + ENVELOPE_TAG_BYTES || envelope[0] !== ENVELOPE_FORMAT_BYTE) {
    throw new Error("not a Session Hub envelope");
  }
  const recipientRawPrivateKey = Buffer.from(recipientPrivateKey, "base64");
  const ephemeralRawPublicKey = envelope.subarray(1, 1 + ENVELOPE_KEY_BYTES);
  const nonce = envelope.subarray(1 + ENVELOPE_KEY_BYTES, HEADER_BYTES);
  const ciphertext = envelope.subarray(HEADER_BYTES, envelope.length - ENVELOPE_TAG_BYTES);
  const sharedSecret = diffieHellman({ privateKey: privateKeyObject(recipientRawPrivateKey), publicKey: publicKeyObject(ephemeralRawPublicKey) });
  const recipientRawPublicKey = Buffer.from(rawPublicKeyOf(recipientRawPrivateKey), "base64");
  const decipher = createDecipheriv(ENVELOPE_CIPHER, envelopeKey(sharedSecret, ephemeralRawPublicKey, recipientRawPublicKey), nonce);
  decipher.setAuthTag(envelope.subarray(envelope.length - ENVELOPE_TAG_BYTES));
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/** Seals a JSON value and returns the envelope as base64, the form the archive stores and moves. */
export function sealJson(value: unknown, recipientPublicKey: string): string {
  return sealEnvelope(Buffer.from(JSON.stringify(value), "utf8"), recipientPublicKey).toString("base64");
}

/** Opens a base64 envelope holding JSON. */
export function openJson<T>(sealedBase64: string, recipientPrivateKey: string): T {
  return JSON.parse(openEnvelope(Buffer.from(sealedBase64, "base64"), recipientPrivateKey).toString("utf8")) as T;
}

/** Short fingerprint of a public key, shown on both the machine and the phone so the user can compare them. */
export function keyFingerprint(publicKey: string): string {
  return Buffer.from(publicKey, "base64").subarray(0, 6).toString("hex").match(/.{4}/g)!.join("-");
}
