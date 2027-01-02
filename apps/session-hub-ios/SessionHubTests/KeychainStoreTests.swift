import XCTest
@testable import SessionHub

final class KeychainStoreTests: XCTestCase {
    private let keychain = KeychainStore(service: "ai.muggle.sessionhub.tests")

    override func tearDownWithError() throws {
        try keychain.delete(account: KeychainConstants.archivePrivateKeyAccount)
        try keychain.delete(account: KeychainConstants.apiKeyAccount)
    }

    func testGeneratesTheArchiveKeyOnceAndKeepsIt() throws {
        XCTAssertNil(try keychain.read(account: KeychainConstants.archivePrivateKeyAccount))
        let first = try keychain.archivePrivateKey()
        let second = try keychain.archivePrivateKey()
        XCTAssertEqual(first.rawRepresentation, second.rawRepresentation)
        XCTAssertEqual(try keychain.read(account: KeychainConstants.archivePrivateKeyAccount), first.rawRepresentation)
    }

    func testStoresTheApiKey() throws {
        XCTAssertNil(try keychain.apiKey())
        try keychain.saveApiKey("synthetic-api-key")
        XCTAssertEqual(try keychain.apiKey(), "synthetic-api-key")
    }
}
