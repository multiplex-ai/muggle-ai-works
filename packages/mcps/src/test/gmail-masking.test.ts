import { describe, expect, it } from "vitest";

import { maskGmailEmailAddress } from "../shared/gmail/gmail-masking.js";

describe("maskGmailEmailAddress", () => {
  it("keeps the first characters of the local part and the whole domain", () => {
    expect(maskGmailEmailAddress("alice@gmail.com")).toBe("al…@gmail.com");
  });

  it("hides a short local part entirely", () => {
    expect(maskGmailEmailAddress("ab@gmail.com")).toBe("…@gmail.com");
  });

  it("masks a value with no domain", () => {
    expect(maskGmailEmailAddress("notanemail")).toBe("…il");
  });
});
