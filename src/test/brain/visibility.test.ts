import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { VISIBILITY_MEMORY_FILE_NAME, VISIBILITY_MEMORY_MS } from "../../brain/visibility/constants.js";
import { isKnownNotPublic, lookUpVisibility } from "../../brain/visibility/repositoryVisibility.js";
import { RepositoryVisibility, type VisibilityDeps } from "../../brain/visibility/types.js";
import type { CommandOutcome } from "../../watch/types.js";

const API = "github.com/acme/api";

describe("lookUpVisibility", () => {
  let dataDir: string;
  let nowMs: number;
  let calls: string[][];
  let outcome: CommandOutcome | null;
  let deps: VisibilityDeps;

  const answer = (stdout: string, exitCode = 0): void => {
    outcome = { exitCode: exitCode, stdout: stdout };
  };

  beforeEach(() => {
    dataDir = join(mkdtempSync(join(tmpdir(), "muggle-brain-visibility-")), ".muggle-ai");
    nowMs = 1_800_000_000_000;
    calls = [];
    outcome = null;
    deps = {
      dataDir: dataDir,
      nowMs: () => nowMs,
      runCommand: (executable, args) => {
        calls.push([executable, ...args]);
        return outcome;
      },
    };
  });

  it.each([
    ["public", RepositoryVisibility.Public, false],
    ["private", RepositoryVisibility.Private, true],
    ["internal", RepositoryVisibility.Internal, true],
    ["secret", RepositoryVisibility.Unknown, false],
    ["", RepositoryVisibility.Unknown, false],
  ])("reads %j on both hosts", (value, expected, isNotPublic) => {
    answer(`${value}\n`);
    expect(lookUpVisibility(API, deps)).toBe(expected);
    answer(JSON.stringify({ visibility: value }));
    expect(lookUpVisibility("gitlab.com/acme/api", deps)).toBe(expected);
    expect(isKnownNotPublic(expected)).toBe(isNotPublic);
  });

  it("names the host, and encodes a nested GitLab group", () => {
    lookUpVisibility(API, deps);
    lookUpVisibility("gitlab.com/acme/platform/api", deps);
    expect(calls).toEqual([
      ["gh", "api", "--hostname", "github.com", "repos/acme/api", "--jq", ".visibility"],
      ["glab", "api", "--hostname", "gitlab.com", "projects/acme%2Fplatform%2Fapi"],
    ]);
  });

  it("reads every failure as unknown, and asks again next time", () => {
    expect(lookUpVisibility(API, deps)).toBe(RepositoryVisibility.Unknown);
    answer("private", 1);
    expect(lookUpVisibility(API, deps)).toBe(RepositoryVisibility.Unknown);
    answer("<html>");
    expect(lookUpVisibility("gitlab.com/acme/api", deps)).toBe(RepositoryVisibility.Unknown);
    const throwing = { ...deps, runCommand: () => { throw new Error("spawn failed"); } };
    expect(lookUpVisibility(API, throwing)).toBe(RepositoryVisibility.Unknown);
    answer("private");
    expect(lookUpVisibility(API, deps)).toBe(RepositoryVisibility.Private);
  });

  it.each(["git.example.com/acme/api", "github.com/acme", "github.com/acme/../user", "github.com/acme/api/x", "github.com/acme/{repo}", "/srv/api", ""])(
    "runs nothing for %j",
    (repositoryKey) => {
      answer("private");
      expect(lookUpVisibility(repositoryKey, deps)).toBe(RepositoryVisibility.Unknown);
      expect(calls).toEqual([]);
    },
  );

  it("remembers private for one hour", () => {
    answer("private");
    lookUpVisibility(API, deps);
    answer("public");
    nowMs += VISIBILITY_MEMORY_MS - 1;
    expect(lookUpVisibility(API, deps)).toBe(RepositoryVisibility.Private);
    nowMs += 1;
    expect(lookUpVisibility(API, deps)).toBe(RepositoryVisibility.Public);
    expect(calls).toHaveLength(2);
  });

  it("does not remember public, so a repository made private is noticed at once", () => {
    answer("public");
    lookUpVisibility(API, deps);
    answer("private");
    expect(lookUpVisibility(API, deps)).toBe(RepositoryVisibility.Private);
  });

  it("ignores a corrupt memory or one dated in the future", () => {
    mkdirSync(dataDir);
    const memoryPath = join(dataDir, VISIBILITY_MEMORY_FILE_NAME);
    answer("public");
    for (const contents of ["{", "null", JSON.stringify({ [API]: { visibility: "private", checkedAtMs: nowMs + 1 } }), JSON.stringify({ [API]: 1 })]) {
      writeFileSync(memoryPath, contents);
      expect(lookUpVisibility(API, deps)).toBe(RepositoryVisibility.Public);
    }
  });

  it("drops expired answers when it writes", () => {
    answer("private");
    lookUpVisibility(API, deps);
    nowMs += VISIBILITY_MEMORY_MS;
    lookUpVisibility("github.com/acme/web", deps);
    expect(Object.keys(JSON.parse(readFileSync(join(dataDir, VISIBILITY_MEMORY_FILE_NAME), "utf8")))).toEqual(["github.com/acme/web"]);
  });
});
