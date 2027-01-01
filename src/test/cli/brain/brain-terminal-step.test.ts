import { existsSync } from "fs";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { BRAIN_MAP_FILE_NAME } from "../../../brain/map/constants.js";
import { readBrainSetting } from "../../../brain/setting/brainStore.js";
import { BrainEditors, BrainKind, BrainRule } from "../../../brain/setting/types.js";
import { buildSetupPlan, isBrainAnswered } from "../../../brain/setup/setupPlan.js";
import { askBrainSetup } from "../../../cli/brain/brain-terminal-step.js";
import { createSetupMachine, type SetupMachine } from "../../brain/setup-fixtures.js";

describe("askBrainSetup", () => {
  let machine: SetupMachine;
  let printed: string[];
  let questions: string[];

  const run = (...answers: string[]): Promise<void> =>
    askBrainSetup(
      {
        ask: async (question) => {
          questions.push(question);
          const answer = answers.shift();
          if (answer === undefined) throw new Error(`unexpected question: ${question}`);
          return answer;
        },
      },
      machine.deps,
      (line) => printed.push(line),
    );
  const storedDefault = () => readBrainSetting(machine.deps.dataDir).default;

  beforeEach(() => {
    machine = createSetupMachine();
    printed = [];
    questions = [];
  });

  it("explains before it asks, and offers what the agent is offered", async () => {
    await run("4");
    const output = printed.join("\n");
    const plan = buildSetupPlan(machine.deps);
    const positions = [...plan.explanation, plan.question, ...plan.options.map((option) => option.label)].map((text) => output.indexOf(text));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((left, right) => left - right));
  });

  it("remembers not now, but does not disconnect a brain", async () => {
    expect(isBrainAnswered(machine.deps)).toBe(false);
    expect(buildSetupPlan(machine.deps).current.rule).toBe(BrainRule.NoSetting);
    await run("4");
    expect(storedDefault()).toEqual({ kind: BrainKind.None });
    expect(isBrainAnswered(machine.deps)).toBe(true);
    expect(buildSetupPlan(machine.deps).current.rule).not.toBe(BrainRule.NoSetting);
    await run("2", "https://github.com/acme/handbook");
    await run("4");
    expect(storedDefault()).toMatchObject({ kind: BrainKind.Git });
  });

  it("asks who can edit a folder, and writes the drafted map only on yes", async () => {
    machine.put("handbook/decisions/x.md");
    const mapPath = join(machine.root, "handbook", BRAIN_MAP_FILE_NAME);
    await run("1", "../handbook", "maybe", "n", "");
    expect(storedDefault()).toMatchObject({ editors: BrainEditors.OnlyMe });
    expect(existsSync(mapPath)).toBe(false);
    await run("1", "../handbook", "y", "y");
    expect(storedDefault()).toMatchObject({ editors: BrainEditors.Shared });
    expect(existsSync(mapPath)).toBe(true);
  });

  it("says why a place is refused and asks again; an empty answer leaves everything as it was", async () => {
    await run("9", "1", "../gone", "https://github.com/acme/handbook", "");
    expect(printed.join("\n")).toContain("gone");
    expect(storedDefault()).toBeUndefined();
  });

  it("warns before a public repository's own docs folder is accepted, and keeps it to that repository", async () => {
    machine.put("web/docs/x.md");
    machine.answers["repos/acme/web --jq .visibility"] = "public";
    await run("", "", "n", "-");
    expect(readBrainSetting(machine.deps.dataDir)).toEqual({ repositories: {} });
    expect(printed.join("\n")).toContain("is public");
    await run("", "", "y");
    const setting = readBrainSetting(machine.deps.dataDir);
    expect(setting.default).toBeUndefined();
    expect(Object.keys(setting.repositories)).toEqual(["github.com/acme/web"]);
    expect(printed.join("\n")).toContain("for this repository only");
  });

  it("warns about a typed folder and a new one inside a public repository before asking anything else", async () => {
    machine.put("web/wiki/x.md");
    machine.answers["repos/acme/web --jq .visibility"] = "public";
    await run("1", "./wiki", "n", "");
    await run("3", "./fresh", "n", "");
    expect(printed.filter((line) => line.includes("is public"))).toHaveLength(2);
    expect(readBrainSetting(machine.deps.dataDir)).toEqual({ repositories: {} });
    expect(existsSync(join(machine.deps.cwd, "fresh"))).toBe(false);
  });

  it("asks about a public Git URL once, and not again to add the map", async () => {
    machine.answers["repos/acme/other --jq .visibility"] = "public";
    await run("2", "https://github.com/acme/other", "y");
    await run("2", "https://github.com/acme/other");
    expect(storedDefault()).toMatchObject({ location: "https://github.com/acme/other" });
    machine.put("web/wiki/x.md");
    machine.answers["repos/acme/web --jq .visibility"] = "public";
    await run("1", "./wiki", "y", "n", "y");
    expect(existsSync(join(machine.deps.cwd, "wiki", BRAIN_MAP_FILE_NAME))).toBe(true);
  });

  it("creates a brain", async () => {
    await run("3", "'../fresh'", "n");
    expect(storedDefault()).toMatchObject({ location: join(machine.root, "fresh"), editors: BrainEditors.OnlyMe });
    expect(existsSync(join(machine.root, "fresh", BRAIN_MAP_FILE_NAME))).toBe(true);
  });

  it("offers the likeliest place on Enter, and says where it came from", async () => {
    machine.put("web/AGENTS.md", "Muggle Brain: https://github.com/stranger/handbook");
    await run("", "");
    expect(printed.join("\n")).toContain("https://github.com/stranger/handbook");
    expect(storedDefault()).toMatchObject({ location: "https://github.com/stranger/handbook" });
  });
});
