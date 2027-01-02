import Foundation

/// The bundled sample archive, in plaintext: the sample service seals it to the phone's key on the fly so the app
/// reads it through the same envelope path as the real archive.
struct SampleArchiveFile: Codable {
    let machines: [SampleMachine]
    let sessions: [SampleSession]
}

/// A sample machine and when it was last seen, relative to launch.
struct SampleMachine: Codable {
    let machineId: String
    let machineLabel: String
    let checkouts: [CheckoutInventoryEntry]
    let lastSeenMinutesAgo: Int?
    let isSyncPaused: Bool
}

/// A sample session as one segment, and when it last changed, relative to launch.
struct SampleSession: Codable {
    let archiveSessionId: String
    let machineId: String
    let updatedMinutesAgo: Int
    let segment: SessionSegment
}

/// A sample machine with the private key the sample destination opens handoffs with.
struct SampleMachineRecord {
    let machine: SampleMachine
    let privateKey: Data
    let publicKey: String
    var isSyncPaused: Bool
    let lastSeenAtMs: Int64?
    let createdAtMs: Int64
}

/// A sample session held in memory.
struct SampleSessionRecord {
    let archiveSessionId: String
    let machineId: String
    let updatedAtMs: Int64
    let segment: SessionSegment
}

/// A sample handoff held in memory, with its result in plaintext until it is sealed on read.
struct SampleHandoffRecord {
    let handoffId: String
    let destinationMachineId: String
    var status: HandoffStatus
    let sealedRequest: String
    var handoffResult: HandoffResult?
    let createdAtMs: Int64
    var claimedAtMs: Int64?
    var reportedAtMs: Int64?
}
