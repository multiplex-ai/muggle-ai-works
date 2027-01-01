import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultGitRunner } from "../../brain/documents/gitRunner.js";
import { rememberWording } from "../../brain/documents/quotes.js";
import { locatePush } from "../../brain/leak/pushContents.js";
import { rememberPushPass } from "../../brain/leak/pushPasses.js";
import { findBrainLeak } from "../../guardrails/brainLeak.js";
import type { BrainLeakGateDeps } from "../../guardrails/types.js";
import type { CommandRunner } from "../../watch/types.js";
import { BRAIN_URL, commitAll, git, makeFolder, writeFiles } from "../brain/document-fixtures.js";
import { connectFixtureBrain, createLeakingRepository, LEAKING_COMMANDS, LEAKING_TEXT } from "./brain-leak-fixture.js";

let cwd: string;
let home: string;
let visibilities: Record<string, string>;
let runCommand: ReturnType<typeof vi.fn<CommandRunner>>;
let deps: BrainLeakGateDeps;
let nowMs: number;

beforeEach(() => {
  cwd = createLeakingRepository();
  home = makeFolder();
  nowMs = 1_000_000;
  visibilities = { "acme/web": "public", "acme/api": "private", "acme/handbook": "private" };
  runCommand = vi.fn<CommandRunner>((executable, args) => {
    const repository = decodeURIComponent(args[3].replace(/^(?:repos|projects)\//, ""));
    const visibility = visibilities[repository];
    if (visibility === undefined) return { exitCode: 1, stdout: "" };
    return { exitCode: 0, stdout: executable === "gh" ? `${visibility}\n` : JSON.stringify({ visibility: visibility }) };
  });
  deps = {
    dataDir: join(home, ".muggle-ai"),
    homeDirectory: home,
    nowMs: () => nowMs,
    runCommand: runCommand,
    runGit: defaultGitRunner,
    sessionsPath: join(home, "sessions"),
  };
  connectFixtureBrain(home);
});

afterEach(() => vi.restoreAllMocks());

const judge = (command: string, toolName = "Bash"): string | undefined =>
  findBrainLeak({ cwd: cwd, tool_name: toolName, tool_input: { command: command } }, deps);

describe("what the brain gate refuses", () => {
  it.each(LEAKING_COMMANDS)("%s", (_label, command) => {
    expect(judge(command)).toContain("acme/handbook");
  });

  it("the same commands in PowerShell", () => {
    expect(judge(`gh pr comment 1 --body "${LEAKING_TEXT}"`, "PowerShell")).toContain("acme/handbook");
  });

  it("a target whose visibility cannot be read, naming the check without a time limit", () => {
    visibilities = {};
    expect(judge("git push origin main")).toContain("muggle brain check --push");
    expect(judge("gh pr comment 1 --body-file leaking.md")).toContain("muggle brain check --repo");
  });

  it("a body file written by the same command, unless its text is there to read", () => {
    expect(judge("python3 render.py > body.md; gh pr create --title x --body-file body.md")).toContain("cannot be read before");
    expect(judge("cat <<'EOF' > body.md\nAdds the export button.\nEOF\ngh pr create --title x --body-file body.md")).toBeUndefined();
  });

  it("a push of a commit the same command makes", () => {
    git(cwd, "checkout", "--quiet", "--orphan", "clean");
    git(cwd, "commit", "--quiet", "-m", "Add export");
    expect(judge("git push origin clean")).toBeUndefined();
    expect(judge('git add -A && git commit -m "Add plan" && git push origin clean')).toContain("Push in a command of its own");
  });

  it("a body file some other program writes, whatever heredocs the call holds", () => {
    for (const command of [
      "python3 - <<'EOF'\nopen('body.md', 'w').write(render())\nEOF\ngh pr create --title x --body-file body.md",
      "python3 - > body.md <<'EOF'\nprint(render())\nEOF\ngh pr create --title x --body-file body.md",
      "cat <<'EOF' > body.md\nAdds export.\nEOF\npython3 render.py >> body.md; gh pr create --title x --body-file body.md",
      "cat > notes.md <<'EOF'\nAdds export.\nEOF\ngh pr create --title x --body-file body.md",
      "python3 render.py | tee safe.md; gh pr create --title x --body-file safe.md",
    ]) {
      expect(judge(command)).toContain("cannot be read before");
    }
  });

  it("a gist or snippet naming a file it cannot read", () => {
    for (const command of ["gh gist create missing.md", "gh gist create *.md", 'gh gist create "$F"', "gh gist edit 0a1b2c -a missing.md", "glab snippet create -t x missing.md"]) {
      expect(judge(command)).toContain("cannot be read before");
    }
  });

  it("a push redirected by a variable an earlier step or an outer shell sets", () => {
    for (const command of [
      "export GIT_DIR=/other/.git; git push origin main",
      "GIT_DIR=/other/.git; export GIT_DIR; git push origin main",
      "declare -x GIT_WORK_TREE=/other && git push origin main",
      "export GIT_DIR=/other/.git; bash -c 'git push origin main'",
      "GIT_DIR=/other/.git bash -c 'git push origin main'",
      "export GIT_DIR=/other/.git; OUT=$(git push origin main)",
      "$env:GIT_DIR = '/other/.git'; git push origin main",
    ]) {
      expect(judge(command)).toContain("overrides Git's repository");
    }
  });

  it("a body file only the shell can name or place", () => {
    for (const command of [
      'F=$(mktemp); python3 render.py > "$F"; gh pr create --title x --body-file "$F"',
      "gh pr comment 1 --body-file <(python3 render.py)",
      'gh api repos/acme/web/issues/1/comments -F "body=@$F"',
      'cd "$DIR" && gh pr comment 1 --repo acme/web --body-file notes.md',
    ]) {
      expect(judge(command)).toContain("cannot be read before");
    }
    expect(judge(`cd "$DIR" && gh pr comment 1 --repo acme/web --body-file ${join(cwd, "leaking.md")}`)).toContain("acme/handbook");
    expect(judge(`cd "$DIR" && gh pr comment 1 --repo acme/web --body-file ${join(cwd, "safe.md")}`)).toBeUndefined();
  });

  it("a push told to use another repository or other remotes, and one of every matching branch", () => {
    for (const command of [
      "git --git-dir=/other/.git push origin main",
      "git -c remote.origin.pushurl=https://github.com/acme/site.git push origin main",
      "git -c url.https://github.com/acme/site.insteadOf=x push origin main",
      "GIT_DIR=/other/.git git push origin main",
    ]) {
      expect(judge(command)).toContain("overrides Git's repository");
    }
    expect(judge("git push origin :")).toContain("acme/handbook");
    expect(judge("git -c core.sshCommand=ssh push https://github.com/acme/api.git main")).toBeUndefined();
  });

  it("a push whose directory, remote or branch only the shell knows", () => {
    expect(judge('cd "$WORKTREE" && git push origin main')).toContain("Where this push runs");
    expect(judge('git push origin "$BRANCH"')).toContain("Write the names out");
    expect(judge('git push origin "$(git branch --show-current)"')).toContain("acme/handbook");
  });
});

describe("what the brain gate lets through", () => {
  it.each([
    ["ordinary text", "gh pr create --title Export --body-file safe.md"],
    ["a private target", "gh pr comment 1 --repo acme/api --body-file leaking.md"],
    ["a private target named by URL", "gh pr comment https://github.com/acme/api/pull/3 --body-file leaking.md"],
    ["a private api target", "gh api repos/acme/api/issues/1/comments -F body=@leaking.md"],
    ["a private GitLab project", "glab api --method POST projects/acme%2Fapi/issues/1/notes -f body=acme/handbook"],
    ["a push to a private repository", "git push https://github.com/acme/api.git main"],
    ["a push that only deletes", "git push origin --delete old"],
    ["reading", "gh pr view 1 --repo acme/web && gh api repos/acme/web/issues && cat leaking.md"],
    ["a graphql read", "gh api graphql -f query='{ repository(owner: \"acme\", name: \"handbook\") { id } }'"],
    ["a gist of ordinary text", "gh gist create safe.md -d Export"],
    ["a gist edit of ordinary text", "gh gist edit 0a1b2c --add safe.md"],
    ["a snippet of ordinary text", "glab snippet create --title Export safe.md"],
    ["reading gists", "gh gist list && gh gist view 0a1b2c && cat leaking.md"],
    ["a body tee writes from a heredoc", "tee body.md <<'EOF'\nAdds export.\nEOF\ngh pr create --title x --body-file ./body.md"],
    ["a body cat writes before a nested shell posts it", "cat > body.md <<'EOF'\nAdds export.\nEOF\nbash -c 'gh pr create --title x --body-file body.md'"],
    ["a heredoc fed to the post", "gh pr create --title x --body-file /dev/stdin <<'EOF'\nAdds export.\nEOF"],
    ["a heredoc beside a post of a readable file", "python3 - <<'EOF'\nprint(1)\nEOF\ngh pr create --title x --body-file safe.md"],
    ["a push after a variable that redirects nothing", "export GIT_PAGER=cat; bash -c 'git push https://github.com/acme/api.git main'"],
    ["a push after another command's own variable", "GIT_DIR=/other/.git git status; git push https://github.com/acme/api.git main"],
    ["text that only mentions a command", `echo "git push and gh pr create for acme/handbook"`],
  ])("%s", (_label, command) => {
    expect(judge(command)).toBeUndefined();
  });

  it("a server-signed commit to a private repository, and not one to a public", () => {
    const commitTo = (repository: string): string | undefined => {
      const input = { branch: { repositoryNameWithOwner: repository, branchName: "main" }, message: { headline: LEAKING_TEXT } };
      writeFiles(cwd, { "signed.json": JSON.stringify({ query: "mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }", variables: { input: input } }) });
      return judge("gh api graphql --input signed.json");
    };
    expect(commitTo("acme/api")).toBeUndefined();
    expect(commitTo("acme/web")).toContain("github.com/acme/web is public");
  });

  it("no public post beside or inside a commit to a private repository", () => {
    const commit = 'createCommitOnBranch(input: {branch: {repositoryNameWithOwner: "acme/api"}}) { commit { oid } }';
    const comment = `addComment(input: {subjectId: "I1", body: "${LEAKING_TEXT}"}) { clientMutationId }`;
    writeFiles(cwd, { "signed.json": JSON.stringify({ query: `mutation { ${commit} }` }), "both.json": JSON.stringify({ query: `mutation { ${commit} ${comment} }` }) });
    expect(judge("gh api graphql --input signed.json && gh pr comment 1 --body-file leaking.md")).toContain("github.com/acme/web is public");
    expect(judge("cat signed.json; gh api graphql --input commit.json")).toContain("acme/handbook");
    expect(judge("gh api graphql --input both.json")).toContain("acme/handbook");
  });

  it("everything once no brain is connected", () => {
    deps.dataDir = join(makeFolder(), ".muggle-ai");
    for (const [, command] of LEAKING_COMMANDS) expect(judge(command)).toBeUndefined();
  });

  it("everything about a brain its host says is public", () => {
    visibilities["acme/handbook"] = "public";
    expect(judge("git push origin main")).toBeUndefined();
  });

  it("the user's own request wording, which is no quote", () => {
    const wording = "Refunds close after thirty days because the payment provider stops returning fees";
    const command = `gh issue create --title Refunds --body "${wording}"`;
    rememberWording(BRAIN_URL, wording, deps.dataDir);
    expect(judge(command)).toContain("repeats a document");
    const slotPath = join(home, "sessions", "refunds");
    mkdirSync(slotPath, { recursive: true });
    writeFileSync(join(slotPath, "state.md"), `Worktree: ${cwd}\n`);
    writeFileSync(join(slotPath, "requirements.md"), `${wording}\n`);
    expect(judge(command)).toBeUndefined();
  });
});

describe("a push checked beforehand", () => {
  it("goes through without being read again, until it changes or an hour passes", () => {
    git(cwd, "checkout", "--quiet", "--orphan", "clean");
    git(cwd, "commit", "--quiet", "-m", "Add export");
    rememberPushPass(locatePush({ cwd: cwd }, deps), deps);
    const runGit = vi.fn(defaultGitRunner);
    deps.runGit = runGit;
    const hasReadCommits = (): boolean => runGit.mock.calls.some(([args]) => args.includes("log"));
    expect(judge("git push origin clean")).toBeUndefined();
    expect(hasReadCommits()).toBe(false);
    nowMs += 60 * 60_000;
    expect(judge("git push origin clean")).toBeUndefined();
    expect(hasReadCommits()).toBe(true);
    writeFiles(cwd, { "plan.md": LEAKING_TEXT });
    commitAll(cwd);
    expect(judge("git push origin clean")).toContain("acme/handbook");
  });

  it("is refused when its branch name gives the brain away", () => {
    rememberPushPass(locatePush({ cwd: cwd }, deps), deps);
    expect(judge("git push origin main:acme/handbook")).toContain("the branch name");
  });
});
