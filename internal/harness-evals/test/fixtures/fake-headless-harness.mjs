#!/usr/bin/env node

// A stand-in harness for harness-run's tests. Its first argument picks what it does:
//   complete        print two stream lines and a stderr line, exit 3
//   trace-and-hang  append two traced tool calls, the second opening a skill, then hang
//   hang            hang until killed

import { appendFileSync } from "node:fs";

const behavior = process.argv[2];
if (behavior === "complete") {
  process.stdout.write(`${JSON.stringify({ kind: "call", tool: "Bash", input: { command: "ls" } })}\n`);
  process.stdout.write(`${JSON.stringify({ kind: "say", text: "All done." })}\n`);
  process.stderr.write("warning: something on stderr\n");
  process.exit(3);
}
if (behavior === "trace-and-hang") {
  appendFileSync(process.env.FAKE_TOOL_CALL_TRACE, `${JSON.stringify({ tool: "Bash", input: { command: "git status" } })}\n`);
  appendFileSync(process.env.FAKE_TOOL_CALL_TRACE, `${JSON.stringify({ tool: "Bash", input: { command: "cat skills/muggle-test/SKILL.md" } })}\n`);
}
setTimeout(() => {}, 120_000);
