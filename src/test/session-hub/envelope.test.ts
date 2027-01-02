import { describe, expect, it } from "vitest";
import { generateEnvelopeKeyPair, keyFingerprint, openEnvelope, openJson, publicKeyOf, sealEnvelope, sealJson } from "../../session-hub/crypto/envelope.js";
import { readSessionHubFixture } from "./fixtures.js";

const vector = JSON.parse(readSessionHubFixture("envelope-vector.json")) as Record<string, string>;

describe("sealed envelopes", () => {
  it("reproduces the committed interop vector byte for byte from its keys and nonce", () => {
    const envelope = sealEnvelope(Buffer.from(vector.plaintext!, "utf8"), vector.recipientPublicKey!, {
      ephemeralPrivateKey: vector.ephemeralPrivateKey!,
      nonce: Buffer.from(vector.nonce!, "base64"),
    });

    expect(envelope.toString("base64")).toBe(vector.envelope);
  });

  it("opens the committed vector with the recipient's private key", () => {
    expect(openEnvelope(Buffer.from(vector.envelope!, "base64"), vector.recipientPrivateKey!).toString("utf8")).toBe(vector.plaintext);
  });

  it("derives each public key from its private half", () => {
    expect(publicKeyOf(vector.recipientPrivateKey!)).toBe(vector.recipientPublicKey);
    expect(publicKeyOf(vector.ephemeralPrivateKey!)).toBe(vector.ephemeralPublicKey);
  });

  it("round-trips JSON sealed to a fresh key pair, with a fresh ephemeral key each time", () => {
    const recipient = generateEnvelopeKeyPair();

    const first = sealJson({ turns: ["hello"] }, recipient.publicKey);
    const second = sealJson({ turns: ["hello"] }, recipient.publicKey);

    expect(openJson(first, recipient.privateKey)).toEqual({ turns: ["hello"] });
    expect(first).not.toBe(second);
  });

  it("refuses to open with another key, and refuses a tampered or foreign envelope", () => {
    const recipient = generateEnvelopeKeyPair();
    const stranger = generateEnvelopeKeyPair();
    const envelope = sealEnvelope(Buffer.from("private words"), recipient.publicKey);
    const tampered = Buffer.from(envelope);
    tampered[tampered.length - 1]! ^= 0xff;

    expect(() => openEnvelope(envelope, stranger.privateKey)).toThrow();
    expect(() => openEnvelope(tampered, recipient.privateKey)).toThrow();
    expect(() => openEnvelope(Buffer.from([0x02, 0x00]), recipient.privateKey)).toThrow("not a Session Hub envelope");
  });

  it("shows a short fingerprint both devices can compare", () => {
    expect(keyFingerprint(vector.recipientPublicKey!)).toMatch(/^[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}$/);
  });
});
