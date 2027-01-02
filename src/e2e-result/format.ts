import { SHORT_SHA_LENGTH } from "../pr-walkthrough/constants.js";
import { ISSUE_REFERENCE_BREAK, ISSUE_REFERENCE_MARKER, UNPASSED_STATUS_EMOJI } from "./constants.js";
import { UnpassedCaseStatus, type IFailsOnBase, type IUnpassedCase } from "./types.js";

/** Escape text placed inside HTML, so an agent's `<…>` cannot break the markup around it. */
export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Escape text placed inside a double-quoted HTML attribute, so a `"` cannot end the attribute early. */
export function escapeHtmlAttribute(s: string): string {
  return escapeHtml(s).replace(/"/g, "&quot;");
}

/**
 * Keep an agent's `#106` or `GH-7` from becoming an issue or pull-request link on GitHub while it still reads as
 * written. Only for rendered text: inside a URL or an attribute the inserted character would corrupt the value.
 */
export function breakIssueReferences(s: string): string {
  return s.replace(ISSUE_REFERENCE_MARKER, `$1${ISSUE_REFERENCE_BREAK}`);
}

/** Escape free text a walkthrough renders: safe inside HTML and free of issue autolinks. */
export function escapeFreeText(s: string): string {
  return breakIssueReferences(escapeHtml(s));
}

/**
 * A test's label with the window size of the runSettings record it ran at, when the report names one, so two
 * resolutions of one test case read apart.
 *
 * Output shape: `Checkout (390×844)` / `Checkout`
 */
export function withResolutionLabel(labelledText: string, resolutionLabel: string | undefined): string {
  return resolutionLabel ? `${labelledText} (${resolutionLabel})` : labelledText;
}

/**
 * Why a case did not pass, as one markdown-safe phrase.
 *
 * Output shape: `failed at step 3: Element not found` / `inconclusive: No replayable script`
 */
function describeUnpassedCase(unpassed: IUnpassedCase): string {
  const outcome =
    unpassed.status === UnpassedCaseStatus.Failed && unpassed.failedStep !== undefined
      ? `failed at step ${unpassed.failedStep}`
      : unpassed.status;
  return `${outcome}: ${escapeFreeText(unpassed.detail)}`;
}

/**
 * The verified baseline behind a failure, as a phrase that ends the case's bullet.
 *
 * Output shape: ` · also fails on base \`c0ffee1\` ([baseline run](https://…))`
 */
function describeFailsOnBase(failsOnBase: IFailsOnBase): string {
  const baselineLink = failsOnBase.viewUrl ? ` ([baseline run](${failsOnBase.viewUrl}))` : "";
  return ` · also fails on base \`${failsOnBase.baselineSha.slice(0, SHORT_SHA_LENGTH)}\`${baselineLink}`;
}

/**
 * One markdown bullet naming a non-passing case and why, ending in a link the
 * caller picks — an in-page anchor on the walkthrough, the run on the dashboard
 * in a check summary — and, for a failure the PR did not cause, its baseline.
 *
 * Output shape: `- ❌ **Checkout** — failed at step 4: Pay button disabled · [open run](https://…)`
 */
export function renderUnpassedCaseBullet(unpassed: IUnpassedCase, linkText: string, linkTarget: string | undefined): string {
  const link = linkTarget ? ` · [${linkText}](${linkTarget})` : "";
  return (
    `- ${UNPASSED_STATUS_EMOJI[unpassed.status]} **${escapeFreeText(withResolutionLabel(unpassed.name, unpassed.resolutionLabel))}** — ` +
    `${describeUnpassedCase(unpassed)}${link}` +
    (unpassed.failsOnBase ? describeFailsOnBase(unpassed.failsOnBase) : "")
  );
}
