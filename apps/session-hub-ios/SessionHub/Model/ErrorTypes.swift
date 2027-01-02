import Foundation
import Security

/// Why an envelope could not be opened.
enum EnvelopeError: Error, Equatable {
    case notAnEnvelope
    case notBase64
}

/// Why a Keychain call failed.
struct KeychainError: Error, Equatable {
    let status: OSStatus
}

/// Why an archive call failed, by the error code the API returned.
struct ArchiveError: Error, Hashable, LocalizedError {
    let statusCode: Int
    let code: String?
    let message: String

    var errorDescription: String? { message }
}
