import axios, { AxiosError, type AxiosInstance } from "axios";
import { ARCHIVE_API_PREFIX, ARCHIVE_REQUEST_TIMEOUT_MS } from "../constants.js";
import { buildCallerAuthHeaders } from "../../../packages/mcps/src/shared/caller-auth-headers.js";
import type { ICallerCredentials } from "../../../packages/mcps/src/shared/types.js";
import type { ArchiveApi, ArchiveHandoff, ArchiveMachine } from "../types.js";

function isNotFound(error: unknown): boolean {
  return error instanceof AxiosError && error.response?.status === 404;
}

/** The archive API over HTTP, as the caller's account. */
export function createArchiveClient(promptServiceBaseUrl: string, credentials: ICallerCredentials, httpClient: AxiosInstance = axios.create()): ArchiveApi {
  const baseUrl = `${promptServiceBaseUrl}${ARCHIVE_API_PREFIX}`;
  const requestConfig = { headers: buildCallerAuthHeaders(credentials), timeout: ARCHIVE_REQUEST_TIMEOUT_MS };
  const machineUrl = (machineId: string) => `${baseUrl}/machines/${encodeURIComponent(machineId)}`;
  const handoffUrl = (handoffId: string) => `${baseUrl}/handoffs/${encodeURIComponent(handoffId)}`;
  return {
    async getArchivePublicKey() {
      try {
        return (await httpClient.get<{ publicKey: string }>(`${baseUrl}/archive-key`, requestConfig)).data.publicKey;
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
    async registerMachine(machine) {
      await httpClient.post(`${baseUrl}/machines`, machine, requestConfig);
    },
    async getMachine(machineId) {
      try {
        return (await httpClient.get<ArchiveMachine>(machineUrl(machineId), requestConfig)).data;
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
    async reportMachinePresence(machineId, sealedInventory) {
      await httpClient.post(`${machineUrl(machineId)}/presence`, { sealedInventory: sealedInventory }, requestConfig);
    },
    async uploadSegment(upload) {
      const segmentUrl = `${baseUrl}/sessions/${encodeURIComponent(upload.archiveSessionId)}/segments/${upload.segmentIndex}`;
      await httpClient.put(segmentUrl, { machineId: upload.machineId, harness: upload.harness, revision: upload.revision, sealedSegment: upload.sealedSegment }, requestConfig);
    },
    async listWaitingHandoffs(machineId) {
      return (await httpClient.get<{ handoffs: ArchiveHandoff[] }>(`${machineUrl(machineId)}/handoffs/waiting`, requestConfig)).data.handoffs;
    },
    async claimHandoff(handoffId, machineId) {
      return (await httpClient.post<{ isClaimed: boolean }>(`${handoffUrl(handoffId)}/claim`, { machineId: machineId }, requestConfig)).data.isClaimed;
    },
    async reportHandoff(report) {
      await httpClient.post(`${handoffUrl(report.handoffId)}/report`, { machineId: report.machineId, status: report.status, sealedResult: report.sealedResult }, requestConfig);
    },
  };
}
