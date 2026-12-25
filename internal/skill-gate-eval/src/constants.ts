/** Tool name the agent SDK uses for its built-in user-prompt tool. */
export const ASK_QUESTION_TOOL = "AskUserQuestion";

/**
 * Per-scenario pass-rate floor. These are LLM behavioral gates, so a healthy
 * gate still misses occasionally (e.g. showElectronBrowser=never sits ~87% —
 * the model intermittently omits showUi instead of passing false). A 0.99 bar
 * demands perfection no prompt achieves and flakes every run; 0.8 still catches
 * a genuinely broken gate (which collapses well below it) while tolerating
 * normal variance. Raise GATE_RUNS for a tighter sample on borderline gates.
 */
export const PASS_THRESHOLD = 0.8;

/** Where a Codex run keeps its Codex home when `--codex-home` names none. */
export const CODEX_GATE_HOME_PREFIX = "muggle-gate-eval-codex-";

/** The env var naming a muggle-ai-brain checkout, where every eval keeps its scenario data. */
export const BRAIN_DIR_ENV_VAR = "MUGGLE_BRAIN_DIR";

/** The brain checkout read when neither `--brain-dir` nor BRAIN_DIR_ENV_VAR names one: a sibling of this checkout. */
export const DEFAULT_BRAIN_DIR = "../muggle-ai-brain";

/** Where the gate scenarios sit in a brain checkout, as path segments. */
export const GATE_SCENARIOS_BRAIN_SUBPATH = ["eval", "skill-gate-eval"];

/** Default eval target — used when a skill leaves `model:` unset (inherits the session model). */
export const DEFAULT_MODEL = "claude-sonnet-4-6";

/**
 * Reps are isolated agent sessions sharing one subscription token, so the
 * ceiling is the token's rate budget, not CPU. 8 halves a healthy sweep's wall
 * clock; the throttle gate absorbs the overshoot when the budget does bind,
 * pausing new starts pool-wide rather than failing the run.
 */
export const DEFAULT_GATE_EVAL_CONCURRENCY = 8;

/** How a log or report line counts a rep that stopped on a usage limit or found no usable login. */
export const NO_USABLE_LOGIN_NOTE = "no result (no usable login)";

/** Why a scenario fails when no rep produced a result to judge. */
export const NO_CONCLUSIVE_RUNS_REASON = "no conclusive runs — every rep stopped on a usage limit or found no usable login";

export const THROTTLE_MAX_RETRIES = 3;
export const THROTTLE_BACKOFF_BASE_MS = 15_000;
export const THROTTLE_BACKOFF_CAP_MS = 120_000;
export const THROTTLE_BACKOFF_JITTER_MAX_MS = 5_000;

/** Map `/model`-style aliases (as used in SKILL.md `model:`) to concrete model ids. */
export const MODEL_ALIASES: Record<string, string> = {
  haiku: "claude-haiku-4-5-20251001",
  sonnet: "claude-sonnet-4-6",
  opus: "claude-opus-4-8",
  fable: "claude-fable-5",
};

/**
 * The stdio mock's server name: the production one, so the host spells each
 * tool exactly as it would in a real session (Codex: `mcp__muggle__<tool>`).
 */
export const MOCK_STDIO_SERVER_NAME = "muggle";

/** How Codex names a mock muggle tool to the model and its hooks: `mcp__muggle__muggle_local_execute_replay`. */
export const MOCK_TOOL_PREFIX = `mcp__${MOCK_STDIO_SERVER_NAME}__`;

/** Codex's own question tool — what plays AskUserQuestion's part where Codex offers it. */
export const CODEX_ASK_QUESTION_TOOL = "request_user_input";

/**
 * Questions a Codex run may answer by resuming its thread — the fallback when a
 * turn ends on a question rather than asking through the question tool. A run
 * that has not finished by then is judged as it stands, like one that reaches
 * the agent SDK harness's turn cap.
 */
export const CODEX_MAX_RESUMES = 8;

/** The file the Codex hook appends each tool call to, per rep. */
export const CODEX_GATE_TRACE_ENV = "MUGGLE_GATE_EVAL_TRACE";

/** The scenario's scripted answers, as a JSON file the Codex hook reads. */
export const CODEX_GATE_ANSWERS_ENV = "MUGGLE_GATE_EVAL_ANSWERS";

/**
 * Codex tools no eval offers — neither agent SDK harness has an equivalent —
 * switched off so the model is not handed them. What they leave besides the
 * eval's own tools (Codex's MCP-resource tools, apply_patch) the hooks deny.
 */
export const CODEX_UNUSED_FEATURES = ["view_image", "multi_agent", "image_generation", "goals"];

/** The event the Codex harness adds to a rep's stream where a turn ends: its closing message and the scripted reply, if any. */
export const CODEX_TURN_END_EVENT = "gate_eval.turn_end";

/** One numbered option of a question asked in prose: `1. Sign up flow`, `2) **Show full list**`. */
export const NUMBERED_OPTION_LINE = /^\s*\d+[.)]\s+\S/;

/** A line recording a decision instead of asking it: `- Defaulted: <question> → <choice>`, `**Open:** <question>`. */
export const DECISION_RECORD_LINE = /^\s*(?:[-*>]\s+)?(?:\*\*|`)?(?:Defaulted|Open)(?:\*\*|`)?:/;

/** Markup that may close an asked sentence after its question mark: `**Open the results?**`. */
export const ASKED_SENTENCE_TRAILING_MARKUP = /[*_`"'”’)\]]+$/;

/** `muggle-remote-test-case-ancestors-get`'s answer when the scenario scripts none: a root case with no prerequisites. */
export const DEFAULT_TEST_CASE_ANCESTORS = { testCaseId: "tc-stub", ancestors: [], orphan: false };

/** The id a mocked project create answers with when the scenario scripts no `createdProject`. */
export const MOCK_CREATED_PROJECT_ID = "proj-created";

/** Prefix of the runtime id a mocked website scan start answers with; the project id follows it. */
export const MOCK_WEBSITE_SCAN_RUNTIME_ID_PREFIX = "wr-scan-";

/** The scan run a mocked latest-run lookup answers with for a runtime the scenario scripts no run for. */
export const MOCK_COMPLETED_WEBSITE_SCAN_RUN = { status: "COMPLETED", scanOutcome: "completed" };

/** Id of the PRD file record the mocked PRD import registers. */
export const MOCK_PRD_FILE_ID = "prd-file-stub";

/** Runtime id the mocked PRD import starts. */
export const MOCK_PRD_PROCESS_RUNTIME_ID = "wr-prd-stub";

/** What the mocked PRD upload stores: a storage path, the file's SHA-256 and its size. */
export const MOCK_PRD_UPLOAD = {
  message: "PRD file uploaded successfully.",
  prdFilePath: "gs://mock/prd_file/stub.md",
  contentChecksum: "0".repeat(64),
  fileSize: 1,
};

/** A PRD import run that finished, proposing nothing. */
export const MOCK_COMPLETED_PRD_PROCESS_RUN = {
  status: "COMPLETED",
  progress: 100,
  result: "PRD file processed successfully. [0] use cases proposed, [0] skipped.",
};

/** Runtime id of the test case detection batch the mocked candidate approval starts. */
export const MOCK_TC_DETECT_BATCH_RUNTIME_ID = "wr-detect-batch-stub";

/** Runtime id of the test state graph agent run the mocked run start starts. */
export const MOCK_STATE_GRAPH_RUNTIME_ID = "wr-state-graph-stub";

/** A test case detection batch run that finished. */
export const MOCK_COMPLETED_TC_DETECT_BATCH_RUN = {
  status: "COMPLETED",
  progress: 100,
  result: "Test cases written for every use case.",
};

/** The literal a `toolArgs` expectation uses for a key that must be absent. */
export const OMITTED_ARG = "OMITTED";

/** An empty list reply, the shape the mocked list tools share. */
export const MOCK_EMPTY_LIST = { items: [] };

/**
 * What both hosts' prompts say about the steps a skill takes before a run that
 * no eval can perform. A skill halts when one of them fails, and a model that
 * reads "unavailable" as "failed" stops before the gate under test is reached.
 */
export const UNAVAILABLE_STEPS_NOTE = [
  "A skill invoked through the `Skill` tool, such as `muggle-test-prepare`, and a",
  "readiness probe cannot run in this harness. When the skill under test reaches",
  "one, treat it as having run and reported ready, and continue with the next step.",
].join("\n");

/** The last line of a rep's transcript: the verdict it was judged to. */
export const TRANSCRIPT_VERDICT_EVENT = "gate_eval.verdict";
