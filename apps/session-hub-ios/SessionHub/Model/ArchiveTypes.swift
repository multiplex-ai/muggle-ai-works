import Foundation

/// A machine as the archive API returns it, sealed parts base64.
struct ArchiveMachine: Codable, Hashable {
    let machineId: String
    let publicKey: String
    let sealedLabel: String
    let sealedInventory: String?
    let isSyncPaused: Bool
    let lastSeenAtMs: Int64?
    let createdAtMs: Int64
}

/// An archived session's routing metadata as the archive API returns it.
struct ArchiveSession: Codable, Hashable {
    let archiveSessionId: String
    let machineId: String
    let harness: Harness
    let revision: Int
    let updatedAtMs: Int64
}

/// One sealed segment of a session.
struct ArchiveSegment: Codable, Hashable {
    let segmentIndex: Int
    let sealedSegment: String
}

/// A session's sealed segments at its current revision.
struct ArchiveSessionSegments: Codable, Hashable {
    let archiveSessionId: String
    let revision: Int
    let segments: [ArchiveSegment]
}

/// A handoff as the archive API returns it, sealed parts base64.
struct ArchiveHandoff: Codable, Hashable {
    let handoffId: String
    let destinationMachineId: String
    let status: HandoffStatus
    let sealedRequest: String
    let sealedResult: String?
    let createdAtMs: Int64
    let claimedAtMs: Int64?
    let reportedAtMs: Int64?
}

/// The archive the phone reads and writes: the account's remote archive, or the bundled sample.
protocol ArchiveService: Sendable {
    /// The archive public key the phone registered, or nil before it registered one.
    func archivePublicKey() async throws -> String?
    /// Registers the phone's archive public key; refused when the account already has one.
    func putArchivePublicKey(_ publicKey: String) async throws
    func listMachines() async throws -> [ArchiveMachine]
    func setSyncPaused(machineId: String, isSyncPaused: Bool) async throws
    /// Removes a machine and every session it uploaded.
    func removeMachine(machineId: String) async throws
    func listSessions() async throws -> [ArchiveSession]
    func sessionSegments(archiveSessionId: String) async throws -> ArchiveSessionSegments
    /// Queues a handoff for its destination machine and returns it as stored.
    func createHandoff(destinationMachineId: String, sealedRequest: String) async throws -> ArchiveHandoff
    func listHandoffs() async throws -> [ArchiveHandoff]
}

/// The archive API's error body.
struct ArchiveErrorBody: Decodable {
    let code: String?
    let message: String?
}

/// Response of `GET /machines`.
struct ArchiveMachinesBody: Decodable {
    let machines: [ArchiveMachine]
}

/// Response of `GET /sessions`.
struct ArchiveSessionsBody: Decodable {
    let sessions: [ArchiveSession]
}

/// Response of `GET /handoffs`.
struct ArchiveHandoffsBody: Decodable {
    let handoffs: [ArchiveHandoff]
}

/// Body of `PUT /archive-key` and response of `GET /archive-key`.
struct ArchiveKeyBody: Codable {
    let publicKey: String
}

/// Body of `PATCH /machines/:machineId`.
struct ArchivePauseBody: Encodable {
    let isSyncPaused: Bool
}

/// Body of `POST /handoffs`.
struct ArchiveCreateHandoffBody: Encodable {
    let destinationMachineId: String
    let sealedRequest: String
}
