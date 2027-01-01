import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { VISIBILITY_MEMORY_FILE_NAME, VISIBILITY_MEMORY_MS } from "../../brain/visibility/constants.js";
import { checkPublishTarget, mustProtectBrain } from "../../brain/visibility/repositoryVisibility.js";
import { RepositoryVisibility, type VisibilityDeps } from "../../brain/visibility/types.js";
import type { CommandOutcome } from "../../watch/types.js";

const API = "github.com/acme/api";

describe("repository visibility", () => {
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

  const visibilityOf = (repositoryKey: string): RepositoryVisibility => checkPublishTarget(repositoryKey, deps).visibility;

  it.each([
    ["public", RepositoryVisibility.Public, true, false],
    ["private", RepositoryVisibility.Private, false, true],
    ["internal", RepositoryVisibility.Internal, false, true],
    ["secret", RepositoryVisibility.Unknown, true, true],
    ["", RepositoryVisibility.Unknown, true, true],
  ])("reads %j on both hosts", (value, expected, isTreatedAsPublic, isProtected) => {
    for (const [repositoryKey, stdout] of [[API, `${value}\n`], ["gitlab.com/acme/api", JSON.stringify({ visibility: value })]]) {
      answer(stdout);
      expect(checkPublishTarget(repositoryKey, deps)).toEqual({ visibility: expected, isTreatedAsPublic: isTreatedAsPublic });
      expect(mustProtectBrain(repositoryKey, deps)).toBe(isProtected);
    }
  });

  it("names the host, and encodes a nested GitLab group", () => {
    visibilityOf(API);
    visibilityOf("gitlab.com/acme/platform/api");
    expect(calls).toEqual([
      ["gh", "api", "--hostname", "github.com", "repos/acme/api", "--jq", ".visibility"],
      ["glab", "api", "--hostname", "gitlab.com", "projects/acme%2Fplatform%2Fapi"],
    ]);
  });

  it("treats every failure as a public target and a brain to protect, and asks again next time", () => {
    const expectUnknown = (repositoryKey: string, failing = deps): void => {
      expect(checkPublishTarget(repositoryKey, failing)).toEqual({ visibility: RepositoryVisibility.Unknown, isTreatedAsPublic: true });
      expect(mustProtectBrain(repositoryKey, failing)).toBe(true);
    };
    expectUnknown(API);
    answer("private", 1);
    expectUnknown(API);
    answer("<html>");
    expectUnknown("gitlab.com/acme/api");
    expectUnknown(API, { ...deps, runCommand: () => { throw new Error("spawn failed"); } });
    answer("public");
    expect(mustProtectBrain(API, deps)).toBe(false);
  });

  it.each(["git.example.com/acme/api", "github.com/acme", "github.com/acme/../user", "github.com/acme/api/x", "github.com/acme/{repo}", "/srv/api", ""])(
    "runs nothing for %j",
    (repositoryKey) => {
      answer("private");
      expect(visibilityOf(repositoryKey)).toBe(RepositoryVisibility.Unknown);
      expect(mustProtectBrain(repositoryKey, deps)).toBe(true);
      expect(calls).toEqual([]);
    },
  );

  it("remembers for one hour that a brain is private", () => {
    answer("private");
    mustProtectBrain(API, deps);
    answer("public");
    nowMs += VISIBILITY_MEMORY_MS - 1;
    expect(mustProtectBrain(API, deps)).toBe(true);
    expect(calls).toHaveLength(1);
    nowMs += 1;
    expect(mustProtectBrain(API, deps)).toBe(false);
  });

  it("never answers for a publish target from memory", () => {
    answer("private");
    mustProtectBrain(API, deps);
    expect(checkPublishTarget(API, deps).isTreatedAsPublic).toBe(false);
    answer("public");
    expect(checkPublishTarget(API, deps).isTreatedAsPublic).toBe(true);
    outcome = null;
    expect(checkPublishTarget(API, deps).isTreatedAsPublic).toBe(true);
  });

  it("does not remember public, so a brain made private is protected at once", () => {
    answer("public");
    mustProtectBrain(API, deps);
    answer("private");
    expect(mustProtectBrain(API, deps)).toBe(true);
  });

  it("ignores a corrupt memory or one dated in the future", () => {
    mkdirSync(dataDir);
    const memoryPath = join(dataDir, VISIBILITY_MEMORY_FILE_NAME);
    answer("public");
    for (const contents of ["{", "null", JSON.stringify({ [API]: { visibility: "private", checkedAtMs: nowMs + 1 } }), JSON.stringify({ [API]: 1 })]) {
      writeFileSync(memoryPath, contents);
      expect(mustProtectBrain(API, deps)).toBe(false);
    }
  });

  it("drops expired answers when it writes", () => {
    answer("private");
    mustProtectBrain(API, deps);
    nowMs += VISIBILITY_MEMORY_MS;
    mustProtectBrain("github.com/acme/web", deps);
    expect(Object.keys(JSON.parse(readFileSync(join(dataDir, VISIBILITY_MEMORY_FILE_NAME), "utf8")))).toEqual(["github.com/acme/web"]);
  });
});
