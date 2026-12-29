import { describe, expect, it } from "vitest";
import { splitShellCommands } from "../../guardrails/shellCommands";

describe("splitShellCommands", () => {
  it("splits on separators and removes quotes", () => {
    expect(splitShellCommands("cd /p && cat 'a b.md'; ls | wc")).toEqual([["cd", "/p"], ["cat", "a b.md"], ["ls"], ["wc"]]);
  });

  it("keeps a Windows path's separators", () => {
    expect(splitShellCommands("cd C:\\Users\\me && ls")).toEqual([["cd", "C:\\Users\\me"], ["ls"]]);
  });

  it.each([
    ["quoted delimiter", "cat > a.ts <<'EOF'\npnpm test\nEOF\nls"],
    ["bare delimiter", "cat > a.ts <<EOF\npnpm test\nEOF\nls"],
    ["indented delimiter", "cat > a.ts <<-EOF\n\tpnpm test\n\tEOF\nls"],
    ["an apostrophe in the body", "cat > a.ts <<'EOF'\ndon't pnpm test\npnpm test\nEOF\nls"],
    ["CRLF line endings", "cat > a.ts <<'EOF'\r\npnpm test\r\nEOF\r\nls"],
  ])("leaves a heredoc's text out of the commands: %s", (_label, command) => {
    expect(splitShellCommands(command)).toEqual([["cat", ">", "a.ts"], ["ls"]]);
  });

  it("reads a heredoc fed to a shell as commands", () => {
    expect(splitShellCommands("bash <<'EOF'\ncd /p\npnpm test\nEOF\nls")).toEqual([["bash"], ["cd", "/p"], ["pnpm", "test"], ["ls"]]);
  });

  it("does not take a here-string or a shift for a heredoc", () => {
    expect(splitShellCommands("cat <<< word\nls")).toContainEqual(["ls"]);
    expect(splitShellCommands("echo $((flags<<width))\nls")).toContainEqual(["ls"]);
  });

  it("lists what a substitution runs, quoted or not, but not one inside single quotes", () => {
    expect(splitShellCommands('echo "done: $(git status)"')).toContainEqual(["git", "status"]);
    expect(splitShellCommands("branch=$(git status)")).toContainEqual(["git", "status"]);
    expect(splitShellCommands("echo `git status`")).toContainEqual(["git", "status"]);
    expect(splitShellCommands("echo '$(git status)'")).not.toContainEqual(["git", "status"]);
  });

  it("keeps heredoc text inside a quoted substitution out of the commands", () => {
    const command = "git commit -m \"$(cat <<'EOF'\nit's \"done\"\npnpm test\nEOF\n)\" && ls";
    expect(splitShellCommands(command)).not.toContainEqual(["pnpm", "test"]);
    expect(splitShellCommands(command)).toContainEqual(["ls"]);
  });

  it("skips a comment, apostrophes included", () => {
    expect(splitShellCommands("# don't pnpm test\nls")).toEqual([["ls"]]);
    expect(splitShellCommands("echo a#b")).toEqual([["echo", "a#b"]]);
  });

  it("keeps a PowerShell here-string one word, apostrophes included", () => {
    expect(splitShellCommands("git commit -m @'\nit's done\npnpm test\n'@\nls")).toEqual([
      ["git", "commit", "-m", "it's done\npnpm test"],
      ["ls"],
    ]);
  });

  it("joins a line continued by a backslash", () => {
    expect(splitShellCommands("cd /p && \\\nls \\\r\n  -a")).toEqual([["cd", "/p"], ["ls", "-a"]]);
  });

  it("splits groups and subshells into their commands", () => {
    expect(splitShellCommands("(cd /p && ls); { pwd; }")).toEqual(expect.arrayContaining([["cd", "/p"], ["ls"], ["pwd"]]));
  });
});
