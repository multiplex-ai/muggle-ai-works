/**
 * Help and usage guidance for muggle CLI.
 * Provides comprehensive how-to guidance for users.
 */

/**
 * Color codes for terminal output.
 */
const COLORS = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
};

/**
 * Format text with color (respects NO_COLOR environment variable).
 * @param text - Text to format.
 * @param color - Color code to apply.
 * @returns Formatted text.
 */
function colorize(text: string, color: string): string {
  if (process.env.NO_COLOR) {
    return text;
  }
  return `${color}${text}${COLORS.reset}`;
}

/**
 * Format a section header.
 * @param title - Section title.
 * @returns Formatted header.
 */
function header(title: string): string {
  return colorize(`\n${title}`, COLORS.bold + COLORS.cyan);
}

/**
 * Format a command example.
 * @param cmd - Command to format.
 * @returns Formatted command.
 */
function cmd(cmd: string): string {
  return colorize(cmd, COLORS.green);
}

/**
 * Format a path or filename.
 * @param path - Path to format.
 * @returns Formatted path.
 */
function path(path: string): string {
  return colorize(path, COLORS.yellow);
}

/**
 * Get the comprehensive help guidance message.
 * @returns Full help guidance string.
 */
export function getHelpGuidance(): string {
  const lines = [
    "",
    colorize("=".repeat(70), COLORS.cyan),
    colorize("  Muggle Works - Comprehensive How-To Guide", COLORS.bold + COLORS.green),
    colorize("=".repeat(70), COLORS.cyan),
    "",
    header("What is Muggle Works?"),
    "",
    "  Muggle AI (muggle-ai.com) helps you ship faster to your taste without breaking",
    "  anything. We make an acceptance loop that uses your product on your behalf and",
    "  holds your AI accountable for anything wrong, so you only review finished work.",
    "  Your taste profile gets applied to every project, agent and platform. Our own",
    "  team went from 3 to 37 merged pull requests a day with Muggle Works, our AI",
    "  agent harness.",
    "",
    "  It supports both:",
    `    ${colorize("•", COLORS.green)} Cloud E2E - Test remote production/staging sites with a public URL`,
    `    ${colorize("•", COLORS.green)} Local E2E - Test localhost development servers`,
    "",
    header("Setup Instructions"),
    "",
    `  ${colorize("Step 1:", COLORS.bold)} Configure your MCP client`,
    "",
    `    A global install already registered Works in every supported harness it found;`,
    `    ${cmd("muggle host list")} shows them, ${cmd("muggle host install --host <id>")} adds one later.`,
    "",
    `    For ${colorize("Cursor", COLORS.bold)}, edit ${path("~/.cursor/mcp.json")}:`,
    "",
    `    ${colorize("{", COLORS.dim)}`,
    `      ${colorize('"mcpServers"', COLORS.yellow)}: {`,
    `        ${colorize('"muggle"', COLORS.yellow)}: {`,
    `          ${colorize('"command"', COLORS.yellow)}: ${colorize('"muggle"', COLORS.green)},`,
    `          ${colorize('"args"', COLORS.yellow)}: [${colorize('"serve"', COLORS.green)}]`,
    `        }`,
    `      }`,
    `    ${colorize("}", COLORS.dim)}`,
    "",
    `    For ${colorize("Codex", COLORS.bold)}, install the plugin (skills, MCP tools, and hooks):`,
    "",
    `    ${cmd("codex plugin marketplace add multiplex-ai/muggle-ai-works")}`,
    `    ${cmd("codex plugin add muggle@muggle-works")}`,
    "",
    `    then trust its hooks when Codex asks (or in ${cmd("/hooks")}). To register only the MCP server,`,
    `    add this to ${path("~/.codex/config.toml")} — local runs take minutes, so keep the timeout:`,
    "",
    `    ${colorize("[mcp_servers.muggle]", COLORS.yellow)}`,
    `    ${colorize("command", COLORS.yellow)} = ${colorize('"muggle"', COLORS.green)}`,
    `    ${colorize("args", COLORS.yellow)} = [${colorize('"serve"', COLORS.green)}]`,
    `    ${colorize("tool_timeout_sec", COLORS.yellow)} = ${colorize("1800", COLORS.green)}`,
    "",
    `  ${colorize("Step 2:", COLORS.bold)} Restart your MCP client`,
    "",
    `  ${colorize("Step 3:", COLORS.bold)} Start testing! Ask your AI assistant:`,
    `    ${colorize('"Test the login flow on my app at http://localhost:3000"', COLORS.dim)}`,
    "",
    header("CLI Commands"),
    "",
    `  ${colorize("Server Commands:", COLORS.bold)}`,
    `    ${cmd("muggle serve")}            Start MCP server with all tools`,
    `    ${cmd("muggle serve --e2e")}      Start with cloud E2E tools only`,
    `    ${cmd("muggle serve --local")}    Start with local E2E tools only`,
    "",
    `  ${colorize("Setup & Diagnostics:", COLORS.bold)}`,
    `    ${cmd("muggle init")}             Explain Muggle Test and save your preferences`,
    `    ${cmd("muggle llm-source")}       Choose who supplies the model for local runs`,
    `    ${cmd("muggle local setup")}      Run Claude Code and Studio on a local model chosen for this machine`,
    `    ${cmd("muggle setup")}            Download/update Electron app`,
    `    ${cmd("muggle setup --force")}    Force re-download`,
    `    ${cmd("muggle doctor")}           Diagnose installation issues`,
    `    ${cmd("muggle upgrade")}          Update the Electron app and @muggleai/works`,
    `    ${cmd("muggle upgrade --check")}  Check updates without installing`,
    "",
    `  ${colorize("Local Runs:", COLORS.bold)}`,
    `    ${cmd("muggle scan --local")}     Scan a site for use-case candidates in the local Studio`,
    `    ${cmd("muggle generate --local")} Generate a test script in the local Studio and upload the run`,
    "",
    `  ${colorize("iOS Apps:", COLORS.bold)}`,
    `    ${cmd("muggle test-preflight")}   Say whether a change is to a web or an iOS app, and where its test runs`,
    `    ${cmd("muggle ios-setup")}        Set up this Mac to run iOS tests (you install Xcode yourself)`,
    `    ${cmd("muggle ios-build")}        Build your app for the simulator (you install Xcode yourself)`,
    "",
    `  ${colorize("Inspecting Runs:", COLORS.bold)}`,
    `    ${cmd("muggle run-view")}         Show a run's steps beside the frames they produced`,
    `    ${cmd("muggle run-view --html")}  Render those frames as a self-contained page`,
    "",
    `  ${colorize("Authentication:", COLORS.bold)}`,
    `    ${cmd("muggle login")}            Login to Muggle AI`,
    `    ${cmd("muggle login --api-key-stdin")}  Sign in headlessly with an existing API key (or set MUGGLE_API_KEY)`,
    `    ${cmd("muggle logout")}           Clear stored credentials`,
    `    ${cmd("muggle status")}           Show authentication status`,
    "",
    `  ${colorize("Secrets:", COLORS.bold)}`,
    `    ${cmd("muggle secret enter")}     Type API keys, tokens or passwords into a local form; no agent sees them`,
    `    ${cmd("muggle secret safe list")} List the local safe's entries by name`,
    "",
    `  ${colorize("Pricing:", COLORS.bold)}`,
    `    ${cmd("muggle pricing")}          Plans, token price and token packages`,
    `    ${cmd("muggle pricing --json")}   The same catalog as JSON`,
    "",
    `  ${colorize("Harnesses:", COLORS.bold)}`,
    `    ${cmd("muggle host list")}        Supported coding harnesses and which are installed here`,
    `    ${cmd("muggle host install")}     Register Works in every detected harness (--host <id> for one)`,
    `    ${cmd("muggle host uninstall")}   Remove Works' entry from harness configs`,
    `    ${cmd("muggle host print")}       Config and AGENTS.md block for any other MCP client`,
    "",
    `  ${colorize("Watch Service:", COLORS.bold)}`,
    `    ${cmd("muggle watch status")}     Sessions, processes, PR watchers, findings`,
    `    ${cmd("muggle watch tick")}       Run one watch pass now`,
    `    ${cmd("muggle watch reload-plugins")} Reload plugins across active sessions`,
    `    ${cmd("muggle watch register")}   Opt a PR-watch slot into recovery`,
    `    ${cmd("muggle watch install")}    Schedule the watch (Task Scheduler, launchd, systemd or cron)`,
    "",
    `  ${colorize("Maintenance:", COLORS.bold)}`,
    `    ${cmd("muggle versions")}         List installed Electron app versions`,
    `    ${cmd("muggle cleanup")}          Remove old Electron app versions and run data older than 7 days`,
    `    ${cmd("muggle cleanup --all")}    Keep only the active version`,
    `    ${cmd("muggle cleanup --skills")} Also remove obsolete skills`,
    "",
    `  ${colorize("Help:", COLORS.bold)}`,
    `    ${cmd("muggle help")}             Show this guide`,
    `    ${cmd("muggle --help")}           Show command synopsis`,
    `    ${cmd("muggle --version")}        Show version`,
    "",
    header("Authentication Flow"),
    "",
    "  Authentication happens automatically when you first use a tool that",
    "  requires it:",
    "",
    `    1. ${colorize("A browser window opens", COLORS.bold)} with a verification code`,
    `    2. ${colorize("Log in", COLORS.bold)} with your Muggle AI account`,
    `    3. ${colorize("The tool call continues", COLORS.bold)} with your credentials`,
    "",
    `  API keys are stored in ${path("~/.muggle-ai/api-key.json")}`,
    "",
    header("Available MCP Tools"),
    "",
    `  ${colorize("Cloud E2E tools:", COLORS.bold)} (prefix: muggle-remote-)`,
    "    muggle-remote-project-create, muggle-remote-project-list, muggle-remote-use-case-create-from-prompts,",
    "    muggle-remote-test-case-generate-from-prompt, muggle-remote-workflow-start-*, etc.",
    "",
    `  ${colorize("Local E2E tools:", COLORS.bold)} (prefix: muggle-local-)`,
    "    muggle-local-execute-test-generation, muggle-local-execute-replay,",
    "    muggle-local-run-result-get, muggle-local-run-steps-get, muggle-local-check-status, etc.",
    "",
    header("Data Directory"),
    "",
    `  All data is stored in ${path("~/.muggle-ai/")}:`,
    "",
    `    ${path("api-key.json")}         Long-lived API key (auto-generated)`,
    `    ${path("projects/")}            Local test projects`,
    `    ${path("sessions/")}            Test execution sessions (read one with ${cmd("muggle run-view")})`,
    `    ${path("electron-app/")}        Downloaded Electron app binaries`,
    "",
    header("Troubleshooting"),
    "",
    `  ${colorize("Installation issues:", COLORS.bold)}`,
    `    Run ${cmd("muggle doctor")} to diagnose problems`,
    "",
    `  ${colorize("Electron app not found:", COLORS.bold)}`,
    `    Run ${cmd("muggle setup --force")} to re-download`,
    "",
    `  ${colorize("Authentication issues:", COLORS.bold)}`,
    `    Run ${cmd("muggle logout")} then ${cmd("muggle login")}`,
    "",
    `  ${colorize("MCP not working in client:", COLORS.bold)}`,
    "    1. Verify mcp.json configuration",
    "    2. Restart your MCP client",
    `    3. Check ${cmd("muggle doctor")} output`,
    "",
    header("Documentation & Support"),
    "",
    `  Docs:    ${colorize("https://www.muggle-ai.com/muggleTestV0/docs/mcp/mcp-overview", COLORS.blue)}`,
    `  GitHub:  ${colorize("https://github.com/multiplex-ai/muggle-ai-works", COLORS.blue)}`,
    "",
    colorize("=".repeat(70), COLORS.cyan),
    "",
  ];

  return lines.join("\n");
}

/**
 * Help command handler.
 * Prints comprehensive how-to guidance.
 */
export function helpCommand(): void {
  console.log(getHelpGuidance());
}
