// The page's only channel to the board server: every call repeats the token in a header another site cannot set.
import { BoardRequestError } from "./errors.mjs";

const API_PREFIX = "/api/v1";
const TOKEN_HEADER = "x-muggle-board-token";

/** A client for the board API, bound to this page's token and `fetch`. */
export function createBoardApi(token, fetchImpl = globalThis.fetch.bind(globalThis)) {
  async function call(method, path, body) {
    const isChange = method !== "GET";
    const response = await fetchImpl(`${API_PREFIX}${path}`, {
      method: method,
      headers: { [TOKEN_HEADER]: token, ...(isChange ? { "Content-Type": "application/json" } : {}) },
      body: isChange ? JSON.stringify(body ?? {}) : undefined,
      credentials: "same-origin",
    });
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) throw new BoardRequestError(answer.error?.code ?? "internal", answer.error?.facts, response.status);
    return answer;
  }
  return {
    refresh: (sinceRevision) => call("GET", `/board${sinceRevision === undefined ? "" : `?since=${encodeURIComponent(sinceRevision)}`}`),
    createBucket: (fields) => call("POST", "/buckets", fields),
    updateBucket: (bucketId, fields) => call("POST", "/buckets/update", { bucketId: bucketId, ...fields }),
    deleteBucket: (bucketId) => call("POST", "/buckets/delete", { bucketId: bucketId }),
    moveTask: (taskId, bucketId, placement) => call("POST", "/tasks/bucket", { taskId: taskId, bucketId: bucketId, ...(placement ?? {}) }),
    placeTask: (component, taskId, placement) => call("POST", "/tasks/position", { taskId: taskId, component: component, x: placement.x, y: placement.y }),
    linkParent: (taskId, parentId) => call("POST", "/tasks/parent", { taskId: taskId, parentId: parentId }),
    advanceFixture: () => call("POST", "/fixture/advance", {}),
    shutdown: () => call("POST", "/shutdown", {}),
  };
}
