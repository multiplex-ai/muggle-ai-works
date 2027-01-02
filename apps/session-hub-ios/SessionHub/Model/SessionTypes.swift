import Foundation

/// An agent program that runs sessions.
enum Harness: String, Codable, CaseIterable, Identifiable, Hashable {
    case claudeCode = "claude-code"
    case codex = "codex"

    var id: String { rawValue }
}

/// Who spoke a turn of the neutral session form.
enum TurnRole: String, Codable, Hashable {
    case user
    case assistant
}

/// Source content the neutral form counts but never carries, in the order Muggle Works lists it.
enum OmittedKind: String, Codable, CaseIterable, Hashable {
    case reasoning = "reasoning"
    case subAgentRun = "sub-agent-run"
    case attachment = "attachment"
    case image = "image"
    case abandonedBranch = "abandoned-branch"
    case harnessContext = "harness-context"
}

/// How much of a session the destination inherits.
enum FidelityLevel: String, Codable, CaseIterable, Hashable {
    case full
    case rebuilt
    case briefed
}

/// One thing a reactivation does or does not carry to its destination.
enum CarryOverItem: String, Codable, Hashable {
    case turns = "turns"
    case nativeToolCalls = "native-tool-calls"
    case toolCallsAsText = "tool-calls-as-text"
    case reasoning = "reasoning"
    case subAgentRuns = "sub-agent-runs"
    case attachments = "attachments"
    case images = "images"
    case abandonedBranches = "abandoned-branches"
    case transcriptReference = "transcript-reference"
    case workingFiles = "working-files"
}

/// Where a handoff stands, as the archive reports it.
enum HandoffStatus: String, Codable, Hashable {
    case waiting
    case preparing
    case started
    case failed
}

/// Whether a session is still being written on its machine.
enum SessionActivity: String, CaseIterable, Hashable {
    case live
    case idle
}

/// One turn of the neutral session form.
struct NeutralTurn: Codable, Hashable {
    let role: TurnRole
    let text: String
    let timestamp: String?
    let toolCallCount: Int

    enum CodingKeys: String, CodingKey { case role, text, timestamp, toolCallCount }
}

/// The repository a session worked in: a reference only, never its files.
struct ProjectReference: Codable, Hashable {
    let cwd: String
    let repositoryUrl: String?
    let branch: String?
    let lastCommit: String?

    enum CodingKeys: String, CodingKey { case cwd, repositoryUrl, branch, lastCommit }
}

/// Everything about a session except its turns and native lines.
struct SessionHeader: Codable, Hashable {
    let formatVersion: Int
    let harness: Harness
    let nativeSessionId: String
    let title: String
    let startedAt: String?
    let updatedAt: String?
    let model: String?
    let project: ProjectReference
    let omitted: [String: Int]
    let parentArchiveSessionId: String?

    enum CodingKeys: String, CodingKey {
        case formatVersion, harness, nativeSessionId, title, startedAt, updatedAt, model, project, omitted, parentArchiveSessionId
    }

    /// How many items of one omitted kind the source held.
    func omittedCount(_ kind: OmittedKind) -> Int { omitted[kind.rawValue] ?? 0 }
}

/// Plaintext of one sealed segment, as Muggle Works uploads it.
struct SessionSegment: Codable, Hashable {
    let header: SessionHeader
    let firstTurnIndex: Int
    let turns: [NeutralTurn]
    let firstNativeLineIndex: Int
    let nativeLines: [String]
}

/// A session opened on the phone: its archive routing and its decrypted content.
struct OpenedSession: Identifiable, Hashable {
    let archiveSessionId: String
    let machineId: String
    let revision: Int
    let updatedAtMs: Int64
    let header: SessionHeader
    let turns: [NeutralTurn]
    let nativeLines: [String]

    var id: String { archiveSessionId }
    var toolCallCount: Int { turns.reduce(0) { $0 + $1.toolCallCount } }
}

/// What the fidelity choice reads from a session.
struct FidelityInput: Hashable {
    let harness: Harness
    let omitted: [OmittedKind: Int]
    let toolCallCount: Int
    let hasNativeLines: Bool
}

/// One level a session can be reactivated at, with what carries over and what is lost.
struct FidelityOption: Codable, Hashable {
    let level: FidelityLevel
    let isRecommended: Bool
    let carried: [CarryOverItem]
    let lost: [CarryOverItem]
}

/// Plaintext of a handoff, sealed by the phone to the destination machine's key.
struct HandoffRequest: Codable, Hashable {
    let sourceArchiveSessionId: String
    let destinationHarness: Harness
    let level: FidelityLevel
    let header: SessionHeader
    let turns: [NeutralTurn]
    let nativeLines: [String]
}

/// A session written into a destination harness's store.
struct PreparedSession: Codable, Hashable {
    let level: FidelityLevel
    let harness: Harness
    let nativeSessionId: String?
    let sessionPath: String
    let command: String
}

/// Where a prepared session landed in its checkout, compared with the handoff's project reference.
struct CheckoutMatch: Codable, Hashable {
    let cwd: String
    let isOnBranch: Bool
    let hasCommit: Bool
}

/// Plaintext of a handoff report, sealed by the destination machine to the archive key.
struct HandoffResult: Codable, Hashable {
    let status: HandoffStatus
    let prepared: PreparedSession?
    let checkout: CheckoutMatch?
    let failureCode: String?
    let message: String
}

/// One checkout a machine reported, sealed to the archive key.
struct CheckoutInventoryEntry: Codable, Hashable {
    let repositoryUrl: String
    let cwd: String
}

/// Plaintext of a machine's sealed label.
struct MachineLabel: Codable, Hashable {
    let machineLabel: String
}

/// A machine opened on the phone: its label, inventory and state.
struct OpenedMachine: Identifiable, Hashable {
    let machineId: String
    let publicKey: String
    let label: String
    let checkouts: [CheckoutInventoryEntry]
    let isSyncPaused: Bool
    let lastSeenAtMs: Int64?

    var id: String { machineId }
}

/// What the phone sent in a handoff, kept on the phone because the request itself is sealed to the destination.
struct HandoffSummary: Codable, Hashable {
    let sourceArchiveSessionId: String
    let destinationHarness: Harness
    let level: FidelityLevel
}

/// A handoff opened on the phone.
struct OpenedHandoff: Identifiable, Hashable {
    let handoffId: String
    let destinationMachineId: String
    let status: HandoffStatus
    let summary: HandoffSummary?
    let handoffResult: HandoffResult?
    let createdAtMs: Int64

    var id: String { handoffId }
}

/// A harness on a machine where a session can be reactivated.
struct Destination: Identifiable, Hashable {
    let machine: OpenedMachine
    let harness: Harness
    let isOnline: Bool
    let hasCheckout: Bool
    let options: [FidelityOption]

    var id: String { "\(machine.machineId)/\(harness.rawValue)" }
    var recommendedOption: FidelityOption? { options.first(where: { $0.isRecommended }) }
}

/// The Sessions screen's search text and filters.
struct SessionQuery: Hashable {
    var searchText: String = ""
    var harness: Harness?
    var machineId: String?
    var projectName: String?
    var activity: SessionActivity?
}

// Muggle Works reads a missing field as undefined, not null, so optionals are written out as explicit nulls.
extension NeutralTurn {
    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(role, forKey: .role)
        try container.encode(text, forKey: .text)
        try container.encode(timestamp, forKey: .timestamp)
        try container.encode(toolCallCount, forKey: .toolCallCount)
    }
}

extension ProjectReference {
    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(cwd, forKey: .cwd)
        try container.encode(repositoryUrl, forKey: .repositoryUrl)
        try container.encode(branch, forKey: .branch)
        try container.encode(lastCommit, forKey: .lastCommit)
    }
}

extension SessionHeader {
    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(formatVersion, forKey: .formatVersion)
        try container.encode(harness, forKey: .harness)
        try container.encode(nativeSessionId, forKey: .nativeSessionId)
        try container.encode(title, forKey: .title)
        try container.encode(startedAt, forKey: .startedAt)
        try container.encode(updatedAt, forKey: .updatedAt)
        try container.encode(model, forKey: .model)
        try container.encode(project, forKey: .project)
        try container.encode(omitted, forKey: .omitted)
        try container.encode(parentArchiveSessionId, forKey: .parentArchiveSessionId)
    }
}
