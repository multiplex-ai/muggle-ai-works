/**
 * The artifacts the on-demand check tool's input names, as journal events.
 */

import * as path from "path";

import type { TasteArtifactCheckInput } from "./taste-check-tool-contract.js";
import { TasteArtifactSource, type ITasteArtifactEvent } from "./types.js";

/**
 * One event per artifact path and published text, under the discipline the input names, and one per local run.
 * @param checkInput - The tool's parsed input.
 * @param cwd - The working directory relative paths resolve against.
 * @param nowSeconds - When the tool ran, in seconds.
 * @returns The events.
 */
export function buildTasteCheckToolEvents(checkInput: TasteArtifactCheckInput, cwd: string, nowSeconds: number): ITasteArtifactEvent[] {
  const namedDiscipline = checkInput.deliverableDiscipline === undefined ? {} : { disciplineId: checkInput.deliverableDiscipline };
  return [
    ...(checkInput.artifactPaths ?? []).map((artifactPath) => ({
      source: TasteArtifactSource.OnDemand,
      path: path.resolve(cwd, artifactPath),
      cwd: cwd,
      at: nowSeconds,
      ...namedDiscipline,
    })),
    ...(checkInput.publishedTexts ?? []).map((publishedText) => ({
      source: TasteArtifactSource.OnDemand,
      text: publishedText.text,
      ...(publishedText.ref === undefined ? {} : { ref: publishedText.ref }),
      cwd: cwd,
      at: nowSeconds,
      ...namedDiscipline,
    })),
    ...(checkInput.runIds ?? []).map((runId) => ({
      source: TasteArtifactSource.LocalRun,
      runId: runId,
      cwd: cwd,
      at: nowSeconds,
    })),
  ];
}
