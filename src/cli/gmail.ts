/**
 * `muggle gmail` — connect a BYO Google OAuth client to a Muggle Test project,
 * list connections, and disconnect. Local browser runs read the inbox through
 * the Works local MCP; the refresh token and client secret stay on this machine.
 */

import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

import {
  completeGmailConnect,
  deleteGmailGrant,
  listGmailGrants,
  maskGmailEmailAddress,
  readGmailClientConfig,
  type IGmailClientConfig,
} from "../../packages/mcps/src/index.js";

import type {
  IGmailConnectCommandOptions,
  IGmailConnectDeps,
  IGmailConnectionsDeps,
  IGmailDisconnectCommandOptions,
  IGmailDisconnectDeps,
  IGmailPrompter,
} from "./gmail-command-types.js";

/**
 * Bind a prompter to the terminal; hidden questions mute the echo so a pasted
 * secret never reaches the screen or the scrollback.
 */
export function createGmailPrompter(): IGmailPrompter {
  let isEchoMuted = false;
  const echoControlledOutput = new Writable({
    write(chunk, encoding, callback) {
      if (!isEchoMuted) {
        process.stdout.write(chunk, encoding);
      }
      callback();
    },
  });
  const rl = createInterface({ input: process.stdin, output: echoControlledOutput, terminal: true });

  return {
    ask: (question) => rl.question(question),
    askHidden: async (question) => {
      process.stdout.write(question);
      isEchoMuted = true;
      try {
        return await rl.question("");
      } finally {
        isEchoMuted = false;
        process.stdout.write("\n");
      }
    },
    close: () => rl.close(),
  };
}

/**
 * Ask for the BYO OAuth client at the terminal.
 * @param prompter - Terminal prompts.
 * @returns The client, or undefined when the user enters nothing.
 */
export async function askGmailClientConfig(prompter: IGmailPrompter): Promise<IGmailClientConfig | undefined> {
  const clientId = (await prompter.ask("Google OAuth client id: ")).trim();
  if (!clientId) {
    return undefined;
  }
  const clientSecret = (await prompter.askHidden("Google OAuth client secret (input hidden): ")).trim();
  if (!clientSecret) {
    return undefined;
  }
  return { clientId: clientId, clientSecret: clientSecret };
}

function defaultConnectDeps(): IGmailConnectDeps {
  return {
    completeConnect: (params) => completeGmailConnect(params),
    readClientConfig: () => readGmailClientConfig(),
    isInteractive: Boolean(process.stdin.isTTY),
    promptClientConfig: async () => {
      const prompter = createGmailPrompter();
      try {
        return await askGmailClientConfig(prompter);
      } finally {
        prompter.close();
      }
    },
    log: (line) => console.log(line),
    logError: (line) => console.error(line),
  };
}

async function resolveClientConfig(
  options: IGmailConnectCommandOptions,
  deps: IGmailConnectDeps,
): Promise<IGmailClientConfig | undefined> {
  const stored = await deps.readClientConfig();
  const clientId = options.clientId ?? stored?.clientId;
  const clientSecret = options.clientSecret ?? stored?.clientSecret;
  if (clientId && clientSecret) {
    return { clientId: clientId, clientSecret: clientSecret };
  }

  if (!deps.isInteractive) {
    deps.logError(
      "Provide --client-id and --client-secret, or run `muggle gmail connect` in a terminal to be prompted for them.",
    );
    process.exitCode = 1;
    return undefined;
  }

  const prompted = await deps.promptClientConfig();
  if (!prompted) {
    deps.logError("A Google OAuth client id and secret are required to connect Gmail.");
    process.exitCode = 1;
  }
  return prompted;
}

/**
 * Execute `muggle gmail connect`.
 * @param options - Command flags.
 * @param deps - Seams, defaulted to the real implementations.
 */
export async function gmailConnectCommand(
  options: IGmailConnectCommandOptions,
  deps: IGmailConnectDeps = defaultConnectDeps(),
): Promise<void> {
  if (!options.project) {
    deps.logError("`--project <projectId>` is required.");
    process.exitCode = 1;
    return;
  }

  const clientConfig = await resolveClientConfig(options, deps);
  if (!clientConfig) {
    return;
  }

  deps.log("Opening your browser to Google for consent...");
  try {
    const connection = await deps.completeConnect({
      projectId: options.project,
      clientConfig: clientConfig,
      onConsentUrl: (consentUrl) => deps.log(`If your browser did not open, visit:\n  ${consentUrl}`),
    });
    deps.log(`✓ Connected ${connection.emailAddress} for project ${connection.projectId}.`);
  } catch (error) {
    deps.logError(`✗ Gmail connect failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

function defaultConnectionsDeps(): IGmailConnectionsDeps {
  return {
    listGrants: () => listGmailGrants(),
    maskEmail: (emailAddress) => maskGmailEmailAddress(emailAddress),
    log: (line) => console.log(line),
  };
}

/**
 * Execute `muggle gmail connections`.
 * @param deps - Seams, defaulted to the real implementations.
 */
export async function gmailConnectionsCommand(deps: IGmailConnectionsDeps = defaultConnectionsDeps()): Promise<void> {
  const grants = await deps.listGrants();
  if (grants.length === 0) {
    deps.log("No Gmail connections. Run `muggle gmail connect --project <projectId>` to add one.");
    return;
  }

  deps.log("Gmail connections:");
  for (const grant of grants) {
    deps.log(
      `  - ${grant.projectId}: ${deps.maskEmail(grant.emailAddress)} (connected ${new Date(grant.connectedAt).toISOString()})`,
    );
  }
}

function defaultDisconnectDeps(): IGmailDisconnectDeps {
  return {
    deleteGrant: (projectId) => deleteGmailGrant(projectId),
    log: (line) => console.log(line),
    logError: (line) => console.error(line),
  };
}

/**
 * Execute `muggle gmail disconnect`.
 * @param options - Command flags.
 * @param deps - Seams, defaulted to the real implementations.
 */
export async function gmailDisconnectCommand(
  options: IGmailDisconnectCommandOptions,
  deps: IGmailDisconnectDeps = defaultDisconnectDeps(),
): Promise<void> {
  if (!options.project) {
    deps.logError("`--project <projectId>` is required.");
    process.exitCode = 1;
    return;
  }

  if (await deps.deleteGrant(options.project)) {
    deps.log(`✓ Removed the Gmail connection for project ${options.project}.`);
    return;
  }
  deps.logError(`No Gmail connection for project ${options.project}.`);
  process.exitCode = 1;
}
