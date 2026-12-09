import { spawn, type ChildProcess } from "child_process";

const HOLDER_READY_LINE = "held";

/**
 * Open `filePath` from a separate Windows process that shares read access but not delete access, the way Defender
 * and the search indexer hold a freshly written file. Node cannot stand in: libuv always opens with delete sharing,
 * so its handle never blocks a replacing rename.
 * @returns The holder process, once its handle is open. Kill it to release the file.
 */
export function holdFileWithoutDeleteSharing(filePath: string): Promise<ChildProcess> {
  const holderScript = [
    `$held = [System.IO.File]::Open('${filePath}', 'Open', 'Read', 'Read')`,
    `Write-Output '${HOLDER_READY_LINE}'`,
    "Start-Sleep -Seconds 60",
  ].join("; ");
  const holder = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", holderScript]);
  return new Promise((resolve, reject) => {
    holder.stdout.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes(HOLDER_READY_LINE)) resolve(holder);
    });
    holder.once("error", reject);
    holder.once("exit", (code) => reject(new Error(`file holder exited with ${code} before opening ${filePath}`)));
  });
}
