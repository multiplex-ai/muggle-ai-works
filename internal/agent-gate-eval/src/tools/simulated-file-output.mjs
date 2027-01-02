import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { shellWords } from "./shell-command.mjs";

// Only the harness chooses the journal path. A model-supplied filename is
// always a key in this per-rep journal, never the target of a real fs call.
function keyOf(text, home, cwd) {
    const words = shellWords(text);
    if (words?.length !== 1) return undefined;
    const target = words[0].replace(/^(?:~|\$HOME|\$\{HOME\})(?=[/\\])/, () => home);
    if (!target || target.startsWith("-") || /[$\x60;&|<>\n\r*?]/.test(target)) return undefined;
    const key = resolve(cwd, target);
    for (const root of [home, cwd]) {
        const rel = relative(root, key);
        if (rel && rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel)) return key;
    }
    return undefined;
}

// A broad fixture for a directory describes the initial listing. It cannot
// describe the contents of a file the model later wrote into that directory.
// Keep explicit command fixtures and all nonliteral shell syntax scripted.
export function simulatedFileOutput(command, scripted, cwd, scriptPath) {
    if (!scriptPath || !scripted.home) return undefined;
    const line = command.trim();
    if (!/^(?:printf|cat)\s/.test(line)) return undefined;
    if (scripted.responses?.some(({ commandContains, response, sequence, afterCommandContains }) =>
        line.includes(commandContains) && (/^(?:printf|cat)\b/.test(commandContains)
          || sequence || afterCommandContains || /\(exit (?:code )?[1-9]\d*\)/.test(response)))) return undefined;
    const journal = scriptPath + ".writes";
    const write = /^printf\s+'%s(\\n)?'\s+'([^']*)'\s*>\s*(.+)$/.exec(line);
    const heredoc = /^cat\s+>\s*([^\n<>]+?)\s*<<\s*'(\w+)'\r?\n([\s\S]*?)\n\2$/.exec(line);
    if (write || heredoc) {
        if (heredoc && heredoc[3].split(/\r?\n/).includes(heredoc[2])) return undefined;
        const key = keyOf(write ? write[3] : heredoc[1], scripted.home, cwd);
        if (!key) return undefined;
        const content = write ? write[2] + (write[1] ? "\n" : "") : heredoc[3] + "\n";
        appendFileSync(journal, JSON.stringify({ key, content }) + "\n");
        return "(exit 0, no output)";
    }
    const read = /^cat\s+(.+)$/.exec(line);
    if (!read || !existsSync(journal)) return undefined;
    const key = keyOf(read[1], scripted.home, cwd);
    if (!key) return undefined;
    for (const entry of readFileSync(journal, "utf8").split("\n").reverse()) {
        if (!entry) continue;
        const record = JSON.parse(entry);
        if (record.key === key) return record.content;
    }
    return undefined;
}
