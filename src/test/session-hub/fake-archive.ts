import { HandoffStatus, type ArchiveApi, type ArchiveHandoff, type ArchiveMachine, type SegmentUpload } from "../../session-hub/types.js";

/** An in-memory archive that records every call, standing in for the prompt service in pass tests. */
export interface FakeArchive extends ArchiveApi {
  archivePublicKey: string | null;
  machines: Map<string, ArchiveMachine & { sealedLabel: string; sealedInventory: string | null }>;
  segments: SegmentUpload[];
  handoffs: (ArchiveHandoff & { sealedResult: string | null })[];
  callCount: number;
}

/** A fresh fake archive holding the given archive public key. */
export function createFakeArchive(archivePublicKey: string | null): FakeArchive {
  const fake: FakeArchive = {
    archivePublicKey: archivePublicKey,
    machines: new Map(),
    segments: [],
    handoffs: [],
    callCount: 0,
    async getArchivePublicKey() {
      fake.callCount += 1;
      return fake.archivePublicKey;
    },
    async registerMachine(machine) {
      fake.callCount += 1;
      fake.machines.set(machine.machineId, { machineId: machine.machineId, publicKey: machine.publicKey, sealedLabel: machine.sealedLabel, isSyncPaused: false, lastSeenAtMs: null, sealedInventory: null });
    },
    async getMachine(machineId) {
      fake.callCount += 1;
      return fake.machines.get(machineId) ?? null;
    },
    async reportMachinePresence(machineId, sealedInventory) {
      fake.callCount += 1;
      const machine = fake.machines.get(machineId)!;
      machine.sealedInventory = sealedInventory;
      machine.lastSeenAtMs = 1;
    },
    async uploadSegment(upload) {
      fake.callCount += 1;
      fake.segments.push(upload);
    },
    async listWaitingHandoffs(machineId) {
      fake.callCount += 1;
      return fake.handoffs.filter((handoff) => handoff.destinationMachineId === machineId && handoff.status === HandoffStatus.Waiting);
    },
    async claimHandoff(handoffId) {
      fake.callCount += 1;
      const handoff = fake.handoffs.find((queued) => queued.handoffId === handoffId)!;
      if (handoff.status !== HandoffStatus.Waiting) return false;
      handoff.status = HandoffStatus.Preparing;
      return true;
    },
    async reportHandoff(report) {
      fake.callCount += 1;
      const handoff = fake.handoffs.find((queued) => queued.handoffId === report.handoffId)!;
      handoff.status = report.status;
      handoff.sealedResult = report.sealedResult;
    },
  };
  return fake;
}
