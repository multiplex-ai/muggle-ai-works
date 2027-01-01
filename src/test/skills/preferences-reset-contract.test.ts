import { readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { allLocalQaTools } from "../../../packages/mcps/src/mcp/tools/local/tool-registry.js";

const OPS_DIR = path.resolve(import.meta.dirname, "../../../plugin/skills/muggle-preferences/ops");
const readOp = (fileName: string): string => readFileSync(path.join(OPS_DIR, fileName), "utf-8");

describe("resetting a preference", () => {
  it("goes through a shipped tool and never saves a value", () => {
    const resetOp = readOp("reset.md");
    expect(resetOp).toContain("muggle-local-preferences-reset");
    expect(resetOp).not.toMatch(/value:/);
    expect(allLocalQaTools.map((tool) => tool.name)).toContain("muggle-local-preferences-reset");
  });

  it("changing one key offers ask only where the key allows it", () => {
    expect(readOp("change-one.md")).toMatch(/only when the key's allowed values .* include `ask`/);
  });
});
