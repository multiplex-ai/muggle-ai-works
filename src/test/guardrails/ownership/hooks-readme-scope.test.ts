import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { PLUGIN_ROOT } from "../footprint/constants.js";

// A Windows checkout carries CRLF line endings.
const hooksFile = (name: string): string => readFileSync(join(PLUGIN_ROOT, "hooks", name), "utf-8").replaceAll("\r\n", "\n");
const HOOK_SCRIPT = /[\w-]+\.sh/g;
// They run other gates and carry no behavior, and so no scope, of their own.
const RUNNER_SCRIPTS = ["hook-entry.sh", "guardrail-dispatch.sh", "guardrail-rewake.sh"];
const SCOPE_HEADINGS = ["On in every session", "On for ordinary work only if the user chose it", "On only for Muggle work"];

function scriptsListedUnder(heading: string): string[] {
  const section = hooksFile("README.md").split(`### ${heading}\n`)[1]?.split(/\n###? /)[0] ?? "";
  return section
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .flatMap((row) => row.split("|")[1].match(HOOK_SCRIPT) ?? []);
}

describe("the hooks README's scope lists", () => {
  it("name every hook hooks.json registers, each under exactly one scope", () => {
    const registered = new Set((hooksFile("hooks.json").match(HOOK_SCRIPT) ?? []).filter((script) => !RUNNER_SCRIPTS.includes(script)));
    // Started by the session-start hook rather than registered itself.
    registered.add("session-maintenance.sh");
    expect(SCOPE_HEADINGS.flatMap(scriptsListedUnder).sort()).toEqual([...registered].sort());
  });
});
