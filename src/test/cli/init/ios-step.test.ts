import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { buildIosSetupOffer, runIosStep } from "../../../cli/init/ios-step.js";
import { IosSetupAvailability } from "../../../cli/init/ios-step-types.js";
import { createCapturedIo, createFakeSetup } from "../ios-setup/support/fake-ios-setup.js";

function readSkillFile(filePath: string): string {
  return readFileSync(new URL(`../../../../plugin/skills/${filePath}`, import.meta.url), "utf-8");
}

describe("the iOS question in init", () => {
  it("shows the plan with sizes, then asks, and a no changes nothing", async () => {
    const setup = createFakeSetup();
    const io = createCapturedIo(setup, false);
    const confirm = io.confirm;
    let linesBeforeQuestion = "";
    await runIosStep({
      ...io,
      confirm: (question) => {
        linesBeforeQuestion = io.lines.join("\n");
        return confirm(question);
      },
    });
    expect(linesBeforeQuestion).toMatch(/about 8 GB to download[\s\S]*GB of free disk/);
    expect(io.questions).toHaveLength(1);
    expect(io.questions[0]).toContain("[y/N]");
    expect(setup.changes).toEqual([]);
    expect(io.lines.at(-1)).toContain("muggle ios-setup");
  });

  it("runs setup on a yes without asking twice", async () => {
    const setup = createFakeSetup();
    const io = createCapturedIo(setup, true);
    await runIosStep(io);
    expect(io.questions).toHaveLength(1);
    expect(setup.changes).toContain("proof");
  });

  it("asks nothing and prints nothing when iOS testing is ready", async () => {
    const setup = createFakeSetup();
    setup.markComplete();
    const io = createCapturedIo(setup);
    await runIosStep(io);
    expect([...io.questions, ...io.lines]).toEqual([]);
  });

  it.each([{ platform: "win32" as const }, { platform: "linux" as const }, { architecture: "x64" }, { macOsVersion: "14.7" }])(
    "offers nothing and names Muggle AI's infrastructure on %j",
    async (machine) => {
      const setup = createFakeSetup({ machine: machine });
      const io = createCapturedIo(setup);
      await runIosStep(io);
      expect(io.questions).toEqual([]);
      expect(io.lines.join("\n")).toContain("Muggle AI's infrastructure");
    },
  );

  it("offers nothing when the disk is too small", async () => {
    const io = createCapturedIo(createFakeSetup({ freeDiskGb: 5 }));
    await runIosStep(io);
    expect(io.questions).toEqual([]);
    expect(io.lines.join("\n")).toContain("Not enough free disk");
  });

  it("gives an agent the same plan and question", async () => {
    const setup = createFakeSetup();
    const offer = await buildIosSetupOffer(setup.dependencies);
    expect(offer).toMatchObject({ availability: IosSetupAvailability.Offer, question: expect.stringContaining("iOS") });
    expect(offer.lines.join("\n")).toContain("about 8 GB to download");
    expect(setup.changes).toEqual([]);
  });

  it.each(Object.values(IosSetupAvailability))("is handled by the init skill when it is %s", (availability) => {
    expect(readSkillFile("muggle-init/SKILL.md")).toContain(`\`${availability}\``);
  });

  it("is part of the first-run walkthrough too", () => {
    expect(readSkillFile("muggle-preferences/ops/onboard.md")).toContain("`iosSetup`");
  });
});
