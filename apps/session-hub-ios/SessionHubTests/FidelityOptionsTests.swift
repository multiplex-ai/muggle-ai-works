import XCTest
@testable import SessionHub

final class FidelityOptionsTests: XCTestCase {
    func testMatchesEveryCaseMuggleWorksAsserts() throws {
        let cases = try TestFixtures.fidelityCases()
        XCTAssertFalse(cases.isEmpty)
        for fidelityCase in cases {
            var omitted: [OmittedKind: Int] = [:]
            for kind in OmittedKind.allCases { omitted[kind] = fidelityCase.input.omitted[kind.rawValue] ?? 0 }
            let input = FidelityInput(harness: fidelityCase.input.harness, omitted: omitted, toolCallCount: fidelityCase.input.toolCallCount, hasNativeLines: fidelityCase.input.hasNativeLines)
            XCTAssertEqual(FidelityOptions.options(for: input, destinationHarness: fidelityCase.destinationHarness), fidelityCase.expectedOptions, fidelityCase.name)
        }
    }

    func testRecommendsExactlyOneOptionAndNeverCarriesWorkingFiles() throws {
        let nowMs: Int64 = 1_800_000_000_000
        for session in try TestFixtures.openedSampleSessions(nowMs: nowMs) {
            for harness in Harness.allCases {
                let options = FidelityOptions.options(for: FidelityOptions.input(of: session), destinationHarness: harness)
                XCTAssertEqual(options.filter(\.isRecommended).count, 1, session.archiveSessionId)
                XCTAssertTrue(options.allSatisfy { $0.lost.contains(.workingFiles) && !$0.carried.contains(.workingFiles) })
                XCTAssertEqual(options.last?.level, .briefed)
            }
        }
    }
}
