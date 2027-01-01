import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { FORKED_TAIL_SUBSTITUTION, PLUGIN_SCRIPTS_DIR } from "./support/constants.js";

// The Stop pre-filters tail the transcript on every turn end. A substitution carrying a redirection is not exec'd in
// place, so without exec each tail costs two process starts, the most expensive thing an irrelevant turn end does.
const shellScripts = readdirSync(PLUGIN_SCRIPTS_DIR).filter((fileName) => fileName.endsWith(".sh"));

describe("hook scripts' transcript tails", () => {
  it.each(shellScripts)("%s execs tail in place of forking it", (fileName) => {
    const source = readFileSync(join(PLUGIN_SCRIPTS_DIR, fileName), "utf-8");
    expect(source.match(FORKED_TAIL_SUBSTITUTION) ?? []).toEqual([]);
  });
});
