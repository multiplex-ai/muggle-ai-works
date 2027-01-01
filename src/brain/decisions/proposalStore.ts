import { mkdirSync, readFileSync } from "fs";
import { dirname, join } from "path";
import { withFileLock } from "../../guardrails/store/fileLock.js";
import { writeJsonAtomically } from "../setting/writeJsonAtomically.js";
import { PROPOSALS_LOCK_WAIT_MS, PROPOSALS_PATH_SEGMENTS } from "./constants.js";
import { DecisionError } from "./errors.js";
import { DecisionProblem, type Proposal } from "./types.js";

const storePath = (dataDir: string): string => join(dataDir, ...PROPOSALS_PATH_SEGMENTS);

/**
 * Every proposal, recorded ones included, so none is written twice.
 * @throws {DecisionError} When the file is there but cannot be read.
 */
export function readProposals(dataDir: string): Proposal[] {
  const filePath = storePath(dataDir);
  let text: string;
  try {
    text = readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  try {
    const { proposals } = JSON.parse(text) as { proposals: Proposal[] };
    if (Array.isArray(proposals)) return proposals;
  } catch {
    // Reported below.
  }
  throw new DecisionError(DecisionProblem.StoreUnreadable, `${filePath} is damaged, so no proposal was read or saved.`);
}

/** Changes the proposals, one process at a time. */
export function updateProposals<T extends object>(dataDir: string, update: (proposals: Proposal[]) => T): T {
  const filePath = storePath(dataDir);
  mkdirSync(dirname(filePath), { recursive: true });
  const result = withFileLock(`${filePath}.lock`, PROPOSALS_LOCK_WAIT_MS, () => {
    const proposals = readProposals(dataDir);
    const updated = update(proposals);
    writeJsonAtomically(filePath, { proposals: proposals });
    return updated;
  });
  if (result === undefined) throw new DecisionError(DecisionProblem.Busy, `${filePath} is being written by another process. Try again.`);
  return result;
}

/** Saves one proposal's progress. */
export function updateProposal(dataDir: string, id: string, changes: Partial<Proposal>): void {
  updateProposals(dataDir, (proposals) => Object.assign(proposals.find((proposal) => proposal.id === id) ?? {}, changes));
}
