import { execFileSync } from "child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import type { SetupDeps } from "../../brain/setup/types.js";

/** A scratch machine: a home folder, the Muggle data folder, and a repository `web` whose host commands are scripted. */
export interface SetupMachine {
  root: string;
  deps: SetupDeps;
  /** Host command lines run, in order. */
  commands: string[];
  /** Answers by the start of the command line; an unlisted command fails to start. */
  answers: Record<string, string>;
  remotesRead: string[];
  put: (relativePath: string, contents?: string) => string;
  git: (args: string[], cwd?: string) => void;
}

export function createSetupMachine(origin = "git@github.com:acme/web.git"): SetupMachine {
  const root = mkdtempSync(join(tmpdir(), "muggle-brain-setup-"));
  const repo = join(root, "web");
  mkdirSync(repo);
  mkdirSync(join(root, "home"));
  const commands: string[] = [];
  const remotesRead: string[] = [];
  const answers: Record<string, string> = {
    "repos/acme/handbook --jq .visibility": "private",
    "repos/stranger/handbook --jq .visibility": "private",
  };
  const git = (args: string[], cwd = repo): void => {
    execFileSync("git", args, { cwd: cwd, stdio: "ignore", windowsHide: true });
  };
  git(["init", "-q"]);
  if (origin) git(["remote", "add", "origin", origin]);
  return {
    root: root,
    commands: commands,
    answers: answers,
    remotesRead: remotesRead,
    git: git,
    put: (relativePath, contents = "") => {
      const filePath = join(root, ...relativePath.split("/"));
      mkdirSync(dirname(filePath), { recursive: true });
      writeFileSync(filePath, contents);
      return filePath;
    },
    deps: {
      cwd: repo,
      dataDir: join(root, "home", ".muggle-ai"),
      homeDirectory: join(root, "home"),
      nowMs: () => 1_800_000_000_000,
      canReadRemote: (url) => {
        remotesRead.push(url);
        return !url.includes("missing");
      },
      runCommand: (executable, args) => {
        const commandLine = [executable, ...args].join(" ");
        commands.push(commandLine);
        const answer = Object.entries(answers).find(([fragment]) => commandLine.includes(fragment));
        return answer ? { exitCode: 0, stdout: answer[1] } : null;
      },
    },
  };
}
