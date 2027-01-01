import { spawn } from "child_process";

/** The program and arguments that hand a URL to the user's default browser on `platform`. */
export function browserOpenCommand(url: string, platform: NodeJS.Platform): { executable: string; args: string[] } {
  if (platform === "win32") return { executable: "rundll32.exe", args: ["url.dll,FileProtocolHandler", url] };
  if (platform === "darwin") return { executable: "open", args: [url] };
  return { executable: "xdg-open", args: [url] };
}

/** Open `url` in the default browser; only `muggle watch ui --open` calls this. */
export function openInBrowser(url: string, platform: NodeJS.Platform = process.platform): void {
  const command = browserOpenCommand(url, platform);
  const child = spawn(command.executable, command.args, { detached: true, stdio: "ignore", windowsHide: true });
  child.on("error", () => undefined);
  child.unref();
}
