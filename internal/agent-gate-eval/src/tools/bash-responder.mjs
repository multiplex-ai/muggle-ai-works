// Shared by the SDK harness and Codex's plain Node PreToolUse processes.
import { builtinOutput, chainedCommands } from "./shell-command.mjs";

export function bashResponder(responses, unscripted, runInRepo) {
    const history = [];
    const counts = new Map();
    const firstMatch = (command, preceding) => responses.find((entry) =>
        command.includes(entry.commandContains) &&
        (entry.afterCommandContains === undefined || preceding.some((past) => past.includes(entry.afterCommandContains))));

    const answer = (entry) => {
        if (!entry) return unscripted;
        const index = counts.get(entry) ?? 0;
        counts.set(entry, index + 1);
        const reply = entry.sequence?.length
            ? entry.sequence[Math.min(index, entry.sequence.length - 1)]
            : entry.response ?? "";
        if (entry.run === undefined || !runInRepo) return reply;
        return [reply, runInRepo(entry.run)].filter((part) => part !== "").join("\n");
    };
    return (command) => {
        const chain = chainedCommands(command);
        const preceding = [...history];
        const parts = chain.map((part) => {
            const entry = firstMatch(part.command, preceding);
            preceding.push(part.command);
            const builtin = builtinOutput(part);
            return { builtin, entry, stubbed: builtin === undefined && !!entry?.commandContains };
        });
        // Only advance sequence counters for the chosen interpretation of a chain.
        if (chain.length < 2 || !parts.some((part) => part.stubbed)) {
            const entry = firstMatch(command, history);
            history.push(command);
            return answer(entry);
        }
        history.push(...chain.map((part) => part.command));
        return parts.map((part) => part.stubbed ? answer(part.entry) : part.builtin ?? "")
            .filter((reply) => reply !== "").join("\n");
    };
}
