import { describe, expect, it } from "vitest";
import { detectPrReopened, detectPrTerminal } from "../../guardrails/prTerminal";
import { PrTerminalVerdict } from "../../guardrails/types";

const MERGED_LINE = "  > 12|  stderr: \"✓ Merged pull request #5 (feat: x)\"\n";
const CLOSED_LINE = "✓ Closed pull request #5 (feat: x)\n";
const REOPENED_LINE = "✓ Reopened pull request #5 (feat: x)\n";

const shellCall = (command: string, stdout: string): Parameters<typeof detectPrTerminal>[0] => ({
  tool_name: "Bash",
  tool_input: { command: command },
  tool_response: { stdout: stdout },
});

const withAction = (command: string, action: string): string => command.replace(/(pr|mr) merge/g, `$1 ${action}`);

describe("a forge success line counts only when the call invokes the forge command", () => {
  it.each([
    [
      "a fixture written by heredoc, then a test run",
      "cat > x.test.ts <<'EOF'\nconst command = \"gh pr merge 556 --squash\";\ngh pr merge 556 --squash\nEOF\nnpx vitest run x.test.ts",
    ],
    ["a search for the command", "grep -rn 'gh pr merge' src"],
    ["an echoed reminder", 'echo "next: gh pr merge 5" && cat notes.md'],
    [
      "a commit message",
      "git commit -m \"$(cat <<'EOF'\nfix: the merge didn't settle\n\ngh pr merge 5\nEOF\n)\" && git show",
    ],
    ["a comment", "# don't gh pr merge 5 yet\ncat notes.md"],
    ["another gh command naming it", 'gh pr edit 5 --title "run gh pr merge 5"'],
  ])("reads no merge, close or reopen from %s", (_label, command) => {
    expect(detectPrTerminal(shellCall(command, MERGED_LINE))).toBeNull();
    expect(detectPrTerminal(shellCall(withAction(command, "close"), CLOSED_LINE))).toBeNull();
    expect(detectPrReopened(shellCall(withAction(command, "reopen"), REOPENED_LINE))).toBeNull();
  });

  it.each([
    "gh pr merge 5 --squash",
    "cd /repo && gh pr merge 5 --squash 2>&1 | tail -3",
    'bash -c "cd /repo && gh pr merge 5 --squash"',
    "bash -lc 'gh pr merge 5'",
    "GH_TOKEN=$(gh auth token) gh pr merge 5",
    "env GH_HOST=github.com gh pr merge 5",
    "cd /repo && \\\n  gh pr merge 5 \\\n  --squash",
    "timeout 60 gh pr merge 5",
    "(cd /repo; gh pr merge 5)",
    "if gh pr merge 5; then echo ok; fi",
    "for number in 5 6; do gh pr merge $number; done",
    "echo 5 | xargs -n 1 gh pr merge",
    'merged="$(gh pr merge 5 2>&1)"; echo "$merged"',
    "bash <<'EOF'\ngh pr merge 5\nEOF",
    "eval 'gh pr merge 5'",
    "glab mr merge 5 --yes",
    "foreach ($number in 5, 6) { gh pr merge $number }",
  ])("detects a real merge, close and reopen: %s", (command) => {
    expect(detectPrTerminal(shellCall(command, MERGED_LINE))).toEqual({ prNumber: 5, verdict: PrTerminalVerdict.Merged });
    expect(detectPrTerminal(shellCall(withAction(command, "close"), CLOSED_LINE))).toEqual({
      prNumber: 5,
      verdict: PrTerminalVerdict.Closed,
    });
    expect(detectPrReopened(shellCall(withAction(command, "reopen"), REOPENED_LINE))).toBe(5);
  });
});
