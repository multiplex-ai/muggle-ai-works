/**
 * What the judge is shown of an artifact: its text whole or its changes in context, an image as it is, a video's
 * sampled frames, a run's screens; and the hash that says whether it changed since its last judgment.
 */

import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";

import {
  RUN_SESSIONS_DIR_NAME,
  SCREENSHOT_DIR_RELATIVE_PATH,
  SCREENSHOT_FILE_EXTENSION,
} from "../../packages/mcps/src/mcp/local/services/run-view/run-view-constants.js";
import type { SmallModelImage } from "../taste-capture/types.js";
import { fileExtensionOf } from "./artifact-discipline.js";
import {
  TASTE_CHECK_ARTIFACT_MAX_CHARACTERS,
  TASTE_CHECK_CALL_MAX_FRAMES,
  TASTE_CHECK_CHANGE_CONTEXT_LINES,
  TASTE_CHECK_FFMPEG_TIMEOUT_MS,
  TASTE_CHECK_FRAME_INTERVAL_SECONDS,
  TASTE_CHECK_FRAME_WIDTH,
  TASTE_CHECK_IMAGE_MAX_BYTES,
  TASTE_CHECK_RUN_MAX_SCREENS,
  TASTE_IMAGE_MEDIA_TYPES,
  TASTE_SCREEN_MEDIA_TYPE,
} from "./constants.js";
import { TasteArtifactMedium, TasteArtifactReadSkip, type ITasteArtifactRecord, type ITasteJudgedArtifact, type TasteCheckCommandRunner } from "./types.js";

function hashOf(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

/**
 * The part of a text the judge reads: all of it within the bound, else the lines that changed since the judged
 * version with the lines around them, else its start.
 * @param currentText - The text now.
 * @param checkedText - The text last judged, when there is one.
 * @returns The text shown and whether it is only part of the artifact.
 */
export function selectJudgedText(currentText: string, checkedText: string | undefined): { text: string; isChangedPartOnly: boolean } {
  if (currentText.length <= TASTE_CHECK_ARTIFACT_MAX_CHARACTERS) return { text: currentText, isChangedPartOnly: false };
  if (checkedText === undefined) return { text: currentText.slice(0, TASTE_CHECK_ARTIFACT_MAX_CHARACTERS), isChangedPartOnly: true };
  const currentLines = currentText.split("\n");
  const checkedLines = checkedText.split("\n");
  let sharedPrefixCount = 0;
  while (
    sharedPrefixCount < currentLines.length &&
    sharedPrefixCount < checkedLines.length &&
    currentLines[sharedPrefixCount] === checkedLines[sharedPrefixCount]
  ) {
    sharedPrefixCount += 1;
  }
  let sharedSuffixCount = 0;
  while (
    sharedSuffixCount < currentLines.length - sharedPrefixCount &&
    sharedSuffixCount < checkedLines.length - sharedPrefixCount &&
    currentLines[currentLines.length - 1 - sharedSuffixCount] === checkedLines[checkedLines.length - 1 - sharedSuffixCount]
  ) {
    sharedSuffixCount += 1;
  }
  const firstLineIndex = Math.max(0, sharedPrefixCount - TASTE_CHECK_CHANGE_CONTEXT_LINES);
  const endLineIndex = Math.min(currentLines.length, currentLines.length - sharedSuffixCount + TASTE_CHECK_CHANGE_CONTEXT_LINES);
  const changedPart = currentLines.slice(firstLineIndex, endLineIndex).join("\n");
  return { text: changedPart.slice(0, TASTE_CHECK_ARTIFACT_MAX_CHARACTERS), isChangedPartOnly: true };
}

function readImage(filePath: string, mediaType: string): SmallModelImage | undefined {
  try {
    if (fs.statSync(filePath).size > TASTE_CHECK_IMAGE_MAX_BYTES) return undefined;
    return { mediaType: mediaType, base64Data: fs.readFileSync(filePath).toString("base64") };
  } catch {
    return undefined;
  }
}

/**
 * Which of a run's screens the judge sees: the last first, then earlier ones spread evenly, within the bound.
 * @param screenFileNames - The screens in step order.
 * @returns The chosen names, last first.
 */
export function selectRunScreens(screenFileNames: readonly string[]): string[] {
  if (screenFileNames.length <= TASTE_CHECK_RUN_MAX_SCREENS) return [...screenFileNames].reverse();
  const earlierNames = screenFileNames.slice(0, -1);
  const earlierCount = TASTE_CHECK_RUN_MAX_SCREENS - 1;
  const spreadNames = Array.from({ length: earlierCount }, (_, spreadIndex) =>
    earlierNames[Math.floor(((spreadIndex + 1) * earlierNames.length) / (earlierCount + 1))],
  );
  return [screenFileNames[screenFileNames.length - 1], ...[...new Set(spreadNames)].reverse()];
}

function readRunScreens(record: ITasteArtifactRecord, dataDir: string): { contentHash: string; images: SmallModelImage[] } | undefined {
  if (!record.runId) return undefined;
  const screenshotDir = path.join(dataDir, RUN_SESSIONS_DIR_NAME, record.runId, ...SCREENSHOT_DIR_RELATIVE_PATH.split("/"));
  let screenFileNames: string[];
  try {
    screenFileNames = fs.readdirSync(screenshotDir).filter((fileName) => fileName.endsWith(SCREENSHOT_FILE_EXTENSION)).sort();
  } catch {
    return undefined;
  }
  if (screenFileNames.length === 0) return undefined;
  const images = selectRunScreens(screenFileNames).flatMap((fileName) => {
    const image = readImage(path.join(screenshotDir, fileName), TASTE_SCREEN_MEDIA_TYPE);
    return image ? [image] : [];
  });
  return { contentHash: hashOf(screenFileNames.join("\n")), images: images };
}

function sampleVideoFrames(
  videoPath: string,
  framesDir: string,
  runCommand: TasteCheckCommandRunner,
): SmallModelImage[] | undefined {
  const probe = runCommand("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", videoPath], {
    encoding: "utf-8",
    timeout: TASTE_CHECK_FFMPEG_TIMEOUT_MS,
    windowsHide: true,
  });
  const durationSeconds = Number.parseFloat(probe.stdout);
  if (probe.status !== 0 || !Number.isFinite(durationSeconds) || durationSeconds <= 0) return undefined;
  fs.rmSync(framesDir, { recursive: true, force: true });
  fs.mkdirSync(framesDir, { recursive: true });
  // The last frame is taken apart, so the even spread leaves one slot for it.
  const spreadFrameCount = TASTE_CHECK_CALL_MAX_FRAMES - 1;
  const framesPerSecond = Math.min(1 / TASTE_CHECK_FRAME_INTERVAL_SECONDS, spreadFrameCount / durationSeconds);
  const scaleFilter = `scale=${TASTE_CHECK_FRAME_WIDTH}:-2`;
  const spreadOutcome = runCommand(
    "ffmpeg",
    ["-v", "error", "-i", videoPath, "-vf", `fps=${framesPerSecond},${scaleFilter}`, "-frames:v", String(spreadFrameCount), path.join(framesDir, "frame_%03d.jpg")],
    { encoding: "utf-8", timeout: TASTE_CHECK_FFMPEG_TIMEOUT_MS, windowsHide: true },
  );
  if (spreadOutcome.status !== 0) return undefined;
  runCommand(
    "ffmpeg",
    ["-v", "error", "-sseof", "-0.5", "-i", videoPath, "-vf", scaleFilter, "-frames:v", "1", path.join(framesDir, "frame_999.jpg")],
    { encoding: "utf-8", timeout: TASTE_CHECK_FFMPEG_TIMEOUT_MS, windowsHide: true },
  );
  const frames = fs
    .readdirSync(framesDir)
    .filter((fileName) => fileName.endsWith(".jpg"))
    .sort()
    .flatMap((fileName) => {
      const frame = readImage(path.join(framesDir, fileName), TASTE_SCREEN_MEDIA_TYPE);
      return frame ? [frame] : [];
    });
  fs.rmSync(framesDir, { recursive: true, force: true });
  return frames.length > 0 ? frames.slice(0, TASTE_CHECK_CALL_MAX_FRAMES) : undefined;
}

/**
 * An artifact as the judge receives it, or why it is not judged this time.
 * @param record - The artifact.
 * @param dataDir - Muggle home directory: local runs and the frames' scratch directory live under it.
 * @param framesDir - Scratch directory for a video's frames.
 * @param runCommand - Runs ffprobe and ffmpeg.
 * @returns The judged artifact, or the reason it is skipped.
 */
export function readJudgedArtifact(
  record: ITasteArtifactRecord,
  dataDir: string,
  framesDir: string,
  runCommand: TasteCheckCommandRunner,
): ITasteJudgedArtifact | TasteArtifactReadSkip {
  const judgedArtifact = (contentHash: string, fields: Partial<ITasteJudgedArtifact>): ITasteJudgedArtifact | TasteArtifactReadSkip =>
    contentHash === record.checkedContentHash
      ? TasteArtifactReadSkip.Unchanged
      : { record: record, contentHash: contentHash, isChangedPartOnly: false, images: [], ...fields };
  if (record.publishedText !== undefined) {
    return judgedArtifact(hashOf(record.publishedText), selectJudgedText(record.publishedText, record.checkedText));
  }
  if (record.medium === TasteArtifactMedium.Screens) {
    const runScreens = readRunScreens(record, dataDir);
    return runScreens ? judgedArtifact(runScreens.contentHash, { images: runScreens.images }) : TasteArtifactReadSkip.NotReady;
  }
  let fileStats: fs.Stats;
  try {
    fileStats = fs.statSync(record.artifactRef);
  } catch {
    return TasteArtifactReadSkip.Gone;
  }
  if (record.medium === TasteArtifactMedium.Video) {
    // A render is too large to hash on every check; its size and write time change with every render.
    const contentHash = hashOf(`${fileStats.size}:${fileStats.mtimeMs}`);
    if (contentHash === record.checkedContentHash) return TasteArtifactReadSkip.Unchanged;
    const frames = sampleVideoFrames(record.artifactRef, framesDir, runCommand);
    return frames ? judgedArtifact(contentHash, { images: frames }) : TasteArtifactReadSkip.FramesUnavailable;
  }
  const fileBytes = fs.readFileSync(record.artifactRef);
  if (record.medium === TasteArtifactMedium.Image) {
    const mediaType = TASTE_IMAGE_MEDIA_TYPES[fileExtensionOf(record.artifactRef)];
    const image = mediaType && fileBytes.length <= TASTE_CHECK_IMAGE_MAX_BYTES ? { mediaType: mediaType, base64Data: fileBytes.toString("base64") } : undefined;
    return image ? judgedArtifact(hashOf(fileBytes), { images: [image] }) : TasteArtifactReadSkip.NotReady;
  }
  return judgedArtifact(hashOf(fileBytes), selectJudgedText(fileBytes.toString("utf-8"), record.checkedText));
}
