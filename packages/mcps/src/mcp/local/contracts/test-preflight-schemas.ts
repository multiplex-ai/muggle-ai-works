import { z } from "zod";

import { TestLocationEnum } from "../../../shared/test-preflight/index.js";

/** Input for muggle-local-test-preflight. */
export const TestPreflightInputSchema = z.object({
  cwd: z.string().min(1).describe("Absolute path of the repository root"),
  changedFiles: z
    .array(z.string())
    .optional()
    .describe("Files the change touches, absolute or relative to cwd; omit to judge the whole repository"),
  target: z.string().min(1).optional().describe("What the user asked to test: ios, web, both, a URL or an app bundle"),
  location: z
    .nativeEnum(TestLocationEnum)
    .optional()
    .describe("Where the user chose to run an iOS test. Pass only the user's own choice"),
  isUnattended: z.boolean().optional().describe("Nobody can answer a question: stop instead of asking"),
});

export type TestPreflightInput = z.infer<typeof TestPreflightInputSchema>;
