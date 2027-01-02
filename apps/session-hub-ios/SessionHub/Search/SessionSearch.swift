import Foundation

/// Search and filtering over sessions already decrypted on the phone; nothing is sent to the archive to search.
enum SessionSearch {
    private static let compareOptions: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive]

    /// The short project name a session worked in: the repository name, else the last folder of its directory.
    ///
    /// Output shape: `"sample-repo"`.
    static func projectName(of header: SessionHeader) -> String {
        if let repositoryUrl = header.project.repositoryUrl, let lastPart = repositoryUrl.split(whereSeparator: { $0 == "/" || $0 == ":" }).last {
            return lastPart.hasSuffix(".git") ? String(lastPart.dropLast(4)) : String(lastPart)
        }
        let folders = header.project.cwd.split(whereSeparator: { $0 == "/" || $0 == "\\" })
        return folders.last.map(String.init) ?? header.project.cwd
    }

    /// Live while the machine wrote to the session recently.
    static func activity(of session: OpenedSession, nowMs: Int64) -> SessionActivity {
        nowMs - session.updatedAtMs <= DisplayConstants.liveWindowMs ? .live : .idle
    }

    private static func searchableText(of session: OpenedSession) -> [String] {
        [session.header.title, session.header.project.cwd, session.header.project.repositoryUrl ?? "", session.header.project.branch ?? ""]
            + session.turns.map(\.text)
    }

    /// Whether every word of the search text appears somewhere in the session.
    static func matchesSearch(_ session: OpenedSession, searchText: String) -> Bool {
        let words = searchText.split(whereSeparator: \.isWhitespace).map(String.init)
        if words.isEmpty { return true }
        let haystack = searchableText(of: session)
        return words.allSatisfy { word in haystack.contains { $0.range(of: word, options: compareOptions) != nil } }
    }

    /// The sessions matching the query, newest first.
    static func results(_ sessions: [OpenedSession], query: SessionQuery, nowMs: Int64) -> [OpenedSession] {
        sessions
            .filter { query.harness == nil || $0.header.harness == query.harness }
            .filter { query.machineId == nil || $0.machineId == query.machineId }
            .filter { query.projectName == nil || projectName(of: $0.header) == query.projectName }
            .filter { query.activity == nil || activity(of: $0, nowMs: nowMs) == query.activity }
            .filter { matchesSearch($0, searchText: query.searchText) }
            .sorted { $0.updatedAtMs > $1.updatedAtMs }
    }

    /// The first words of the newest turn, for a session's row.
    static func preview(of session: OpenedSession) -> String {
        let newestText = session.turns.last?.text ?? ""
        let singleLine = newestText.replacingOccurrences(of: "\n", with: " ")
        return singleLine.count > DisplayConstants.sessionPreviewChars ? String(singleLine.prefix(DisplayConstants.sessionPreviewChars)) + "…" : singleLine
    }
}
