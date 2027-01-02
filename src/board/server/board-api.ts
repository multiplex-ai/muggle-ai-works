import type { ApiRequest, ApiResponse } from "../../watch/control-plane/types.js";
import { enumValueOf } from "../../watch/field-parsers.js";
import { NotificationBehavior, PlacedComponent, type BoardActionResult, type BoardService, type Placement } from "../types.js";
import type { FixtureAdvance } from "../fixture/types.js";
import { BOARD_API_PREFIX } from "./constants.js";

function answer(status: number, body: unknown): ApiResponse {
  return { status: status, body: body };
}

function badRequest(message: string): ApiResponse {
  return answer(400, { error: message });
}

function fieldsOf(body: unknown): Record<string, unknown> {
  return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

function stringField(body: unknown, name: string): string | undefined {
  const value = fieldsOf(body)[name];
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function placementField(body: unknown): Placement | undefined {
  const { x, y } = fieldsOf(body);
  return typeof x === "number" && typeof y === "number" ? { x: x, y: y } : undefined;
}

function actionAnswer(actionResult: BoardActionResult): ApiResponse {
  return answer(actionResult.isDone ? 200 : 400, actionResult);
}

function routeChange(path: string, body: unknown, service: BoardService): ApiResponse {
  const behaviorValue = fieldsOf(body).behavior;
  const behavior = enumValueOf(NotificationBehavior, behaviorValue);
  if (behaviorValue !== undefined && behavior === undefined) return badRequest("behavior is closely-follow, key-milestones or fully-completed");
  const bucketId = stringField(body, "bucketId");
  const taskId = stringField(body, "taskId");
  const color = stringField(body, "color");
  const name = stringField(body, "name");
  if (path === `${BOARD_API_PREFIX}/buckets`) {
    if (name === undefined) return badRequest("a bucket needs a name");
    return actionAnswer(service.createBucket({ name: name, ...(color === undefined ? {} : { color: color }), ...(behavior === undefined ? {} : { behavior: behavior }) }));
  }
  if (path === `${BOARD_API_PREFIX}/buckets/update`) {
    if (bucketId === undefined) return badRequest("name the bucketId");
    return actionAnswer(
      service.updateBucket(bucketId, {
        ...(name === undefined ? {} : { name: name }),
        ...(color === undefined ? {} : { color: color }),
        ...(behavior === undefined ? {} : { behavior: behavior }),
      }),
    );
  }
  if (path === `${BOARD_API_PREFIX}/buckets/delete`) {
    return bucketId === undefined ? badRequest("name the bucketId") : actionAnswer(service.deleteBucket(bucketId));
  }
  if (taskId === undefined) return answer(404, { error: "no such route" });
  if (path === `${BOARD_API_PREFIX}/tasks/bucket`) {
    return bucketId === undefined ? badRequest("name the bucketId") : actionAnswer(service.moveTask(taskId, bucketId, placementField(body)));
  }
  if (path === `${BOARD_API_PREFIX}/tasks/position`) {
    const component = enumValueOf(PlacedComponent, fieldsOf(body).component);
    const placement = placementField(body);
    if (component === undefined || placement === undefined) return badRequest("a position names its component (graph or buckets) and x, y");
    return actionAnswer(service.placeTask(component, taskId, placement));
  }
  if (path === `${BOARD_API_PREFIX}/tasks/parent`) {
    const parentValue = fieldsOf(body).parentId;
    if (parentValue !== null && typeof parentValue !== "string") return badRequest("parentId is a task id, or null to unlink");
    return actionAnswer(service.linkParent(taskId, parentValue));
  }
  return answer(404, { error: "no such route" });
}

/**
 * The board's API: one read every component polls, and the organizing
 * changes the user makes. Nothing here reaches a session's own files; only a
 * fixture board, given `advanceFixture`, rewrites its sample home.
 */
export function handleBoardApiRequest(request: ApiRequest, service: BoardService, advanceFixture?: () => FixtureAdvance): ApiResponse {
  if (request.method === "GET" && request.path === `${BOARD_API_PREFIX}/board`) {
    return answer(200, service.refresh(request.query.get("since") ?? undefined));
  }
  if (request.method === "POST" && request.path === `${BOARD_API_PREFIX}/fixture/advance`) {
    return advanceFixture === undefined ? answer(404, { error: "sample updates exist only in fixture mode" }) : answer(200, advanceFixture());
  }
  if (request.method === "POST") {
    try {
      return routeChange(request.path, request.body, service);
    } catch (error) {
      return answer(500, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  return answer(404, { error: "no such route" });
}
