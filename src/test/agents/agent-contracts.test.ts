import * as fs from "node:fs";
import * as path from "node:path";

import { describe, expect, it } from "vitest";

import { listScenarioStems, loadAgentScenarioFile } from "../../../internal/agent-gate-eval/src/scenario.js";
import { EvalTargetKind } from "../../../internal/agent-gate-eval/src/types.js";
import {
  describeWithShippedScenarios,
  shippedScenariosDir,
} from "../../../internal/agent-gate-eval/test/support/shipped-scenarios.js";

const repoRoot = process.cwd();
const agentsDir = path.join(repoRoot, "plugin", "agents");
const skillsDir = path.join(repoRoot, "plugin", "skills");

interface AgentFrontmatter {
  name: string;
  description: string;
  model: string;
}

function parseFrontmatter(agentFilePath: string): AgentFrontmatter {
  const body = fs.readFileSync(agentFilePath, "utf8");
  const frontmatterMatch = body.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  expect(frontmatterMatch, `${agentFilePath} has a frontmatter block`).toBeTruthy();
  const block = frontmatterMatch![1];
  const field = (key: string): string => {
    const m = block.match(new RegExp(`^${key}:[ \\t]*"?(.+?)"?[ \\t]*$`, "m"));
    return m ? m[1].trim() : "";
  };
  return { name: field("name"), description: field("description"), model: field("model") };
}

function markdownLinkTargets(agentFilePath: string): string[] {
  const body = fs.readFileSync(agentFilePath, "utf8");
  const targets: string[] = [];
  for (const match of body.matchAll(/\]\(([^)]+\.md)\)/g)) {
    targets.push(match[1]);
  }
  return targets;
}

const agentFiles = fs.readdirSync(agentsDir).filter((f) => f.endsWith(".md"));

describe("plugin agent contracts", () => {
  it("finds the pinned execution agents", () => {
    expect(agentFiles).toContain("visual-walkthrough-builder.md");
    expect(agentFiles).toContain("test-prepare-runner.md");
    expect(agentFiles).toContain("taste-profile-builder.md");
    expect(agentFiles).toContain("taste-effect-comparer.md");
    expect(agentFiles).toContain("do-runner.md");
  });

  it.each(agentFiles)("%s frontmatter name matches its filename", (file) => {
    const frontmatter = parseFrontmatter(path.join(agentsDir, file));
    expect(frontmatter.name).toBe(path.basename(file, ".md"));
    expect(frontmatter.description.length).toBeGreaterThan(20);
  });

  it.each(agentFiles)("%s declares a model pin from the allowed set", (file) => {
    const frontmatter = parseFrontmatter(path.join(agentsDir, file));
    // The pin is the whole point of these agents (SKILL.md model: is inert
    // mid-session) — an agent without one silently runs at the session model.
    expect(["haiku", "sonnet", "opus"]).toContain(frontmatter.model);
  });

  it.each(agentFiles)("%s markdown links resolve to existing files", (file) => {
    for (const target of markdownLinkTargets(path.join(agentsDir, file))) {
      const resolved = path.resolve(agentsDir, target);
      expect(fs.existsSync(resolved), `${file} -> ${target}`).toBe(true);
    }
  });
});

describe("test-prepare-runner contract", () => {
  const agentPath = path.join(agentsDir, "test-prepare-runner.md");
  const body = fs.readFileSync(agentPath, "utf8");

  it("pins opus (reliability floor for the readiness verdict)", () => {
    expect(parseFrontmatter(agentPath).model).toBe("opus");
  });

  it("carries the output contract other skills gate on", () => {
    expect(body).toContain("READY");
    expect(body).toContain("DEGRADED");
    expect(body).toContain("needs-input:");
  });

  it("blocks an unresolved target before any execution stage", () => {
    const input = body.split("## Stages")[0];
    expect(input).toMatch(/needs-input: [^\n]*dev-server URL/);
    expect(input).toMatch(/before (?:any )?port probes/i);
  });

  it("ties service startup, PID tracking and the smoke-test log to the same checkout", () => {
    const tracking = body.split("## PID tracking")[1]?.split("## Output contract")[0];
    expect(tracking).toContain("prepare/logs/<source-key>/<name>.log");
    expect(tracking).toContain("prepare/running/<source-key>.json");
    expect(tracking).toMatch(/before (?:the )?smoke test/i);
  });

  it("requires HTTP evidence independent of a clean startup log after each restart", () => {
    const smoke = fs.readFileSync(path.join(agentsDir, "../skills/muggle-test-prepare/steps/smoke-test.md"), "utf8");
    for (const instructions of [body, smoke]) {
      expect(instructions).toMatch(/standalone GET/i);
      expect(instructions).toMatch(/log in a (?:\*\*)?separate tool call/i);
    }
    expect(body).toMatch(/persistent HTTP failure requires .*DEGRADED/i);
  });

  it("runs the execute-phase stage files of muggle-test-prepare", () => {
    for (const stage of [
      "check-running", "env-file", "start-commands", "fresh-install",
      "start-services", "smoke-test", "readiness-report",
    ]) {
      expect(body, `references steps/${stage}.md`).toContain(`steps/${stage}.md`);
    }
  });
});

describe("visual-walkthrough-builder contract", () => {
  const agentPath = path.join(agentsDir, "visual-walkthrough-builder.md");
  const body = fs.readFileSync(agentPath, "utf8");

  it("pins sonnet", () => {
    expect(parseFrontmatter(agentPath).model).toBe("sonnet");
  });

  it("renders via the CLI and honors the four modes", () => {
    expect(body).toContain("muggle build-pr-section");
    expect(body).toContain("post");
    expect(body).toContain("render-for-new-pr");
    expect(body).toContain("embed");
    expect(body).toContain("status");
    expect(body).toContain("needs-input:");
  });

  it("checks each step before rendering, even in an inline report", () => {
    const preflight = body.split("## Render")[0];
    expect(preflight).toContain("tests[].steps[].screenshotUrl");
    expect(preflight).toMatch(/needs-input: tests\[\d+\]\.steps\[\d+\]\.screenshotUrl/);
  });

  it("retrieves published evidence even for inconclusive runs without a test script", () => {
    const assembly = fs.readFileSync(path.join(skillsDir, "muggle-pr-visual-walkthrough", "e2e-report-assembly.md"), "utf8");
    const instructions = body.split("## Render")[0];
    expect(instructions).toContain("muggle-local-run-result-get");
    for (const guide of [instructions, assembly]) {
      expect(guide).toMatch(/cloudTestScriptId[^\n]*cloudActionScriptId[^\n]*muggle-remote-action-script-get[^\n]*inconclusive/i);
      expect(guide).toContain("operation.screenshotUrl");
    }
    expect(instructions).toMatch(/inconclusive[^\n]*`reason`/i);
    expect(instructions).toMatch(/empty step list[^\n]*no steps/i);
  });

  it("treats an empty status lookup as a completed no-op", () => {
    const status = body.split("**Mode D (`status`)**")[1]?.split("<!-- muggle-pr-walkthrough-cycle -->")[0];
    expect(status).toContain("No walkthrough comment found.");
    expect(status).toContain("needs-input:");
  });
});

describe("taste-profile-builder contract", () => {
  const agentPath = path.join(agentsDir, "taste-profile-builder.md");
  const body = fs.readFileSync(agentPath, "utf8");
  const skillBody = fs.readFileSync(path.join(skillsDir, "muggle-taste-profile", "SKILL.md"), "utf8");
  const buildSection = skillBody.slice(skillBody.indexOf("## Build"), skillBody.indexOf("## View"));

  it("pins sonnet", () => {
    expect(parseFrontmatter(agentPath).model).toBe("sonnet");
  });

  it("reads the journal, writes the profile and leaves the ask consent to the dispatcher", () => {
    expect(body).toContain("muggle-local-taste-signal-list");
    expect(body).toContain("muggle-local-taste-profile-set");
    expect(body).toContain("muggle-remote-taste-profile-upload");
    expect(body).toContain("needs-input:");
    expect(body).not.toMatch(/question[ -]tool/);
  });

  it("is dispatched in the background so a rebuild never holds the user's session", () => {
    expect(buildSection).toContain("**in the background**");
    expect(buildSection).not.toContain("muggle-local-taste-profile-set");
  });
});

describe("do-runner contract", () => {
  const agentBody = fs.readFileSync(path.join(agentsDir, "do-runner.md"), "utf8");

  it("pins opus (it writes code and opens PRs out of the user's sight)", () => {
    expect(parseFrontmatter(path.join(agentsDir, "do-runner.md")).model).toBe("opus");
  });

  it("runs muggle-do through Stage 7.5 and leaves watchers to the main session", () => {
    expect(agentBody).toContain("../skills/muggle-do/SKILL.md");
    expect(agentBody).toContain("Stage 7.5");
    expect(agentBody).toMatch(/Arm no watcher/);
  });

  it("ends with the report block the main session reads", () => {
    expect(agentBody).toContain("DO-RUNNER REPORT");
  });
});

describe("acceptance-tester contract", () => {
  const agentPath = path.join(agentsDir, "acceptance-tester.md");
  const body = fs.readFileSync(agentPath, "utf8");

  it("stops before the test summary when another local run owns the browser", () => {
    const preflight = body.split("Before counting outcomes")[0];
    expect(preflight).toMatch(/muggle-local-run-result-list[^\n]*BLOCKED — another local run in flight/);
    expect(preflight).toMatch(/no test summary or verdict/i);
  });

  it("classifies a disputed verdict from the recorded steps before counting outcomes", () => {
    const policy = body.split("**Section 2")[0];
    expect(policy).toContain("muggle-local-run-steps-get");
    expect(policy).toMatch(/contradict[^\n]*INCONCLUSIVE[^\n]*Reason:/i);
  });

  it("lists only skills that exist", () => {
    const listedSkills = Array.from(body.matchAll(/^\| `(muggle-[a-z-]+)` \|/gm), (match) => match[1]);
    expect(listedSkills).toContain("muggle-test");
    for (const skill of listedSkills) {
      expect(fs.existsSync(path.join(skillsDir, skill, "SKILL.md")), `${skill} has a SKILL.md`).toBe(true);
    }
  });

  it("advertises iOS app builds beside web apps, routed to muggle-test's iOS mode", () => {
    expect(parseFrontmatter(agentPath).description).toContain("iOS app builds");
    expect(body).toContain("](../skills/muggle-test/ios.md)");
    expect(fs.readFileSync(path.join(skillsDir, "muggle-test", "SKILL.md"), "utf8")).toContain("](ios.md)");
  });
});

describe("skill -> agent dispatch consistency", () => {
  const dispatchPairs = [
    { skill: "muggle-test-prepare", agent: "test-prepare-runner" },
    { skill: "muggle-pr-visual-walkthrough", agent: "visual-walkthrough-builder" },
    { skill: "muggle-taste-profile", agent: "taste-profile-builder" },
    { skill: "muggle-taste-profile", agent: "taste-effect-comparer" },
    { skill: "muggle-do", agent: "do-runner" },
  ];

  it.each(dispatchPairs)("$skill dispatches $agent by its exact frontmatter name", ({ skill, agent }) => {
    const skillBody = fs.readFileSync(path.join(skillsDir, skill, "SKILL.md"), "utf8");
    expect(skillBody).toContain(`muggle:${agent}`);
    expect(skillBody).toContain(`plugin/agents/${agent}.md`);
  });

  it("leaves no stale pre-rename agent references anywhere in plugin/", () => {
    const staleWalkthrough = /(?<!visual-)walkthrough-builder/;
    const stalePrepare = /(?<!test-)prepare-runner/;
    const offenders: string[] = [];
    const scan = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) scan(p);
        else if (entry.name.endsWith(".md")) {
          const text = fs.readFileSync(p, "utf8");
          if (staleWalkthrough.test(text) || stalePrepare.test(text)) offenders.push(p);
        }
      }
    };
    scan(path.join(repoRoot, "plugin"));
    expect(offenders).toEqual([]);
  });

  it("model-tiers doc names every execution agent", () => {
    const tiersDoc = fs.readFileSync(path.join(skillsDir, "CLAUDE.md"), "utf8");
    expect(tiersDoc).toContain("visual-walkthrough-builder");
    expect(tiersDoc).toContain("test-prepare-runner");
    expect(tiersDoc).toContain("taste-profile-builder");
    expect(tiersDoc).toContain("taste-effect-comparer");
    expect(tiersDoc).toContain("do-runner");
  });
});

describeWithShippedScenarios("behavioral eval coverage", () => {
  const scenariosDir = shippedScenariosDir();
  const stems = listScenarioStems(scenariosDir);
  const targetsByStem = new Map(
    stems.map((stem) => [stem, loadAgentScenarioFile(path.join(scenariosDir, `${stem}.json`)).target]),
  );

  it.each(["test-prepare-runner", "visual-walkthrough-builder", "acceptance-tester"])(
    "execution agent %s has behavioral scenarios",
    (agentName) => {
      const agentTargets = Array.from(targetsByStem.values()).filter(
        (target) => target.kind === EvalTargetKind.Agent && target.name === agentName,
      );
      expect(agentTargets.length, `no scenario file targets agent ${agentName}`).toBeGreaterThan(0);
    },
  );

  // loadAgentScenarioFile already holds each file to a well-formed target, a stem
  // naming it, and complete scenarios; this pins that the target exists in plugin/.
  it.each(stems)("%s targets a real agent or skill", (stem) => {
    const target = targetsByStem.get(stem)!;
    const definitionPath =
      target.kind === EvalTargetKind.Agent
        ? path.join(agentsDir, `${target.name}.md`)
        : path.join(skillsDir, target.name, "SKILL.md");
    expect(fs.existsSync(definitionPath), `${stem}.json targets ${target.kind} ${target.name}, which has no ${definitionPath}`).toBe(true);
  });
});
