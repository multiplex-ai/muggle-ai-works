/**
 * Input of the on-demand artifact check tool.
 */

import { z } from "zod";

import { TasteDiscipline } from "../../packages/mcps/src/shared/taste-profile/types.js";
import { TASTE_KEPT_REASON_WORDS } from "./constants.js";

const keptReasonWords = Object.keys(TASTE_KEPT_REASON_WORDS) as [string, ...string[]];

/** What the agent names to the check: the session, artifacts no hook saw, and the violations it keeps. */
export const TasteArtifactCheckInputSchema = z.object({
  sessionId: z
    .string()
    .optional()
    .describe("The session whose artifacts to judge, as a turn-end hook names it; omit to take this directory's latest."),
  artifactPaths: z.array(z.string()).optional().describe("Files you created or changed that no hook recorded, absolute or relative to the working directory."),
  publishedTexts: z
    .array(z.object({ ref: z.string().optional().describe("Where it lives, such as the pull request or comment URL."), text: z.string() }))
    .optional()
    .describe("Text you published to a code host that no hook recorded: a description, comment or release notes."),
  runIds: z
    .array(z.string())
    .optional()
    .describe("Local Muggle Test runs whose screens to judge; a run shows more than the change, so their findings are advisory."),
  deliverableDiscipline: z
    .nativeEnum(TasteDiscipline)
    .refine((disciplineId) => disciplineId !== TasteDiscipline.General, "General joins every check and is never an artifact's discipline")
    .optional()
    .describe("For a deliverable check: the discipline the named artifacts are judged as, such as Email for a rendered message saved as HTML."),
  keptViolations: z
    .array(
      z.object({
        findingId: z.string().describe("The finding's id, tf_ plus 8 hex characters."),
        reason: z.enum(keptReasonWords).describe("session-instruction, repository-standard or not-a-violation."),
        note: z.string().describe("Why, in one line."),
      }),
    )
    .optional()
    .describe("Violations you keep rather than fix."),
});

/** What the agent named to the check, parsed. */
export type TasteArtifactCheckInput = z.infer<typeof TasteArtifactCheckInputSchema>;
