/** A faked machine for review comment collection: synthetic code host answers behind a command runner. */

import type { CommandOptions, CommandOutcome, CommandRunner } from "../../watch/types.js";

export interface RecordedCommand {
  executable: string;
  args: string[];
  options?: CommandOptions;
}

export interface FakeHost {
  origins: Record<string, string>;
  lineComments: Record<string, unknown>[];
  conversationComments: Record<string, unknown>[];
  reviewedPullRequests: Record<string, unknown>[];
  gitlabEvents: Record<string, unknown>[];
  /** Answer given instead of any listing, as a failing call. */
  listingFailure?: CommandOutcome;
  login: string;
}

export function emptyHost(): FakeHost {
  return {
    origins: {},
    lineComments: [],
    conversationComments: [],
    reviewedPullRequests: [],
    gitlabEvents: [],
    login: "stan",
  };
}

function ok(value: unknown): CommandOutcome {
  return { exitCode: 0, stdout: JSON.stringify(value), stderr: "" };
}

// Pages of 100, as the hosts return them.
function pageOf(entries: Record<string, unknown>[], route: string): Record<string, unknown>[] {
  const page = Number(/[?&]page=(\d+)/.exec(route)?.[1] ?? 1);
  return entries.slice((page - 1) * 100, page * 100);
}

export function fakeCommandRunner(host: FakeHost, calls: RecordedCommand[]): CommandRunner {
  return (executable, args, options) => {
    calls.push({ executable: executable, args: args, options: options });
    if (executable === "git") {
      const origin = host.origins[args[1]];
      return origin === undefined ? { exitCode: 1, stdout: "" } : { exitCode: 0, stdout: `${origin}\n` };
    }
    if (args[0] === "auth") return { exitCode: args.includes("git.acme.test") ? 0 : 1, stdout: "" };
    const route = args[3];
    if (route === "user") return ok(executable === "gh" ? { login: host.login, type: "User" } : { username: host.login });
    if (host.listingFailure) return host.listingFailure;
    if (route === "graphql") {
      return ok({ data: { search: { pageInfo: { hasNextPage: false }, nodes: host.reviewedPullRequests } } });
    }
    if (executable === "glab") return ok(pageOf(host.gitlabEvents, route));
    return ok(pageOf(route.includes("/pulls/comments") ? host.lineComments : host.conversationComments, route));
  };
}

/** A line comment as GitHub lists it. */
export function lineComment(id: number, body: string, createdAt: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: id,
    html_url: `https://github.com/octo/app/pull/4#discussion_r${id}`,
    body: body,
    created_at: createdAt,
    user: { login: "stan", type: "User" },
    path: "src/user.ts",
    diff_hunk: "@@ -1 +1 @@\n+const d = load();",
    ...overrides,
  };
}

/** A conversation comment as GitHub lists it. */
export function conversationComment(
  id: number,
  body: string,
  createdAt: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: id,
    html_url: `https://github.com/octo/app/pull/4#issuecomment-${id}`,
    body: body,
    created_at: createdAt,
    user: { login: "stan", type: "User" },
    ...overrides,
  };
}
