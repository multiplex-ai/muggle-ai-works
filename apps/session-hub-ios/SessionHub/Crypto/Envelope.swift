import CryptoKit
import Foundation

/// The sealed envelope Muggle Works writes: X25519 with a fresh ephemeral key, HKDF-SHA256 over the shared secret
/// (salt ephemeral ‖ recipient public key), then AES-256-GCM.
///
/// Output shape: `0x01 ‖ ephemeral public key (32) ‖ nonce (12) ‖ ciphertext ‖ tag (16)`.
enum Envelope {
    private static var headerBytes: Int { 1 + EnvelopeConstants.keyBytes + EnvelopeConstants.nonceBytes }

    private static func envelopeKey(sharedSecret: SharedSecret, ephemeralPublicKey: Data, recipientPublicKey: Data) -> SymmetricKey {
        sharedSecret.hkdfDerivedSymmetricKey(
            using: SHA256.self,
            salt: ephemeralPublicKey + recipientPublicKey,
            sharedInfo: EnvelopeConstants.hkdfInfo,
            outputByteCount: EnvelopeConstants.keyBytes
        )
    }

    /// Seals a plaintext so only the holder of the recipient's private key can open it.
    ///
    /// - Parameters:
    ///   - ephemeralPrivateKey: Fixed only by the interop test; a fresh key otherwise.
    ///   - nonce: Fixed only by the interop test; a fresh nonce otherwise.
    static func seal(
        _ plaintext: Data,
        to recipientPublicKey: Data,
        ephemeralPrivateKey: Curve25519.KeyAgreement.PrivateKey = Curve25519.KeyAgreement.PrivateKey(),
        nonce: AES.GCM.Nonce = AES.GCM.Nonce()
    ) throws -> Data {
        let recipientKey = try Curve25519.KeyAgreement.PublicKey(rawRepresentation: recipientPublicKey)
        let ephemeralPublicKey = ephemeralPrivateKey.publicKey.rawRepresentation
        let sharedSecret = try ephemeralPrivateKey.sharedSecretFromKeyAgreement(with: recipientKey)
        let key = envelopeKey(sharedSecret: sharedSecret, ephemeralPublicKey: ephemeralPublicKey, recipientPublicKey: recipientPublicKey)
        let sealedBox = try AES.GCM.seal(plaintext, using: key, nonce: nonce)
        var envelope = Data([EnvelopeConstants.formatByte])
        envelope.append(ephemeralPublicKey)
        envelope.append(nonce.withUnsafeBytes { Data($0) })
        envelope.append(sealedBox.ciphertext)
        envelope.append(sealedBox.tag)
        return envelope
    }

    /// Opens an envelope sealed to the given private key.
    /// - Throws: `EnvelopeError.notAnEnvelope` when malformed or of another format; a CryptoKit error when sealed to another key.
    static func open(_ envelope: Data, with privateKey: Curve25519.KeyAgreement.PrivateKey) throws -> Data {
        let bytes = [UInt8](envelope)
        guard bytes.count >= headerBytes + EnvelopeConstants.tagBytes, bytes[0] == EnvelopeConstants.formatByte else {
            throw EnvelopeError.notAnEnvelope
        }
        let ephemeralPublicKey = Data(bytes[1..<(1 + EnvelopeConstants.keyBytes)])
        let nonce = try AES.GCM.Nonce(data: Data(bytes[(1 + EnvelopeConstants.keyBytes)..<headerBytes]))
        let ciphertext = Data(bytes[headerBytes..<(bytes.count - EnvelopeConstants.tagBytes)])
        let tag = Data(bytes[(bytes.count - EnvelopeConstants.tagBytes)...])
        let sharedSecret = try privateKey.sharedSecretFromKeyAgreement(with: Curve25519.KeyAgreement.PublicKey(rawRepresentation: ephemeralPublicKey))
        let key = envelopeKey(sharedSecret: sharedSecret, ephemeralPublicKey: ephemeralPublicKey, recipientPublicKey: privateKey.publicKey.rawRepresentation)
        return try AES.GCM.open(AES.GCM.SealedBox(nonce: nonce, ciphertext: ciphertext, tag: tag), using: key)
    }

    /// Seals a value as JSON and returns the envelope as base64, the form the archive stores and moves.
    static func sealJson<Value: Encodable>(_ value: Value, to recipientPublicKeyBase64: String) throws -> String {
        guard let recipientPublicKey = Data(base64Encoded: recipientPublicKeyBase64) else { throw EnvelopeError.notBase64 }
        return try seal(JSONEncoder().encode(value), to: recipientPublicKey).base64EncodedString()
    }

    /// Opens a base64 envelope holding JSON.
    static func openJson<Value: Decodable>(_ type: Value.Type, from sealedBase64: String, with privateKey: Curve25519.KeyAgreement.PrivateKey) throws -> Value {
        guard let envelope = Data(base64Encoded: sealedBase64) else { throw EnvelopeError.notBase64 }
        return try JSONDecoder().decode(type, from: open(envelope, with: privateKey))
    }

    /// Short fingerprint of a public key, the same one Muggle Works prints, so the user can compare the two.
    ///
    /// Output shape: `"c1a7-46d6-a8ca"`.
    static func fingerprint(ofPublicKey publicKey: Data) -> String {
        let hex = publicKey.prefix(6).map { String(format: "%02x", $0) }.joined()
        return stride(from: 0, to: hex.count, by: 4).map { offset -> String in
            let start = hex.index(hex.startIndex, offsetBy: offset)
            return String(hex[start..<hex.index(start, offsetBy: 4)])
        }.joined(separator: "-")
    }
}
