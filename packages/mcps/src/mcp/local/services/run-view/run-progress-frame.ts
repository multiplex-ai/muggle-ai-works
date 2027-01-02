import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";

import { getDataDir } from "../../../../shared/data-dir.js";
import { ensureMcpTempDirAsync } from "../mcp-temp-dir.js";
import { downloadStoredFileAsync } from "./live-step-trail.js";
import {
  CLEAN_FRAME_FILE_SUFFIX,
  FETCHED_FRAME_DEFAULT_EXTENSION,
  FETCHED_FRAME_HASH_LENGTH,
  FRAME_FETCH_FAILED_NOTE,
  NO_RUNTIME_DIR_NOTE,
  NO_RUNTIME_FRAME_NOTE,
  RUN_PROGRESS_FRAMES_DIR_NAME,
  RUNTIME_DIR_MARKER_FILE_SUFFIX,
  RUNTIME_SCREENSHOT_DIR_NAME,
  SCREENSHOT_FILE_EXTENSION,
} from "./run-view-constants.js";
import type { ILiveStep, ProgressFrame } from "./run-view-types.js";

/**
 * Name of the file in the MCP temp dir where Studio writes its runtime folder's path for one run.
 * @param runId - The local run.
 */
export function buildRuntimeDirMarkerFileName(runId: string): string {
  return `${runId}${RUNTIME_DIR_MARKER_FILE_SUFFIX}`;
}

/**
 * Where a step's clean frame is saved: one file per step and storage URL, so a step whose status changes keeps its
 * frame and a step that wrote a new frame gets a new file.
 *
 * Output shape: `<dataDir>/run-progress-frames/<runId>/step-004-1a2b3c4d5e6f.jpg`
 * @param params.runId - The local run.
 * @param params.step - The trail step.
 */
export function resolveStepFramePath(params: { runId: string; step: ILiveStep }): string {
  const urlHash = createHash("sha256").update(params.step.cleanScreenshotUrl).digest("hex").slice(0, FETCHED_FRAME_HASH_LENGTH);
  const urlExtension = path.extname(params.step.cleanScreenshotUrl.split("?")[0]) || FETCHED_FRAME_DEFAULT_EXTENSION;
  const stepNumber = String(params.step.stepIndex + 1).padStart(3, "0");
  return path.join(getDataDir(), RUN_PROGRESS_FRAMES_DIR_NAME, params.runId, `step-${stepNumber}-${urlHash}${urlExtension}`);
}

const describeError = (error: unknown): string => (error instanceof Error ? error.message : String(error)).split("\n")[0];

const isExistingFileAsync = async (filePath: string): Promise<boolean> =>
  fs.stat(filePath).then(
    (fileStat) => fileStat.isFile(),
    () => false,
  );

/**
 * The latest step's clean frame as a local file, fetched through the storage proxy only when it is not saved yet.
 * @param params.runId - The local run.
 * @param params.step - The trail's latest step.
 * @param params.correlationId - Correlation id sent with the fetch.
 * @returns The saved frame's path, or why it could not be fetched.
 */
export async function saveStepFrameAsync(params: {
  runId: string;
  step: ILiveStep;
  correlationId: string;
}): Promise<ProgressFrame> {
  const framePath = resolveStepFramePath({ runId: params.runId, step: params.step });
  if (await isExistingFileAsync(framePath)) {
    return { framePath: framePath };
  }
  try {
    const frameBytes = await downloadStoredFileAsync({
      resourceUrl: params.step.cleanScreenshotUrl,
      correlationId: params.correlationId,
    });
    await fs.mkdir(path.dirname(framePath), { recursive: true });
    // Written beside the target and renamed, so a concurrent ask never opens a half-written image.
    const partialPath = `${framePath}.${process.pid}.partial`;
    await fs.writeFile(partialPath, frameBytes);
    await fs.rename(partialPath, framePath);
    return { framePath: framePath };
  } catch (error) {
    return { frameUnavailableReason: `${FRAME_FETCH_FAILED_NOTE}: ${describeError(error)}` };
  }
}

/**
 * The newest frame in Studio's runtime folder for a run, found through the marker Studio writes when it starts.
 * @param runId - The local run.
 * @returns The frame's path, or why there is none.
 */
export async function readNewestRuntimeFrameAsync(runId: string): Promise<ProgressFrame> {
  const markerPath = path.join(await ensureMcpTempDirAsync(), buildRuntimeDirMarkerFileName(runId));
  const runtimeDir = (await fs.readFile(markerPath, "utf-8").catch(() => "")).trim();
  if (runtimeDir === "") {
    return { frameUnavailableReason: NO_RUNTIME_DIR_NOTE };
  }
  const screenshotDir = path.join(runtimeDir, RUNTIME_SCREENSHOT_DIR_NAME);
  // The marked frames only: they exist for every run, so the answer's note that the frame carries the marker holds.
  const frameNames = (await fs.readdir(screenshotDir).catch(() => [] as string[])).filter(
    (fileName) => fileName.endsWith(SCREENSHOT_FILE_EXTENSION) && !fileName.endsWith(CLEAN_FRAME_FILE_SUFFIX),
  );
  const framesWithTimes = await Promise.all(
    frameNames.map(async (frameName) => {
      const framePath = path.join(screenshotDir, frameName);
      const frameStat = await fs.stat(framePath).catch(() => null);
      return { framePath: framePath, modifiedAtMs: frameStat?.mtimeMs ?? -1 };
    }),
  );
  const newestFrame = framesWithTimes
    .filter((frame) => frame.modifiedAtMs >= 0)
    .sort((left, right) => right.modifiedAtMs - left.modifiedAtMs)[0];
  return newestFrame ? { framePath: newestFrame.framePath } : { frameUnavailableReason: NO_RUNTIME_FRAME_NOTE };
}
