/** Closes the report of a run that still waits: how the chat carries on once the person answered. */
export const RUN_WAITING_NEXT_STEP_SENTENCE =
  "The run goes on in the Muggle Test window. After the person answers (here through muggle-local-run-handover-respond, or in the window), call muggle-local-run-wait with this runId.";

/** Why an execute tool refuses interactive mode for a run whose window is hidden. */
export const INTERACTIVE_NEEDS_SHOWN_WINDOW_REFUSAL =
  "Interactive mode needs the Muggle Test window shown, where every request's panel appears. Run with showUi: true (or set showElectronBrowser to always or ask), or without interactive.";
