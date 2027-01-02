/** Orchestration stand-ins for Codex. The model sees only the run's virtual files and canned replies. */
import * as fs from "node:fs";
import { z } from "zod";
import { HOST_STUB_SPECS } from "../constants.js";
import { fillSandboxPathTokens, isInsideDirectory, resolveSandboxPath } from "../sandbox/paths.js";
import { sandboxPathContext } from "../sandbox/sandbox.js";
import type { CodexHostFixture, CodexScriptedBash } from "../types.js";
import { createToolResponder } from "./scripted-replies.js";

/** The same per-run virtual filesystem for shell writes, file tools, and artifact checks. */
export function readCodexFiles(scriptedPath: string): Record<string, string> {
  const files = (JSON.parse(fs.readFileSync(scriptedPath, "utf8")) as CodexScriptedBash).files;
  const journal = `${scriptedPath}.writes`;
  if (fs.existsSync(journal)) {
    for (const line of fs.readFileSync(journal, "utf8").split("\n")) {
      if (!line) continue;
      const { key, content } = JSON.parse(line) as { key: string; content: string };
      files[key] = content;
    }
  }
  return files;
}

/** No model-supplied path reaches the filesystem. The only persisted path is chosen by the harness. */
export function codexHostTools(host: CodexHostFixture) {
  const respond = createToolResponder(host.toolResponses);
  const { sandbox, scriptedPath } = host;
  const paths = sandboxPathContext(sandbox);
  function fileCall(tool: string, args: Record<string, unknown>): string {
    const target = resolveSandboxPath(String(args.file_path), paths);
    if (![sandbox.repo, sandbox.home].some((dir) => isInsideDirectory(dir, target))) {
      throw new Error("File tools only handle paths in the simulated repo and home.");
    }
    const prior = readCodexFiles(scriptedPath)[target];
    if (tool !== "Write" && prior === undefined) throw new Error(`No such file: ${target}`);
    if (tool === "Read") return prior;
    let content = String(args.content);
    if (tool === "Edit") {
      const normalize = (value: unknown) => String(value).replace(/\r?\n/g, prior.includes("\r\n") ? "\r\n" : "\n");
      const pieces = prior.split(normalize(args.old_string));
      if (pieces.length < 2 || (pieces.length > 2 && !args.replace_all)) {
        throw new Error(`Edit text occurs ${pieces.length - 1} times`);
      }
      content = pieces.join(normalize(args.new_string));
    }
    fs.appendFileSync(`${scriptedPath}.writes`, JSON.stringify({ key: target, content }) + "\n");
    return `Updated ${target}`;
  }
  const filePath = z.string().min(1);
  const fileTools: Array<{ name: string; shape: z.ZodRawShape }> = [
    { name: "Read", shape: { file_path: filePath } },
    { name: "Write", shape: { file_path: filePath, content: z.string() } },
    { name: "Edit", shape: { file_path: filePath, old_string: z.string().min(1), new_string: z.string(), replace_all: z.boolean().optional() } },
  ];
  return [
    ...HOST_STUB_SPECS.map((spec) => ({
      name: spec.tool,
      description: spec.description,
      shape: spec.shape,
      reply: (args: Record<string, unknown>) => fillSandboxPathTokens(respond(spec.tool, JSON.stringify(args)), sandbox),
    })),
    ...fileTools.map((spec) => ({
      ...spec,
      description: `${spec.name} a file in the simulated repo or home. Use cat for plugin files.`,
      reply: (args: Record<string, unknown>) => fileCall(spec.name, args),
    })),
  ];
}
