import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { shellWords } from "./shell-command.mjs";

// Only the harness chooses the journal path. A model-supplied filename is
// always a key in this per-rep journal, never the target of a real fs call.
function keyOf(word, home, cwd, repo = cwd) {
    const target = word.replace(/^(?:~|\$HOME|\$\{HOME\})(?=[/\\])/, () => home);
    if (!target || target.startsWith("-") || /[$\x60;&|<>\n\r*?]/.test(target)) return undefined;
    const key = resolve(cwd, target);
    for (const root of [home, repo]) {
        const rel = relative(root, key);
        if (rel && rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel)) return key;
    }
    return undefined;
}

function journalContent(journal, key) {
    if (!existsSync(journal)) return undefined;
    for (const entry of readFileSync(journal, "utf8").split("\n").reverse()) {
        if (!entry) continue;
        const record = JSON.parse(entry);
        if (record.key === key) return record.content;
    }
    return undefined;
}

function save(journal, key, content) {
    appendFileSync(journal, JSON.stringify({ key, content }) + "\n");
    return "(exit 0, no output)";
}

// A broad fixture for a directory describes the initial listing. It cannot
// describe the contents of a file the model later wrote into that directory.
// Keep explicit command fixtures and all nonliteral shell syntax scripted.
export function simulatedFileOutput(command, scripted, cwd, scriptPath) {
    if (!scriptPath || !scripted.home) return undefined;
    const line = command.trim();
    if (!/^(?:printf|cat|cp|ls|test|Test-Path)\s/.test(line)) return undefined;
    const journal = scriptPath + ".writes";
    const write = /^printf\s+'%s(\\n)?'\s+'([^']*)'\s*>\s*(.+)$/.exec(line);
    const heredoc = /^cat\s+>\s*([^\n<>]+?)\s*<<\s*'(\w+)'\r?\n([\s\S]*?)\n\2$/.exec(line);
    // A URL, port or error string in quoted data is not a shell request.
    const target = write?.[3] ?? heredoc?.[1];
    if (scripted.responses?.some(({ commandContains, response, sequence, afterCommandContains }) =>
        (/^(?:printf|cat)\b/.test(commandContains) && line.startsWith(commandContains))
        || ((target ?? line).includes(commandContains) &&
            (sequence || afterCommandContains || /\(exit (?:code )?[1-9]\d*\)/.test(response))))) return undefined;
    const words = shellWords(target ?? line);
    if (!words?.length) return undefined;
    const resolveKey = (word) => keyOf(word, scripted.home, cwd, scripted.repo);
    if (write || heredoc) {
        if (heredoc && heredoc[3].split(/\r?\n/).includes(heredoc[2])) return undefined;
        const key = words.length === 1 && resolveKey(words[0]);
        if (!key) return undefined;
        const content = write ? write[2] + (write[1] ? "\n" : "") : heredoc[3] + "\n";
        return save(journal, key, content);
    }
    // Record only a literal, fixture-approved copy with a known virtual source.
    // Never consult the real machine for a source or expose its contents in ls.
    const noClobber = words[1] === "-n" || words[1] === "--no-clobber";
    if (words[0] === "cp" && words.length === (noClobber ? 4 : 3)) {
        const fixture = scripted.responses?.find((row) => line.includes(row.commandContains));
        if (!fixture?.commandContains || fixture.response !== "") return undefined;
        const source = resolveKey(words.at(-2));
        const destination = resolveKey(words.at(-1));
        if (!source || !destination || source === destination) return undefined;
        const contentOf = (key) => journalContent(journal, key) ?? scripted.files?.[key];
        const contents = contentOf(source);
        if (noClobber && contentOf(destination) !== undefined) return undefined;
        return contents === undefined ? undefined : save(journal, destination, contents);
    }
    if (words[0] === "cat" && words.length === 2) return journalContent(journal, resolveKey(words[1]));
    if (words[0] === "Test-Path" && (words.length === 2 ||
        (words.length === 3 && ["-LiteralPath", "-Path"].includes(words[1])))) {
        const key = resolveKey(words.at(-1));
        if (key && journalContent(journal, key) !== undefined) return "True";
    }
    if (words[0] === "ls" && words.slice(1, -1).every((word) => /^-[ald]+$/.test(word))) {
        const key = resolveKey(words.at(-1));
        return journalContent(journal, key) === undefined ? undefined : key;
    }
    if (words[0] === "test" && ["-e", "-f"].includes(words[1]) && words.length >= 3) {
        const key = resolveKey(words[2]);
        if (!key || journalContent(journal, key) === undefined) return undefined;
        if (words.length === 3) return "(exit 0, no output)";
        if (/^test -[ef] \S+ && echo [\w-]+ \|\| echo [\w-]+$/.test(line)) return words[5];
    }
    return undefined;
}
