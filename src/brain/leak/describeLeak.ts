import { RepositoryVisibility } from "../visibility/types.js";
import { MAX_MATCHED_CHARACTERS } from "./constants.js";
import { LeakKind, LeakOutcome, type LeakCheck, type LeakFinding } from "./types.js";

const MATCH_DESCRIPTION: Readonly<Record<LeakKind, string>> = {
  [LeakKind.Location]: "says where the knowledge base is",
  [LeakKind.Name]: "names the knowledge base",
  [LeakKind.Quote]: "repeats a document in it",
};

const describeFinding = (finding: LeakFinding): string =>
  `- ${finding.label} ${MATCH_DESCRIPTION[finding.kind]}: "${finding.matched.slice(0, MAX_MATCHED_CHARACTERS)}"`;

/** What to tell the agent about a check that refused; undefined when the text may be published. */
export function describeLeakCheck(check: LeakCheck): string | undefined {
  if (check.outcome === LeakOutcome.Clear) return undefined;
  if (check.outcome === LeakOutcome.Unchecked) {
    return `Not published: the check for private knowledge base details could not finish. ${check.reason}`;
  }
  const { repositoryKey, visibility } = check.target;
  const visibilityText = visibility === RepositoryVisibility.Public ? "is public" : "may be public, because its visibility could not be read";
  return [
    `Not published: this would give away the user's private knowledge base, and ${repositoryKey ?? "the target"} ${visibilityText}.`,
    ...check.findings.map(describeFinding),
    "Reword these parts, in unpushed commits too, and try again. Do not skip this check or publish another way.",
  ].join("\n");
}
