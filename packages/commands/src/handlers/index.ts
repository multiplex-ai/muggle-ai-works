/**
 * Transitional command handler exports.
 *
 * The command implementations currently live in `src/cli` and are consumed
 * through this package surface to establish package boundaries first.
 */

export {
  brainApprove,
  brainCheck,
  brainConnect,
  brainFind,
  brainPropose,
  brainRead,
  brainRecord,
  brainReject,
  brainResolve,
  brainSetup,
  brainShow,
  brainSubmit,
  brainWait,
  runBrainCommand,
} from "../../../../src/cli/brain/brain-command.js";
export { buildPrSectionCommand } from "../../../../src/cli/build-pr-section.js";
export { checkoutFreshnessCommand } from "../../../../src/cli/checkout-freshness.js";
export { ciInstallCommand } from "../../../../src/cli/ci-install.js";
export { cleanupCommand, versionsCommand } from "../../../../src/cli/cleanup.js";
export { decisionPostCommand, decisionReadCommand } from "../../../../src/cli/decision.js";
export {
  hostInstallCommand,
  hostListCommand,
  hostPrintCommand,
  hostUninstallCommand,
} from "../../../../src/cli/host.js";
export { doctorCommand } from "../../../../src/cli/doctor.js";
export { e2ePlanCommand } from "../../../../src/cli/e2e-plan.js";
export {
  gmailConnectCommand,
  gmailConnectionsCommand,
  gmailDisconnectCommand,
} from "../../../../src/cli/gmail.js";
export { helpCommand } from "../../../../src/cli/help.js";
export { initCommand } from "../../../../src/cli/init/init-command.js";
export { llmSourceCommand } from "../../../../src/cli/llm-source/llm-source-command.js";
export { generateCommand } from "../../../../src/cli/local/local-generate.js";
export { localScanCommand } from "../../../../src/cli/local/local-scan.js";
export { localSetupCommand } from "../../../../src/cli/local-setup/local-setup-command.js";
export { loginCommand, logoutCommand, statusCommand } from "../../../../src/cli/login.js";
export { pricingCommand } from "../../../../src/cli/pricing.js";
export { prWalkthroughCheckCommand } from "../../../../src/cli/pr-walkthrough-check.js";
export { runViewCommand } from "../../../../src/cli/run-view.js";
export {
  secretEnterCommand,
  secretSafeListCommand,
  secretSafeRemoveCommand,
} from "../../../../src/cli/secret/secret-command.js";
export { serveCommand } from "../../../../src/cli/serve.js";
export { setupCommand } from "../../../../src/cli/setup.js";
export {
  stackCheckCommand,
  stackClaimCommand,
  stackReleaseCommand,
  stackStatusCommand,
} from "../../../../src/cli/service-stack.js";
export { upgradeCommand } from "../../../../src/cli/upgrade.js";
export {
  watchInstallCommand,
  watchRegisterCommand,
  watchReloadPluginsCommand,
  watchStatusCommand,
  watchTickCommand,
  watchUnregisterCommand,
} from "../../../../src/cli/watch.js";
export {
  watchAuditCommand,
  watchHoldCommand,
  watchReleaseCommand,
  watchUiCommand,
} from "../../../../src/cli/watch-service-commands.js";
export { watchParkCommand, watchSessionsCommand, watchUsageTapOffCommand, watchUsageTapOnCommand } from "../../../../src/cli/watch-session-commands.js";
