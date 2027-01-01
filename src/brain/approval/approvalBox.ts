import { hashText } from "../documents/hash.js";
import { APPROVAL_BOX_TEXT, BOX_MARKER_LINE, CHECKBOX_LINE } from "./constants.js";
import type { ApprovalBox, ApprovalDocument } from "./types.js";

/** Names a design's text; line endings and edge blank lines are not edits. */
export const versionOf = (body: string): string => hashText(body.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim());

/** Separates a document's own text from any approval boxes in it. */
export function parseApprovalDocument(text: string): ApprovalDocument {
  const lines = text.split(/(?<=\n)/);
  const kept: string[] = [];
  const boxes: ApprovalBox[] = [];
  for (let index = 0; index < lines.length; index++) {
    const marker = BOX_MARKER_LINE.exec(lines[index]);
    if (!marker) {
      kept.push(lines[index]);
      continue;
    }
    // An editor that tidies Markdown may put a blank line between the marker and the box.
    let boxAt = index + 1;
    while (boxAt < lines.length && lines[boxAt].trim() === "") boxAt += 1;
    const checkbox = boxAt < lines.length ? CHECKBOX_LINE.exec(lines[boxAt]) : null;
    if (!checkbox) continue;
    boxes.push({ submissionId: marker[1], isTicked: checkbox[1] !== " " });
    index = boxAt;
  }
  const body = kept.join("");
  return { body: boxes.length > 0 ? `${body.trimEnd()}${body.includes("\r\n") ? "\r\n" : "\n"}` : body, boxes: boxes };
}

/** `body` with an unticked box for one submission at its end. */
export function addApprovalBox(body: string, submissionId: string): string {
  const lineEnding = body.includes("\r\n") ? "\r\n" : "\n";
  return [body.trimEnd(), "", `<!-- muggle-approval ${submissionId} -->`, `- [ ] ${APPROVAL_BOX_TEXT}`, ""].join(lineEnding);
}
