import { win32 } from "path";
import { isAllowedExecutablePresent } from "../service-isolation/child-process-policy.js";

/**
 * A .cmd or PowerShell shim would need a shell. Prefer a native executable
 * on PATH, then the platform binary bundled with the per-user npm install.
 */
export function resolveCodexExecutable(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  arch: string = process.arch,
  present: (path: string) => boolean = isAllowedExecutablePresent,
): string | undefined {
  if (platform !== "win32") return "codex";
  const dirs = (env.PATH ?? env.Path ?? "").split(";").map((dir) => dir.replace(/^"|"$/g, "")).filter(win32.isAbsolute);
  const native = dirs.map((dir) => win32.join(dir, "codex.exe")).find(present);
  if (native) return native;
  if (!env.APPDATA || !win32.isAbsolute(env.APPDATA) || (arch !== "x64" && arch !== "arm64")) return undefined;
  const target = arch === "arm64" ? "aarch64" : "x86_64";
  const vendor = win32.join(env.APPDATA, "npm", "node_modules", "@openai", "codex", "node_modules",
    "@openai", `codex-win32-${arch}`, "vendor", `${target}-pc-windows-msvc`);
  return ["bin", "codex"].map((dir) => win32.join(vendor, dir, "codex.exe")).find(present);
}
