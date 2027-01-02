import { spawn } from "child_process";
import { existsSync } from "fs";
import { openInBrowser } from "../../watch/control-plane/browser-launcher.js";
import { APP_WINDOW_BROWSERS, BOARD_APP_WINDOW_SIZE } from "./constants.js";

/**
 * The Chromium-family browser and arguments that open `url` as a compact app
 * window, or undefined when none is installed where this platform keeps one.
 *
 * Output shape: `{ executable: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", args: ["--app=http://127.0.0.1:…", "--window-size=440,720"] }`
 */
export function appWindowCommand(url: string, platform: NodeJS.Platform, isInstalled: (path: string) => boolean = existsSync): { executable: string; args: string[] } | undefined {
  const executable = (APP_WINDOW_BROWSERS[platform] ?? []).find(isInstalled);
  if (executable === undefined) return undefined;
  return { executable: executable, args: [`--app=${url}`, `--window-size=${BOARD_APP_WINDOW_SIZE.width},${BOARD_APP_WINDOW_SIZE.height}`] };
}

/**
 * Open the board: in a compact app window when a Chromium-family browser is
 * installed and `isBrowserTab` is false, else in the default browser.
 *
 * @returns Whether it opened as an app window.
 */
export function openBoardWindow(url: string, isBrowserTab: boolean, platform: NodeJS.Platform = process.platform): boolean {
  const command = isBrowserTab ? undefined : appWindowCommand(url, platform);
  if (command === undefined) {
    openInBrowser(url, platform);
    return false;
  }
  const child = spawn(command.executable, command.args, { detached: true, stdio: "ignore", windowsHide: true });
  child.on("error", () => openInBrowser(url, platform));
  child.unref();
  return true;
}
