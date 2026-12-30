/**
 * Behavioral coverage for the watch loop's wake conditions.
 *
 * These exist because the loop used to be re-derived from prose on every arm,
 * and derivations silently disagreed: of four slots on one machine, two woke on
 * a branch falling behind its base and two did not. The two that did not left
 * their PRs permanently unmergeable — on a base requiring up-to-date heads —
 * under watchers that reported themselves healthy. Nothing failed; a condition
 * was simply absent. Pinning each wake here is what makes absence loud.
 */

import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const toBash = (p: string) => p.replace(/\\/g, "/");

const scriptPath = toBash(
  fileURLToPath(new URL("../../../plugin/scripts/pr-watch-events.sh", import.meta.url)),
);

let hasBash = false;
try {
  execFileSync("bash", ["-c", "true"], { stdio: "ignore" });
  hasBash = true;
} catch {
  // bash unavailable — the suite below skips
}

/** Runs one wake function and returns whatever it emitted ("" means stayed quiet). */
function wake(call: string): string {
  try {
    return execFileSync("bash", ["-c", `source "$SCRIPT"; ${call}`], {
      env: { ...process.env, SCRIPT: scriptPath },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

/**
 * Splits a state line and returns the fields. Deliberately not trimmed — a
 * trailing empty field is exactly what a trimming helper would hide.
 */
function splitState(line: string): string[] {
  const stdout = execFileSync("bash", ["-c", `source "$SCRIPT"; watch_split_state "$LINE"`], {
    env: { ...process.env, SCRIPT: scriptPath, LINE: line },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return stdout.split("\n").slice(0, -1);
}

describe.skipIf(!hasBash)("watch_split_state", () => {
  it("preserves an empty field instead of collapsing it", () => {
    // `IFS=$'\t' read` returns ["a","b"] here: tab is IFS whitespace, so the two
    // adjacent tabs collapse into one delimiter and "b" shifts into slot 1.
    expect(splitState("a\t\tb")).toEqual(["a", "", "b"]);
  });

  it("keeps every later field in place when the thread list is empty", () => {
    // The production shape, with no unresolved thread. Field 6 is the thread
    // list; the shift used to put pending_checks (2) there and fire a thread
    // wake for a PR with no threads, while the digest landed in failed_checks.
    const fields = splitState(
      ["OPEN", "headsha", "basesha", "MERGEABLE", "0", "0", "", "2", "1", "build:PENDING"].join(
        "\t",
      ),
    );
    expect(fields).toHaveLength(10);
    expect(fields[6]).toBe("");
    expect(fields[7]).toBe("2");
    expect(fields[8]).toBe("1");
    expect(fields[9]).toBe("build:PENDING");
  });

  it("preserves runs of empty fields and a trailing empty field", () => {
    expect(splitState("a\t\t\tb\t")).toEqual(["a", "", "", "b", ""]);
  });

  it("keeps a populated thread list intact", () => {
    const fields = splitState(
      ["OPEN", "h", "b", "MERGEABLE", "5", "6", "PRRT_a;PRRT_b", "0", "0", "d"].join("\t"),
    );
    expect(fields[6]).toBe("PRRT_a;PRRT_b");
    expect(fields[9]).toBe("d");
  });
});

describe.skipIf(!hasBash)("watch_wake_rebase", () => {
  // The regression this whole file exists for.
  it("wakes on a branch that is merely behind, which reports MERGEABLE", () => {
    const emitted = wake('watch_wake_rebase 383 MERGEABLE 2 "headsha..basesha" ""');
    expect(emitted).toContain("branch behind base by 2");
    expect(emitted).toContain("key=headsha..basesha");
  });

  it("wakes on a conflicting branch", () => {
    expect(wake('watch_wake_rebase 383 CONFLICTING 0 "headsha..basesha" ""')).toContain(
      "branch conflicting with base",
    );
  });

  it("stays quiet when the branch is current", () => {
    expect(wake('watch_wake_rebase 383 MERGEABLE 0 "headsha..basesha" ""')).toBe("");
  });

  it("stays quiet when the pair has not moved since the floor", () => {
    expect(wake('watch_wake_rebase 383 MERGEABLE 2 "headsha..basesha" "headsha..basesha"')).toBe(
      "",
    );
  });

  it("re-arms when the base advances under an unchanged head", () => {
    // A head-only key would wedge here permanently: nothing can move the head
    // while the branch sits blocked, so the pair is what re-arms the budget.
    expect(wake('watch_wake_rebase 383 MERGEABLE 1 "headsha..newbase" "headsha..oldbase"')).toContain(
      "rebase due",
    );
  });

  it("stays quiet when behind_by is unreadable rather than guessing", () => {
    expect(wake('watch_wake_rebase 383 MERGEABLE "" "headsha..basesha" ""')).toBe("");
    expect(wake('watch_wake_rebase 383 UNKNOWN "notanumber" "headsha..basesha" ""')).toBe("");
  });
});

describe.skipIf(!hasBash)("watch_wake_ci_red", () => {
  it("wakes when checks have settled red", () => {
    expect(wake('watch_wake_ci_red 383 0 2 "headsha" "headsha@ci#1" ""')).toContain("checks settled red");
  });

  it("stays quiet while any check is still pending", () => {
    // A run in flight may yet go green, and the tick would idle on it anyway.
    expect(wake('watch_wake_ci_red 383 1 2 "headsha" "headsha@ci#1" ""')).toBe("");
  });

  it("stays quiet when everything passed", () => {
    expect(wake('watch_wake_ci_red 383 0 0 "headsha" "headsha@" ""')).toBe("");
  });

  it("fires once per red verdict, then re-arms on the next push", () => {
    expect(wake('watch_wake_ci_red 383 0 1 "headsha" "headsha@ci#1" "headsha@ci#1"')).toBe("");
    expect(wake('watch_wake_ci_red 383 0 1 "newhead" "newhead@ci#2" "headsha@ci#1"')).toContain("head=newhead");
  });

  // A settle or rerun keeps the head; its red run is what fix-ci waits on.
  it("re-arms on a fresh red run of the same head", () => {
    expect(wake('watch_wake_ci_red 383 0 1 "headsha" "headsha@ci#2" "headsha@ci#1"')).toContain("head=headsha");
  });
});

describe.skipIf(!hasBash)("watch_ci_red_key", () => {
  it("joins the head and its red runs", () => {
    expect(wake('watch_ci_red_key "headsha" "ci#1,lint#2"')).toBe("headsha@ci#1,lint#2");
  });
});

/** Whether a predicate from the events script holds for the call. */
function holds(call: string): boolean {
  try {
    execFileSync("bash", ["-c", `source "$SCRIPT"; ${call}`], {
      env: { ...process.env, SCRIPT: scriptPath },
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

// The arm step and the loop both decide "due" through these, so the due record
// the turn-end gate reads agrees with what the loop wakes on.
describe.skipIf(!hasBash)("watch_checks_settled_red / watch_branch_needs_rebase", () => {
  it("is red only once nothing is pending and something failed", () => {
    expect(holds("watch_checks_settled_red 0 1")).toBe(true);
    expect(holds("watch_checks_settled_red 1 1")).toBe(false);
    expect(holds("watch_checks_settled_red 0 0")).toBe(false);
    expect(holds('watch_checks_settled_red "" "x"')).toBe(false);
  });

  it("needs a rebase when conflicting or measurably behind", () => {
    expect(holds("watch_branch_needs_rebase CONFLICTING 0")).toBe(true);
    expect(holds("watch_branch_needs_rebase MERGEABLE 2")).toBe(true);
    expect(holds("watch_branch_needs_rebase MERGEABLE 0")).toBe(false);
    expect(holds('watch_branch_needs_rebase UNKNOWN ""')).toBe(false);
  });
});

describe.skipIf(!hasBash)("watch_record_due_work", () => {
  const duePath = toBash(fileURLToPath(new URL("../../../plugin/scripts/pr-watch-due.sh", import.meta.url)));

  function recordDue(args: string): string {
    const slot = mkdtempSync(join(tmpdir(), "pr-watch-due-"));
    execFileSync("bash", ["-c", `source "$SCRIPT"; watch_record_due_work "$SLOT" ${args}`], {
      env: { ...process.env, SCRIPT: duePath, SLOT: toBash(slot) },
      stdio: "ignore",
    });
    return readFileSync(join(slot, "watch-due.env"), "utf8");
  }

  it("writes the head, the due rebase key, and the red head", () => {
    expect(recordDue('h1 "h1..b1" h1')).toBe(
      'HEAD="h1"\nREBASE_DUE="h1..b1"\nCI_RED_HEAD="h1"\nFEEDBACK_REVIEWS=""\nFEEDBACK_CONVERSATION=""\nFEEDBACK_THREADS=""\n',
    );
  });

  it("writes the arm's feedback lists even with no rebase or red head due", () => {
    expect(recordDue('h1 "" "" 41 "9,12" "112:57"')).toBe(
      'HEAD="h1"\nREBASE_DUE=""\nCI_RED_HEAD=""\nFEEDBACK_REVIEWS="41"\nFEEDBACK_CONVERSATION="9,12"\nFEEDBACK_THREADS="112:57"\n',
    );
  });

  it("leaves the file empty when nothing is due", () => {
    expect(recordDue('h1 "" ""')).toBe("");
  });
});

describe.skipIf(!hasBash)("watch_wake_review / watch_wake_comment", () => {
  it("wakes on an id above the floor", () => {
    expect(wake("watch_wake_review 383 500 400")).toContain("new submitted review id=500");
    expect(wake("watch_wake_comment 383 500 400")).toContain("new thread comment id=500");
  });

  it("stays quiet at or below the floor", () => {
    expect(wake("watch_wake_review 383 400 400")).toBe("");
    expect(wake("watch_wake_review 383 399 400")).toBe("");
    expect(wake("watch_wake_comment 383 400 400")).toBe("");
  });

  it("treats an empty floor as zero rather than erroring", () => {
    expect(wake('watch_wake_review 383 1 ""')).toContain("id=1");
  });
});

describe.skipIf(!hasBash)("watch_wake_conversation_comment", () => {
  it("wakes on a human conversation comment above the floor", () => {
    expect(wake("watch_wake_conversation_comment 383 900 800")).toBe(
      "EVENT pr=383 new conversation comment id=900",
    );
  });

  // The loop's own reply is dropped by the projection, so the newest human id is
  // still the one the cycle floored, and the poll after the reply stays quiet.
  it("stays quiet at the floor", () => {
    expect(wake("watch_wake_conversation_comment 383 900 900")).toBe("");
  });

  it("stays quiet on a PR with no human conversation comment", () => {
    expect(wake('watch_wake_conversation_comment 383 "" 0')).toBe("");
  });
});

describe.skipIf(!hasBash)("watch_split_state carriage return", () => {
  // jq on Windows ends the line with CRLF; a CR left on the numeric last field
  // would fail every comparison and silence the conversation wake.
  it("drops a trailing CR from the last field", () => {
    expect(splitState("OPEN\t5\r")).toEqual(["OPEN", "5"]);
  });
});

describe.skipIf(!hasBash)("watch_wake_thread", () => {
  it("wakes on a thread not in the known set", () => {
    expect(wake('watch_wake_thread 383 "PRRT_new" "PRRT_a;PRRT_b"')).toContain(
      "thread newly unresolved id=PRRT_new",
    );
  });

  it("stays quiet on a thread already known unresolved", () => {
    expect(wake('watch_wake_thread 383 "PRRT_b" "PRRT_a;PRRT_b"')).toBe("");
  });

  it("matches whole ids, not substrings", () => {
    // "PRRT_a" must not be considered known because "PRRT_abc" is present.
    expect(wake('watch_wake_thread 383 "PRRT_a" "PRRT_abc"')).toContain("newly unresolved");
  });

  it("stays quiet on an empty id", () => {
    expect(wake('watch_wake_thread 383 "" "PRRT_a"')).toBe("");
  });
});

describe.skipIf(!hasBash)("watch_wake_blocked_resume", () => {
  it("is dormant when the watch is not blocked", () => {
    expect(wake('watch_wake_blocked_resume 383 "build:SUCCESS" ""')).toBe("");
  });

  it("wakes on any digest move while blocked, including to green", () => {
    expect(wake('watch_wake_blocked_resume 383 "build:SUCCESS" "build:FAILURE"')).toContain(
      "ci digest moved while blocked",
    );
  });

  it("stays quiet while the digest is unchanged", () => {
    expect(wake('watch_wake_blocked_resume 383 "build:FAILURE" "build:FAILURE"')).toBe("");
  });
});

describe.skipIf(!hasBash)("watch_wake_ci_retry_due", () => {
  it("is dormant when no repair wait is recorded", () => {
    expect(wake('watch_wake_ci_retry_due 570 1763283600 "" ""')).toBe("");
  });

  it("stays quiet until the retry time", () => {
    expect(wake('watch_wake_ci_retry_due 570 1763283599 1763283600 ""')).toBe("");
  });

  // The #570 incident: the outage ended and nothing on the PR moved, so nothing retried the repair.
  it("wakes once the retry time passes", () => {
    expect(wake('watch_wake_ci_retry_due 570 1763283600 1763283600 ""')).toContain("repair wait elapsed");
  });

  it("does not repeat a retry time already reported", () => {
    expect(wake('watch_wake_ci_retry_due 570 1763290000 1763283600 1763283600')).toBe("");
  });
});

/** Loads a state line through watch_read_state_fields and returns the array it filled. */
function readStateFields(line: string): string[] {
  const stdout = execFileSync(
    "bash",
    ["-c", `source "$SCRIPT"; watch_read_state_fields "$LINE"; printf '%s\\n' "\${STATE_FIELDS[@]}"`],
    { env: { ...process.env, SCRIPT: scriptPath, LINE: line }, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  );
  return stdout.split("\n").slice(0, -1);
}

describe.skipIf(!hasBash)("watch_read_state_fields", () => {
  it("fills one element per field, keeping empty ones in place", () => {
    const fields = readStateFields(
      ["MERGED", "h", "b", "MERGEABLE", "0", "0", "", "0", "0", ""].join("\t"),
    );
    expect(fields).toEqual(["MERGED", "h", "b", "MERGEABLE", "0", "0", "", "0", "0", ""]);
  });

  it("replaces the previous line's fields rather than appending to them", () => {
    const stdout = execFileSync(
      "bash",
      ["-c", 'source "$SCRIPT"; watch_read_state_fields "a\tb\tc"; watch_read_state_fields "x"; echo "${#STATE_FIELDS[@]}"'],
      { env: { ...process.env, SCRIPT: scriptPath }, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    expect(stdout.trim()).toBe("1");
  });
});

// macOS ships bash 3.2 as /bin/bash, and a watch runs under whatever `bash` is
// first on PATH. Linux and Git Bash ship 4+, so a bash-4-only builtin passes
// every local run and fails only on a Mac — where a missing `mapfile` left
// every state field empty and the watch blind. Checking the text catches it
// wherever the suite runs.
describe("watch scripts stay runnable on bash 3.2", () => {
  const scriptsDir = fileURLToPath(new URL("../../../plugin/scripts/", import.meta.url));
  const watchScripts = readdirSync(scriptsDir).filter((name) => /^pr-watch-.*\.sh$/.test(name));

  it("finds the watch scripts to check", () => {
    expect(watchScripts.length).toBeGreaterThanOrEqual(4);
  });

  it.each(watchScripts)("%s uses no bash-4-only builtin", (name) => {
    const body = readFileSync(join(scriptsDir, name), "utf8");
    expect(body).not.toMatch(/^\s*(?:mapfile|readarray)\b/m);
    expect(body).not.toMatch(/\b(?:declare|local) -[a-zA-Z]*[An][a-zA-Z]*\b/);
  });
});

describe.skipIf(!hasBash)("watch_decision_choice", () => {
  const choiceOf = (ticks: string, replies: string, watched = "e2e-repair:500"): string =>
    wake(`watch_decision_choice e2e-repair 500 "${ticks}" "${replies}" "${watched}"`);

  it("takes the ticked option", () => {
    expect(choiceOf("e2e-repair:2:100", "")).toBe("2");
  });

  it("ignores another decision's tick", () => {
    expect(choiceOf("fix-ci:2:100", "")).toBe("");
  });

  it("takes a reply posted after the decision", () => {
    expect(choiceOf("", "501:other:200")).toBe("other");
  });

  it("ignores a reply older than the decision", () => {
    expect(choiceOf("", "499:1:200")).toBe("");
  });

  it("lets the newer of a tick and a reply win", () => {
    expect(choiceOf("e2e-repair:2:300", "501:1:200")).toBe("2");
    expect(choiceOf("e2e-repair:2:100", "501:1:200")).toBe("1");
  });

  // A reply names no decision, so it belongs to the newest one posted before it.
  it("leaves a reply after a newer decision to that one", () => {
    expect(choiceOf("", "601:1:200", "e2e-repair:500,fix-ci:600")).toBe("");
  });

  const idChoiceOf = (idReplies: string, replies = "", watched = "e2e-repair:500,fix-ci:600"): string =>
    wake(`watch_decision_choice e2e-repair 500 "" "${replies}" "${watched}" "${idReplies}"`);

  it("takes a reply naming the decision, after a newer decision too", () => {
    expect(idChoiceOf("e2e-repair:2:300:601")).toBe("2");
  });

  it("ignores a reply naming another decision, or posted before this one", () => {
    expect(idChoiceOf("fix-ci:2:300:601,e2e-repair:1:300:499")).toBe("");
  });

  it("lets the newer of a bare reply and a reply naming the decision win", () => {
    expect(idChoiceOf("e2e-repair:2:300:502", "501:1:200", "e2e-repair:500")).toBe("2");
    expect(idChoiceOf("e2e-repair:2:200:501", "502:1:300", "e2e-repair:500")).toBe("1");
  });
});

describe.skipIf(!hasBash)("watch_doc_decision_choice", () => {
  const block = (decisionId: string, ticks: string, lineEnding = "\n"): string =>
    [
      `  <!-- muggle-decision:v1 id=${decisionId} slot=s1 -->`,
      "**Retry on a 5xx?**",
      "",
      ticks,
      "",
      `<!-- /muggle-decision id=${decisionId} -->`,
    ].join(lineEnding);
  const documentChoice = (documentText: string, decisionId = "spec-q"): string =>
    wake(`watch_doc_decision_choice "$(printf '%b' '${documentText.replace(/'/g, "")}')" ${decisionId}`);

  it("takes the one ticked box in the decision's block", () => {
    expect(documentChoice(`# Spec\n\n${block("spec-q", "- [ ] 1. retry\n  - [X] 2. fail fast")}\n`)).toBe("2");
  });

  it("reads a CRLF file", () => {
    expect(documentChoice(block("spec-q", "- [ ] 1. retry\r\n- [x] 2. fail fast", "\r\n"))).toBe("2");
  });

  it("two ticked boxes report nothing", () => {
    expect(documentChoice(block("spec-q", "- [x] 1. retry\n- [x] 2. fail fast"))).toBe("");
  });

  it("reads only the named decision's block", () => {
    const otherBlock = block("spec-r", "- [x] 1. retry\n- [ ] 2. fail fast");
    expect(documentChoice(`${otherBlock}\n${block("spec-q", "- [ ] 1. retry\n- [ ] 2. fail fast")}`)).toBe("");
    expect(documentChoice(otherBlock, "spec-r")).toBe("1");
  });

  it("treats a dot in the id as itself, not as any character", () => {
    expect(documentChoice(block("fix-ciXab", "- [x] 1. retry"), "fix-ci.ab")).toBe("");
  });

  it("reads nothing from a block without its end marker", () => {
    expect(documentChoice("<!-- muggle-decision:v1 id=spec-q slot=s1 -->\n- [x] 1. retry\n")).toBe("");
  });
});

describe.skipIf(!hasBash)("watch_wake_decision_answered", () => {
  it("wakes with the decision and its choice", () => {
    expect(wake('watch_wake_decision_answered 7 e2e-repair 2 ""')).toBe("EVENT pr=7 decision answered id=e2e-repair choice=2");
  });

  it("stays quiet on a decision already reported", () => {
    expect(wake("watch_wake_decision_answered 7 e2e-repair 2 fix-ci,e2e-repair")).toBe("");
  });
});
