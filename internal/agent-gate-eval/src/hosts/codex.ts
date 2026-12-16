import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { CodexLoginPool } from "../../../harness-evals/src/drivers/codex/codex-login-pool/codex-login-pool.js";
import { CODEX_SANDBOX_ENV_VAR } from "../../../harness-evals/src/drivers/codex/session-constants.js";
import { prepareCodexAgentHome, runAgentScenarioOnceInCodex } from "../codex-harness.js";
import { CODEX_AGENT_HOME_PREFIX } from "../constants.js";
import { EvalTargetKind } from "../types.js";
import type { IAgentGateHostSession, IAgentGateHostSessionOptions } from "./types.js";

/** Codex reps: every rep shares one Codex home, on the pool's first usable login when the job carries a pool. */
export function startCodexAgentSession (options: IAgentGateHostSessionOptions): IAgentGateHostSession {
  const codexHome = path.resolve(options.harnessHome ?? fs.mkdtempSync(path.join(os.tmpdir(), CODEX_AGENT_HOME_PREFIX)));
  const loginPool = CodexLoginPool.fromEnv(codexHome);
  prepareCodexAgentHome(codexHome);
  loginPool?.installActiveLogin();
  return {
    loginPool: loginPool,
    runRep: (definition, scenario, onEvent) => {
      if (definition.kind !== EvalTargetKind.Agent) {
        throw new Error(`the Codex harness runs agent targets only, not ${definition.kind} ${definition.name}`);
      }
      return runAgentScenarioOnceInCodex(
        {
          definition: definition,
          scenario: scenario,
          codexHome: codexHome,
          codexModel: options.model,
          sandbox: process.env[CODEX_SANDBOX_ENV_VAR],
          configOverrides: options.configOverrides,
        },
        onEvent,
      );
    },
  };
}

/** A Codex rep runs on `--model`, or on Codex's default model when none is named. */
export function describeCodexAgentModel (_definition: unknown, model: string | undefined): string {
  return model ?? "codex default";
}
