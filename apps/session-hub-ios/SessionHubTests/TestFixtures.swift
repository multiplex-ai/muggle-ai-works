import CryptoKit
import Foundation
import XCTest
@testable import SessionHub

/// The shared interop vector Muggle Works writes and reads.
struct EnvelopeVector: Decodable {
    let recipientPrivateKey: String
    let recipientPublicKey: String
    let ephemeralPrivateKey: String
    let ephemeralPublicKey: String
    let nonce: String
    let plaintext: String
    let envelope: String
}

/// One case of the shared `fidelity-cases.json`.
struct FidelityCase: Decodable {
    struct Input: Decodable {
        let harness: Harness
        let omitted: [String: Int]
        let toolCallCount: Int
        let hasNativeLines: Bool
    }

    let name: String
    let input: Input
    let destinationHarness: Harness
    let expectedOptions: [FidelityOption]
}

/// The file of fidelity cases.
struct FidelityCasesFile: Decodable {
    let cases: [FidelityCase]
}

/// Loads fixtures bundled with the test target, the same files Muggle Works tests read.
enum TestFixtures {
    private final class BundleToken {}

    static func data(_ name: String, _ fileExtension: String = "json") throws -> Data {
        let bundle = Bundle(for: BundleToken.self)
        let url = try XCTUnwrap(bundle.url(forResource: name, withExtension: fileExtension), "missing fixture \(name).\(fileExtension)")
        return try Data(contentsOf: url)
    }

    static func envelopeVector() throws -> EnvelopeVector {
        try JSONDecoder().decode(EnvelopeVector.self, from: data("envelope-vector"))
    }

    static func fidelityCases() throws -> [FidelityCase] {
        try JSONDecoder().decode(FidelityCasesFile.self, from: data("fidelity-cases")).cases
    }

    static func sampleArchive() throws -> SampleArchiveFile {
        try JSONDecoder().decode(SampleArchiveFile.self, from: data("SampleArchive"))
    }

    /// The sample sessions opened as the app opens them, with fixed update times.
    static func openedSampleSessions(nowMs: Int64) throws -> [OpenedSession] {
        try sampleArchive().sessions.map { sample in
            OpenedSession(
                archiveSessionId: sample.archiveSessionId,
                machineId: sample.machineId,
                revision: 1,
                updatedAtMs: nowMs - Int64(sample.updatedMinutesAgo) * 60_000,
                header: sample.segment.header,
                turns: sample.segment.turns,
                nativeLines: sample.segment.nativeLines
            )
        }
    }

    static func openedSampleMachines(nowMs: Int64) throws -> [OpenedMachine] {
        try sampleArchive().machines.map { sample in
            OpenedMachine(
                machineId: sample.machineId,
                publicKey: Curve25519.KeyAgreement.PrivateKey().publicKey.rawRepresentation.base64EncodedString(),
                label: sample.machineLabel,
                checkouts: sample.checkouts,
                isSyncPaused: sample.isSyncPaused,
                lastSeenAtMs: sample.lastSeenMinutesAgo.map { nowMs - Int64($0) * 60_000 }
            )
        }
    }
}
