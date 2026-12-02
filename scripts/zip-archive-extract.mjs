import { execFile } from "node:child_process";
import { platform } from "node:os";

const POWERSHELL_MODULE_PATH_VARIABLE = "psmodulepath";

/**
 * Quote a value as a PowerShell single-quoted string literal.
 * @param {string} value - Raw value.
 * @returns {string} The literal, with embedded single quotes doubled.
 */
function quotePowerShellLiteral(value) {
    return `'${value.replaceAll("'", "''")}'`;
}

/**
 * Copy of `parentEnv` for spawning Windows PowerShell, minus the module search path.
 * A parent PowerShell 7 puts its own module directories on PSModulePath; Windows PowerShell
 * inheriting it loads the PowerShell 7 Archive module, whose Expand-Archive calls a .NET
 * overload missing from .NET Framework and extracts nothing while still exiting 0.
 * @param {NodeJS.ProcessEnv} parentEnv - Environment of the spawning process.
 * @returns {NodeJS.ProcessEnv} The environment without PSModulePath, in any letter case.
 */
export function buildWindowsPowerShellEnv(parentEnv) {
    return Object.fromEntries(
        Object.entries(parentEnv).filter(([name]) => name.toLowerCase() !== POWERSHELL_MODULE_PATH_VARIABLE),
    );
}

/**
 * Program and arguments that extract `zipPath` into `destDir` on `platformName`.
 * @param {object} params - Command parameters.
 * @param {string} params.zipPath - Path to the zip archive.
 * @param {string} params.destDir - Destination directory.
 * @param {NodeJS.Platform} params.platformName - Target platform.
 * @returns {{ program: string, args: string[] }} Output shape: `{ program: "unzip", args: ["-o", "a.zip", "-d", "out"] }`.
 */
export function buildZipExtractCommand({ zipPath, destDir, platformName }) {
    if (platformName !== "win32") {
        return { program: "unzip", args: ["-o", zipPath, "-d", destDir] };
    }
    // Stop turns Expand-Archive's non-terminating errors into a non-zero exit.
    const script =
        "$ErrorActionPreference = 'Stop'; " +
        `Expand-Archive -LiteralPath ${quotePowerShellLiteral(zipPath)} -DestinationPath ${quotePowerShellLiteral(destDir)} -Force`;
    return { program: "powershell", args: ["-NoProfile", "-NonInteractive", "-Command", script] };
}

/**
 * Extract a zip archive with the platform's built-in tool.
 * @param {string} zipPath - Path to the zip archive.
 * @param {string} destDir - Destination directory.
 * @returns {Promise<void>} Resolves once extracted; rejects with the tool's stderr on failure.
 */
export function extractZipArchive(zipPath, destDir) {
    const platformName = platform();
    const { program, args } = buildZipExtractCommand({ zipPath: zipPath, destDir: destDir, platformName: platformName });
    const env = platformName === "win32" ? buildWindowsPowerShellEnv(process.env) : process.env;
    return new Promise((resolve, reject) => {
        execFile(program, args, { windowsHide: true, env: env }, (error, _stdout, stderr) => {
            if (error) {
                reject(new Error(`Extraction failed: ${error.message}\nstderr: ${stderr}`));
            } else {
                resolve();
            }
        });
    });
}
