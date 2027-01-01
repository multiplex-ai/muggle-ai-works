import { createHash } from "crypto";

/** A name for `text` that does not show it. */
export const hashText = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 32);
