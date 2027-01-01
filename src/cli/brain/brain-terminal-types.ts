import type { ITerminalLlmSourcePrompter } from "../llm-source/llm-source-command-types.js";

/** Asks one visible question in the terminal. */
export type BrainPrompter = Pick<ITerminalLlmSourcePrompter, "ask">;
