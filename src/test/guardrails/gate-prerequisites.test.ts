import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import {
  GATE_OPENING_SHORT_CIRCUITS,
  GATE_PREREQUISITE_CASE,
  GATE_PREREQUISITE_CHECK,
  GATE_SCRIPT_NAME,
  GATE_WANTS_OPENING,
  PLUGIN_SCRIPTS_DIR,
} from "./support/constants.js";

// The dispatchers skip a gate without reading it when guardrail_gate_may_fire's check for it fails. That is only
// behaviour-preserving while the gate's own pre-filter opens with the same check and answers no when it fails, so
// every pairing is held to its gate's source here.
function gatePrerequisitePairs(): Array<[string, string]> {
  const library = readFileSync(join(PLUGIN_SCRIPTS_DIR, "guardrail-lib.sh"), "utf-8");
  const caseBody = library.match(GATE_PREREQUISITE_CASE)?.[1];
  if (!caseBody) throw new Error("guardrail-lib.sh defines no guardrail_gate_may_fire case");
  return caseBody.split(";;").flatMap((arm) => {
    const check = arm.trim().match(GATE_PREREQUISITE_CHECK)?.[1];
    const gateScripts = arm.match(GATE_SCRIPT_NAME) ?? [];
    return check ? gateScripts.map((gateScript): [string, string] => [gateScript, check]) : [];
  });
}

describe("guardrail_gate_may_fire", () => {
  const pairs = gatePrerequisitePairs();

  it("pairs at least one gate with a check", () => {
    expect(pairs.length).toBeGreaterThan(0);
  });

  it.each(pairs)("%s opens its pre-filter with %s, failing alone", (gateScript, check) => {
    const gatePath = join(PLUGIN_SCRIPTS_DIR, gateScript);
    expect(existsSync(gatePath), `${gateScript} is paired but does not exist`).toBe(true);
    const opening = readFileSync(gatePath, "utf-8").match(GATE_WANTS_OPENING);
    expect(opening?.[1], `${gateScript}'s guardrail_wants does not open with ${check}`).toBe(check);
    const openingRest = `${opening?.[2] ?? ""}\n${opening?.[3] ?? ""}`;
    expect(
      GATE_OPENING_SHORT_CIRCUITS.some((shortCircuit) => shortCircuit.test(openingRest)),
      `${gateScript}'s opening ${check} does not short-circuit its pre-filter`,
    ).toBe(true);
  });
});
