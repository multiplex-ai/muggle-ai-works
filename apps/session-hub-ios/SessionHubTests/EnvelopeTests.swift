import CryptoKit
import XCTest
@testable import SessionHub

final class EnvelopeTests: XCTestCase {
    func testOpensTheEnvelopeMuggleWorksSealed() throws {
        let vector = try TestFixtures.envelopeVector()
        let privateKey = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: XCTUnwrap(Data(base64Encoded: vector.recipientPrivateKey)))
        let opened = try Envelope.open(XCTUnwrap(Data(base64Encoded: vector.envelope)), with: privateKey)
        XCTAssertEqual(String(decoding: opened, as: UTF8.self), vector.plaintext)
    }

    func testSealsTheSameBytesAsMuggleWorksForTheSameEphemeralKeyAndNonce() throws {
        let vector = try TestFixtures.envelopeVector()
        let ephemeralKey = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: XCTUnwrap(Data(base64Encoded: vector.ephemeralPrivateKey)))
        XCTAssertEqual(ephemeralKey.publicKey.rawRepresentation.base64EncodedString(), vector.ephemeralPublicKey)
        let nonce = try AES.GCM.Nonce(data: XCTUnwrap(Data(base64Encoded: vector.nonce)))
        let sealed = try Envelope.seal(Data(vector.plaintext.utf8), to: XCTUnwrap(Data(base64Encoded: vector.recipientPublicKey)), ephemeralPrivateKey: ephemeralKey, nonce: nonce)
        XCTAssertEqual(sealed.base64EncodedString(), vector.envelope)
    }

    func testRoundTripsJsonAndRefusesAnotherKey() throws {
        let recipient = Curve25519.KeyAgreement.PrivateKey()
        let label = MachineLabel(machineLabel: "Studio Mac")
        let sealed = try Envelope.sealJson(label, to: recipient.publicKey.rawRepresentation.base64EncodedString())
        XCTAssertEqual(try Envelope.openJson(MachineLabel.self, from: sealed, with: recipient), label)
        XCTAssertThrowsError(try Envelope.openJson(MachineLabel.self, from: sealed, with: Curve25519.KeyAgreement.PrivateKey()))
    }

    func testRefusesWhatIsNotAnEnvelope() {
        XCTAssertThrowsError(try Envelope.open(Data([0x02, 0x00]), with: Curve25519.KeyAgreement.PrivateKey())) { error in
            XCTAssertEqual(error as? EnvelopeError, .notAnEnvelope)
        }
    }

    func testFingerprintMatchesMuggleWorksFormat() throws {
        let vector = try TestFixtures.envelopeVector()
        let fingerprint = Envelope.fingerprint(ofPublicKey: try XCTUnwrap(Data(base64Encoded: vector.recipientPublicKey)))
        XCTAssertEqual(fingerprint, "0abb-c9cc-5727")
    }
}
