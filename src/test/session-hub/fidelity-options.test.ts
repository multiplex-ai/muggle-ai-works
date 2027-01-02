import { describe, expect, it } from "vitest";
import { fidelityOptionsFor } from "../../session-hub/fidelity/fidelity-options.js";
import type { FidelityInput, FidelityOption, HarnessKind } from "../../session-hub/types.js";
import { readSessionHubFixture } from "./fixtures.js";

interface FidelityCase {
  name: string;
  input: FidelityInput;
  destinationHarness: HarnessKind;
  expectedOptions: FidelityOption[];
}

// The iOS app asserts the same file, so the phone and the machine offer the same levels.
const { cases } = JSON.parse(readSessionHubFixture("fidelity-cases.json")) as { cases: FidelityCase[] };

describe("fidelityOptionsFor", () => {
  it.each(cases.map((fidelityCase) => [fidelityCase.name, fidelityCase] as const))("%s", (_name, fidelityCase) => {
    expect(fidelityOptionsFor(fidelityCase.input, fidelityCase.destinationHarness)).toEqual(fidelityCase.expectedOptions);
  });

  it("recommends exactly one level and never carries working files", () => {
    for (const fidelityCase of cases) {
      const options = fidelityOptionsFor(fidelityCase.input, fidelityCase.destinationHarness);
      expect(options.filter((option) => option.isRecommended)).toHaveLength(1);
      expect(options.every((option) => option.lost.includes("working-files" as never))).toBe(true);
    }
  });
});
