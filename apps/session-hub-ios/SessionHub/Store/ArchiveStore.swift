import CryptoKit
import Foundation
import Observation

/// The app's view of the archive: opens what the archive holds with the phone's key, and sends what the screens ask
/// for. Everything decrypted stays in memory on this device.
@MainActor
@Observable
final class ArchiveStore {
    private(set) var sessions: [OpenedSession] = []
    private(set) var machines: [OpenedMachine] = []
    private(set) var handoffs: [OpenedHandoff] = []
    private(set) var isSampleArchive = true
    private(set) var isLoaded = false
    private(set) var archiveKeyFingerprint = ""
    var errorMessage: String?

    private let keychain: KeychainStore
    private let userDefaults: UserDefaults
    private var service: ArchiveService?
    private var privateKey: Curve25519.KeyAgreement.PrivateKey?
    private var openedSessionsByRevision: [String: OpenedSession] = [:]
    private var refreshTask: Task<Void, Never>?

    init(keychain: KeychainStore = KeychainStore(), userDefaults: UserDefaults = .standard) {
        self.keychain = keychain
        self.userDefaults = userDefaults
    }

    /// Signs in with the stored API key, or opens the sample archive when there is none, then keeps refreshing.
    func start() async {
        do {
            let privateKey = try keychain.archivePrivateKey()
            self.privateKey = privateKey
            archiveKeyFingerprint = Envelope.fingerprint(ofPublicKey: privateKey.publicKey.rawRepresentation)
            if let apiKey = try keychain.apiKey() {
                try await connect(RemoteArchiveService(apiKey: apiKey), isSample: false)
            } else {
                try await connect(SampleArchiveService.bundled(), isSample: true)
            }
        } catch {
            errorMessage = error.localizedDescription
        }
        isLoaded = true
    }

    /// Stores the API key in the Keychain and switches to the account's archive.
    func signIn(apiKey: String) async {
        do {
            try keychain.saveApiKey(apiKey)
            try await connect(RemoteArchiveService(apiKey: apiKey), isSample: false)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func connect(_ archiveService: ArchiveService, isSample: Bool) async throws {
        guard let privateKey else { return }
        let phonePublicKey = privateKey.publicKey.rawRepresentation.base64EncodedString()
        let registeredKey = try await archiveService.archivePublicKey()
        if registeredKey == nil {
            try await archiveService.putArchivePublicKey(phonePublicKey)
        } else if registeredKey != phonePublicKey {
            throw ArchiveError(statusCode: 409, code: "SESSION_HUB_ARCHIVE_KEY_EXISTS", message: "This archive was created on another phone, whose key this phone does not hold.")
        }
        service = archiveService
        isSampleArchive = isSample
        openedSessionsByRevision = [:]
        try await refresh()
        startRefreshing(intervalSeconds: isSample ? SampleArchiveConstants.refreshIntervalSeconds : DisplayConstants.refreshIntervalSeconds)
    }

    private func startRefreshing(intervalSeconds: UInt64) {
        refreshTask?.cancel()
        refreshTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: intervalSeconds * 1_000_000_000)
                try? await self?.refresh()
            }
        }
    }

    /// Reads machines, sessions and handoffs again, opening only sessions whose revision changed.
    func refresh() async throws {
        guard let service, let privateKey else { return }
        machines = try await service.listMachines().map { try openMachine($0, with: privateKey) }
        var opened: [OpenedSession] = []
        for archiveSession in try await service.listSessions() {
            let cacheKey = "\(archiveSession.archiveSessionId)@\(archiveSession.revision)"
            if let cached = openedSessionsByRevision[cacheKey] {
                opened.append(cached)
                continue
            }
            let openedSession = try await openSession(archiveSession, segments: service.sessionSegments(archiveSessionId: archiveSession.archiveSessionId), with: privateKey)
            openedSessionsByRevision[cacheKey] = openedSession
            opened.append(openedSession)
        }
        sessions = opened
        let summaries = storedSummaries()
        handoffs = try await service.listHandoffs().map { handoff in
            OpenedHandoff(
                handoffId: handoff.handoffId,
                destinationMachineId: handoff.destinationMachineId,
                status: handoff.status,
                summary: summaries[handoff.handoffId],
                handoffResult: try handoff.sealedResult.map { try Envelope.openJson(HandoffResult.self, from: $0, with: privateKey) },
                createdAtMs: handoff.createdAtMs
            )
        }.sorted { $0.createdAtMs > $1.createdAtMs }
    }

    private func openMachine(_ machine: ArchiveMachine, with privateKey: Curve25519.KeyAgreement.PrivateKey) throws -> OpenedMachine {
        OpenedMachine(
            machineId: machine.machineId,
            publicKey: machine.publicKey,
            label: try Envelope.openJson(MachineLabel.self, from: machine.sealedLabel, with: privateKey).machineLabel,
            checkouts: try machine.sealedInventory.map { try Envelope.openJson([CheckoutInventoryEntry].self, from: $0, with: privateKey) } ?? [],
            isSyncPaused: machine.isSyncPaused,
            lastSeenAtMs: machine.lastSeenAtMs
        )
    }

    private func openSession(_ archiveSession: ArchiveSession, segments: ArchiveSessionSegments, with privateKey: Curve25519.KeyAgreement.PrivateKey) throws -> OpenedSession {
        let openedSegments = try segments.segments
            .sorted { $0.segmentIndex < $1.segmentIndex }
            .map { try Envelope.openJson(SessionSegment.self, from: $0.sealedSegment, with: privateKey) }
        guard let newestHeader = openedSegments.last?.header else {
            throw ArchiveError(statusCode: 404, code: "SESSION_HUB_SESSION_NOT_FOUND", message: "Session \(archiveSession.archiveSessionId) has no segments")
        }
        return OpenedSession(
            archiveSessionId: archiveSession.archiveSessionId,
            machineId: archiveSession.machineId,
            revision: archiveSession.revision,
            updatedAtMs: archiveSession.updatedAtMs,
            header: newestHeader,
            turns: openedSegments.flatMap(\.turns),
            nativeLines: openedSegments.flatMap(\.nativeLines)
        )
    }

    /// Seals the handoff to the destination machine's key and queues it. The archive can route it but not read it.
    func reactivate(_ session: OpenedSession, at destination: Destination, level: FidelityLevel) async {
        guard let service else { return }
        do {
            let request = Destinations.handoffRequest(for: session, destinationHarness: destination.harness, level: level)
            let sealedRequest = try Envelope.sealJson(request, to: destination.machine.publicKey)
            let created = try await service.createHandoff(destinationMachineId: destination.machine.machineId, sealedRequest: sealedRequest)
            var summaries = storedSummaries()
            summaries[created.handoffId] = HandoffSummary(sourceArchiveSessionId: session.archiveSessionId, destinationHarness: destination.harness, level: level)
            userDefaults.set(try JSONEncoder().encode(summaries), forKey: HandoffSummaryConstants.userDefaultsKey)
            try await refresh()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func storedSummaries() -> [String: HandoffSummary] {
        guard let stored = userDefaults.data(forKey: HandoffSummaryConstants.userDefaultsKey) else { return [:] }
        return (try? JSONDecoder().decode([String: HandoffSummary].self, from: stored)) ?? [:]
    }

    func setSyncPaused(_ machine: OpenedMachine, isSyncPaused: Bool) async {
        await perform { try await $0.setSyncPaused(machineId: machine.machineId, isSyncPaused: isSyncPaused) }
    }

    /// Removes the machine and deletes every session it uploaded from the archive.
    func remove(_ machine: OpenedMachine) async {
        await perform { try await $0.removeMachine(machineId: machine.machineId) }
    }

    private func perform(_ action: (ArchiveService) async throws -> Void) async {
        guard let service else { return }
        do {
            try await action(service)
            try await refresh()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func session(withId archiveSessionId: String?) -> OpenedSession? {
        sessions.first { $0.archiveSessionId == archiveSessionId }
    }

    func machine(withId machineId: String) -> OpenedMachine? {
        machines.first { $0.machineId == machineId }
    }

    /// The session a started handoff prepared, once its machine has synced it.
    func preparedSession(of handoff: OpenedHandoff) -> OpenedSession? {
        guard let prepared = handoff.handoffResult?.prepared else { return nil }
        if let nativeSessionId = prepared.nativeSessionId, let match = sessions.first(where: { $0.header.nativeSessionId == nativeSessionId }) {
            return match
        }
        return sessions.first { $0.header.parentArchiveSessionId == handoff.summary?.sourceArchiveSessionId && $0.header.harness == prepared.harness && $0.machineId == handoff.destinationMachineId }
    }

    func sessionCount(on machine: OpenedMachine) -> Int {
        sessions.filter { $0.machineId == machine.machineId }.count
    }

    /// The newest session update from a machine, the best sign of its last sync.
    func lastSyncMs(of machine: OpenedMachine) -> Int64? {
        sessions.filter { $0.machineId == machine.machineId }.map(\.updatedAtMs).max() ?? machine.lastSeenAtMs
    }
}
