/**
 * Zod schemas for the Works-local Gmail MCP tools.
 */

import { z } from "zod";

/** Input for muggle-local-gmail-grant-access-token. */
export const GmailGrantAccessTokenInputSchema = z.object({
  projectId: z
    .string()
    .min(1)
    .describe("Muggle Test project id whose Works-local Gmail grant to mint a short-lived access token for."),
});

export type GmailGrantAccessTokenInput = z.infer<typeof GmailGrantAccessTokenInputSchema>;
