import CryptoKit
import Foundation

/// The bundled synthetic archive the app shows before sign-in. Content is sealed to the phone's archive key when read,
/// and handoffs are opened with the sample destination's own key, so sample mode exercises the real envelope path.
actor SampleArchiveService: ArchiveService {
    private var archivePublicKeyBase64: String?
    private var machines: [SampleMachineRecord]
    private var sessions: [SampleSessionRecord]
    private var handoffs: [SampleHandoffRecord] = []

    init(sampleFile: SampleArchiveFile, nowMs: Int64 = Date.nowMs) {
        let minuteMs: Int64 = 60 * 1000
        machines = sampleFile.machines.map { machine in
            let privateKey = Curve25519.KeyAgreement.PrivateKey()
            return SampleMachineRecord(
                machine: machine,
                privateKey: privateKey.rawRepresentation,
                publicKey: privateKey.publicKey.rawRepresentation.base64EncodedString(),
                isSyncPaused: machine.isSyncPaused,
                lastSeenAtMs: machine.lastSeenMinutesAgo.map { nowMs - Int64($0) * minuteMs },
                createdAtMs: nowMs
            )
        }
        sessions = sampleFile.sessions.map { session in
            SampleSessionRecord(archiveSessionId: session.archiveSessionId, machineId: session.machineId, updatedAtMs: nowMs - Int64(session.updatedMinutesAgo) * minuteMs, segment: session.segment)
        }
    }

    /// The sample archive bundled with the app.
    static func bundled(in bundle: Bundle = .main) throws -> SampleArchiveService {
        guard let url = bundle.url(forResource: SampleArchiveConstants.resourceName, withExtension: SampleArchiveConstants.resourceExtension) else {
            throw CocoaError(.fileNoSuchFile)
        }
        return SampleArchiveService(sampleFile: try JSONDecoder().decode(SampleArchiveFile.self, from: Data(contentsOf: url)))
    }

    private func sealedToArchive<Value: Encodable>(_ value: Value) throws -> String {
        guard let archivePublicKeyBase64 else { throw ArchiveError(statusCode: 404, code: "SESSION_HUB_ARCHIVE_KEY_NOT_FOUND", message: "No archive key yet") }
        return try Envelope.sealJson(value, to: archivePublicKeyBase64)
    }

    private func machineIndex(_ machineId: String) throws -> Int {
        guard let index = machines.firstIndex(where: { $0.machine.machineId == machineId }) else {
            throw ArchiveError(statusCode: 404, code: "SESSION_HUB_MACHINE_NOT_FOUND", message: "Machine not found")
        }
        return index
    }

    func archivePublicKey() async throws -> String? { archivePublicKeyBase64 }

    func putArchivePublicKey(_ publicKey: String) async throws {
        guard archivePublicKeyBase64 == nil else { throw ArchiveError(statusCode: 409, code: "SESSION_HUB_ARCHIVE_KEY_EXISTS", message: "The archive already has a key") }
        archivePublicKeyBase64 = publicKey
    }

    func listMachines() async throws -> [ArchiveMachine] {
        try machines.map { record in
            ArchiveMachine(
                machineId: record.machine.machineId,
                publicKey: record.publicKey,
                sealedLabel: try sealedToArchive(MachineLabel(machineLabel: record.machine.machineLabel)),
                sealedInventory: try sealedToArchive(record.machine.checkouts),
                isSyncPaused: record.isSyncPaused,
                lastSeenAtMs: record.lastSeenAtMs,
                createdAtMs: record.createdAtMs
            )
        }
    }

    func setSyncPaused(machineId: String, isSyncPaused: Bool) async throws {
        let index = try machineIndex(machineId)
        machines[index].isSyncPaused = isSyncPaused
    }

    func removeMachine(machineId: String) async throws {
        let index = try machineIndex(machineId)
        machines.remove(at: index)
        sessions.removeAll { $0.machineId == machineId }
        handoffs.removeAll { $0.destinationMachineId == machineId }
    }

    func listSessions() async throws -> [ArchiveSession] {
        sessions.map { ArchiveSession(archiveSessionId: $0.archiveSessionId, machineId: $0.machineId, harness: $0.segment.header.harness, revision: 1, updatedAtMs: $0.updatedAtMs) }
    }

    func sessionSegments(archiveSessionId: String) async throws -> ArchiveSessionSegments {
        guard let session = sessions.first(where: { $0.archiveSessionId == archiveSessionId }) else {
            throw ArchiveError(statusCode: 404, code: "SESSION_HUB_SESSION_NOT_FOUND", message: "Session not found")
        }
        return ArchiveSessionSegments(archiveSessionId: archiveSessionId, revision: 1, segments: [ArchiveSegment(segmentIndex: 0, sealedSegment: try sealedToArchive(session.segment))])
    }

    func createHandoff(destinationMachineId: String, sealedRequest: String) async throws -> ArchiveHandoff {
        _ = try machineIndex(destinationMachineId)
        let record = SampleHandoffRecord(handoffId: UUID().uuidString.lowercased(), destinationMachineId: destinationMachineId, status: .waiting, sealedRequest: sealedRequest, createdAtMs: Date.nowMs)
        handoffs.insert(record, at: 0)
        Task { await self.runSampleDestination(handoffId: record.handoffId) }
        return try archiveHandoff(record)
    }

    func listHandoffs() async throws -> [ArchiveHandoff] {
        try handoffs.map { try archiveHandoff($0) }
    }

    private func archiveHandoff(_ record: SampleHandoffRecord) throws -> ArchiveHandoff {
        ArchiveHandoff(
            handoffId: record.handoffId,
            destinationMachineId: record.destinationMachineId,
            status: record.status,
            sealedRequest: record.sealedRequest,
            sealedResult: try record.handoffResult.map { try sealedToArchive($0) },
            createdAtMs: record.createdAtMs,
            claimedAtMs: record.claimedAtMs,
            reportedAtMs: record.reportedAtMs
        )
    }

    /// Plays the destination machine: an offline machine leaves the handoff waiting; an online one claims it, opens it
    /// with its own key, and reports the prepared session, which then appears in the archive linked to its source.
    private func runSampleDestination(handoffId: String) async {
        try? await Task.sleep(nanoseconds: SampleArchiveConstants.claimDelayNanoseconds)
        guard let index = handoffs.firstIndex(where: { $0.handoffId == handoffId }),
              let machine = machines.first(where: { $0.machine.machineId == handoffs[index].destinationMachineId }),
              Destinations.isOnline(openedMachine(machine), nowMs: Date.nowMs) else { return }
        handoffs[index].status = .preparing
        handoffs[index].claimedAtMs = Date.nowMs
        try? await Task.sleep(nanoseconds: SampleArchiveConstants.prepareDelayNanoseconds)
        guard let reportIndex = handoffs.firstIndex(where: { $0.handoffId == handoffId }) else { return }
        let handoffResult = preparedResult(sealedRequest: handoffs[reportIndex].sealedRequest, machine: machine)
        handoffs[reportIndex].status = handoffResult.status
        handoffs[reportIndex].handoffResult = handoffResult
        handoffs[reportIndex].reportedAtMs = Date.nowMs
    }

    private func openedMachine(_ record: SampleMachineRecord) -> OpenedMachine {
        OpenedMachine(machineId: record.machine.machineId, publicKey: record.publicKey, label: record.machine.machineLabel, checkouts: record.machine.checkouts, isSyncPaused: record.isSyncPaused, lastSeenAtMs: record.lastSeenAtMs)
    }

    private func preparedResult(sealedRequest: String, machine: SampleMachineRecord) -> HandoffResult {
        guard let privateKey = try? Curve25519.KeyAgreement.PrivateKey(rawRepresentation: machine.privateKey),
              let request = try? Envelope.openJson(HandoffRequest.self, from: sealedRequest, with: privateKey) else {
            return HandoffResult(status: .failed, prepared: nil, checkout: nil, failureCode: "UNREADABLE_REQUEST", message: "The handoff is not sealed to this machine's key.")
        }
        guard let checkout = Destinations.matchingCheckout(openedMachine(machine), for: request.header) else {
            return HandoffResult(status: .failed, prepared: nil, checkout: nil, failureCode: "NO_CHECKOUT", message: "No checkout of \(request.header.project.repositoryUrl ?? request.header.project.cwd) on this machine.")
        }
        let nativeSessionId = UUID().uuidString.lowercased()
        let prepared = preparedSession(request: request, cwd: checkout.cwd, nativeSessionId: nativeSessionId)
        sessions.insert(continuedSession(request: request, machineId: machine.machine.machineId, cwd: checkout.cwd, nativeSessionId: request.level == .briefed ? UUID().uuidString.lowercased() : nativeSessionId), at: 0)
        return HandoffResult(status: .started, prepared: prepared, checkout: CheckoutMatch(cwd: checkout.cwd, isOnBranch: true, hasCommit: true), failureCode: nil, message: "Ready: \(prepared.command)")
    }

    private func preparedSession(request: HandoffRequest, cwd: String, nativeSessionId: String) -> PreparedSession {
        if request.level == .briefed {
            let briefPath = "\(cwd)/.muggle-session-hub/brief.md"
            let startCommand = request.destinationHarness == .codex ? HarnessCommandConstants.codexStart : HarnessCommandConstants.claudeStart
            return PreparedSession(level: .briefed, harness: request.destinationHarness, nativeSessionId: nil, sessionPath: briefPath, command: "\(startCommand) \"\(HarnessCommandConstants.briefedPrompt) \(briefPath) and continue the work it describes.\"")
        }
        let resumeCommand = request.destinationHarness == .codex ? HarnessCommandConstants.codexResume : HarnessCommandConstants.claudeResume
        return PreparedSession(level: request.level, harness: request.destinationHarness, nativeSessionId: nativeSessionId, sessionPath: "\(cwd)/\(nativeSessionId).jsonl", command: "\(resumeCommand) \(nativeSessionId)")
    }

    private func continuedSession(request: HandoffRequest, machineId: String, cwd: String, nativeSessionId: String) -> SampleSessionRecord {
        let source = request.header
        let header = SessionHeader(
            formatVersion: source.formatVersion,
            harness: request.destinationHarness,
            nativeSessionId: nativeSessionId,
            title: source.title,
            startedAt: ISO8601DateFormatter().string(from: Date()),
            updatedAt: ISO8601DateFormatter().string(from: Date()),
            model: source.model,
            project: ProjectReference(cwd: cwd, repositoryUrl: source.project.repositoryUrl, branch: source.project.branch, lastCommit: source.project.lastCommit),
            omitted: [:],
            parentArchiveSessionId: request.sourceArchiveSessionId
        )
        let turns = request.level == .briefed ? [] : request.turns
        let segment = SessionSegment(header: header, firstTurnIndex: 0, turns: turns, firstNativeLineIndex: 0, nativeLines: [])
        return SampleSessionRecord(archiveSessionId: "sample-\(nativeSessionId)", machineId: machineId, updatedAtMs: Date.nowMs, segment: segment)
    }
}
