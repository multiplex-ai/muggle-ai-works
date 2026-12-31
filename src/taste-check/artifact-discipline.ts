/**
 * The discipline an artifact's kind gives it — Code and Email first, then the built-in its type names — with no model
 * call. Custom disciplines are placed by the judge, in the call that judges the artifact.
 */

import * as path from "path";

import { TasteDiscipline } from "../../packages/mcps/src/shared/taste-profile/types.js";
import {
  TASTE_CODE_EXTENSIONS,
  TASTE_CODE_FILE_NAMES,
  TASTE_EMAIL_EXTENSIONS,
  TASTE_EMAIL_PATH_PATTERN,
  TASTE_EMAIL_TEMPLATE_EXTENSIONS,
  TASTE_EVIDENCE_PATH_PATTERN,
  TASTE_EXCLUDED_FILE_NAMES,
  TASTE_EXCLUDED_PATH_SEGMENTS,
  TASTE_IMAGE_MEDIA_TYPES,
  TASTE_SECRET_FILE_PATTERN,
  TASTE_VIDEO_EXTENSIONS,
  TASTE_WRITING_EXTENSIONS,
} from "./constants.js";
import {
  TasteArtifactKind,
  TasteArtifactMedium,
  type ITasteArtifactKindResolution,
} from "./types.js";

const isWindowsPath = process.platform === "win32";

function comparablePath(filePath: string): string {
  const resolvedPath = path.resolve(filePath);
  return isWindowsPath ? resolvedPath.toLowerCase() : resolvedPath;
}

/**
 * Whether a path lies inside a directory, or is it.
 * @param filePath - The path.
 * @param directory - The directory.
 * @returns True when inside.
 */
export function isPathInside(filePath: string, directory: string): boolean {
  const relativePath = path.relative(comparablePath(directory), comparablePath(filePath));
  return relativePath === "" || (!relativePath.startsWith("..") && !path.isAbsolute(relativePath));
}

/**
 * A file path's lowercase extension without its dot.
 * @param filePath - The path.
 * @returns The extension; empty for none.
 */
export function fileExtensionOf(filePath: string): string {
  return path.extname(filePath).slice(1).toLowerCase();
}

function isExcludedPath(filePath: string, dataDir: string): boolean {
  if (isPathInside(filePath, dataDir)) return true;
  const segments = filePath.split(/[\\/]+/).map((segment) => segment.toLowerCase());
  const fileName = segments[segments.length - 1] ?? "";
  return (
    segments.some((segment) => TASTE_EXCLUDED_PATH_SEGMENTS.includes(segment)) ||
    TASTE_EXCLUDED_FILE_NAMES.includes(fileName) ||
    TASTE_SECRET_FILE_PATTERN.test(fileName)
  );
}

// A template names itself as email by its file or folder; a document only by its folder, so a design doc about
// outreach stays Writing.
function isEmailPath(filePath: string, extension: string): boolean {
  if (TASTE_EMAIL_EXTENSIONS.includes(extension)) return true;
  if (!TASTE_EMAIL_TEMPLATE_EXTENSIONS.includes(extension)) return false;
  const segments = filePath.split(/[\\/]+/);
  const namingSegments = TASTE_WRITING_EXTENSIONS.includes(extension) ? segments.slice(0, -1) : segments;
  return namingSegments.some((segment) => TASTE_EMAIL_PATH_PATTERN.test(segment));
}

/**
 * The discipline and medium a file's kind gives it, or none when it is not an artifact the check judges: Muggle's own
 * state, dependencies, build output, caches, locks, secrets, evidence images, and kinds no discipline covers.
 * @param filePath - Absolute path of the file.
 * @param dataDir - Muggle home directory, whose files are never artifacts.
 * @returns The resolution, or undefined.
 */
export function resolveFileArtifactKind(filePath: string, dataDir: string): ITasteArtifactKindResolution | undefined {
  if (isExcludedPath(filePath, dataDir)) return undefined;
  const extension = fileExtensionOf(filePath);
  const fileName = path.basename(filePath).toLowerCase();
  const fileKind = (medium: TasteArtifactMedium, disciplineId: TasteDiscipline): ITasteArtifactKindResolution => ({
    kind: TasteArtifactKind.File,
    medium: medium,
    disciplineId: disciplineId,
  });
  if (isEmailPath(filePath, extension)) return fileKind(TasteArtifactMedium.Text, TasteDiscipline.Email);
  if (TASTE_CODE_EXTENSIONS.includes(extension) || TASTE_CODE_FILE_NAMES.includes(fileName)) {
    return fileKind(TasteArtifactMedium.Text, TasteDiscipline.Code);
  }
  if (TASTE_WRITING_EXTENSIONS.includes(extension)) return fileKind(TasteArtifactMedium.Text, TasteDiscipline.Writing);
  if (TASTE_EVIDENCE_PATH_PATTERN.test(filePath)) return undefined;
  if (TASTE_VIDEO_EXTENSIONS.includes(extension)) return fileKind(TasteArtifactMedium.Video, TasteDiscipline.VideoEditing);
  if (Object.hasOwn(TASTE_IMAGE_MEDIA_TYPES, extension)) {
    return fileKind(TasteArtifactMedium.Image, TasteDiscipline.ImageGeneration);
  }
  return undefined;
}

/**
 * What text published to a code host is: Writing.
 * @returns The resolution.
 */
export function resolvePublishedTextKind(): ITasteArtifactKindResolution {
  return { kind: TasteArtifactKind.PublishedText, medium: TasteArtifactMedium.Text, disciplineId: TasteDiscipline.Writing };
}

/**
 * What a local acceptance run's screens are: Web UI, since a local run drives a browser.
 * @returns The resolution.
 */
export function resolveRunScreensKind(): ITasteArtifactKindResolution {
  return { kind: TasteArtifactKind.RunScreens, medium: TasteArtifactMedium.Screens, disciplineId: TasteDiscipline.WebUi };
}
