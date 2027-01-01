import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "fs";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../../../../packages/commands/src/cli/run-cli.js";
import {
  brainApprove,
  brainCheck,
  brainConnect,
  brainFind,
  brainPropose,
  brainRead,
  brainRecord,
  brainReject,
  brainResolve,
  brainSetup,
  brainShow,
  brainSubmit,
  brainWait,
  runBrainCommand,
} from "../../../cli/brain/brain-command.js";
import { BrainExitCode, type BrainCommandDeps, type BrainCommandRun } from "../../../cli/brain/brain-command-types.js";
import { createDefaultLeakDeps } from "../../../brain/leak/checkLeak.js";
import { createSetupMachine, type SetupMachine } from "../../brain/setup-fixtures.js";
import { commitAll, writeFiles } from "../../brain/document-fixtures.js";

const PUBLIC_ANSWER = "repos/acme/web --jq .visibility";

let machine: SetupMachine;
let deps: BrainCommandDeps;
let root: string;
let brainRoot: string;
let slot: string;
let out: string[];
let err: string[];

const run = async (command: BrainCommandRun): Promise<{ exitCode: unknown; out: string; err: string }> => {
  out = [];
  err = [];
  process.exitCode = undefined;
  await runBrainCommand(command, deps);
  return { exitCode: process.exitCode, out: out.join("\n"), err: err.join("\n") };
};
const succeed = async (command: BrainCommandRun): Promise<string> => {
  const result = await run(command);
  expect(result.err).toBe("");
  expect(result.exitCode).toBe(BrainExitCode.Success);
  return result.out;
};
const fail = async (command: BrainCommandRun): Promise<string> => {
  const result = await run(command);
  expect(result.exitCode).toBe(BrainExitCode.Failure);
  return result.err;
};
const connect = (): Promise<string> => succeed(brainConnect(brainRoot, { create: true, onlyMe: true }));
const versionShown = async (): Promise<string> => (JSON.parse(await succeed(brainShow({ slot: slot, json: true }))) as { version: string }).version;

beforeEach(() => {
  machine = createSetupMachine();
  root = realpathSync.native(machine.root);
  brainRoot = join(root, "knowledge");
  const sessionsPath = join(root, "home", ".muggle-ai", "muggle-do", "sessions");
  slot = join(sessionsPath, "csv-export");
  mkdirSync(slot, { recursive: true });
  writeFiles(slot, {
    "design.md": "# CSV export\n\nRows stream to the browser.\n\n## Decisions\n\n- Stream rows, because files are large.\n",
    "state.md": `- Working tree: ${machine.deps.cwd}\n- Brain: folder ${brainRoot} (ready)\n`,
  });
  deps = {
    ...machine.deps,
    runGit: () => null,
    sleep: async () => undefined,
    lifetimeMs: 1,
    sessionsPath: sessionsPath,
    print: (line) => out.push(line),
    printError: (line) => err.push(line),
  };
});

afterEach(() => {
  process.exitCode = undefined;
  vi.restoreAllMocks();
});

describe("setup and connect", () => {
  it("prints the plan as JSON, and refuses to ask without a terminal", async () => {
    const plan = JSON.parse(await succeed(brainSetup({ json: true }))) as { options: unknown[] };
    expect(plan.options).toHaveLength(4);
    const stdin = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
    Object.defineProperty(process.stdin, "isTTY", { value: false, configurable: true });
    try {
      expect(await fail(brainSetup({}))).toContain("muggle brain setup --json");
    } finally {
      if (stdin) Object.defineProperty(process.stdin, "isTTY", stdin);
      else delete (process.stdin as { isTTY?: boolean }).isTTY;
    }
  });

  it("connects a place, drafts a missing map, and turns it off", async () => {
    expect(await connect()).toContain(`Connected: ${brainRoot}`);
    const existing = join(root, "notes");
    writeFiles(existing, { "decisions/one.md": "# One\n" });
    expect(await succeed(brainConnect(existing, { onlyMe: true }))).toContain("It has no map yet");
    expect(await succeed(brainConnect(undefined, { none: true }))).toBe("No brain is used by default.");
  });

  it("refuses a missing place, and contradicting flags", async () => {
    expect(await fail(brainConnect(join(root, "gone"), {}))).toContain("does not exist");
    expect(await fail(brainConnect(brainRoot, { shared: true, onlyMe: true }))).not.toBe("");
    expect(existsSync(brainRoot)).toBe(false);
  });

  it("refuses a public place with its warning, until it is accepted", async () => {
    machine.answers["repos/acme/handbook --jq .visibility"] = "public";
    const url = "https://github.com/acme/handbook";
    expect(await fail(brainConnect(url, {}))).toContain("--allow-public");
    const refused = await run(brainConnect(url, { json: true }));
    expect(refused.exitCode).toBe(BrainExitCode.Failure);
    expect(JSON.parse(refused.out)).toMatchObject({
      problem: "publication-not-accepted",
      warning: expect.stringContaining("is public"),
      message: expect.stringContaining("--allow-public"),
    });
    expect(JSON.parse(await succeed(brainResolve({ json: true })))).toMatchObject({ status: "none" });
    expect(await succeed(brainConnect(url, { allowPublic: true }))).toContain("Connected: https://github.com/acme/handbook");
  });
});

describe("resolve", () => {
  it("answers every status with exit 0", async () => {
    expect(JSON.parse(await succeed(brainResolve({ json: true })))).toMatchObject({ status: "none" });
    await connect();
    expect(JSON.parse(await succeed(brainResolve({ json: true })))).toMatchObject({
      status: "ready",
      kind: "folder",
      location: brainRoot,
      map: expect.anything(),
    });
    expect(await succeed(brainResolve({}))).toMatch(/^status=ready\nrule=.+\nfolder=/);
    renameSync(brainRoot, `${brainRoot}-away`);
    expect(JSON.parse(await succeed(brainResolve({ json: true })))).toMatchObject({ status: "unreachable", location: brainRoot });
    const unknown = join(root, "elsewhere");
    mkdirSync(unknown);
    expect(JSON.parse(await succeed(brainResolve({ named: unknown, json: true })))).toMatchObject({ status: "unconfirmed" });
  });
});

describe("find and read", () => {
  it("searches and opens documents", async () => {
    expect(await fail(brainFind(["rows"]))).toContain("unconfirmed");
    const { sessionsPath } = deps;
    deps.sessionsPath = join(root, "no-sessions");
    expect(await fail(brainFind(["rows"]))).toBe("muggle brain: No brain is connected here.");
    deps.sessionsPath = sessionsPath;
    await connect();
    writeFiles(brainRoot, { "facts/limits.md": "# Limits\n\nExports stop at ninety rows.\n" });
    expect(await succeed(brainFind(["ninety", "rows"]))).toContain("facts/limits.md:3  Limits");
    expect(await succeed(brainFind(["zeppelin"]))).toBe("No document holds these words.");
    expect(await succeed(brainRead("facts/limits.md"))).toContain("Exports stop at ninety rows.");
    expect(await fail(brainRead("facts/none.md"))).toContain("There is no facts/none.md");
    expect(await fail(brainRead("../web/secret.md"))).not.toBe("");
    renameSync(brainRoot, `${brainRoot}-away`);
    expect(await fail(brainRead("facts/limits.md"))).toContain("unreachable");
  });
});

describe("folder approval", () => {
  it("submits, shows, and approves what the user saw", async () => {
    expect(await fail(brainShow({ slot: slot }))).not.toBe("");
    await connect();
    const document = join(brainRoot, "designs", "csv-export.md");
    expect(await succeed(brainSubmit({ slot: slot }))).toContain(`document=${document}`);
    expect(await succeed(brainShow({ slot: slot }))).toMatch(/# CSV export[\s\S]*\nversion=\S+$/);
    expect(await fail(brainApprove({ slot: slot, by: "tick" }))).not.toBe("");
    expect(await fail(brainApprove({ slot: slot, by: "email" }))).toContain("--by must be one of tick, session");
    expect(await fail(brainApprove({ slot: slot, by: "tick", seen: "x" }))).toContain("--seen goes with --by session");
    writeFileSync(document, readFileSync(document, "utf8").replace("to the browser", "to a file"));
    expect(await fail(brainApprove({ slot: slot, by: "session" }))).not.toBe("");
    expect(await succeed(brainApprove({ slot: slot, by: "session", seen: await versionShown() }))).toContain("Approved.");
    expect(readFileSync(join(slot, "design.md"), "utf8")).toContain("Rows stream to a file.");
    expect(await succeed(brainApprove({ slot: slot, by: "session" }))).toContain("approved already");
  });

  it("gives each end of a wait its own exit code", async () => {
    await connect();
    const wait = async (): Promise<[unknown, string]> => {
      const result = await run(brainWait({ slot: slot }));
      return [result.exitCode, result.out.split("\n")[0]];
    };
    expect(await wait()).toEqual([BrainExitCode.BrainBack, "outcome=brain-back"]);
    await succeed(brainSubmit({ slot: slot }));
    let nowMs = 0;
    deps = { ...deps, nowMs: () => (nowMs += 10) };
    expect(await wait()).toEqual([BrainExitCode.Expired, "outcome=expired"]);
    const document = join(brainRoot, "designs", "csv-export.md");
    writeFileSync(document, readFileSync(document, "utf8").replace("- [ ]", "- [x]"));
    expect(await wait()).toEqual([BrainExitCode.Success, "outcome=ticked"]);
    expect(await succeed(brainReject({ slot: slot }))).toContain("Rejected.");
    expect(await wait()).toEqual([BrainExitCode.Settled, "outcome=settled"]);
  });
});

describe("propose and record", () => {
  it("lists a proposal until the user approves it", async () => {
    await connect();
    writeFiles(machine.deps.cwd, { "draft.md": "Tabs align." });
    expect(await succeed(brainPropose({ list: true }))).toBe("No proposal is waiting.");
    const id = (await succeed(brainPropose({ slot: slot, title: "Use tabs", file: "draft.md" }))).replace("proposal=", "");
    expect(await succeed(brainPropose({ list: true }))).toBe(`${id}  Use tabs (from csv-export)`);
    expect(existsSync(join(brainRoot, "decisions", "use-tabs.md"))).toBe(false);
    expect(await succeed(brainRecord({ approved: id }))).toBe("wrote decisions/use-tabs.md");
    expect(await succeed(brainRecord({ approved: id }))).toBe("Already recorded: Use tabs");
    expect(await succeed(brainPropose({ list: true }))).toBe("No proposal is waiting.");
    expect(await fail(brainRecord({ approved: "p-none" }))).toContain("There is no proposal p-none");
  });

  it("records the approved design, and keeps it as a proposal when the brain is away", async () => {
    await connect();
    expect(await succeed(brainRecord({ slot: slot }))).toBe("Nothing approved to record.");
    expect(await succeed(brainPropose({ slot: slot, implemented: true }))).toContain("nothing to propose");
    await succeed(brainSubmit({ slot: slot }));
    await succeed(brainApprove({ slot: slot, by: "session" }));
    renameSync(brainRoot, `${brainRoot}-away`);
    expect(await fail(brainRecord({ slot: slot }))).toMatch(/Not written: CSV export\..*unreachable.*It is kept as a proposal\./);
    expect(await succeed(brainPropose({ slot: slot, implemented: true }))).toMatch(/^proposal=d-/);
    expect(await succeed(brainPropose({ list: true }))).toContain("Mark the design implemented and record its decisions: CSV export");
    renameSync(`${brainRoot}-away`, brainRoot);
    expect(await succeed(brainRecord({ slot: slot }))).toBe("wrote decisions/csv-export.md\nwrote designs/csv-export.md");
  });

  it("refuses flags that do not go together", async () => {
    for (const flags of [{}, { slot: slot }, { list: true, slot: slot }, { implemented: true }, { slot: slot, title: "x" }, { slot: slot, implemented: true, title: "x" }]) {
      expect(await fail(brainPropose(flags))).not.toBe("");
    }
    expect(await fail(brainRecord({}))).not.toBe("");
    expect(await fail(brainRecord({ slot: slot, approved: "x" }))).not.toBe("");
  });
});

describe("check", () => {
  it("prints who can see a repository", async () => {
    machine.answers[PUBLIC_ANSWER] = "public";
    machine.answers["repos/acme/tools --jq .visibility"] = "internal";
    expect(await succeed(brainCheck({ repo: "acme/web" }))).toBe("target=public");
    expect(await succeed(brainCheck({ repo: "acme/tools" }))).toBe("target=private");
    expect(await succeed(brainCheck({ repo: "acme/unlisted" }))).toBe("target=unknown");
    expect(await succeed(brainCheck({ repo: "nonsense" }))).toBe("target=unknown");
  });

  it("refuses a text that gives the brain away, naming the words", async () => {
    await connect();
    machine.answers[PUBLIC_ANSWER] = "public";
    writeFiles(machine.deps.cwd, { "safe.md": "Adds a CSV export.", "leak.md": `See ${brainRoot}/designs/csv-export.md` });
    expect(await succeed(brainCheck({ repo: "acme/web", text: "safe.md" }))).toBe("Nothing gives a private brain away.");
    expect(await fail(brainCheck({ repo: "acme/web", text: "leak.md" }))).toContain("knowledge");
    expect(await fail(brainCheck({ repo: "acme/web", text: "missing.md" }))).not.toBe("");
  });

  it("checks the commits a push would publish, and refuses one it cannot read", async () => {
    await connect();
    machine.answers[PUBLIC_ANSWER] = "public";
    writeFiles(machine.deps.cwd, { "README.md": "CSV export.\n" });
    commitAll(machine.deps.cwd);
    expect(await fail(brainCheck({ push: true }))).not.toBe("");
    deps.runGit = createDefaultLeakDeps().runGit;
    expect(await succeed(brainCheck({ push: true }))).toBe("Nothing gives a private brain away.");
    writeFiles(machine.deps.cwd, { "notes.md": `See ${brainRoot}/designs\n` });
    commitAll(machine.deps.cwd);
    expect(await fail(brainCheck({ push: true }))).toContain("knowledge");
  });

  it("refuses flags that do not go together", async () => {
    for (const flags of [{}, { text: "x" }, { push: true, repo: "acme/web" }, { push: true, text: "x" }]) expect(await fail(brainCheck(flags))).toContain("Use --push");
  });
});

describe("the command line", () => {
  const COMMANDS = [
    "setup",
    "connect",
    "resolve",
    "find x",
    "read x",
    "submit --slot x",
    "show --slot x",
    "wait --slot x",
    "approve --slot x --by tick",
    "reject --slot x",
    "propose",
    "record",
    "check",
  ];

  async function refusal(args: string[]): Promise<string> {
    const written: string[] = [];
    vi.spyOn(process, "exit").mockImplementation((code) => {
      throw new Error(`exit ${code}`);
    });
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => written.push(String(chunk)) > 0);
    const argv = process.argv;
    process.argv = ["node", "muggle", "brain", ...args];
    try {
      await expect(runCli()).rejects.toThrow("exit 1");
    } finally {
      process.argv = argv;
    }
    return written.join("");
  }

  it.each(COMMANDS)("refuses an unknown flag on %s", async (command) => {
    expect(await refusal([...command.split(" "), "--unlisted"])).toContain("unknown option '--unlisted'");
  });

  it.each(["submit", "show", "wait", "approve", "reject"])("needs a slot for %s", async (command) => {
    expect(await refusal([command])).toContain("required option '--slot <dir>'");
  });
});
