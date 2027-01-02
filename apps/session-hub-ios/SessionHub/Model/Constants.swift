import Foundation

/// The sealed-envelope format Muggle Works and the phone share.
enum EnvelopeConstants {
    static let formatByte: UInt8 = 0x01
    static let keyBytes = 32
    static let nonceBytes = 12
    static let tagBytes = 16
    static let hkdfInfo = Data("muggle-session-hub/v1".utf8)
}

/// Where the archive lives and how the phone calls it.
enum ArchiveConstants {
    static let productionBaseUrl = URL(string: "https://promptservice.muggle-ai.com")!
    static let apiPath = "/v1/protected/session-hub"
    static let apiKeyHeader = "x-api-key"
    static let requestTimeoutSeconds: TimeInterval = 30
    static let notFoundStatusCode = 404
}

/// Keychain items the app keeps.
enum KeychainConstants {
    static let service = "ai.muggle.sessionhub"
    static let archivePrivateKeyAccount = "archive-private-key"
    static let apiKeyAccount = "muggle-api-key"
}

/// Timing of what the screens show.
enum DisplayConstants {
    /// A machine seen within this window counts as online.
    static let onlineWindowMs: Int64 = 10 * 60 * 1000
    /// A session updated within this window counts as live.
    static let liveWindowMs: Int64 = 5 * 60 * 1000
    static let refreshIntervalSeconds: UInt64 = 15
    static let sessionPreviewChars = 120
}

/// The bundled sample archive the app shows before sign-in.
enum SampleArchiveConstants {
    static let resourceName = "SampleArchive"
    static let resourceExtension = "json"
    /// Seconds the sample destination takes to pick up and then prepare a handoff.
    static let claimDelayNanoseconds: UInt64 = 1_500_000_000
    static let prepareDelayNanoseconds: UInt64 = 1_500_000_000
    static let refreshIntervalSeconds: UInt64 = 1
}

/// The commands Muggle Works reports for a prepared session, mirrored by the sample destination.
enum HarnessCommandConstants {
    static let claudeResume = "claude --resume"
    static let codexResume = "codex resume"
    static let claudeStart = "claude"
    static let codexStart = "codex"
    static let briefedPrompt = "Read the brief at"
    static let toolCallPrefix = "[tool call"
    static let toolResultPrefix = "[tool result"
}

/// Where the phone keeps what it sent in each handoff.
enum HandoffSummaryConstants {
    static let userDefaultsKey = "sessionhub.handoff-summaries"
}

/// Accessibility identifiers the simulator runs and UI tests find controls by.
enum AccessibilityIds {
    static let sessionsSearch = "sessions.search"
    static let sessionRowPrefix = "sessions.row."
    static let reactivateButton = "session.reactivate"
    static let confirmHandoffButton = "reactivate.confirm"
    static let destinationRowPrefix = "reactivate.destination."
    static let pauseSwitchPrefix = "sources.pause."
    static let removeMachinePrefix = "sources.remove."
    static let handoffRowPrefix = "handoffs.row."
    static let sampleBanner = "sample.banner"
}
