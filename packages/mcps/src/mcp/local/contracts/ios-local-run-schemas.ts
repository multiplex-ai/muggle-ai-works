import { z } from "zod";

import { MuggleEntityIdSchema } from "../../contracts/muggle-entity-id-schema.js";
import { STUDIO_JOB_PRIORITY_INPUT_DESCRIPTION } from "../../../shared/queue-priority/queue-priority-constants.js";
import { StudioJobPriorityEnum } from "../../../shared/queue-priority/queue-priority-types.js";
import { SECRET_SAFE_REF_PATTERN } from "../services/secret-safe/secret-safe-constants.js";
import { toSafeRefEnvName } from "../services/secret-safe/resolve-secret-ref.js";

/** Refused by pattern here, so a value passed by mistake is never repeated in an error. */
const IosRunSafeRefsInputSchema = z
  .record(z.string().min(1), z.string().regex(SECRET_SAFE_REF_PATTERN, "must be safe:<name>, never a value"))
  .refine((safeRefs) => new Set(Object.keys(safeRefs).map(toSafeRefEnvName)).size === Object.keys(safeRefs).length, {
    message: "two secret names differ only in case or punctuation",
  })
  .optional()
  .describe('Secrets the task types, by reference: {secretName: "safe:<name>"}. Never a value.');

/** Input for muggle-local-execute-ios-run. */
export const ExecuteIosRunInputSchema = z.object({
  appPath: z
    .string()
    .regex(/^\/.*\.app\/?$/s, "must be the absolute path of an .app bundle")
    .describe("Absolute path of the simulator .app bundle, as `muggle ios-build` prints it"),
  title: z.string().min(1).describe("Short name of the run"),
  task: z.string().min(1).describe("What to do in the app and what must be true at the end, in plain language"),
  cwd: z.string().min(1).describe("Absolute path of the caller's worktree; names its local-run lock session"),
  timeoutMs: z.number().int().positive().optional().describe("Time limit in ms (default 900000 = 15 min)"),
  maxSteps: z.number().int().positive().optional().describe("Most steps the run may take (default 40)"),
  showUi: z
    .boolean()
    .optional()
    .describe("Show the run window; the showElectronBrowser preference wins when it is always or never"),
  permissions: z
    .array(z.string().regex(/^[a-z][a-z-]*$/))
    .optional()
    .describe("iOS permissions to grant before launch, as `simctl privacy` service names, e.g. photos"),
  testCaseId: MuggleEntityIdSchema.optional().describe("Cloud test case this run covers; only noted on the local record"),
  projectId: MuggleEntityIdSchema.optional().describe("Project charged when the run uses Muggle AI credit"),
  organizationId: z.string().min(1).optional().describe("Organization that owns the project, when it has one"),
  priority: z.nativeEnum(StudioJobPriorityEnum).optional().describe(STUDIO_JOB_PRIORITY_INPUT_DESCRIPTION),
  safeRefs: IosRunSafeRefsInputSchema,
});

export type ExecuteIosRunInput = z.infer<typeof ExecuteIosRunInputSchema>;
