import { readFileSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

import { Command } from "commander";

import { getLogger } from "@muggleai/mcp";
import { EVAL_RECORD_FLAG } from "../../../../src/server/eval-recording/constants.js";
import {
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
  buildPrSectionCommand,
  checkoutFreshnessCommand,
  ciInstallCommand,
  hostInstallCommand,
  hostListCommand,
  hostPrintCommand,
  hostUninstallCommand,
  e2ePlanCommand,
  prWalkthroughCheckCommand,
  pricingCommand,
  runViewCommand,
  cleanupCommand,
  decisionPostCommand,
  decisionReadCommand,
  doctorCommand,
  generateCommand,
  gmailConnectCommand,
  gmailConnectionsCommand,
  gmailDisconnectCommand,
  helpCommand,
  initCommand,
  llmSourceCommand,
  localScanCommand,
  localSetupCommand,
  loginCommand,
  logoutCommand,
  secretEnterCommand,
  secretSafeListCommand,
  secretSafeRemoveCommand,
  serveCommand,
  setupCommand,
  stackCheckCommand,
  stackClaimCommand,
  stackReleaseCommand,
  stackStatusCommand,
  statusCommand,
  upgradeCommand,
  versionsCommand,
  watchAuditCommand,
  watchHoldCommand,
  watchInstallCommand,
  watchParkCommand,
  watchRegisterCommand,
  watchReleaseCommand,
  watchReloadPluginsCommand,
  watchSessionsCommand,
  watchStatusCommand,
  watchTickCommand,
  watchUiCommand,
  watchUnregisterCommand,
  watchUsageTapOffCommand,
  watchUsageTapOnCommand,
} from "../handlers/index.js";

/**
 * Directory containing this module.
 */
const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Resolve the root package directory from the current module location.
 * Handles both bundled (dist/) and development (packages/commands/src/cli/) contexts.
 */
function getPackageRoot(): string {
  if (__dirname.endsWith("dist")) {
    return resolve(__dirname, "..");
  }
  // Development: packages/commands/src/cli -> 4 levels up
  return resolve(__dirname, "..", "..", "..", "..");
}

/**
 * Package version read from root package.json.
 */
const packageVersion = JSON.parse(
  readFileSync(resolve(getPackageRoot(), "package.json"), "utf-8"),
).version as string;

const logger = getLogger();

/**
 * Create and configure the CLI program.
 *
 * @returns Configured Commander program.
 */
function createProgram (): Command {
  const program = new Command();

  program
    .name("muggle")
    .description("Muggle Works, our AI agent harness: MCP server and CLI. Muggle AI helps you ship faster to your taste without breaking anything.")
    .version(packageVersion);

  program
    .command("serve")
    .description("Start the MCP server")
    .option("--e2e", "Only enable cloud E2E tools (remote URLs; muggle-remote-* prefix)")
    .option("--local", "Only enable local E2E tools (localhost; muggle-local-* prefix)")
    .option("--stdio", "Use stdio transport (default)")
    .option(`${EVAL_RECORD_FLAG} <trace-file>`, "Harness evals only: stub every tool but the skill lookup and trace each request to <trace-file>")
    .action(serveCommand);

  program
    .command("init")
    .description("Set up Muggle Test — explains how it works and saves your preferences")
    .option("--json", "Emit the walkthrough as JSON instead of prompting")
    .option("--apply <file>", "Apply answers from a JSON file")
    .action(initCommand);

  program
    .command("llm-source")
    .description(
      "Choose who supplies the model for local runs: Muggle AI credit, your Anthropic key, a local model, or your Claude Code",
    )
    .option("--show", "Print the source in effect")
    .option("--json", "Emit the question as JSON instead of prompting")
    .option("--use <source>", "Set a source without prompting: muggle-credit, anthropic-api-key, local-model, claude-code")
    .option("--base-url <url>", "Endpoint URL, with --use local-model")
    .option("--model <name>", "Model served at the endpoint, with --use local-model")
    .action(llmSourceCommand);

  const local = program
    .command("local")
    .description("Run Claude Code and Studio on a local model");

  local
    .command("setup")
    .description("Set up Studio and Claude Code to run on a local model chosen for this machine")
    .option("--dry-run", "Print the plan and change nothing")
    .option("--yes", "Skip the one confirmation")
    .option("--json", "Print the plan and results as JSON")
    .option("--model <tag>", "Ollama model to run instead of this machine's tier; labelled not measured unless the tier table has it")
    .option("--base-url <url>", "OpenAI-compatible endpoint of a team server, with --model; Ollama on this machine is skipped")
    .action(localSetupCommand);

  program
    .command("setup")
    .description("Download/update the Electron app for local testing")
    .option("--force", "Force re-download even if already installed")
    .action(setupCommand);

  program
    .command("upgrade")
    .description("Update the electron-app, then @muggleai/works itself on its release lane")
    .option("--force", "Force re-download of the electron-app even if already on latest")
    .option("--check", "Check for updates only, don't download")
    .option("--version <version>", "Download a specific electron-app version (e.g., 1.0.2); leaves the package as it is")
    .action(upgradeCommand);

  program
    .command("versions")
    .description("List installed electron-app versions")
    .action(versionsCommand);

  program
    .command("cleanup")
    .description("Remove old electron-app versions on every release lane, old run data and obsolete skills")
    .option("--all", "Keep only the active version (default: also keep the newest other version of each release lane)")
    .option("--keep-run-days <days>", "Days of Studio run data to keep in each kept version (default: 7)")
    .option("--dry-run", "Show what would be deleted without deleting")
    .option("--skills", "Also clean up obsolete skills from ~/.cursor/skills")
    .action(cleanupCommand);

  program
    .command("doctor")
    .description("Diagnose installation and configuration issues")
    .action(doctorCommand);

  program
    .command("login")
    .description("Authenticate with Muggle AI (device code flow, or an existing API key with no browser)")
    .option("--key-name <name>", "Name for the API key")
    .option("--key-expiry <expiry>", "API key expiry: 30d, 90d, 1y, never", "90d")
    .option("--api-key <key>", "Sign in with an existing API key instead of the browser (visible in the process list; prefer --api-key-stdin)")
    .option("--api-key-stdin", "Sign in with an existing API key read from standard input")
    .action(loginCommand);

  program
    .command("logout")
    .description("Clear stored credentials")
    .action(logoutCommand);

  program
    .command("status")
    .description("Show authentication status")
    .action(statusCommand);

  program
    .command("pricing")
    .description("Show Muggle AI plans, token price and token packages from the live catalog")
    .option("--json", "Print the catalog as JSON")
    .action(pricingCommand);

  program
    .command("build-pr-section")
    .description("Render a muggle-do PR body evidence block from an e2e report on stdin")
    .option("--max-body-bytes <n>", "Max UTF-8 byte budget for the PR body (default 60000)")
    .option("--base <branch>", "Branch the PR merges into, for verifying cited baseline runs (default: the remote's default branch)")
    .action(buildPrSectionCommand);

  program
    .command("run-view")
    .argument("[runId]", "Run id, or a unique prefix of one (default: the newest run)")
    .description("Show a local run's steps beside the frames they produced")
    .option("--html", "Render a self-contained HTML page instead of terminal text")
    .option("--open", "Open the rendered page in the default browser (implies --html)")
    .option("--out-dir <dir>", "Directory to write the page into (default: current directory)")
    .action(runViewCommand);

  program
    .command("pr-walkthrough-check")
    .description("Check that a PR's Muggle AI walkthrough comment carries a result or a stated skip")
    .option("--repo <owner/repo>", "Repository (default: $GITHUB_REPOSITORY)")
    .option("--pr <number>", "Pull request number (default: the Actions event payload)")
    .option("--head-sha <sha>", "Commit the check run attaches to (default: the PR head)")
    .option("--check-run", "Publish the verdict as a check run instead of failing the process")
    .action(prWalkthroughCheckCommand);

  program
    .command("e2e-plan")
    .description("Post the test cases a local E2E run is about to execute (JSON on stdin) to the PR's walkthrough comment")
    .option("--pr <url>", "Pull request URL (default: the PR of the branch checked out in --cwd)")
    .option("--cwd <dir>", "Working tree under test (default: the current directory)")
    .action(e2ePlanCommand);

  program
    .command("checkout-freshness")
    .description("Fetch the base branch and check that a checkout is built on its latest commit")
    .option("--cwd <dir>", "Directory inside the checkout (default: the current directory)")
    .option("--base <branch>", "Branch the change merges into (default: origin's default branch)")
    .option("--no-fetch", "Check against the last fetched base instead of fetching")
    .option("--json", "Print the full report as JSON")
    .action(checkoutFreshnessCommand);

  const stack = program
    .command("stack")
    .description("Share one set of local services between agents in different checkouts");

  stack
    .command("claim")
    .description("Claim the ports this checkout's E2E run needs; answers granted or busy at once")
    .option("--cwd <dir>", "Directory inside the claiming checkout (default: the current directory)")
    .option(
      "--need <port=run-dir[@sha]>",
      "A port and the directory (and commit) it must serve; repeat per port",
      (value: string, previous: string[]) => [...previous, value],
      [] as string[],
    )
    .option("--label <name>", "Name shown to peers waiting on this checkout")
    .option("--wait <seconds>", "Keep re-asking this long while busy")
    .option("--json", "Print the full report as JSON")
    .action(stackClaimCommand);

  stack
    .command("check")
    .description("Check that the stack still serves what this checkout claimed; only runs keep the lease alive")
    .option("--cwd <dir>", "Directory inside the checkout (default: the current directory)")
    .option("--port <port>", "Port the run will target")
    .option("--json", "Print the full report as JSON")
    .action(stackCheckCommand);

  stack
    .command("release")
    .description("Give up this checkout's lease and place in line")
    .option("--cwd <dir>", "Directory inside the checkout (default: the current directory)")
    .option("--json", "Print the result as JSON")
    .action(stackReleaseCommand);

  stack
    .command("status")
    .description("Show every lease, the line, and the services prepare tracks")
    .option("--json", "Print the full report as JSON")
    .action(stackStatusCommand);

  program
    .command("scan")
    .description("Scan a site for use-case candidates; reports candidates, never approves them")
    .option("--local", "Run the scan in the local Studio on the model source you chose (muggle llm-source)")
    .requiredOption("--project-id <id>", "Cloud project the candidates belong to")
    .requiredOption("--url <siteUrl>", "Site URL the scan starts from")
    .option("--max-candidates <n>", "Stop once the scan has found this many candidates (default 30)")
    .option("--timeout-ms <n>", "Stop the scan after this long, keeping what it found (default 1800000)")
    .option("--show-ui", "Show the Studio window")
    .option("--priority <class>", "Class in the local Studio line: paid, free, internal (default) or promotion")
    .option("--json", "Print the report as one JSON line")
    .action(localScanCommand);

  program
    .command("generate")
    .description("Generate a test script for one cloud test case; with --local the local Studio runs it and uploads the run")
    .option("--local", "Run in the local Studio on the model source you chose (muggle llm-source); required for now")
    .requiredOption("--project-id <id>", "Project the test case belongs to")
    .requiredOption("--test-case-id <id>", "Test case to generate a script for")
    .option("--light", "Run the prediction agent on the light (Sonnet) tier")
    .option("--show-ui", "Show the Studio window (the showElectronBrowser preference can override)")
    .option("--timeout-ms <n>", "Run time limit in milliseconds (default: the generation default)")
    .option("--priority <class>", "Class in the local Studio line: paid, free, internal (default) or promotion")
    .option("--json", "Print the result as one JSON line")
    .action(generateCommand);

  const secret = program
    .command("secret")
    .description("Enter secrets (API keys, tokens, passwords) without an agent seeing them, and manage the local safe");

  secret
    .command("enter")
    .description("Open a local form where you type secret values; they go to the project's secrets or the local safe")
    .option("--project <id>", "Project the secrets belong to (required for --destination project)")
    .option("--destination <where>", "project (default) or safe")
    .requiredOption("--purpose <text>", "Why the secrets are needed, shown on the form")
    .option(
      "--field <spec>",
      "A field as <name>=<description>[:masked][:file]; repeat per field",
      (fieldSpec: string, previousFieldSpecs: string[]) => [...previousFieldSpecs, fieldSpec],
      [] as string[],
    )
    .option("--timeout <seconds>", "Seconds to wait for the form (default 300, max 900)")
    .action(secretEnterCommand);

  const safe = secret
    .command("safe")
    .description("The local safe: secrets kept encrypted on this machine, addressed as safe:<name>");

  safe
    .command("list")
    .description("List the safe's entries by name; values are never shown")
    .action(secretSafeListCommand);

  safe
    .command("remove")
    .argument("<name>", "Entry name, without the safe: prefix")
    .description("Remove one entry from the safe")
    .action(secretSafeRemoveCommand);

  program
    .command("ci-install")
    .description("Add the Muggle walkthrough check to this repository's GitHub Actions")
    .option("--force", "Replace an existing workflow file")
    .action(ciInstallCommand);

  const host = program
    .command("host")
    .description("Install Muggle Works into coding harnesses: Cursor, Gemini CLI, Copilot, Windsurf, Kiro and more");

  host
    .command("list")
    .description("List supported harnesses, what each gets, and which are installed here")
    .option("--json", "Print the list as JSON")
    .action(hostListCommand);

  host
    .command("install")
    .description("Register Works' tool server in every detected harness, or the ones named")
    .option("--host <id...>", "Harness ids to install into (see `muggle host list`)")
    .option("--json", "Print the results as JSON")
    .action(hostInstallCommand);

  host
    .command("uninstall")
    .description("Remove Works' tool server entry from harness configs, leaving every other entry")
    .option("--host <id...>", "Harness ids to remove from; default every harness Works writes")
    .option("--json", "Print the results as JSON")
    .action(hostUninstallCommand);

  host
    .command("print")
    .description("Print the server config and AGENTS.md block for a harness, or for any MCP client")
    .option("--host <id>", "Harness id whose config shape to print")
    .action(hostPrintCommand);

  const watch = program
    .command("watch")
    .description("Standing watch over Claude/Codex sessions, their processes, and PR watchers");

  watch
    .command("tick")
    .description("Run one watch pass (the scheduled task runs this)")
    .option("--no-auto-reload", "Do not start a plugin reload fan-out when installed plugins change")
    .option("--no-recovery", "Report dead watchers without resuming their owner sessions")
    .option("--no-remote-control", "Report sessions off Remote Control without restarting them")
    .option("--no-limit-resume", "Report sessions a usage limit cut off without continuing them")
    .option("--no-mcp-recover", "Report sessions whose Muggle MCP server is gone without restarting them")
    .option("--json", "Print the full snapshot as JSON")
    .action(watchTickCommand);

  watch
    .command("status")
    .description("Show the last watch pass: sessions, processes, PR watches, findings")
    .option("--json", "Print the snapshot as JSON")
    .action(watchStatusCommand);

  watch
    .command("reload-plugins")
    .description("Reload plugins across active Claude sessions (respawns idle background ones)")
    .option("--dry-run", "Show what each session would get without respawning anything")
    .option("--json", "Print the report as JSON")
    .action(watchReloadPluginsCommand);

  watch
    .command("install")
    .description("Schedule the watch with this OS's scheduler, or refresh the entry in place")
    .option("--uninstall", "Disable the service: remove its scheduled entry, keeping the ledger and preferences")
    .option("--no-wait", "Return once the task is registered, without waiting for its first pass")
    .option("--from-preference", "Act on the autoInstallWatchService preference, as an install or upgrade does")
    .option("--from-init-choice", "Act on the autoInstallWatchService value muggle init just saved; never removes the service")
    .action(watchInstallCommand);

  watch
    .command("hold <session>")
    .description("Keep a session down: no watch capability restarts it until it is released")
    .action(watchHoldCommand);

  watch
    .command("release <session>")
    .description("Take a session off the keep-down list")
    .action(watchReleaseCommand);

  watch
    .command("sessions")
    .description("List every Claude and Codex session with its health, what needs action first")
    .option("--all", "List finished and not-started sessions too")
    .option("--json", "Print the whole register as JSON")
    .option("--dismiss <session>", "Hide one session until its next turn")
    .action(watchSessionsCommand);

  watch
    .command("park [sessions...]")
    .description("Stop sessions you are done with to free memory; each keeps its history and returns on its next turn")
    .option("--finished", "Park every finished session idle for a day")
    .option("--dry-run", "Show what would be parked and the memory it would free")
    .action(watchParkCommand);

  const usageTap = watch
    .command("usage-tap")
    .description("Save your Claude usage from the status line, so the watch sees a limit coming");
  usageTap.command("on").description("Start saving it; your own status line still runs").action(watchUsageTapOnCommand);
  usageTap.command("off").description("Stop saving it and restore your status line command").action(watchUsageTapOffCommand);

  watch
    .command("audit")
    .description("Show the folders and programs the service may use, how each is enforced, and its last refusals")
    .option("--json", "Print the audit as JSON")
    .action(watchAuditCommand);

  watch
    .command("ui")
    .description("Serve the local control plane on a random 127.0.0.1 port and print its address")
    .option("--open", "Open the address in the default browser")
    .option("--stop", "Stop the running control plane")
    .option("--idle-minutes <minutes>", "Minutes with no request before it stops itself (default 30)")
    .option("--fixture", "Serve sample data from a temp folder instead of this machine's real service, for browser tests")
    .option("--port <port>", "With --fixture: listen on this port instead of a free one")
    .option("--token <token>", "With --fixture: use this token (32+ URL-safe characters) instead of a fresh one")
    .option("--allow-open", "With --fixture: let --open open the address")
    .action(watchUiCommand);

  watch
    .command("register")
    .description("Opt a PR-watch slot into out-of-session recovery")
    .requiredOption("--slot <dir>", "The slot dir under ~/.muggle-ai/muggle-do/sessions")
    .action(watchRegisterCommand);

  watch
    .command("unregister")
    .description("Withdraw a PR-watch slot from recovery (it is still reported on)")
    .requiredOption("--slot <dir>", "The slot dir under ~/.muggle-ai/muggle-do/sessions")
    .action(watchUnregisterCommand);

  const decision = program
    .command("decision")
    .description("Questions for the user, asked in their decision channel and answered there");

  decision
    .command("post")
    .description("Ask a decision in the owner's channel (chat, the PR, the spec document, or the Linear issue) and record it open in the slot")
    .requiredOption("--slot <dir>", "The slot dir under ~/.muggle-ai/muggle-do/sessions, absolute")
    .requiredOption("--repo <owner/repo>", "The PR's repository")
    .requiredOption("--pr <n>", "The PR number")
    .requiredOption("--id <decisionId>", "The decision's id, unique within the PR")
    .requiredOption("--question <text>", "The question, one line")
    .requiredOption(
      "--option <text>",
      "One option, repeated in order",
      (option: string, previousOptions: string[]) => [...previousOptions, option],
      [] as string[],
    )
    .option("--default <n>", "The option taken when nobody answers")
    .option("--default-after <duration>", "How long to wait before taking the default, e.g. 24h")
    .requiredOption("--blocks <directive>", "The directive dispatched once answered")
    .option("--channel <chat|pr|spec|ticket>", "Ask there instead of in the channel the preferences resolve to; ticket is the Linear issue the slot records, refused when it cannot be used")
    .option("--fallback-reason <text>", "With --channel pr: why an open spec decision is re-posted on the PR")
    .action((flags) => decisionPostCommand(flags));

  decision
    .command("read")
    .description("Read the answers on the PR, in spec blocks and on the Linear issue, settle answered or defaulted decisions, and post their receipts")
    .requiredOption("--slot <dir>", "The slot dir under ~/.muggle-ai/muggle-do/sessions, absolute")
    .requiredOption("--repo <owner/repo>", "The PR's repository")
    .requiredOption("--pr <n>", "The PR number")
    .option("--id <decisionId>", "Read only this decision")
    .action((flags) => decisionReadCommand(flags));

  const brain = program
    .command("brain")
    .description("Your own knowledge base: past decisions and designs, read before work and written back once you approve");

  brain
    .command("setup")
    .description("Choose where project knowledge is kept")
    .option("--json", "Emit the question and what suggests an answer as JSON instead of prompting")
    .action((flags) => runBrainCommand(brainSetup(flags)));

  brain
    .command("connect [place]")
    .description("Check a folder or Git URL and save it as the knowledge base")
    .option("--this-repo", "Use it for the current repository only")
    .option("--none", "Use no knowledge base")
    .option("--create", "Create a new folder there with a starter layout")
    .option("--shared", "Other people can edit the folder, so a tick in a document is no approval")
    .option("--only-me", "Only you can edit the folder")
    .option("--map <file>", "Add this map page, approved by the user")
    .option("--allow-public", "The user saw the warning that others can read this place, and accepts it")
    .option("--json", "Emit the result as JSON")
    .action((place, flags) => runBrainCommand(brainConnect(place, flags)));

  brain
    .command("resolve")
    .description("Print the knowledge base for the current repository, and which rule chose it")
    .option("--named <place>", "A location the repository's instructions name in prose")
    .option("--json", "Emit the answer as JSON")
    .action((flags) => runBrainCommand(brainResolve(flags)));

  brain
    .command("find <words...>")
    .description("Search the knowledge base")
    .action((words) => runBrainCommand(brainFind(words)));

  brain
    .command("read <doc>")
    .description("Print one document")
    .action((path) => runBrainCommand(brainRead(path)));

  brain
    .command("submit")
    .description("File a slot's design in a folder knowledge base for approval")
    .requiredOption("--slot <dir>", "The slot dir under ~/.muggle-ai/muggle-do/sessions, absolute")
    .action((flags) => runBrainCommand(brainSubmit(flags)));

  brain
    .command("show")
    .description("Print a filed design as it reads now, with its version")
    .requiredOption("--slot <dir>", "The slot dir under ~/.muggle-ai/muggle-do/sessions, absolute")
    .option("--json", "Emit the design as JSON")
    .action((flags) => runBrainCommand(brainShow(flags)));

  brain
    .command("wait")
    .description("Wait for the approval box. Exits 0 when ticked, 10 when the knowledge base is back, 11 when the wait expired, 12 when already settled")
    .requiredOption("--slot <dir>", "The slot dir under ~/.muggle-ai/muggle-do/sessions, absolute")
    .action((flags) => runBrainCommand(brainWait(flags)));

  brain
    .command("approve")
    .description("Record the customer's approval of a design")
    .requiredOption("--slot <dir>", "The slot dir under ~/.muggle-ai/muggle-do/sessions, absolute")
    .requiredOption("--by <tick|session>", "How the customer approved it")
    .option("--seen <version>", "With --by session: the version of the text the user was shown")
    .action((flags) => runBrainCommand(brainApprove(flags)));

  brain
    .command("reject")
    .description("Record that the customer rejected a design")
    .requiredOption("--slot <dir>", "The slot dir under ~/.muggle-ai/muggle-do/sessions, absolute")
    .action((flags) => runBrainCommand(brainReject(flags)));

  brain
    .command("propose")
    .description("Save a decision for the user to approve, or list what waits. Writes nothing to the knowledge base")
    .option("--slot <dir>", "The slot dir under ~/.muggle-ai/muggle-do/sessions, absolute")
    .option("--title <text>", "The decision, one line")
    .option("--file <draft>", "File giving the decision and its reason")
    .option("--implemented", "Save what the slot's approved design still owes: its implemented mark and decisions")
    .option("--list", "List the waiting proposals")
    .action((flags) => runBrainCommand(brainPropose(flags)));

  brain
    .command("record")
    .description("Write what was approved")
    .option("--slot <dir>", "Record the slot's approved design as implemented, with its decisions")
    .option("--worktree <path>", "A worktree of a Git knowledge base to write in; nothing is committed")
    .option("--approved <id>", "Write one proposal the user approved")
    .action((flags) => runBrainCommand(brainRecord(flags)));

  brain
    .command("check")
    .description("Check that publishing does not give a private knowledge base away")
    .option("--repo <owner/repo>", "The repository to publish to; alone, prints who can see it")
    .option("--text <file>", "With --repo: the text to publish")
    .option("--push", "Check the commits this branch would push")
    .action((flags) => runBrainCommand(brainCheck(flags)));

  const gmail = program
    .command("gmail")
    .description(
      "Connect a Gmail inbox to a Muggle Test project for local Studio readEmail runs (bring your own Google OAuth client)",
    );

  gmail
    .command("connect")
    .description("Run local Google consent and store a gmail.readonly grant for a project")
    .requiredOption("--project <projectId>", "Muggle Test project the inbox is for")
    .option("--client-id <id>", "BYO Google OAuth client id (prompted if omitted)")
    .option("--client-secret <secret>", "BYO Google OAuth client secret (prompted, hidden, if omitted)")
    .action((options) => gmailConnectCommand(options));

  gmail
    .command("connections")
    .description("List stored Gmail connections by project")
    .action(() => gmailConnectionsCommand());

  gmail
    .command("disconnect")
    .description("Remove a project's stored Gmail connection")
    .requiredOption("--project <projectId>", "Muggle Test project whose connection to remove")
    .action((options) => gmailDisconnectCommand(options));

  program.action(() => {
    helpCommand();
  });

  program.on("command:*", () => {
    helpCommand();
    process.exit(1);
  });

  return program;
}

/**
 * Check if the user is requesting help via "muggle help".
 *
 * @returns True when help was asked for and handled.
 */
function handleHelpCommand (): boolean {
  const args = process.argv.slice(2);

  if (args.length === 1 && args[0] === "help") {
    helpCommand();
    return true;
  }

  return false;
}

/**
 * Run the CLI.
 */
export async function runCli (): Promise<void> {
  try {
    if (handleHelpCommand()) {
      return;
    }

    const program = createProgram();
    await program.parseAsync(process.argv);
  } catch (error) {
    logger.error("CLI error", {
      error: error instanceof Error ? error.message : String(error),
    });
    process.exit(1);
  }
}
