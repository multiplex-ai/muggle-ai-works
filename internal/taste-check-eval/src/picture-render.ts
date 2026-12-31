/** Draws a scenario's picture with ffmpeg: a still image, or a video whose shapes show between their seconds. */

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";

import { fileExtensionOf } from "../../../src/taste-check/artifact-discipline.js";
import { TASTE_VIDEO_EXTENSIONS } from "../../../src/taste-check/constants.js";
import {
  TASTE_EVAL_BOLD_FONT_ENV_VAR,
  TASTE_EVAL_REGULAR_FONT_ENV_VAR,
  TASTE_EVAL_RENDER_TIMEOUT_MS,
  TASTE_EVAL_SYSTEM_FONT_PAIRS,
  TASTE_EVAL_VIDEO_FRAME_RATE,
} from "./constants.js";
import { TasteEvalShapeKind, type ITasteEvalFonts, type ITasteEvalPicture, type ITasteEvalShape, type TasteEvalPictureRenderer } from "./types.js";

// Font and text files sit in the render's own directory, so the filter names them without a drive letter to escape.
const REGULAR_FONT_FILE_NAME = "regular.ttf";
const BOLD_FONT_FILE_NAME = "bold.ttf";

/**
 * The fonts a picture's text is drawn in: the environment's, else the first system pair present.
 * @returns The fonts.
 * @throws When none is found.
 */
export function resolveTasteEvalFonts(): ITasteEvalFonts {
  const environmentRegularPath = process.env[TASTE_EVAL_REGULAR_FONT_ENV_VAR];
  if (environmentRegularPath) return { regularPath: environmentRegularPath, boldPath: process.env[TASTE_EVAL_BOLD_FONT_ENV_VAR] ?? environmentRegularPath };
  const fontPair = TASTE_EVAL_SYSTEM_FONT_PAIRS.find((candidatePair) => fs.existsSync(candidatePair.regularPath) && fs.existsSync(candidatePair.boldPath));
  if (!fontPair) throw new Error(`no font to draw scenario pictures with; set ${TASTE_EVAL_REGULAR_FONT_ENV_VAR} and ${TASTE_EVAL_BOLD_FONT_ENV_VAR}`);
  return { regularPath: fontPair.regularPath, boldPath: fontPair.boldPath };
}

function shownBetween(shape: ITasteEvalShape): string {
  const conditions = [
    ...(shape.fromSecond === undefined ? [] : [`gte(t,${shape.fromSecond})`]),
    ...(shape.untilSecond === undefined ? [] : [`lt(t,${shape.untilSecond})`]),
  ];
  return conditions.length === 0 ? "" : `:enable='${conditions.join("*")}'`;
}

function toFilter(shape: ITasteEvalShape, shapeIndex: number, renderDir: string): string {
  if (shape.kind === TasteEvalShapeKind.Box) {
    const thickness = shape.outlineWidth === undefined ? "fill" : String(shape.outlineWidth);
    return `drawbox=x=${shape.x}:y=${shape.y}:w=${shape.width ?? 0}:h=${shape.height ?? 0}:color=${shape.color}:t=${thickness}${shownBetween(shape)}`;
  }
  const textFileName = `text-${shapeIndex}.txt`;
  fs.writeFileSync(join(renderDir, textFileName), shape.text ?? "");
  const fontFileName = shape.isBold ? BOLD_FONT_FILE_NAME : REGULAR_FONT_FILE_NAME;
  return `drawtext=fontfile=${fontFileName}:textfile=${textFileName}:fontsize=${shape.size ?? 0}:fontcolor=${shape.color}:x=${shape.x}:y=${shape.y}${shownBetween(shape)}`;
}

/**
 * Draw a picture into a file: a still image for an image extension, a video for a video one.
 * @param picture - The picture.
 * @param outputPath - The file; its extension names the format.
 * @param fonts - The fonts its text is drawn in.
 * @throws When ffmpeg fails or is missing.
 */
export function renderTasteEvalPicture(picture: ITasteEvalPicture, outputPath: string, fonts: ITasteEvalFonts): void {
  const renderDir = fs.mkdtempSync(join(os.tmpdir(), "taste-eval-picture-"));
  try {
    fs.copyFileSync(fonts.regularPath, join(renderDir, REGULAR_FONT_FILE_NAME));
    fs.copyFileSync(fonts.boldPath, join(renderDir, BOLD_FONT_FILE_NAME));
    const isVideo = TASTE_VIDEO_EXTENSIONS.includes(fileExtensionOf(outputPath));
    const durationSeconds = isVideo ? (picture.durationSeconds ?? 1) : 1;
    const filters = picture.shapes.map((shape, shapeIndex) => toFilter(shape, shapeIndex, renderDir));
    const formatArgs = isVideo
      ? ["-r", String(TASTE_EVAL_VIDEO_FRAME_RATE), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-t", String(durationSeconds)]
      : ["-frames:v", "1"];
    const ffmpegRun = spawnSync(
      "ffmpeg",
      [
        "-y",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        `color=c=${picture.background}:s=${picture.width}x${picture.height}:d=${durationSeconds}`,
        ...(filters.length === 0 ? [] : ["-vf", filters.join(",")]),
        ...formatArgs,
        outputPath,
      ],
      { cwd: renderDir, encoding: "utf-8", timeout: TASTE_EVAL_RENDER_TIMEOUT_MS, windowsHide: true },
    );
    if (ffmpegRun.error || ffmpegRun.status !== 0) {
      throw new Error(`ffmpeg could not draw ${outputPath}: ${ffmpegRun.error?.message ?? ffmpegRun.stderr.trim()}`);
    }
  } finally {
    fs.rmSync(renderDir, { recursive: true, force: true });
  }
}

/**
 * A renderer drawing with ffmpeg in the fonts this machine has, found on its first picture.
 * @returns The renderer.
 */
export function createTasteEvalPictureRenderer(): TasteEvalPictureRenderer {
  let fonts: ITasteEvalFonts | undefined;
  return (picture, outputPath) => {
    fonts ??= resolveTasteEvalFonts();
    renderTasteEvalPicture(picture, outputPath, fonts);
  };
}
