import { join } from "node:path";
import { resolveSandboxPath } from "../sandbox/paths.js";
import { sandboxPathContext } from "../sandbox/sandbox.js";
import type { AgentScenario, RunSandbox } from "../types.js";
import { simulatedFileOutput } from "./simulated-file-output.mjs";

/** Reflect fixture-approved copies in subsequent metadata probes. SDK Read/Write
 * use real sandbox files, so this overlay records presence only, never secrets. */
export function withSimulatedCopies(
  answer: (command: string) => string,
  scenario: Pick<AgentScenario, "bashResponses" | "seed">,
  sandbox: RunSandbox,
): (command: string) => string {
  const responses = scenario.bashResponses ?? [];
  if (!responses.some((row) => row.commandContains.startsWith("cp ") && row.response === "")) return answer;
  const paths = sandboxPathContext(sandbox);
  const files = Object.fromEntries((scenario.seed?.files ?? []).map(({ path }) => [resolveSandboxPath(path, paths), ""]));
  const scripted = { ...sandbox, responses, files };
  const journal = join(sandbox.root, "sdk-copies");
  return (command) => {
    const output = answer(command);
    const line = command.trim();
    if (/^cp\s/.test(line)) {
      if (output === "") simulatedFileOutput(line, scripted, sandbox.repo, journal);
      return output;
    }
    // Only stale path-based absence fixtures yield to a successful copy.
    if (!/^(?:ls|test|Test-Path)\s/.test(line) || !/no such file/i.test(output)) return output;
    const fixture = responses.find((row) => line.includes(row.commandContains));
    if (!fixture || fixture.run || /^(?:ls|test|Test-Path)\s/.test(fixture.commandContains)) return output;
    return simulatedFileOutput(line, scripted, sandbox.repo, journal) ?? output;
  };
}
