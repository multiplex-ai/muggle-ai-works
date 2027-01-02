import type { ScriptedBashResponse } from "../types.js";

export function simulatedFileOutput(
  command: string,
  scripted: { home: string; repo: string; files: Record<string, string>; responses: ScriptedBashResponse[] },
  cwd: string,
  scriptPath: string,
): string | undefined;
