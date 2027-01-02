import type { ScriptedBashResponse } from "../types.js";

/** A fresh responder per scenario run. The Codex hook never supplies a command runner. */
export function bashResponder(
  responses: ScriptedBashResponse[],
  unscripted: string,
  runInRepo?: (command: string) => string,
  checkout?: Awaited<ReturnType<typeof import("./fixture-checkout.js").fixtureCheckout>>,
): (command: string) => string;
