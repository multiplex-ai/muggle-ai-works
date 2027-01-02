import type { IRawIosRunView, IRawIosStepEvent } from "./ios-run-transform-types.js";

/** Where a finished iOS run is read from: the stack that ran it, or a record of it kept on disk. */
export interface IIosRunSource {
  /** The pool's view of the run. */
  readRunAsync: () => Promise<IRawIosRunView>;
  /** The run's step record. */
  readStepsAsync: () => Promise<IRawIosStepEvent[]>;
  /** One step screenshot's JPEG bytes, or null when the source no longer holds it. */
  readScreenshotAsync: (screenshotDigest: string) => Promise<Buffer | null>;
}

/** What publishing a run stored, so the caller can link its page and say what is missing. */
export interface IIosRunPublishResult {
  runId: string;
  /** The run's own dashboard page. */
  viewUrl: string;
  actionScriptId: string;
  workflowRunId: string;
  /** Distinct step screenshots stored. */
  storedScreenshotCount: number;
  /** Digests the source no longer held; their steps are published without a screenshot. */
  missingScreenshotDigests: string[];
}

/** The slice of the action-script upload response the publish reads. */
export interface IActionScriptUploadResponse {
  viewUrl: string;
  actionScriptId: string;
  workflowRunId: string;
}

/** One published step, in the shape every recorded run stores. */
export interface IPublishedActionStep {
  briefExplanation: string;
  operation: {
    action: string;
    elementId: string;
    elementText: string;
    scrollTo: string;
    screenshot: string;
    label: string;
    screenshotUrl?: string;
    tapPoint?: { x: number; y: number };
  };
  comment?: string;
}

/** The step closing a published run with its verdict. */
export interface IPublishedSummaryStep extends IPublishedActionStep {
  isSummaryStep: true;
  structuredSummary: {
    summaryHeadline: string;
    status: string;
    keyFindings: [];
    nextActions: [];
    confidence: number;
  };
}
