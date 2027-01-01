import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, symlinkSync, utimesSync } from "fs";
import { join } from "path";
import { pathToFileURL } from "url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatBrainMap } from "../../brain/map/brainMap.js";
import { BRAIN_MAP_FILE_NAME } from "../../brain/map/constants.js";
import { readBrainSetting, saveDefaultBrain, saveRepositoryBrain } from "../../brain/setting/brainStore.js";
import { BrainEditors, BrainKind, BrainResolutionStatus } from "../../brain/setting/types.js";
import { checkFolderAccess } from "../../brain/setup/access.js";
import { connectBrain } from "../../brain/setup/connectBrain.js";
import { toConnectRequest } from "../../brain/setup/connectOptions.js";
import { draftBrainMap } from "../../brain/setup/draftMap.js";
import { gatherEvidence } from "../../brain/setup/evidence.js";
import { createDefaultSetupDeps } from "../../brain/setup/setupDeps.js";
import { buildSetupPlan, isBrainAnswered } from "../../brain/setup/setupPlan.js";
import {
  AccessProblem,
  ConnectOutcome,
  EvidenceSource,
  MapOutcome,
  SetupChoice,
  type ConnectRequest,
  type ConnectResult,
} from "../../brain/setup/types.js";
import { createSetupMachine, type SetupMachine } from "./setup-fixtures.js";

let machine: SetupMachine;
const isRoot = process.getuid?.() === 0;
const canDenyWrites = process.platform !== "win32" && !isRoot;

beforeEach(() => {
  machine = createSetupMachine();
});

const putDesignSlot = (slug: string, repo: string, doc: string, modifiedSeconds: number): void => {
  const slot = `home/.muggle-ai/muggle-do/sessions/${slug}-design`;
  machine.put(`${slot}/state.md`, `**Slug:** ${slug}\n\nDesign PR for: ${slug}\nDesign doc: ${doc}\n`);
  const prs = machine.put(`${slot}/prs.json`, JSON.stringify([{ number: 7, url: `https://github.com/${repo}/pull/7` }]));
  utimesSync(prs, modifiedSeconds, modifiedSeconds);
};

describe("gatherEvidence", () => {
  it("orders the repository's line, then earlier designs by recency, then its own docs folder", () => {
    machine.put("web/AGENTS.md", "Muggle Brain: https://github.com/acme/guide\n");
    putDesignSlot("old", "acme/archive", "specs/old.md", 1_000);
    putDesignSlot("new", "Acme/handbook", "product/designs/new.md", 2_000);
    putDesignSlot("newer", "acme/handbook", "product/designs/newer.md", 1_500);
    putDesignSlot("own", "acme/web", "docs/designs/own.md", 3_000);
    machine.put("web/docs/adr/0001.md");
    expect(gatherEvidence(machine.deps)).toMatchObject([
      { source: EvidenceSource.RepositoryInstructions, brain: { location: "https://github.com/acme/guide" } },
      { source: EvidenceSource.EarlierDesigns, brain: { location: "git@github.com:Acme/handbook.git", sections: { designs: "product/designs" } } },
      { source: EvidenceSource.EarlierDesigns, brain: { location: "git@github.com:acme/archive.git" } },
      {
        source: EvidenceSource.RepositoryDocs,
        brain: {
          kind: BrainKind.Git,
          location: "git@github.com:acme/web.git",
          mapPath: `docs/${BRAIN_MAP_FILE_NAME}`,
          sections: { decisions: "docs/adr", designs: "docs/designs", facts: "docs/facts" },
        },
      },
    ]);
  });

  it("names the main checkout's docs folder when the repository has no origin", () => {
    machine = createSetupMachine("");
    machine.put("web/docs/readme.md");
    expect(gatherEvidence(machine.deps)).toMatchObject([
      { brain: { kind: BrainKind.Folder, location: join(realpathSync.native(machine.deps.cwd), "docs"), sections: { designs: "designs" } } },
    ]);
  });

  it("never looks at the home folder, and survives broken slots", () => {
    machine.put("home/Documents/handbook/decisions/x.md");
    machine.put("home/.muggle-ai/muggle-do/sessions/bad-design/prs.json", "{");
    machine.put("home/.muggle-ai/muggle-do/sessions/empty-design/state.md", "Design doc: ../../x.md");
    expect(gatherEvidence(machine.deps)).toEqual([]);
  });
});

describe("checkFolderAccess", () => {
  it("leaves nothing behind", () => {
    const folder = join(machine.root, "handbook");
    mkdirSync(folder);
    expect(checkFolderAccess(folder, machine.deps.homeDirectory)).toBeUndefined();
    expect(readdirSync(folder)).toEqual([]);
  });

  it("removes its file when the check fails halfway", async () => {
    const folder = join(machine.root, "handbook");
    mkdirSync(folder);
    vi.resetModules();
    vi.doMock("fs", async (importActual) => {
      const actual = await importActual<typeof import("fs")>();
      return { ...actual, writeSync: () => { throw Object.assign(new Error("disk full"), { code: "ENOSPC" }); } };
    });
    try {
      const mocked = await import("../../brain/setup/access.js");
      expect(mocked.checkFolderAccess(folder, machine.deps.homeDirectory)?.problem).toBe(AccessProblem.NotWritable);
    } finally {
      vi.doUnmock("fs");
      vi.resetModules();
    }
    expect(readdirSync(folder)).toEqual([]);
  });

  it("refuses a missing folder, a file, and the home folder or anything above it", () => {
    const problemOf = (folder: string): AccessProblem | undefined => checkFolderAccess(folder, machine.deps.homeDirectory)?.problem;
    expect(problemOf(join(machine.root, "gone"))).toBe(AccessProblem.NotFound);
    expect(problemOf(machine.put("note.md"))).toBe(AccessProblem.NotAFolder);
    expect(problemOf(machine.deps.homeDirectory)).toBe(AccessProblem.TooBroad);
    expect(problemOf(machine.root)).toBe(AccessProblem.TooBroad);
    symlinkSync(machine.deps.homeDirectory, join(machine.root, "web", "link"), "junction");
    expect(problemOf(join(machine.root, "web", "link"))).toBe(AccessProblem.TooBroad);
  });

  it.runIf(canDenyWrites)("refuses a read-only folder", () => {
    const folder = join(machine.root, "handbook");
    mkdirSync(folder);
    chmodSync(folder, 0o555);
    expect(checkFolderAccess(folder, machine.deps.homeDirectory)?.problem).toBe(AccessProblem.NotWritable);
  });
});

describe("connectBrain", () => {
  const connect = (request: ConnectRequest): ConnectResult => connectBrain(request, machine.deps);
  const connected = (request: ConnectRequest): Extract<ConnectResult, { outcome: ConnectOutcome.Connected }> => {
    const result = connect(request);
    if (result.outcome !== ConnectOutcome.Connected) throw new Error(JSON.stringify(result));
    return result;
  };

  it("connects a folder, offering a drafted map without writing or moving anything", () => {
    machine.put("handbook/adr/0001.md", "# Refunds are manual");
    const result = connected({ place: "../handbook", editors: BrainEditors.OnlyMe });
    expect(readBrainSetting(machine.deps.dataDir).default).toMatchObject({
      kind: BrainKind.Folder,
      location: join(machine.root, "handbook"),
      editors: BrainEditors.OnlyMe,
      sections: {},
    });
    expect(result.draftMap?.places[0]).toMatchObject({ label: "Decisions", path: "adr" });
    expect(result.outline?.folders.map((folder) => folder.path)).toEqual([".", "adr"]);
    expect(readdirSync(join(machine.root, "handbook"))).toEqual(["adr"]);
  });

  it("writes the map only when one is approved, never over an existing one, and keeps its sections", () => {
    machine.put("handbook/adr/0001.md");
    const draft = connected({ place: "../handbook" }).draftMap!;
    const page = `${formatBrainMap(draft)}\n## Our own notes\n\nKept as written.\n`;
    const approved = connected({ place: "../handbook", approvedMapText: page });
    expect(approved.mapOutcome).toBe(MapOutcome.Written);
    expect(approved.draftMap).toBeUndefined();
    const mapPath = join(machine.root, "handbook", BRAIN_MAP_FILE_NAME);
    expect(readFileSync(mapPath, "utf8")).toBe(page);
    expect(readBrainSetting(machine.deps.dataDir).default).toMatchObject({ sections: { decisions: "adr" } });
    expect(connected({ place: "../handbook", approvedMapText: formatBrainMap({ ...draft, name: "Other" }) }).mapOutcome).toBe(MapOutcome.AlreadyThere);
    expect(readFileSync(mapPath, "utf8")).toBe(page);
  });

  it("refuses a map that names anything outside the brain, or is no map, saving nothing", () => {
    const mapOf = (path: string): string => `| Section | Path |\n|---|---|\n| Decisions | decisions |\n| Facts | ${path} |\n`;
    machine.put("handbook/x.md");
    machine.put("secret/x.md");
    symlinkSync(join(machine.root, "secret"), join(machine.root, "handbook", "link"), "junction");
    for (const path of ["../secret", "/etc", "C:\\x", ".git/hooks", "link", "link/new"]) {
      const result = connect({ place: "../handbook", approvedMapText: mapOf(path) });
      expect(result, path).toMatchObject({ problem: AccessProblem.MapLeavesBrain });
    }
    expect(connect({ place: "https://github.com/acme/handbook", approvedMapText: mapOf("../x") })).toMatchObject({
      problem: AccessProblem.MapLeavesBrain,
    });
    expect(connect({ place: "../handbook", approvedMapText: "# Just a page" })).toMatchObject({ problem: AccessProblem.NotAMap });
    expect(readdirSync(join(machine.root, "handbook")).sort()).toEqual(["link", "x.md"]);
    expect(readBrainSetting(machine.deps.dataDir)).toEqual({ repositories: {} });
    expect(connected({ place: "../handbook", approvedMapText: mapOf("not/yet/there") }).mapOutcome).toBe(MapOutcome.Written);
  });

  it("keeps the repository's own docs folder to that repository, never the default", () => {
    machine.put("web/docs/x.md");
    machine.answers["repos/acme/web --jq .visibility"] = "private";
    const result = connected({ place: "https://github.com/acme/web" });
    expect(result.isForThisRepositoryOnly).toBe(true);
    const setting = readBrainSetting(machine.deps.dataDir);
    expect(setting.default).toBeUndefined();
    expect(setting.repositories["github.com/acme/web"]).toMatchObject({ mapPath: `docs/${BRAIN_MAP_FILE_NAME}` });

    machine = createSetupMachine("");
    machine.put("web/docs/x.md");
    expect(connected({ place: "docs" }).isForThisRepositoryOnly).toBe(true);
    expect(readBrainSetting(machine.deps.dataDir).default).toBeUndefined();
    machine.put("handbook/x.md");
    expect(connected({ place: "../handbook" }).isForThisRepositoryOnly).toBe(false);
  });

  it("assumes others can edit until told, and keeps the answer on a later correction", () => {
    machine.put("handbook/x.md");
    expect(connected({ place: "../handbook" }).brain?.editors).toBe(BrainEditors.Shared);
    connected({ place: "../handbook", editors: BrainEditors.OnlyMe });
    expect(connected({ place: "../handbook", isForThisRepository: true }).brain?.editors).toBe(BrainEditors.OnlyMe);
  });

  it("creates a starter only in a new or empty folder", () => {
    expect(connected({ place: "../fresh", shouldCreate: true }).mapOutcome).toBe(MapOutcome.Written);
    expect(readdirSync(join(machine.root, "fresh")).sort()).toEqual([BRAIN_MAP_FILE_NAME, "decisions", "designs", "facts"]);
    machine.put("full/note.md");
    expect(connect({ place: "../full", shouldCreate: true })).toMatchObject({ problem: AccessProblem.NotEmpty });
    expect(connect({ place: "https://github.com/acme/handbook", shouldCreate: true })).toMatchObject({ problem: AccessProblem.UnsupportedPlace });
    expect(connect({ place: "~", shouldCreate: true })).toMatchObject({ problem: AccessProblem.TooBroad });
  });

  it("saves nothing when the place is refused", () => {
    for (const place of ["../gone", "ext::sh -c x", "git@github.com:acme/missing.git", ""]) {
      expect(connect({ place: place }).outcome).toBe(ConnectOutcome.Refused);
    }
    expect(existsSync(machine.deps.dataDir)).toBe(false);
  });

  it("checks a git brain by reading it and asking for push permission, never by writing", () => {
    const place = "git@github.com:acme/handbook.git";
    expect(connected({ place: place }).isPushUnverified).toBe(true);
    machine.answers["repos/acme/handbook --jq .permissions.push"] = "true\n";
    expect(connected({ place: place }).isPushUnverified).toBe(false);
    machine.answers["repos/acme/handbook --jq .permissions.push"] = "false\n";
    expect(connect({ place: place })).toMatchObject({ problem: AccessProblem.NoPushPermission });
    expect(machine.remotesRead).toEqual([place, place, place]);

    machine.answers["projects/acme%2Fteam%2Fhandbook"] = JSON.stringify({
      visibility: "private",
      permissions: { project_access: { access_level: 20 }, group_access: { access_level: 30 } },
    });
    expect(connected({ place: "https://gitlab.com/acme/team/handbook" }).isPushUnverified).toBe(false);
    machine.answers["projects/acme%2Fteam%2Fhandbook"] = JSON.stringify({ visibility: "private", permissions: { project_access: null, group_access: null } });
    expect(connected({ place: "https://gitlab.com/acme/team/handbook" }).isPushUnverified).toBe(true);
    machine.answers["projects/acme%2Fteam%2Fhandbook"] = JSON.stringify({ visibility: "private", permissions: { project_access: { access_level: 20 }, group_access: null } });
    expect(connect({ place: "https://gitlab.com/acme/team/handbook" })).toMatchObject({ problem: AccessProblem.NoPushPermission });
  });

  it("takes sections from the evidence for that place", () => {
    putDesignSlot("one", "acme/handbook", "product/designs/one.md", 1_000);
    expect(connected({ place: "https://github.com/acme/handbook" }).brain?.sections).toEqual({ designs: "product/designs" });
  });

  it("scopes a choice to this repository, and reports what now applies here", () => {
    machine.put("handbook/x.md");
    expect(connected({ isNone: true }).resolution.status).toBe(BrainResolutionStatus.None);
    connected({ place: "../handbook", isForThisRepository: true });
    const setting = readBrainSetting(machine.deps.dataDir);
    expect(setting.default).toEqual({ kind: BrainKind.None });
    expect(Object.keys(setting.repositories)).toEqual(["github.com/acme/web"]);
    machine.put("other/x.md");
    expect(connected({ place: "../other" }).resolution).toMatchObject({ brain: { location: join(machine.root, "handbook") } });
    expect(connectBrain({ isNone: true, isForThisRepository: true }, { ...machine.deps, cwd: machine.root })).toMatchObject({
      problem: AccessProblem.NotInRepository,
    });
  });

  it("refuses a folder of a linked worktree, which disappears with it", () => {
    machine.git(["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init"]);
    const linked = join(machine.root, "linked");
    machine.git(["worktree", "add", "-q", "-b", "feature", linked]);
    machine.put("linked/docs/x.md");
    expect(connectBrain({ place: "docs" }, { ...machine.deps, cwd: linked })).toMatchObject({ problem: AccessProblem.InLinkedWorktree });
  });

  it("offers the instruction line only for a git brain in a repository known not to be public", () => {
    const place = "https://github.com/acme/handbook";
    expect(connected({ place: place }).instructionLine).toBeUndefined();
    machine.answers["repos/acme/web --jq .visibility"] = "public";
    expect(connected({ place: place }).instructionLine).toBeUndefined();
    machine.answers["repos/acme/web --jq .visibility"] = "private";
    expect(connected({ place: place }).instructionLine).toBe(`Muggle Brain: ${place}`);
    machine.put("handbook/x.md");
    expect(connected({ place: "../handbook" }).instructionLine).toBeUndefined();
  });
});

describe("connecting a place inside a repository", () => {
  const connected = (request: ConnectRequest, deps = machine.deps): Extract<ConnectResult, { outcome: ConnectOutcome.Connected }> => {
    const result = connectBrain(request, deps);
    if (result.outcome !== ConnectOutcome.Connected) throw new Error(JSON.stringify(result));
    return result;
  };
  const warningOf = (request: ConnectRequest): string | undefined => {
    const result = connectBrain(request, machine.deps);
    return result.outcome === ConnectOutcome.Refused && result.problem === AccessProblem.PublicationNotAccepted ? result.warning : undefined;
  };
  const answerVisibility = (repository: string, visibility: string | undefined): void => {
    const query = `repos/${repository} --jq .visibility`;
    if (visibility === undefined) delete machine.answers[query];
    else machine.answers[query] = visibility;
  };
  const cloneOther = (origin?: string): void => {
    machine.put("other/notes/x.md");
    machine.git(["init", "-q"], join(machine.root, "other"));
    if (origin) machine.git(["remote", "add", "origin", origin], join(machine.root, "other"));
  };

  it.each([
    { place: "docs" },
    { place: "./wiki/brain" },
    { place: "." },
    { place: "../link" },
    { place: "fresh/brain", shouldCreate: true },
    { place: "git@github.com:acme/web.git" },
  ])("keeps $place to this repository, once publishing is accepted", (request) => {
    if (request.place === "docs") machine.put("web/docs/x.md");
    machine.put("web/wiki/brain/x.md");
    symlinkSync(join(machine.deps.cwd, "wiki"), join(machine.root, "link"), "junction");
    answerVisibility("acme/web", "public");
    expect(warningOf(request)).toContain("github.com/acme/web) is public");
    expect(readBrainSetting(machine.deps.dataDir)).toEqual({ repositories: {} });
    expect(existsSync(join(machine.deps.cwd, "fresh"))).toBe(false);

    expect(connected({ ...request, isPublicationAccepted: true }).isForThisRepositoryOnly).toBe(true);
    const setting = readBrainSetting(machine.deps.dataDir);
    expect(setting.default).toBeUndefined();
    expect(Object.keys(setting.repositories)).toEqual(["github.com/acme/web"]);
  });

  it("names the flag in the refusal, and writes no map before acceptance", () => {
    cloneOther("git@github.com:acme/other.git");
    const result = connectBrain({ place: "../other/notes", approvedMapText: "| Section | Path |\n|---|---|\n| Facts | facts |\n" }, machine.deps);
    expect(result).toMatchObject({ problem: AccessProblem.PublicationNotAccepted, message: expect.stringContaining("--allow-public") });
    expect(readdirSync(join(machine.root, "other", "notes"))).toEqual(["x.md"]);
  });

  it("recognizes the main checkout from a linked worktree", () => {
    machine.git(["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init"]);
    const linked = join(machine.root, "linked");
    machine.git(["worktree", "add", "-q", "-b", "feature", linked]);
    machine.put("web/docs/x.md");
    answerVisibility("acme/web", "private");
    expect(connected({ place: "../web/docs" }, { ...machine.deps, cwd: linked }).isForThisRepositoryOnly).toBe(true);
  });

  it.each(["../other/notes", "https://github.com/acme/other"])("keeps the chosen scope for %s, asking unless it is known not to be public", (place) => {
    cloneOther("git@github.com:acme/other.git");
    expect(warningOf({ place: place })).toContain("could not be checked");
    answerVisibility("acme/other", "public");
    expect(warningOf({ place: place })).toContain("github.com/acme/other) is public");
    answerVisibility("acme/other", "private");
    expect(connected({ place: place }).isForThisRepositoryOnly).toBe(false);
    expect(readBrainSetting(machine.deps.dataDir).default).toBeDefined();
  });

  it("asks about a Git host it cannot check", () => {
    expect(warningOf({ place: "https://git.example.com/acme/other" })).toContain("git.example.com/acme/other) is public could not be checked");
  });

  it("asks for a repository published under another remote name, and not for one with no remote or a plain folder", () => {
    cloneOther();
    connected({ place: "../other/notes" });
    machine.git(["remote", "add", "upstream", "git@github.com:acme/other.git"], join(machine.root, "other"));
    expect(warningOf({ place: "../other/new", shouldCreate: true })).toContain("could not be checked");
    machine.put("handbook/x.md");
    connected({ place: "../handbook" });
  });

  it("asks again about a saved place only when it is public and that was never accepted", () => {
    const request = { place: "https://github.com/acme/other" };
    answerVisibility("acme/other", "private");
    connected(request);
    answerVisibility("acme/other", undefined);
    connected(request);
    answerVisibility("acme/other", "public");
    expect(warningOf(request)).toContain("is public");
    connected({ ...request, isPublicationAccepted: true });
    connected(request);
    answerVisibility("acme/other", undefined);
    connected(request);
    answerVisibility("acme/other", "public");
    connected(request);
    answerVisibility("acme/other", "private");
    connected(request);
    answerVisibility("acme/other", "public");
    expect(warningOf(request)).toContain("is public");
  });

  it("does not take accepting an unchecked place as accepting a public one", () => {
    const request = { place: "https://github.com/acme/other" };
    connected({ ...request, isPublicationAccepted: true });
    connected(request);
    answerVisibility("acme/other", "public");
    expect(warningOf(request)).toContain("is public");
  });

  it("asks again when a place accepted for one repository would become the default for all", () => {
    const request = { place: "https://github.com/acme/other" };
    answerVisibility("acme/other", "public");
    connected({ ...request, isForThisRepository: true, isPublicationAccepted: true });
    connected({ ...request, isForThisRepository: true });
    expect(warningOf(request)).toContain("is public");
    answerVisibility("acme/other", undefined);
    connected({ ...request, isPublicationAccepted: true });
    answerVisibility("acme/other", "public");
    expect(warningOf(request)).toContain("is public");
  });
});

describe("canReadRemote", () => {
  const { canReadRemote } = createDefaultSetupDeps();

  it("speaks no protocol but https and ssh", () => {
    machine.git(["init", "-q", "--bare", "remote.git"], machine.root);
    expect(canReadRemote(pathToFileURL(join(machine.root, "remote.git")).href)).toBe(false);
  });

  it("lets ssh ask nothing, and ignores an inherited git directory", () => {
    const record = join(machine.root, "ssh.json");
    const script = machine.put(
      "ssh.cjs",
      `require("fs").writeFileSync(${JSON.stringify(record)}, JSON.stringify({ args: process.argv, gitDir: process.env.GIT_DIR ?? null })); process.exit(1);`,
    );
    vi.stubEnv("GIT_SSH_COMMAND", [process.execPath, script].map((path) => `"${path.replace(/\\/g, "/")}"`).join(" "));
    vi.stubEnv("GIT_DIR", join(machine.deps.cwd, ".git"));
    try {
      expect(canReadRemote("git@git.invalid:acme/handbook.git")).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
    const seen = JSON.parse(readFileSync(record, "utf8")) as { args: string[]; gitDir: string | null };
    expect(seen.args).toContain("-oBatchMode=yes");
    expect(seen.gitDir).toBeNull();
  });
});

describe("toConnectRequest", () => {
  it("reads the flags, and the approved map's file", () => {
    const mapFile = machine.put("web/map.md", "| Section | Path |\n|---|---|\n| Facts | facts |\n");
    expect(toConnectRequest({ place: "../handbook", thisRepo: true, onlyMe: true, allowPublic: true, map: "map.md" }, machine.deps.cwd)).toEqual({
      place: "../handbook",
      isNone: false,
      isForThisRepository: true,
      shouldCreate: false,
      isPublicationAccepted: true,
      editors: BrainEditors.OnlyMe,
      approvedMapText: readFileSync(mapFile, "utf8"),
    });
    expect(toConnectRequest({ place: "x", shared: true }, machine.deps.cwd)).toMatchObject({ editors: BrainEditors.Shared });
    expect(toConnectRequest({ place: "x" }, machine.deps.cwd)).not.toHaveProperty("editors");
  });

  it.each([
    { place: "x", shared: true, onlyMe: true },
    { place: "x", none: true },
    { none: true, create: true },
    { none: true, allowPublic: true },
    { place: "x", create: true, map: "map.md" },
    {},
  ])("refuses options that contradict each other: %j", (options) => {
    expect(toConnectRequest(options, machine.deps.cwd)).toMatchObject({ problem: AccessProblem.ConflictingOptions });
  });

  it("refuses a map file it cannot read", () => {
    expect(toConnectRequest({ place: "x", map: "gone.md" }, machine.deps.cwd)).toMatchObject({ problem: AccessProblem.NotAMap });
    expect(toConnectRequest({ place: "x", map: "." }, machine.deps.cwd)).toMatchObject({ problem: AccessProblem.NotAMap });
  });
});

describe("draftBrainMap", () => {
  it("matches section folders, lists other top folders, and names defaults for the rest", () => {
    const folder = (path: string) => ({ path: path, fileCount: 1, headings: [] });
    const draft = draftBrainMap("Acme", {
      isTruncated: false,
      folders: [folder("."), folder("product"), folder("product/RFCs"), folder("support"), folder("support/facts")],
    });
    expect(draft.places.map((place) => [place.label, place.path])).toEqual([
      ["Decisions", "decisions"],
      ["Designs", "product/RFCs"],
      ["Facts", "support/facts"],
      ["product", "product"],
      ["support", "support"],
    ]);
  });
});

describe("buildSetupPlan", () => {
  it("explains in two sentences, then offers four choices and a suggestion", () => {
    putDesignSlot("one", "acme/handbook", "designs/one.md", 1_000);
    const plan = buildSetupPlan(machine.deps);
    expect(plan.explanation).toHaveLength(2);
    expect(plan.options.map((option) => option.choice)).toEqual([
      SetupChoice.Folder,
      SetupChoice.GitRepository,
      SetupChoice.CreateOne,
      SetupChoice.NotNow,
    ]);
    expect(plan.suggestedChoice).toBe(SetupChoice.GitRepository);
    expect(JSON.stringify([plan.explanation, plan.question, plan.options, plan.note])).not.toMatch(/dropbox|onedrive|google|icloud|github|gitlab|notion/i);
  });

  it("has nothing to run for not now once a brain is connected", () => {
    const notNow = () => buildSetupPlan(machine.deps).options.find((option) => option.choice === SetupChoice.NotNow)?.command;
    expect(notNow()).toBe("muggle brain connect --none");
    connectBrain({ place: "https://github.com/acme/handbook" }, machine.deps);
    expect(notNow()).toBeUndefined();
  });

  it("says that a suggested docs folder is published, or may be, and is for this repository only", () => {
    machine.put("web/docs/x.md");
    const own = () => buildSetupPlan(machine.deps).evidence[0];
    expect(own()).toMatchObject({ isForThisRepositoryOnly: true, warning: expect.stringContaining("could not be checked") });
    machine.answers["repos/acme/web --jq .visibility"] = "public";
    expect(own().warning).toContain("is public");
    machine.answers["repos/acme/web --jq .visibility"] = "private";
    expect(own().warning).toBeUndefined();
  });

  it("keeps an instruction line's folder inside the repository to that repository", () => {
    machine.put("web/AGENTS.md", "Muggle Brain: ./knowledge");
    expect(buildSetupPlan(machine.deps).evidence[0]).toMatchObject({
      isForThisRepositoryOnly: true,
      warning: expect.stringContaining("could not be checked"),
    });
  });

  it("counts not now as answered, and one repository's choice as answered there only", () => {
    expect(isBrainAnswered(machine.deps)).toBe(false);
    saveRepositoryBrain("github.com/acme/web", { kind: BrainKind.None }, machine.deps.dataDir);
    expect(isBrainAnswered(machine.deps)).toBe(true);
    expect(isBrainAnswered({ ...machine.deps, cwd: machine.root })).toBe(false);
    saveDefaultBrain({ kind: BrainKind.None }, machine.deps.dataDir);
    expect(isBrainAnswered({ ...machine.deps, cwd: machine.root })).toBe(true);
  });
});

