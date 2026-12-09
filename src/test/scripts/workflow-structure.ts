import { readFileSync } from "node:fs";

/** A workflow file's lines, line endings normalized. */
export function readWorkflowLines (workflowPath: string): string[] {
  return readFileSync(workflowPath, "utf8").replace(/\r\n/g, "\n").split("\n");
}

/** The lines under a top-level `key:`, up to the next top-level key. */
export function topLevelBlock (workflowLines: readonly string[], key: string): string[] {
  const start = workflowLines.indexOf(`${key}:`);
  if (start < 0) throw new Error(`top-level "${key}:" not found in the workflow`);
  const end = workflowLines.findIndex((line, index) => index > start && /^\S/.test(line));
  return workflowLines.slice(start + 1, end < 0 ? undefined : end);
}

/** Each job id under `jobs:` mapped to its body lines. */
export function jobBodiesById (workflowLines: readonly string[]): Map<string, string[]> {
  const bodies = new Map<string, string[]>();
  let currentBody: string[] | undefined;
  for (const line of topLevelBlock(workflowLines, "jobs")) {
    const jobHeader = /^ {2}([\w-]+):\s*$/.exec(line);
    if (jobHeader) {
      currentBody = [];
      bodies.set(jobHeader[1], currentBody);
    } else {
      currentBody?.push(line);
    }
  }
  return bodies;
}

/** A job body split into one line list per step, comments dropped. */
export function stepsOf (jobBody: readonly string[]): string[][] {
  const steps: string[][] = [];
  for (const line of jobBody) {
    if (/^\s*#/.test(line)) continue;
    if (/^ {6}- /.test(line)) steps.push([line]);
    else if (steps.length > 0 && /^ {8}/.test(line)) steps[steps.length - 1].push(line);
  }
  return steps;
}
