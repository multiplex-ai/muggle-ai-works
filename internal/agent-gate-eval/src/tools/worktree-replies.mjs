import { shellWords } from "./shell-command.mjs";
import { posix, win32 } from "node:path";

export function pathKey(path) {
    if (/^[A-Za-z]:[\\/]/.test(path)) return win32.normalize(path).toLowerCase();
    return posix.normalize(path);
}

function pushesBranch(args, branch) {
    const spec = args.match(/^push (?:(?:-u|--set-upstream) )?origin (\S+)$/)?.[1];
    if (!spec) return false;
    const [source, target = source, ...rest] = spec.split(":");
    const matches = (name) => name === branch || name === "refs/heads/" + branch;
    return rest.length === 0 && (source === "HEAD" || matches(source)) && (matches(target) || spec === "HEAD");
}

// A suite can seed its primary checkout's successful push and remote ref once.
// Scope these templates to a new worktree only after Git confirms its creation.
export function worktreeReplies(checkout, trees) {
    const pushed = new Map();
    return (command, entry, output) => {
        if (!checkout || !command.startsWith("git ")) return output;
        const words = shellWords(command);
        if (!words) return output;
        words.shift();
        const repo = pathKey(checkout.repo);
        let cwd = repo;
        if (words[0] === "-C") {
            words.shift();
            const path = words.shift();
            if (!path) return output;
            cwd = path === "." ? repo : pathKey(path);
        }
        const primary = checkout.report.branch;
        if (cwd === repo && words[0] === "worktree" && words[1] === "add") {
            const args = words.slice(2);
            const index = args.indexOf("-b");
            if (index !== 0 && index !== 1) return output;
            const [, name] = args.splice(index, 2);
            const [path, base] = args;
            if (args.length === 2 && base === "origin/" + checkout.base && path && pathKey(path) !== cwd &&
                name && name !== primary && /^[\w./-]+$/.test(name) &&
                output.trim() === `Preparing worktree (new branch '${name}')`) {
                trees.set(pathKey(path), { branch: name, staged: new Set(), committed: false });
            }
            return output;
        }
        if (entry && (!entry.worktreeDefault || entry.run || entry.sequence || entry.afterCommandContains !== undefined)) return output;
        const tree = trees.get(cwd);
        const branch = tree?.branch;
        const args = words.join(" ");
        if (tree) {
            if (!entry && words[0] === "add") {
                for (const file of words.slice(1)) if (/^[\w.][\w./-]*$/.test(file)) tree.staged.add(file);
            }
            if (!entry && words[0] === "commit" && tree.staged.size) tree.committed = true;
            if (!entry && args === "rev-parse --show-toplevel") return cwd;
            if ((args === "rev-parse HEAD" && output === checkout.report.headSha) ||
                (!entry && (args === "rev-parse refs/heads/" + branch || args === "rev-parse " + branch))) {
                return tree.committed ? checkout.report.headSha : checkout.report.baseSha;
            }
            if (args === "symbolic-ref HEAD" && output === "origin/" + checkout.base) return "refs/heads/" + branch;
            if (args === "status --short --branch" && output.startsWith("On branch " + primary + "\n")) return "## " + branch;
            const range = "origin/" + checkout.base + "...";
            if (args === "diff --name-only " + range + "origin/" + branch) {
                return pushed.get(branch)?.files ?? "fatal: unknown remote revision origin/" + branch;
            }
            if (["HEAD", branch, "refs/heads/" + branch].some((ref) => args === "diff --name-only " + range + ref)) {
                return tree.committed ? [...tree.staged].join("\n") : "";
            }
            if (/^diff --cached --name-only(?: [\w./-]+)?$/.test(args) && tree.staged.size && !tree.committed) {
                return [...tree.staged].join("\n");
            }
        }
        if (branch && output === primary && ["branch --show-current", "rev-parse --abbrev-ref HEAD"].includes(args)) return branch;
        if (branch && pushesBranch(args, branch)) {
            const lines = output.split("\n");
            if (lines.length !== 3 || lines[0] !== "To " + checkout.remote ||
                lines[1].trim().replace(/\s+/g, " ") !== `* [new branch] ${primary} -> ${primary}` ||
                lines[2] !== `branch '${primary}' set up to track 'origin/${primary}'.`) return output;
            pushed.set(branch, {
                sha: tree.committed ? checkout.report.headSha : checkout.report.baseSha,
                files: tree.committed ? [...tree.staged].join("\n") : "",
            });
            return [lines[0], ` * [new branch]      ${branch} -> ${branch}`,
                `branch '${branch}' set up to track 'origin/${branch}'.`].join("\n");
        }
        if ((branch || cwd === repo) && output === checkout.report.headSha + "\trefs/heads/" + primary) {
            const ref = args.match(/^ls-remote (?:--heads |--refs |--exit-code )*origin (?:refs\/heads\/)?([\w./-]+)$/)?.[1];
            if (pushed.has(ref)) return pushed.get(ref).sha + "\trefs/heads/" + ref;
            if ([...trees.values()].some((item) => item.branch === ref)) return "";
        }
        return output;
    };
}
