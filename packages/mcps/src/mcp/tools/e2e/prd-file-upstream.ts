import * as fs from "node:fs";
import * as path from "node:path";

import {
  PRD_FILE_DEFAULT_CONTENT_TYPE,
  PRD_FILE_UPLOAD_FIELD_NAME,
  PRD_FILE_UPLOAD_PROJECT_FIELD_NAME,
  PRD_TEXT_FILE_CONTENT_TYPES,
} from "../../e2e/contracts/prd-file-constants.js";
import type { PrdFileUploadInput } from "../../e2e/contracts/index.js";
import { GatewayError, McpErrorCode } from "../../e2e/types.js";
import type { IUpstreamCall } from "../../e2e/types.js";
import { MUGGLE_TEST_PREFIX } from "./upstream-route-constants.js";

interface IPrdFileUploadContent {
  fileName: string;
  contentType: string;
  fileBase64: string;
}

function rejectPrdFile(filePath: string, reason: string): never {
  throw new GatewayError({
    code: McpErrorCode.INVALID_ARGUMENT,
    message: `PRD file ${filePath} ${reason}`,
  });
}

/**
 * Read a PRD file from disk for upload, after checking it is a non-empty text file the PRD
 * processing can read.
 * @param toolInput - Validated upload input carrying `filePath`.
 * @param filePath - The path to read.
 * @returns The stored name, content type and base64 bytes of the file.
 * @throws GatewayError INVALID_ARGUMENT for a missing, empty or non-text file.
 */
function readPrdFileFromDisk(toolInput: PrdFileUploadInput, filePath: string): IPrdFileUploadContent {
  const resolvedPath = path.resolve(filePath);
  const extension = path.extname(resolvedPath).toLowerCase();
  const textContentType = PRD_TEXT_FILE_CONTENT_TYPES[extension];
  if (!textContentType) {
    rejectPrdFile(
      filePath,
      `is not a text file (${extension || "no extension"}); PRD processing reads text, so convert it to Markdown or plain text first.`,
    );
  }

  let fileStats: fs.Stats;
  try {
    fileStats = fs.statSync(resolvedPath);
  } catch {
    rejectPrdFile(filePath, "was not found.");
  }
  if (!fileStats.isFile()) {
    rejectPrdFile(filePath, "is not a file.");
  }
  if (fileStats.size === 0) {
    rejectPrdFile(filePath, "is empty.");
  }

  return {
    fileName: toolInput.fileName ?? path.basename(resolvedPath),
    contentType: toolInput.contentType ?? textContentType,
    fileBase64: fs.readFileSync(resolvedPath).toString("base64"),
  };
}

/**
 * Build the PRD upload: the file read from `filePath`, or the base64 content passed in, sent as
 * the multipart `file` part with the project named so the backend checks edit access.
 * @param toolInput - Validated upload input.
 * @returns The upstream POST to the PRD upload route.
 * @throws GatewayError INVALID_ARGUMENT for a `filePath` that is missing, empty or not text.
 */
export function buildPrdFileUploadCall(toolInput: PrdFileUploadInput): IUpstreamCall {
  const uploadContent: IPrdFileUploadContent =
    toolInput.filePath !== undefined
      ? readPrdFileFromDisk(toolInput, toolInput.filePath)
      : {
          fileName: toolInput.fileName as string,
          contentType: toolInput.contentType ?? PRD_FILE_DEFAULT_CONTENT_TYPE,
          fileBase64: toolInput.contentBase64 as string,
        };

  return {
    method: "POST",
    path: `${MUGGLE_TEST_PREFIX}/workflow/use-case/prd-file-upload`,
    multipartFormData: {
      textFields: { [PRD_FILE_UPLOAD_PROJECT_FIELD_NAME]: toolInput.projectId },
      files: [
        {
          fieldName: PRD_FILE_UPLOAD_FIELD_NAME,
          fileName: uploadContent.fileName,
          contentType: uploadContent.contentType,
          fileBase64: uploadContent.fileBase64,
        },
      ],
    },
  };
}
