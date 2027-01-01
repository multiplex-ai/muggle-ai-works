import { join } from "path";
import { describeNewBrain, saveDefaultBrain } from "../../brain/setting/brainStore.js";
import { BrainKind } from "../../brain/setting/types.js";
import { BRAIN_URL, git, makeFolder, writeFiles } from "../brain/document-fixtures.js";

/** Text that gives the fixture's knowledge base away. */
export const LEAKING_TEXT = "See acme/handbook for the plan";

/** Every kind of command that publishes text, each one giving the knowledge base away. */
export const LEAKING_COMMANDS: Array<[string, string]> = [
  ["a pull request", `gh pr create --title Plan --body "${LEAKING_TEXT}"`],
  ["a pull request edit", `gh pr edit 1 --body "${LEAKING_TEXT}"`],
  ["a pull request comment from a file", "gh pr comment 1 --body-file leaking.md"],
  ["a review", `gh pr review 1 --comment -b "${LEAKING_TEXT}"`],
  ["a squash merge message", `gh pr merge 1 --squash --body "${LEAKING_TEXT}"`],
  ["an issue", `gh issue create --title "${LEAKING_TEXT}" --body ""`],
  ["an issue comment from standard input", "gh issue comment 1 -F - < leaking.md"],
  ["a closing comment", `gh issue close 1 -c "${LEAKING_TEXT}"`],
  ["release notes", "gh release create v1 --notes-file=leaking.md"],
  ["an api comment", "gh api repos/acme/web/issues/1/comments -F body=@leaking.md"],
  ["an api edit", `gh api --method PATCH repos/acme/web/pulls/1 -f body="${LEAKING_TEXT}"`],
  ["a server-signed commit", "gh api graphql --input commit.json"],
  ["a file sent through the contents api", "gh api -X PUT repos/acme/web/contents/plan.md --input contents.json"],
  ["a heredoc", `gh pr create --title Plan --body-file - <<'EOF'\n${LEAKING_TEXT}\nEOF`],
  ["a heredoc in a substitution", `gh pr create --title Plan --body "$(cat <<'EOF'\n${LEAKING_TEXT}\nEOF\n)"`],
  ["a variable", `BODY="${LEAKING_TEXT}"; gh pr comment 1 --body "$BODY"`],
  ["a nested shell", `bash -c 'gh pr comment 1 --body "${LEAKING_TEXT}"'`],
  ["a launcher", `GH_PAGER= timeout 60 gh pr comment 1 --body "${LEAKING_TEXT}"`],
  ["a pipe", "cat leaking.md | gh pr comment 1 --body-file -"],
  ["a merge request", `glab mr create --repo gitlab.com/acme/web --title Plan --description "${LEAKING_TEXT}"`],
  ["a merge request note", `glab mr note 1 -R acme/web -m "${LEAKING_TEXT}"`],
  ["a gist", "gh gist create leaking.md"],
  ["a gist edit", "gh gist edit 0a1b2c --add leaking.md"],
  ["a gist description", `gh gist create safe.md --public -d "${LEAKING_TEXT}"`],
  ["a snippet", "glab snippet create --title Plan leaking.md"],
  ["a snippet update", `glab snippet update 7 --description "${LEAKING_TEXT}"`],
  ["a push", "git push origin main"],
  ["a push from another directory", "cd . && git -C . push -u origin HEAD"],
  ["a push of every branch", "git push --all origin"],
];

/** A repository with public origin `acme/web` whose latest, unpushed commit gives the knowledge base away. */
export function createLeakingRepository(): string {
  const cwd = makeFolder();
  git(cwd, "init", "--quiet", "-b", "main");
  git(cwd, "remote", "add", "origin", "https://github.com/acme/web.git");
  const encoded = Buffer.from(`# Plan\n\n${LEAKING_TEXT}\n`).toString("base64");
  writeFiles(cwd, {
    "leaking.md": `${LEAKING_TEXT}\n`,
    "safe.md": "Adds the export button.\n",
    "commit.json": JSON.stringify({
      query: "mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }",
      variables: { input: { message: { headline: "Add plan" }, fileChanges: { additions: [{ path: "plan.md", contents: encoded }] } } },
    }),
    "contents.json": JSON.stringify({ message: "Add plan", content: encoded }),
  });
  git(cwd, "add", "safe.md");
  git(cwd, "commit", "--quiet", "-m", LEAKING_TEXT);
  return cwd;
}

/** Connects the private knowledge base `acme/handbook` in a home directory. */
export function connectFixtureBrain(home: string): void {
  saveDefaultBrain(describeNewBrain({ kind: BrainKind.Git, location: BRAIN_URL }), join(home, ".muggle-ai"));
}
