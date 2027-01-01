import { randomUUID } from "crypto";
import { basename, join } from "path";
import { BrainDocumentError } from "../documents/errors.js";
import { readDocument } from "../documents/readDocuments.js";
import { BrainDocumentProblem, type BrainDocument, type OpenBrain } from "../documents/types.js";
import { createDocument, replaceDocument } from "../documents/writeDocuments.js";
import { recordWrittenBySlot } from "../documents/writtenDocuments.js";
import { BrainSection } from "../map/types.js";
import { BrainEditors } from "../setting/types.js";
import { readSlotText } from "../../pr-watch/slotFiles.js";
import { addApprovalBox, parseApprovalDocument, versionOf } from "./approvalBox.js";
import { DESIGN_FILE_NAME, MAX_NAME_ATTEMPTS, NAME_SEPARATORS } from "./constants.js";
import { openSlotFolder } from "./designInBrain.js";
import { ApprovalError } from "./errors.js";
import { withSlotLock } from "./slotLock.js";
import { readApprovalRecord, readDesignStage, writeApprovalRecord, writeSlotText } from "./slotFiles.js";
import { ApprovalProblem, DesignStage, type ApprovalDeps, type ApprovalRecord, type SubmitResult } from "./types.js";

const bodyOf = (document: BrainDocument): string => parseApprovalDocument(document.text).body;

/** The text to file, where either the draft or the document may be the newer. */
function chooseBody(draft: string, documentBody: string, filedHash: string): string {
  const isDraftEdited = versionOf(draft) !== filedHash;
  const isDocumentEdited = versionOf(documentBody) !== filedHash;
  if (!isDocumentEdited) return draft;
  if (!isDraftEdited || versionOf(draft) === versionOf(documentBody)) return documentBody;
  throw new ApprovalError(
    ApprovalProblem.BothEdited,
    `The document in the brain and the slot's ${DESIGN_FILE_NAME} were both edited. Bring your changes into the document, copy its text to ${DESIGN_FILE_NAME}, and submit again.`,
  );
}

function findPlace(brain: OpenBrain, slotPath: string, body: string): { path: string; existing?: BrainDocument } {
  const folder = brain.sections[BrainSection.Designs];
  const name = basename(slotPath).replace(NAME_SEPARATORS, "-").replace(/^-+|-+$/g, "") || "design";
  for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt++) {
    const fileName = attempt === 1 ? `${name}.md` : `${name}-${attempt}.md`;
    const path = folder === "." ? fileName : `${folder}/${fileName}`;
    const existing = readDocument(brain, path);
    if (!existing) return { path: path };
    // The same text is this design already: an interrupted submission, or a document the user had moved here.
    if (versionOf(bodyOf(existing)) === versionOf(body)) return { path: path, existing: existing };
  }
  throw new ApprovalError(ApprovalProblem.NoFreeName, `${folder} already holds ${MAX_NAME_ATTEMPTS} documents named after this change.`);
}

function file(slotPath: string, draft: string, deps: ApprovalDeps): SubmitResult {
  const brain = openSlotFolder(slotPath, deps);
  const { location, editors } = brain.connection;
  const record: ApprovalRecord = readApprovalRecord(slotPath) ?? { slotId: randomUUID() };
  const filedBefore = record.filed?.location === location ? record.filed : undefined;
  const current = filedBefore && readDocument(brain, filedBefore.path);
  const body = filedBefore && current ? chooseBody(draft, bodyOf(current), filedBefore.bodyHash) : draft;
  const isEditedInBrain = filedBefore !== undefined && current !== undefined && versionOf(bodyOf(current)) !== filedBefore.bodyHash;
  // Filing an edit again does not show it to the user.
  const hasUnseenEdits = isEditedInBrain || record.filed?.hasUnseenEdits === true;
  const submissionId = editors === BrainEditors.OnlyMe ? randomUUID() : undefined;
  const text = submissionId === undefined ? body : addApprovalBox(body, submissionId);

  let path: string;
  if (current) {
    path = current.path;
    replaceDocument(brain, current, text, record.slotId);
  } else {
    const place = findPlace(brain, slotPath, body);
    path = place.path;
    if (place.existing) {
      recordWrittenBySlot(brain, path, record.slotId);
      replaceDocument(brain, place.existing, text, record.slotId);
    } else createDocument(brain, path, text, record.slotId);
  }
  writeApprovalRecord(slotPath, {
    slotId: record.slotId,
    filed: {
      location: location,
      path: path,
      bodyHash: versionOf(body),
      ...(submissionId === undefined ? {} : { submissionId: submissionId }),
      ...(hasUnseenEdits ? { hasUnseenEdits: true } : {}),
    },
  });
  if (body !== draft) writeSlotText(join(slotPath, DESIGN_FILE_NAME), body);
  return { documentPath: join(location, ...path.split("/")), path: path, hasApprovalBox: submissionId !== undefined };
}

/**
 * Files the slot's design in its folder brain with an unticked approval box, or files it again, which clears the box.
 * @throws {ApprovalError} When there is nothing to file or nowhere to file it.
 * @throws {BrainDocumentError} When the brain refuses the text or the path.
 */
export function submitDesign(slotPath: string, deps: ApprovalDeps): SubmitResult {
  return withSlotLock(slotPath, () => {
    const stage = readDesignStage(slotPath);
    if (stage !== DesignStage.Unrecorded && stage !== DesignStage.PendingInBrain) {
      throw new ApprovalError(ApprovalProblem.NotWaiting, "This slot's design is already settled or waits on a pull request, so it was not submitted.");
    }
    const draft = parseApprovalDocument(readSlotText(join(slotPath, DESIGN_FILE_NAME))).body;
    if (draft.trim() === "") throw new ApprovalError(ApprovalProblem.NoDesign, `The slot has no ${DESIGN_FILE_NAME} to submit.`);
    try {
      return file(slotPath, draft, deps);
    } catch (error) {
      if (error instanceof BrainDocumentError && error.problem === BrainDocumentProblem.Unreachable) {
        throw new ApprovalError(ApprovalProblem.BrainNotReady, "The brain cannot be reached. The draft stays in the slot.");
      }
      throw error;
    }
  });
}
