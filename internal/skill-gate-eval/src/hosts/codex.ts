import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { CodexLoginPool } from "../../../harness-evals/src/drivers/codex/codex-login-pool/codex-login-pool.js";
import { prepareCodexGateHome, runScenarioOnceInCodex } from "../codex-harness.js";
import { CODEX_GATE_HOME_PREFIX } from "../constants.js";
import { loadFixtures } from "../scenario.js";
import type { Fixtures } from "../types.js";
import type { ISkillGateHostSession, ISkillGateHostSessionOptions } from "./types.js";

/**
 * Codex reps: every rep of one scenario file shares one Codex home holding its fixtures, on the pool's first usable
 * login when the job carries a pool.
 */
export function startCodexGateSession (options: ISkillGateHostSessionOptions): ISkillGateHostSession {
  const codexHome = path.resolve(options.harnessHome ?? fs.mkdtempSync(path.join(os.tmpdir(), CODEX_GATE_HOME_PREFIX)));
  const loginPool = CodexLoginPool.fromEnv(codexHome);
  prepareCodexGateHome(codexHome, loadFixtures(options.scenarioFilePath, options.fixturesPath) as Fixtures);
  loginPool?.installActiveLogin();
  return {
    loginPool: loginPool,
    runRep: (runOptions, onEvent) => runScenarioOnceInCodex(
      { ...runOptions, codexHome: codexHome, model: options.model || undefined, configOverrides: options.configOverrides },
      onEvent,
    ),
  };
}
