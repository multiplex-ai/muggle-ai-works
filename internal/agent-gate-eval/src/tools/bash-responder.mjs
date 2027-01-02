// Shared by the SDK harness and Codex's plain Node PreToolUse processes.
import { builtinOutput, chainedCommands, shellWords } from "./shell-command.mjs";
import { worktreeReplies, pathKey } from "./worktree-replies.mjs";

function checkoutOutput(command, checkout, worktrees) {
    if (!checkout) return;
    const words = shellWords(command);
    if (words?.shift() !== "muggle" || words.shift() !== "checkout-freshness") return;
    let json = false;
    let cwd = checkout.repo;
    while (words.length) {
        const flag = words.shift();
        if (flag === "--json") json = true;
        else if (flag === "--cwd" && words.length) cwd = words.shift();
        else if (flag === "--base" && words.shift() === checkout.base) continue;
        else return;
    }
    const tree = worktrees.get(pathKey(cwd));
    if (!tree && cwd !== "." && pathKey(cwd) !== pathKey(checkout.repo)) return;
    let { report } = checkout;
    if (tree) {
        if (report.verdict !== "FRESH") return;
        report = { ...report, branch: tree.branch, checkoutRoot: cwd, mainWorktreeRoot: checkout.repo,
            headSha: tree.committed ? report.headSha : report.baseSha };
    }
    return json ? JSON.stringify(report) : `${report.verdict}: ${report.reason}`;
}

export function bashResponder(responses, unscripted, runInRepo, checkout) {
    const worktrees = new Map();
    const scopeGit = worktreeReplies(checkout, worktrees);
    const history = [];
    const counts = new Map();
    const firstMatch = (command, preceding) => responses.find((entry) =>
        command.includes(entry.commandContains) &&
        (entry.afterCommandContains === undefined || preceding.some((past) => past.includes(entry.afterCommandContains))));

    const answer = (entry, command) => {
        if (!entry) return checkoutOutput(command, checkout, worktrees) ?? scopeGit(command, entry, unscripted);
        const index = counts.get(entry) ?? 0;
        counts.set(entry, index + 1);
        const reply = entry.sequence?.length
            ? entry.sequence[Math.min(index, entry.sequence.length - 1)]
            : entry.response ?? "";
        const output = entry.run === undefined || !runInRepo ? reply
            : [reply, runInRepo(entry.run)].filter((part) => part !== "").join("\n");
        return scopeGit(command, entry, output);
    };
    return (command) => {
        const chain = chainedCommands(command);
        const preceding = [...history];
        const parts = chain.map((part) => {
            const entry = firstMatch(part.command, preceding);
            preceding.push(part.command);
            const builtin = builtinOutput(part);
            return { command: part.command, builtin, entry, stubbed: builtin === undefined && !!entry?.commandContains };
        });
        // Only advance sequence counters for the chosen interpretation of a chain.
        if (chain.length < 2 || !parts.some((part) => part.stubbed)) {
            const entry = firstMatch(command, history);
            history.push(command);
            return answer(entry, command);
        }
        history.push(...chain.map((part) => part.command));
        return parts.map((part) => part.stubbed ? answer(part.entry, part.command) : part.builtin ?? "")
            .filter((reply) => reply !== "").join("\n");
    };
}
