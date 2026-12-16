import { AUGMENT_DRIVER } from "./augment/constants.js";
import { CLAUDE_CODE_DRIVER } from "./claude-code/constants.js";
import { CLAUDE_DESKTOP_DRIVER } from "./claude-desktop/constants.js";
import { CLINE_DRIVER } from "./cline/constants.js";
import { CODEWHALE_DRIVER } from "./codewhale/constants.js";
import { CODEX_DRIVER } from "./codex/constants.js";
import { COPILOT_CLI_DRIVER } from "./copilot-cli/constants.js";
import { CURSOR_DRIVER } from "./cursor/constants.js";
import { FACTORY_DRIVER } from "./factory/constants.js";
import { GEMINI_CLI_DRIVER } from "./gemini-cli/constants.js";
import { GROK_BUILD_DRIVER } from "./grok-build/constants.js";
import { JUNIE_DRIVER } from "./junie/constants.js";
import { KIMI_CODE_DRIVER } from "./kimi-code/constants.js";
import { KIRO_DRIVER } from "./kiro/constants.js";
import { MISTRAL_VIBE_DRIVER } from "./mistral-vibe/constants.js";
import { OPENCODE_DRIVER } from "./opencode/constants.js";
import { QWEN_CODE_DRIVER } from "./qwen-code/constants.js";
import { VSCODE_DRIVER } from "./vscode/constants.js";
import { WINDSURF_DRIVER } from "./windsurf/constants.js";
import type { IHarnessDriver } from "./types.js";

/**
 * One driver per harness the evals exercise, each in `drivers/<host id>/`. Which harness runs which level is
 * derived from these and the host catalog, never listed by hand.
 */
export const HARNESS_DRIVERS: readonly IHarnessDriver[] = [
  CURSOR_DRIVER,
  GEMINI_CLI_DRIVER,
  WINDSURF_DRIVER,
  VSCODE_DRIVER,
  COPILOT_CLI_DRIVER,
  KIRO_DRIVER,
  JUNIE_DRIVER,
  FACTORY_DRIVER,
  AUGMENT_DRIVER,
  OPENCODE_DRIVER,
  CLINE_DRIVER,
  CLAUDE_DESKTOP_DRIVER,
  QWEN_CODE_DRIVER,
  KIMI_CODE_DRIVER,
  CODEWHALE_DRIVER,
  MISTRAL_VIBE_DRIVER,
  GROK_BUILD_DRIVER,
  CLAUDE_CODE_DRIVER,
  CODEX_DRIVER,
];
