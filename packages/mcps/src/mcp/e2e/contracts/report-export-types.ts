/** File format a final report is exported to; the string values are the prompt-service wire format. */
export enum ReportExportFormatEnum {
  Pdf = "pdf",
  Html = "html",
  Markdown = "markdown",
}

/** Language a report export is written in; the string values are the prompt-service wire format. */
export enum ReportExportLanguageEnum {
  English = "en",
  SimplifiedChinese = "zh-CN",
  TraditionalChinese = "zh-TW",
}
