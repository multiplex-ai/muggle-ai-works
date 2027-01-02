import { AxiosError, AxiosHeaders, type AxiosInstance } from "axios";
import { describe, expect, it, vi } from "vitest";
import { createArchiveClient } from "../../session-hub/archive/archive-client.js";
import { HandoffStatus, HarnessKind } from "../../session-hub/types.js";

const BASE_URL = "http://127.0.0.1:5151";
const PREFIX = `${BASE_URL}/v1/protected/session-hub`;

function notFound(): AxiosError {
  const headers = new AxiosHeaders();
  return new AxiosError("not found", "ERR_BAD_REQUEST", { headers: headers }, undefined, { status: 404, statusText: "Not Found", data: {}, headers: {}, config: { headers: headers } });
}

function fakeHttp() {
  return { get: vi.fn(), post: vi.fn(), put: vi.fn() };
}

describe("createArchiveClient", () => {
  it("sends the API key as x-api-key on every call", async () => {
    const http = fakeHttp();
    http.get.mockResolvedValue({ data: { publicKey: "pk" } });
    const client = createArchiveClient(BASE_URL, { apiKey: "key-1" }, http as unknown as AxiosInstance);

    expect(await client.getArchivePublicKey()).toBe("pk");
    expect(http.get).toHaveBeenCalledWith(`${PREFIX}/archive-key`, expect.objectContaining({ headers: { "x-api-key": "key-1" } }));
  });

  it("reads a missing archive key or machine as null and rethrows other failures", async () => {
    const http = fakeHttp();
    http.get.mockRejectedValueOnce(notFound()).mockRejectedValueOnce(notFound()).mockRejectedValueOnce(new Error("offline"));
    const client = createArchiveClient(BASE_URL, { bearerToken: "token-1" }, http as unknown as AxiosInstance);

    expect(await client.getArchivePublicKey()).toBeNull();
    expect(await client.getMachine("machine-1")).toBeNull();
    await expect(client.getMachine("machine-1")).rejects.toThrow("offline");
    expect(http.get.mock.calls[0]![1].headers).toEqual({ Authorization: "Bearer token-1" });
  });

  it("puts each segment at its session, index and revision", async () => {
    const http = fakeHttp();
    http.put.mockResolvedValue({ data: {} });
    const client = createArchiveClient(BASE_URL, { apiKey: "k" }, http as unknown as AxiosInstance);

    await client.uploadSegment({ archiveSessionId: "s 1", machineId: "m1", harness: HarnessKind.Codex, revision: 2, segmentIndex: 3, sealedSegment: "c2VhbGVk" });

    expect(http.put).toHaveBeenCalledWith(`${PREFIX}/sessions/s%201/segments/3`, { machineId: "m1", harness: HarnessKind.Codex, revision: 2, sealedSegment: "c2VhbGVk" }, expect.anything());
  });

  it("lists, claims and reports handoffs at the machine's and handoff's routes", async () => {
    const http = fakeHttp();
    http.get.mockResolvedValue({ data: { handoffs: [{ handoffId: "h1" }] } });
    http.post.mockResolvedValueOnce({ data: { isClaimed: true } }).mockResolvedValueOnce({ data: {} });
    const client = createArchiveClient(BASE_URL, { apiKey: "k" }, http as unknown as AxiosInstance);

    expect(await client.listWaitingHandoffs("m1")).toEqual([{ handoffId: "h1" }]);
    expect(await client.claimHandoff("h1", "m1")).toBe(true);
    await client.reportHandoff({ handoffId: "h1", machineId: "m1", status: HandoffStatus.Started, sealedResult: "r" });

    expect(http.get).toHaveBeenCalledWith(`${PREFIX}/machines/m1/handoffs/waiting`, expect.anything());
    expect(http.post).toHaveBeenNthCalledWith(1, `${PREFIX}/handoffs/h1/claim`, { machineId: "m1" }, expect.anything());
    expect(http.post).toHaveBeenNthCalledWith(2, `${PREFIX}/handoffs/h1/report`, { machineId: "m1", status: HandoffStatus.Started, sealedResult: "r" }, expect.anything());
  });
});
