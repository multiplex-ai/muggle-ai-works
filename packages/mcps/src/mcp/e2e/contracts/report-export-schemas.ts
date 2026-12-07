import { z } from "zod";

import { MuggleEntityIdSchema } from "../../contracts/muggle-entity-id-schema.js";
import { ReportExportFormatEnum, ReportExportLanguageEnum } from "./report-export-types.js";

/** File format of a report export. */
export const ReportExportFormatSchema = z.enum(ReportExportFormatEnum).describe("File format: pdf, html or markdown");

/** Language of a report export; the backend uses en when omitted. */
export const ReportExportLanguageSchema = z
  .enum(ReportExportLanguageEnum)
  .describe("Language the file is written in: en, zh-CN or zh-TW. Defaults to en.");

/** Input of muggle-remote-report-export-create. */
export const ReportExportCreateInputSchema = z.object({
  reportId: MuggleEntityIdSchema.describe("ID (UUID) of the existing final report to export"),
  exportFormat: ReportExportFormatSchema,
  language: ReportExportLanguageSchema.optional(),
});

/** Input of muggle-remote-report-export-get. */
export const ReportExportGetInputSchema = z.object({
  exportId: z
    .string()
    .min(1)
    .describe("exportId returned by muggle-remote-report-final-generate or muggle-remote-report-export-create"),
});
