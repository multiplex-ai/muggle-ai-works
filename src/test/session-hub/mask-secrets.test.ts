import { describe, expect, it } from "vitest";
import { maskSecretsInJsonLine, maskSecretsInText } from "../../session-hub/masking/mask-secrets.js";
import { SYNTHETIC_SECRETS } from "./fixtures.js";

describe("maskSecretsInText", () => {
  it.each([
    [`key ${SYNTHETIC_SECRETS.anthropicKey}`, "key [masked:anthropic-key]"],
    [`token ${SYNTHETIC_SECRETS.githubToken}`, "token [masked:github-token]"],
    [`aws ${SYNTHETIC_SECRETS.awsAccessKey} here`, "aws [masked:aws-access-key] here"],
    [`Authorization: Bearer ${"t".repeat(24)}`, "Authorization: Bearer [masked:bearer-token]"],
    [`jwt ${SYNTHETIC_SECRETS.jwt}`, "jwt [masked:jwt]"],
    [`postgres://admin:${SYNTHETIC_SECRETS.password}@db.local/app`, "postgres://admin:[masked:connection-password]@db.local/app"],
    [`PASSWORD = "${SYNTHETIC_SECRETS.password}"`, 'PASSWORD = "[masked:assigned-secret]"'],
    [`api_key: ${"k".repeat(12)}`, "api_key: [masked:assigned-secret]"],
  ])("masks %s", (original, masked) => {
    expect(maskSecretsInText(original)).toBe(masked);
  });

  it("masks a whole private key block", () => {
    const keyBlock = ["-----BEGIN OPENSSH PRIVATE KEY-----", "b3BlbnNzaC1rZXktdjEAAAAA", "-----END OPENSSH PRIVATE KEY-----"].join("\n");

    expect(maskSecretsInText(`key:\n${keyBlock}\nend`)).toBe("key:\n[masked:private-key]\nend");
  });

  it("leaves ordinary text and short values alone", () => {
    const ordinary = "The password field must be at least 8 characters; token=abc.";

    expect(maskSecretsInText(ordinary)).toBe(ordinary);
  });
});

describe("maskSecretsInJsonLine", () => {
  it("masks nested string values and keeps the line valid JSON", () => {
    const line = JSON.stringify({ message: { content: [{ type: "text", text: `use ${SYNTHETIC_SECRETS.githubToken}` }] }, count: 2 });

    const maskedRecord = JSON.parse(maskSecretsInJsonLine(line));

    expect(maskedRecord).toEqual({ message: { content: [{ type: "text", text: "use [masked:github-token]" }] }, count: 2 });
  });

  it("masks a line that is not JSON as text", () => {
    expect(maskSecretsInJsonLine(`not json ${SYNTHETIC_SECRETS.anthropicKey}`)).toBe("not json [masked:anthropic-key]");
  });
});
