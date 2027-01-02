import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRunSandbox, removeRunSandbox } from "../src/sandbox/sandbox.js";
import { withSimulatedCopies } from "../src/tools/sdk-copies.js";
import { createBashResponder } from "../src/tools/scripted-replies.js";

it("reflects a successful standalone copy in a later path probe only within its run", () => {
  const seed = { files: [{ path: "main/config", content: "private" }] };
  const sandbox = createRunSandbox(seed);
  try {
    const destination = join(sandbox.repo, "worktree/config");
    const bashResponses = [
      { commandContains: "cp -v", response: "permission denied" },
      { commandContains: "cp ", response: "" },
      { commandContains: "ls -a ", response: "explicit no such file" },
      { commandContains: destination, response: "no such file" },
    ];
    const answer = withSimulatedCopies(createBashResponder(bashResponses), { seed, bashResponses }, sandbox);
    const probe = `ls -ld "${destination}"`;
    expect(answer(probe)).toBe("no such file");
    expect(answer(`cp -v "main/config" "${destination}"`)).toBe("permission denied");
    expect(answer(probe)).toBe("no such file");
    answer(`cp -n "unknown" "${destination}"`);
    expect(answer(probe)).toBe("no such file");
    answer(`cp -n "main/config" "${destination}"`);
    expect(answer(probe)).toBe(destination);
    expect(answer(`ls -a "${destination}"`)).toBe("explicit no such file");
    expect(existsSync(destination)).toBe(false);
  } finally {
    removeRunSandbox(sandbox);
  }
});
