/** How often the MCP tells prompt-service a local run's Studio is still running; the server sweeps a run silent for 10 minutes. */
export const LOCAL_RUN_HEARTBEAT_INTERVAL_MS = 60 * 1000;

/** Cap on each local run record call, so an unreachable backend delays a run's start or end by at most this long. */
export const LOCAL_WORKFLOW_RUN_REQUEST_TIMEOUT_MS = 10 * 1000;
