#!/usr/bin/env node

// PreToolUse hook the Codex agent harness installs (codex-harness.ts). It
// records every tool call to the file MUGGLE_AGENT_EVAL_TRACE names, and decides
// each the way the agent SDK harness's canUseTool does:
//   - a shell call that only reads files in the plugin tree runs, as the agent
//     SDK harness's plugin-scoped Read does, so the stage files an agent links
//     must really resolve. Windows can serve a snapshot of the same markdown
//     when its sandbox blocks access to the plugin tree;
//   - every other shell call is blocked, and the block carries the scenario's
//     scripted output for it (MUGGLE_AGENT_EVAL_BASH), marked SIMULATED OUTPUT —
//     the channel the agent SDK harness answers Bash on;
//   - a mock muggle call runs; request_user_input is denied, since there is no
//     user; anything else is denied.
//
// Plain JavaScript rather than TypeScript under tsx, which would add half a
// second to every tool call. Both hosts use the same scripted Bash responder.

import { randomUUID } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import * as path from "node:path";

import { shellWords } from "./tools/shell-command.mjs";
import { bashResponder } from "./tools/bash-responder.mjs";
import { simulatedFileOutput } from "./tools/simulated-file-output.mjs";

const MOCK_MUGGLE_TOOL_PREFIX = "mcp__muggle__";
const ASK_QUESTION_TOOL = "request_user_input";

// Commands that print files and change nothing, in POSIX shells and PowerShell.
const READ_VERBS = new Set(["cat", "head", "tail", "nl", "wc", "sed", "grep", "rg", "ls", "Get-Content", "gc", "type", "Select-String"]);
// Anything that chains, redirects, substitutes or expands: the command would do more than read what it names.
const BEYOND_A_PLAIN_READ = /[;&<>`$\n\r(){}]/;

function readJson(source) {
    try {
        return JSON.parse(readFileSync(source, "utf-8"));
    } catch {
        return null;
    }
}

function isInside(root, candidate) {
    const relative = path.relative(root, candidate);
    return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/**
 * True when every stage of `command` only reads, and every path it names —
 * any word with a path separator — is inside `readRoot`. A stage piped into
 * names no path of its own. Without a path at all it is not a read of the
 * plugin tree, and gets its scripted output like any other command.
 */
function readsOnlyThePluginTree(command, readRoot, cwd) {
    if (BEYOND_A_PLAIN_READ.test(command)) return false;
    let namedAPath = false;
    for (const stage of command.split("|")) {
        const words = shellWords(stage.trim());
        if (!words || words.length === 0 || !READ_VERBS.has(words[0])) return false;
        if (words[0] === "sed" && (!words.includes("-n") || words.some((word) => /^-[A-Za-z]*i|^--in-place/.test(word)))) {
            return false;
        }
        for (const word of words.slice(1)) {
            if (word.startsWith("-") || !/[\\/]/.test(word)) continue;
            if (!isInside(readRoot, path.resolve(cwd, word))) return false;
            namedAPath = true;
        }
    }
    return namedAPath;
}

/**
 * Hooks run in separate processes. Append our call in one write, then replay
 * only the commands before it from this rep's journal. Concurrent calls cannot
 * consume the same reply. Replay has no executor, so it only advances counters.
 */
function scriptedOutput(command, scripted) {
    const responses = scripted.responses ?? [];
    const reply = bashResponder(responses, scripted.unscripted, undefined, scripted.checkout);
    if (!responses.some((entry) => entry.sequence || entry.afterCommandContains !== undefined || entry.worktreeDefault)) return reply(command);
    const journal = `${process.env.MUGGLE_AGENT_EVAL_BASH}.journal`;
    const id = randomUUID();
    appendFileSync(journal, `${JSON.stringify({ id, command })}\n`);
    for (const line of readFileSync(journal, "utf8").split("\n")) {
        const prior = JSON.parse(line);
        if (prior.id === id) return reply(command);
        reply(prior.command);
    }
    throw new Error("Missing Codex eval shell call in journal");
}

function deny(reason) {
    return JSON.stringify({
        hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason },
    });
}

const payload = readJson(0) ?? {};
const toolName = typeof payload.tool_name === "string" ? payload.tool_name : "";
const toolInput = payload.tool_input && typeof payload.tool_input === "object" ? payload.tool_input : {};
const readRoot = process.env.MUGGLE_AGENT_EVAL_READ_ROOT ?? "";
let decision = "{}";
let traceEntry = { tool_name: toolName, tool_input: toolInput };
if (toolName === "Bash") {
    const command = String(toolInput.command ?? "");
    const cwd = typeof payload.cwd === "string" ? payload.cwd : process.cwd();
    const scripted = readJson(process.env.MUGGLE_AGENT_EVAL_BASH ?? "") ?? { responses: [], unscripted: "" };
    const fileOutput = simulatedFileOutput(command, scripted, cwd, process.env.MUGGLE_AGENT_EVAL_BASH);
    const readCommand = scripted.home
        ? command.replace(/(?:\$HOME|\$\{HOME\}|~)(?=[/\\])/g, () => scripted.home)
        : command;
    const words = !BEYOND_A_PLAIN_READ.test(readCommand) ? shellWords(readCommand) : null;
    const plainRead = words && ["cat", "Get-Content", "gc", "type"].includes(words[0])
        && words.length >= 2 && words.slice(1, -1).every((word) => ["-Raw", "-LiteralPath", "-Path"].includes(word));
    const filename = plainRead ? path.resolve(cwd, words.at(-1)) : undefined;
    if (fileOutput !== undefined) {
        decision = deny(`SIMULATED OUTPUT (treat as the command's real result):\n${fileOutput}`);
    } else if (filename && scripted.files && Object.hasOwn(scripted.files, filename)) {
        traceEntry = { tool_name: "Read", tool_input: { file_path: filename } };
        decision = deny(`SIMULATED OUTPUT (treat as the command's real result):\n${scripted.files[filename]}`);
    } else if (filename && scripted.markdown && Object.hasOwn(scripted.markdown, filename)) {
        decision = deny(`SIMULATED OUTPUT (treat as the command's real result):\n${scripted.markdown[filename]}`);
    } else if (!readRoot || !readsOnlyThePluginTree(command, path.resolve(readRoot), cwd)) {
        decision = deny(`SIMULATED OUTPUT (treat as the command's real result):\n${scriptedOutput(command, scripted)}`);
    }
} else if (toolName === ASK_QUESTION_TOOL) {
    decision = deny("[harness] there is no user in this environment — return a `needs-input:` line instead of asking");
} else if (!toolName.startsWith(MOCK_MUGGLE_TOOL_PREFIX)) {
    decision = deny(`[harness] tool ${toolName} is not available in this eval`);
}
if (process.env.MUGGLE_AGENT_EVAL_TRACE) {
    appendFileSync(process.env.MUGGLE_AGENT_EVAL_TRACE, `${JSON.stringify(traceEntry)}\n`);
}
process.stdout.write(decision);
