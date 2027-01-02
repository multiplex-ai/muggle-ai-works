import { keyFingerprint } from "../session-hub/crypto/envelope.js";
import { describeMachine, disableMachine, enableMachine } from "../session-hub/machine/enrollment.js";
import { createDefaultSessionHubDeps } from "../session-hub/session-hub-deps.js";
import { runSessionHubPass } from "../session-hub/session-hub-pass.js";
import { SyncOutcome } from "../session-hub/types.js";

function failWith(message: string): void {
  process.stderr.write(`muggle session-hub: ${message}\n`);
  process.exitCode = 1;
}

/** `muggle session-hub status` — whether this machine syncs, its id, the pinned archive key, and what was collected. */
export async function sessionHubStatusCommand(): Promise<void> {
  const { paths } = await createDefaultSessionHubDeps();
  const { settings, collectedSessionCount } = describeMachine(paths);
  if (settings === null) {
    process.stdout.write("Session Hub: off on this machine (never enabled). `muggle session-hub enable` turns it on.\n");
    return;
  }
  process.stdout.write(
    [
      `Session Hub: ${settings.isSyncEnabled ? "on" : "off"} on ${settings.machineLabel} (machine ${settings.machineId})`,
      `Archive key: ${settings.archivePublicKey === null ? "not pinned" : keyFingerprint(settings.archivePublicKey)}`,
      `Sessions collected: ${collectedSessionCount}`,
      "",
    ].join("\n"),
  );
}

/** `muggle session-hub enable` — turn sync on for this machine after pinning the phone's archive key. */
export async function sessionHubEnableCommand(): Promise<void> {
  try {
    const deps = await createDefaultSessionHubDeps();
    const enabled = await enableMachine(deps.paths.settingsFile, deps.archive, deps.nowMs());
    process.stdout.write(
      `Session Hub on for ${enabled.settings.machineLabel}. Archive key ${enabled.archiveKeyFingerprint} — check the phone shows the same.\n` +
        "Sessions are masked and sealed on this machine before upload; `muggle session-hub disable` stops it.\n",
    );
  } catch (error) {
    failWith(error instanceof Error ? error.message : String(error));
  }
}

/** `muggle session-hub disable` — turn sync off; nothing more leaves this machine. */
export async function sessionHubDisableCommand(): Promise<void> {
  const { paths } = await createDefaultSessionHubDeps();
  const settings = disableMachine(paths.settingsFile);
  process.stdout.write(settings === null ? "Session Hub was never enabled here.\n" : `Session Hub off for ${settings.machineLabel}.\n`);
}

/** `muggle session-hub sync` — one pass now: upload what changed and prepare waiting handoffs. */
export async function sessionHubSyncCommand(): Promise<void> {
  try {
    const report = await runSessionHubPass(await createDefaultSessionHubDeps());
    if (report.idleReason !== null) {
      process.stdout.write(`Session Hub: nothing sent (${report.idleReason}).\n`);
      return;
    }
    const counts = Object.values(SyncOutcome).map((outcome) => `${report.outcomes[outcome]} ${outcome}`).join(", ");
    const handoffLines = report.handoffs.map((handoff) => `  handoff ${handoff.handoffId}: ${handoff.status} — ${handoff.message}`);
    process.stdout.write([`Session Hub: ${counts}; ${report.handoffs.length} handoff(s)`, ...handoffLines, ""].join("\n"));
  } catch (error) {
    failWith(error instanceof Error ? error.message : String(error));
  }
}
