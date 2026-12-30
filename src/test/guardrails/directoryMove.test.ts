import { describe, expect, it } from "vitest";
import { directoryAtStep } from "../../guardrails/directoryMove";
import { splitShellSteps } from "../../guardrails/shellCommands";

const START = "C:/start";
const isKnownDirectory = (path: string): boolean => ["c:/repo", "c:/other"].includes(path.toLowerCase());

function directoryAtLastStep(command: string): string | undefined {
  const steps = splitShellSteps(command);
  return directoryAtStep(steps, steps.length - 1, START, isKnownDirectory);
}

describe("splitShellSteps", () => {
  it("places each command in the script with the separators before it", () => {
    const script = `cd "/a b" &&\n  ls; # note\n(pwd)`;
    expect(splitShellSteps(script)).toEqual([
      { words: ["cd", "/a b"], operator: "", startIndex: 0 },
      { words: ["ls"], operator: "&&\n", startIndex: script.indexOf("ls") },
      { words: ["pwd"], operator: ";\n(", startIndex: script.indexOf("pwd") },
    ]);
  });

  it("keeps a heredoc-fed shell's script as one word", () => {
    expect(splitShellSteps("bash <<EOF\ncd /a\nls\nEOF\n").map((step) => step.words)).toEqual([["bash"], ["cd /a\nls"]]);
  });
});

describe("directoryAtStep", () => {
  it("stays in the start directory when nothing moved", () => {
    expect(directoryAtLastStep("git fetch && ls")).toBe(START);
  });

  it.each([
    "cd C:/repo && ls",
    "cd C:/repo; ls",
    "cd C:/repo\nls",
    "cd -- 'C:/repo' && ls",
    "cd C:/other && cd C:/repo && ls",
    "pushd C:/repo > /dev/null && ls",
    'Set-Location -LiteralPath "C:/repo"; ls',
    "git fetch && cd C:/repo && ls",
  ])("follows %j", (command) => {
    expect(directoryAtLastStep(command)).toBe("C:/repo");
  });

  it.each([
    'cd "$REPO" && ls',
    "cd `pwd` && ls",
    "cd ~/repo && ls",
    "cd - && ls",
    "cd && ls",
    "cd C:/missing && ls",
    "cd C:/repo C:/other && ls",
    "pushd C:/repo && popd && ls",
    "cd C:/repo || ls",
    "cd C:/repo | ls",
    "cd C:/repo & ls",
    "(cd C:/repo) && ls",
    "git fetch && cd C:/repo; ls",
    "! cd C:/repo; ls",
    "bash <<EOF\ncd C:/repo\nEOF\nls",
  ])("reads no directory for certain out of %j", (command) => {
    expect(directoryAtLastStep(command)).toBeUndefined();
  });

  it.runIf(process.platform === "win32")("reads Git Bash's drive spelling, and no other rooted path", () => {
    expect(directoryAtLastStep("cd /c/repo && ls")?.toLowerCase()).toBe("c:/repo");
    expect(directoryAtLastStep("cd /tmp && ls")).toBeUndefined();
  });
});
