/**
 * The on-demand artifact check, for a host Works cannot hook and for a Codex turn end that asks for it.
 */

import * as path from "path";

import type { IMcpTool } from "../../packages/mcps/src/shared/types.js";
import { resolveHookHost } from "../guardrails/hookHost.js";
import { findLatestTasteCheckSessionForCwd } from "./check-ledger-store.js";
import { createDefaultTasteCheckDeps } from "./check-deps.js";
import { runTasteCheck } from "./check-run.js";
import { TASTE_ARTIFACT_CHECK_TOOL_NAME, TASTE_CHECK_ON_DEMAND_SESSION_ID, TASTE_CHECK_TEXT_HEADING, TASTE_KEPT_REASON_WORDS } from "./constants.js";
import { TasteArtifactCheckInputSchema } from "./taste-check-tool-contract.js";
import { TasteArtifactSource, TasteCheckTrigger, type ITasteArtifactEvent } from "./types.js";

/**
 * The tool that runs the artifact check on demand.
 * @returns The tool.
 */
export function createTasteArtifactCheckTool(): IMcpTool {
  return {
    name: TASTE_ARTIFACT_CHECK_TOOL_NAME,
    description:
      "Run Muggle's artifact check: judge what you made this session — files, text published to a code host, local run screens — against the user's taste for its discipline plus General, record each judged row, and return each violation to fix or keep with a reason. Claude Code and Codex hooks run it when a turn ends; on any other host run it before you report.",
    inputSchema: TasteArtifactCheckInputSchema,
    requiresAuth: false,
    execute: ({ input }) => {
      const checkInput = TasteArtifactCheckInputSchema.parse(input);
      const deps = createDefaultTasteCheckDeps();
      const cwd = process.cwd();
      const nowSeconds = Math.floor(deps.nowMs() / 1_000);
      const namedDiscipline = checkInput.deliverableDiscipline === undefined ? {} : { disciplineId: checkInput.deliverableDiscipline };
      const namedEvents: ITasteArtifactEvent[] = [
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
      const outcome = runTasteCheck(
        {
          sessionId: checkInput.sessionId ?? findLatestTasteCheckSessionForCwd(deps.dataDir, cwd) ?? TASTE_CHECK_ON_DEMAND_SESSION_ID,
          trigger: TasteCheckTrigger.OnDemand,
          cwd: cwd,
          keptViolations: (checkInput.keptViolations ?? []).map((keptViolation) => ({
            findingId: keptViolation.findingId,
            reason: TASTE_KEPT_REASON_WORDS[keptViolation.reason],
            note: keptViolation.note,
          })),
          namedEvents: namedEvents,
          host: resolveHookHost(),
        },
        deps,
      );
      return Promise.resolve({ content: outcome.holdText || `${TASTE_CHECK_TEXT_HEADING}: nothing changed since the last check.` });
    },
  };
}
