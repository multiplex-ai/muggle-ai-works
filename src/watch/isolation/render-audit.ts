import type { IsolationAudit } from "../../service-isolation/types.js";

/** `muggle watch audit` text: what the service may touch and how each layer is enforced on this machine. */
export function renderIsolationAudit(audit: IsolationAudit): string {
  const lines = [`Muggle Watch isolation (${audit.platform})`, "", "Roots:"];
  for (const root of audit.roots) lines.push(`  ${root.access.padEnd(10)} ${root.purpose.padEnd(21)} ${root.path}`);
  lines.push("", `Programs: ${audit.executables.join(", ")}`);
  lines.push(`Child environment: ${audit.environmentKeys.length} named variables and the prefixes ${audit.environmentPrefixes.join(", ")}`);
  lines.push("", "Confinement:");
  for (const row of audit.confinement) lines.push(`  ${row.layer.padEnd(16)} ${row.level.padEnd(23)} ${row.detail}`);
  lines.push("", "Outside the guard:");
  for (const step of audit.unguardedSteps) lines.push(`  ${step}`);
  lines.push("", `Recent refusals: ${audit.refusals.length}`);
  for (const refusal of audit.refusals) lines.push(`  ${refusal.at}  ${refusal.kind.padEnd(7)} ${refusal.subject}  ${refusal.detail}`);
  return `${lines.join("\n")}\n`;
}
