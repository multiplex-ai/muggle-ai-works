import { z } from "zod";

import { MuggleEntityIdSchema } from "../../contracts/muggle-entity-id-schema.js";
import { PRD_TEXT_FILE_CONTENT_TYPES } from "./prd-file-constants.js";

const PRD_TEXT_FILE_EXTENSIONS = Object.keys(PRD_TEXT_FILE_CONTENT_TYPES).join(", ");

/** Input for muggle-remote-prd-file-upload: a file on this machine, or its base64 content. */
export const PrdFileUploadInputSchema = z
  .object({
    projectId: MuggleEntityIdSchema.describe("Project ID (UUID) to associate the PRD file with"),
    filePath: z
      .string()
      .min(1)
      .optional()
      .describe(
        `Absolute path on this machine of the PRD file (${PRD_TEXT_FILE_EXTENSIONS}). Read from disk by the server; never read or encode it yourself. Pass this or contentBase64.`,
      ),
    fileName: z
      .string()
      .min(1)
      .optional()
      .describe("Name to store the file under. Defaults to the file name of filePath; required with contentBase64"),
    contentBase64: z
      .string()
      .min(1)
      .optional()
      .describe("Base64-encoded file content, for a file that is not on this machine. Pass this or filePath"),
    contentType: z
      .string()
      .optional()
      .describe("MIME type of the file. Defaults to the type of filePath's extension"),
  })
  .superRefine((uploadInput, context) => {
    const hasFilePath = uploadInput.filePath !== undefined;
    const hasContentBase64 = uploadInput.contentBase64 !== undefined;
    if (hasFilePath === hasContentBase64) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Pass exactly one of filePath or contentBase64",
        path: ["filePath"],
      });
    }
    if (hasContentBase64 && uploadInput.fileName === undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "fileName is required with contentBase64",
        path: ["fileName"],
      });
    }
  });

export type PrdFileUploadInput = z.infer<typeof PrdFileUploadInputSchema>;
