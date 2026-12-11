/**
 * Content type sent for each PRD file extension the upload reads from disk. PRD processing reads
 * the stored file as UTF-8 text, so only text formats are listed; a PDF or Word file is converted
 * to text before upload.
 */
export const PRD_TEXT_FILE_CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".mdx": "text/markdown",
  ".txt": "text/plain",
  ".text": "text/plain",
  ".rst": "text/plain",
  ".adoc": "text/plain",
  ".asciidoc": "text/plain",
  ".html": "text/html",
  ".htm": "text/html",
};

/** Content type of a base64 upload that names none. */
export const PRD_FILE_DEFAULT_CONTENT_TYPE = "application/octet-stream";

/** Multipart field the backend's upload route reads the PRD file from. */
export const PRD_FILE_UPLOAD_FIELD_NAME = "file";

/** Multipart text field naming the project, so the backend checks edit access at upload. */
export const PRD_FILE_UPLOAD_PROJECT_FIELD_NAME = "projectId";
