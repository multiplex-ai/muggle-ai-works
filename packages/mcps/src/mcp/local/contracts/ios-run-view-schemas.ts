import { z } from "zod";

/** Input for muggle-local-ios-run-view-open. */
export const IosRunViewOpenInputSchema = z.object({
  runId: z
    .string()
    .min(1)
    .optional()
    .describe("iOS run to watch (run.runId from muggle-remote-ios-run-create); omit to open the view's start panel"),
  projectId: z.string().min(1).optional().describe("Project the start panel creates runs in"),
  showUi: z
    .boolean()
    .optional()
    .describe("Open the window; the showElectronBrowser preference decides when it is always or never"),
});

export type IosRunViewOpenInput = z.infer<typeof IosRunViewOpenInputSchema>;
