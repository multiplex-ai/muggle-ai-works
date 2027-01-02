import CryptoKit
import Foundation
import Security

/// The phone's secrets in the Keychain: the archive private key, made on this device and never sent, and the Muggle
/// API key the user signed in with. Items stay on this device only and are readable after first unlock.
struct KeychainStore: Sendable {
    let service: String

    init(service: String = KeychainConstants.service) {
        self.service = service
    }

    private func baseQuery(account: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
    }

    /// The stored bytes for an account, or nil when none are stored.
    func read(account: String) throws -> Data? {
        var query = baseQuery(account: account)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var copied: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &copied)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess else { throw KeychainError(status: status) }
        return copied as? Data
    }

    /// Stores bytes for an account, replacing what was there.
    func write(_ bytes: Data, account: String) throws {
        try delete(account: account)
        var query = baseQuery(account: account)
        query[kSecValueData as String] = bytes
        query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(query as CFDictionary, nil)
        guard status == errSecSuccess else { throw KeychainError(status: status) }
    }

    func delete(account: String) throws {
        let status = SecItemDelete(baseQuery(account: account) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw KeychainError(status: status) }
    }

    /// The archive private key, generated on this device the first time it is asked for.
    func archivePrivateKey() throws -> Curve25519.KeyAgreement.PrivateKey {
        if let stored = try read(account: KeychainConstants.archivePrivateKeyAccount) {
            return try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: stored)
        }
        let generated = Curve25519.KeyAgreement.PrivateKey()
        try write(generated.rawRepresentation, account: KeychainConstants.archivePrivateKeyAccount)
        return generated
    }

    func apiKey() throws -> String? {
        try read(account: KeychainConstants.apiKeyAccount).flatMap { String(data: $0, encoding: .utf8) }
    }

    func saveApiKey(_ apiKey: String) throws {
        try write(Data(apiKey.utf8), account: KeychainConstants.apiKeyAccount)
    }
}
