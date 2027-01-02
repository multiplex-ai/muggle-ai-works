import CryptoKit
import XCTest
@testable import SessionHub

final class SampleArchiveTests: XCTestCase {
    private func waitForStatus(_ service: SampleArchiveService, handoffId: String, _ status: HandoffStatus) async throws -> ArchiveHandoff {
        for _ in 0..<40 {
            if let handoff = try await service.listHandoffs().first(where: { $0.handoffId == handoffId }), handoff.status == status { return handoff }
            try await Task.sleep(nanoseconds: 250_000_000)
        }
        XCTFail("handoff never reached \(status)")
        throw CancellationError()
    }

    func testServesContentSealedOnlyToThePhoneKey() async throws {
        let phoneKey = Curve25519.KeyAgreement.PrivateKey()
        let service = SampleArchiveService(sampleFile: try TestFixtures.sampleArchive())
        try await service.putArchivePublicKey(phoneKey.publicKey.rawRepresentation.base64EncodedString())
        let sessions = try await service.listSessions()
        XCTAssertEqual(sessions.count, 4)
        let segments = try await service.sessionSegments(archiveSessionId: "sample-claude-heron")
        let sealed = try XCTUnwrap(segments.segments.first?.sealedSegment)
        XCTAssertFalse(String(decoding: try XCTUnwrap(Data(base64Encoded: sealed)), as: UTF8.self).contains("HERON"))
        let opened = try Envelope.openJson(SessionSegment.self, from: sealed, with: phoneKey)
        XCTAssertTrue(opened.turns.contains { $0.text.contains("HERON-19") })
        XCTAssertThrowsError(try Envelope.openJson(SessionSegment.self, from: sealed, with: Curve25519.KeyAgreement.PrivateKey()))
    }

    func testHandoffToAnOnlineMachineStartsAndLinksTheNewSession() async throws {
        let phoneKey = Curve25519.KeyAgreement.PrivateKey()
        let service = SampleArchiveService(sampleFile: try TestFixtures.sampleArchive())
        try await service.putArchivePublicKey(phoneKey.publicKey.rawRepresentation.base64EncodedString())
        let machines = try await service.listMachines()
        let studio = try XCTUnwrap(machines.first { $0.machineId == "sample-studio-mac" })
        let heronSegments = try await service.sessionSegments(archiveSessionId: "sample-claude-heron")
        let segment = try Envelope.openJson(SessionSegment.self, from: try XCTUnwrap(heronSegments.segments.first?.sealedSegment), with: phoneKey)
        let request = HandoffRequest(sourceArchiveSessionId: "sample-claude-heron", destinationHarness: .codex, level: .rebuilt, header: segment.header, turns: segment.turns, nativeLines: [])
        let created = try await service.createHandoff(destinationMachineId: studio.machineId, sealedRequest: try Envelope.sealJson(request, to: studio.publicKey))
        XCTAssertEqual(created.status, .waiting)
        let started = try await waitForStatus(service, handoffId: created.handoffId, .started)
        let handoffResult = try Envelope.openJson(HandoffResult.self, from: try XCTUnwrap(started.sealedResult), with: phoneKey)
        let prepared = try XCTUnwrap(handoffResult.prepared)
        XCTAssertTrue(prepared.command.hasPrefix("codex resume "))
        let newSessionId = try XCTUnwrap(prepared.nativeSessionId)
        var linkedParent: String?
        for archiveSession in try await service.listSessions() {
            let stored = try await service.sessionSegments(archiveSessionId: archiveSession.archiveSessionId)
            let header = try Envelope.openJson(SessionSegment.self, from: try XCTUnwrap(stored.segments.first?.sealedSegment), with: phoneKey).header
            if header.nativeSessionId == newSessionId { linkedParent = header.parentArchiveSessionId }
        }
        XCTAssertEqual(linkedParent, "sample-claude-heron")
    }

    func testHandoffSealedToAnotherKeyFails() async throws {
        let phoneKey = Curve25519.KeyAgreement.PrivateKey()
        let service = SampleArchiveService(sampleFile: try TestFixtures.sampleArchive())
        try await service.putArchivePublicKey(phoneKey.publicKey.rawRepresentation.base64EncodedString())
        let sealedToStranger = try Envelope.sealJson(MachineLabel(machineLabel: "not a request"), to: Curve25519.KeyAgreement.PrivateKey().publicKey.rawRepresentation.base64EncodedString())
        let created = try await service.createHandoff(destinationMachineId: "sample-studio-mac", sealedRequest: sealedToStranger)
        let failed = try await waitForStatus(service, handoffId: created.handoffId, .failed)
        XCTAssertEqual(try Envelope.openJson(HandoffResult.self, from: try XCTUnwrap(failed.sealedResult), with: phoneKey).failureCode, "UNREADABLE_REQUEST")
    }

    func testRemovingAMachineDeletesItsSessions() async throws {
        let service = SampleArchiveService(sampleFile: try TestFixtures.sampleArchive())
        try await service.removeMachine(machineId: "sample-studio-mac")
        let remaining = try await service.listSessions()
        XCTAssertFalse(remaining.contains { $0.machineId == "sample-studio-mac" })
        XCTAssertEqual(remaining.count, 2)
    }

    func testPausingAMachineIsReportedBack() async throws {
        let phoneKey = Curve25519.KeyAgreement.PrivateKey()
        let service = SampleArchiveService(sampleFile: try TestFixtures.sampleArchive())
        try await service.putArchivePublicKey(phoneKey.publicKey.rawRepresentation.base64EncodedString())
        try await service.setSyncPaused(machineId: "sample-build-pc", isSyncPaused: true)
        let machines = try await service.listMachines()
        XCTAssertEqual(machines.first { $0.machineId == "sample-build-pc" }?.isSyncPaused, true)
    }
}
