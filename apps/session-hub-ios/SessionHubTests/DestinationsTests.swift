import XCTest
@testable import SessionHub

final class DestinationsTests: XCTestCase {
    private let nowMs: Int64 = 1_800_000_000_000

    func testListsEveryHarnessOnEveryMachineOnlineFirstWithCheckoutState() throws {
        let session = try XCTUnwrap(TestFixtures.openedSampleSessions(nowMs: nowMs).first { $0.archiveSessionId == "sample-claude-heron" })
        let destinations = Destinations.destinations(for: session, machines: try TestFixtures.openedSampleMachines(nowMs: nowMs), nowMs: nowMs)
        XCTAssertEqual(destinations.count, 6)
        XCTAssertEqual(destinations.prefix(4).allSatisfy(\.isOnline), true)
        XCTAssertEqual(destinations.last?.isOnline, false)
        let codexOnStudio = try XCTUnwrap(destinations.first { $0.machine.machineId == "sample-studio-mac" && $0.harness == .codex })
        XCTAssertTrue(codexOnStudio.hasCheckout)
        XCTAssertEqual(codexOnStudio.recommendedOption?.level, .briefed, "sub-agent runs and attachments make Briefed the recommendation")
        let laptop = try XCTUnwrap(destinations.first { $0.machine.machineId == "sample-travel-laptop" })
        XCTAssertFalse(laptop.hasCheckout)
    }

    func testOnlyFullContinuationCarriesNativeLines() throws {
        let session = try XCTUnwrap(TestFixtures.openedSampleSessions(nowMs: nowMs).first { $0.archiveSessionId == "sample-codex-pelican" })
        XCTAssertFalse(session.nativeLines.isEmpty)
        XCTAssertEqual(Destinations.handoffRequest(for: session, destinationHarness: .codex, level: .full).nativeLines, session.nativeLines)
        XCTAssertTrue(Destinations.handoffRequest(for: session, destinationHarness: .claudeCode, level: .rebuilt).nativeLines.isEmpty)
    }

    func testHandoffRequestWritesMissingValuesAsNull() throws {
        let session = try XCTUnwrap(TestFixtures.openedSampleSessions(nowMs: nowMs).first)
        let encoded = try JSONEncoder().encode(Destinations.handoffRequest(for: session, destinationHarness: .claudeCode, level: .rebuilt))
        let header = try XCTUnwrap((JSONSerialization.jsonObject(with: encoded) as? [String: Any])?["header"] as? [String: Any])
        XCTAssertTrue(header["parentArchiveSessionId"] is NSNull)
        XCTAssertTrue(header.keys.contains("startedAt"))
    }
}
