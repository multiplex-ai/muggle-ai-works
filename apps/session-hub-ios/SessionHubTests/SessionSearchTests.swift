import XCTest
@testable import SessionHub

final class SessionSearchTests: XCTestCase {
    private let nowMs: Int64 = 1_800_000_000_000

    func testListsNewestFirst() throws {
        let results = SessionSearch.results(try TestFixtures.openedSampleSessions(nowMs: nowMs), query: SessionQuery(), nowMs: nowMs)
        XCTAssertEqual(results.map(\.archiveSessionId), ["sample-codex-pelican", "sample-claude-heron", "sample-codex-release-notes", "sample-claude-flaky-test"])
    }

    func testSearchesInsideDecryptedTurnsIgnoringCaseAndRequiringEveryWord() throws {
        let sessions = try TestFixtures.openedSampleSessions(nowMs: nowMs)
        XCTAssertEqual(SessionSearch.results(sessions, query: SessionQuery(searchText: "heron-19"), nowMs: nowMs).map(\.archiveSessionId), ["sample-claude-heron"])
        XCTAssertEqual(SessionSearch.results(sessions, query: SessionQuery(searchText: "order total"), nowMs: nowMs).map(\.archiveSessionId), ["sample-claude-flaky-test"])
        XCTAssertTrue(SessionSearch.results(sessions, query: SessionQuery(searchText: "heron pelican"), nowMs: nowMs).isEmpty)
    }

    func testFiltersByHarnessMachineProjectAndState() throws {
        let sessions = try TestFixtures.openedSampleSessions(nowMs: nowMs)
        XCTAssertEqual(SessionSearch.results(sessions, query: SessionQuery(harness: .codex), nowMs: nowMs).count, 2)
        XCTAssertEqual(SessionSearch.results(sessions, query: SessionQuery(machineId: "sample-studio-mac"), nowMs: nowMs).count, 2)
        XCTAssertEqual(SessionSearch.results(sessions, query: SessionQuery(projectName: "docs-site"), nowMs: nowMs).map(\.archiveSessionId), ["sample-codex-release-notes"])
        XCTAssertEqual(SessionSearch.results(sessions, query: SessionQuery(activity: .live), nowMs: nowMs).map(\.archiveSessionId), ["sample-codex-pelican"])
    }

    func testProjectNameComesFromTheRepositoryElseTheFolder() throws {
        let session = try XCTUnwrap(TestFixtures.openedSampleSessions(nowMs: nowMs).first)
        XCTAssertEqual(SessionSearch.projectName(of: session.header), "sample-repo")
        let folderOnly = SessionHeader(formatVersion: 1, harness: .codex, nativeSessionId: "id", title: "t", startedAt: nil, updatedAt: nil, model: nil, project: ProjectReference(cwd: "C:\\code\\scratch", repositoryUrl: nil, branch: nil, lastCommit: nil), omitted: [:], parentArchiveSessionId: nil)
        XCTAssertEqual(SessionSearch.projectName(of: folderOnly), "scratch")
    }
}
