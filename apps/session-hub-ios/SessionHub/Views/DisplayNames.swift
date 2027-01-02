import Foundation

extension Harness {
    var displayName: String {
        switch self {
        case .claudeCode: return "Claude Code"
        case .codex: return "Codex"
        }
    }
}

extension FidelityLevel {
    var displayName: String {
        switch self {
        case .full: return "Full continuation"
        case .rebuilt: return "Rebuilt"
        case .briefed: return "Briefed"
        }
    }

    var explanation: String {
        switch self {
        case .full: return "The session resumed as its own, same turns, same state."
        case .rebuilt: return "History converted into this harness's own session, prior turns as real turns."
        case .briefed: return "A fresh session with a written brief and the full transcript attached."
        }
    }
}

extension CarryOverItem {
    var displayName: String {
        switch self {
        case .turns: return "Turns"
        case .nativeToolCalls: return "Tool calls"
        case .toolCallsAsText: return "Tool calls as text"
        case .reasoning: return "Reasoning"
        case .subAgentRuns: return "Sub-agent runs"
        case .attachments: return "Attachments"
        case .images: return "Images"
        case .abandonedBranches: return "Abandoned branches"
        case .transcriptReference: return "Transcript as reference"
        case .workingFiles: return "Working files"
        }
    }
}

extension HandoffStatus {
    var displayName: String {
        switch self {
        case .waiting: return "Waiting for the destination"
        case .preparing: return "Preparing"
        case .started: return "Started"
        case .failed: return "Failed"
        }
    }
}

extension SessionActivity {
    var displayName: String {
        switch self {
        case .live: return "Live"
        case .idle: return "Idle"
        }
    }
}

extension OmittedKind {
    var displayName: String {
        switch self {
        case .reasoning: return "reasoning blocks"
        case .subAgentRun: return "sub-agent runs"
        case .attachment: return "attachments"
        case .image: return "images"
        case .abandonedBranch: return "abandoned branches"
        case .harnessContext: return "harness context records"
        }
    }
}

/// Relative time for an archive timestamp, e.g. "2 min ago".
func relativeTime(fromMs milliseconds: Int64?) -> String {
    guard let milliseconds else { return "never" }
    return RelativeDateTimeFormatter().localizedString(for: Date(milliseconds: milliseconds), relativeTo: Date())
}
