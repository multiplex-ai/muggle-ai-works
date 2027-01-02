import Foundation

/// Where a session can be reactivated, and what each destination inherits.
enum Destinations {
    private static func normalizedRepository(_ repositoryUrl: String) -> String {
        var normalized = repositoryUrl.lowercased()
        if normalized.hasSuffix(".git") { normalized.removeLast(4) }
        for prefix in ["https://", "http://", "ssh://", "git@"] where normalized.hasPrefix(prefix) {
            normalized.removeFirst(prefix.count)
        }
        return normalized.replacingOccurrences(of: ":", with: "/")
    }

    /// The machine's checkout of the session's repository, or of its directory when the session had no repository.
    static func matchingCheckout(_ machine: OpenedMachine, for header: SessionHeader) -> CheckoutInventoryEntry? {
        if let repositoryUrl = header.project.repositoryUrl {
            let wanted = normalizedRepository(repositoryUrl)
            return machine.checkouts.first { normalizedRepository($0.repositoryUrl) == wanted }
        }
        return machine.checkouts.first { $0.cwd == header.project.cwd }
    }

    static func hasCheckout(_ machine: OpenedMachine, for header: SessionHeader) -> Bool {
        matchingCheckout(machine, for: header) != nil
    }

    static func isOnline(_ machine: OpenedMachine, nowMs: Int64) -> Bool {
        guard let lastSeenAtMs = machine.lastSeenAtMs else { return false }
        return nowMs - lastSeenAtMs <= DisplayConstants.onlineWindowMs
    }

    /// Every harness on every machine, online ones first, each with its fidelity options. A paused machine is still a
    /// destination: pausing stops uploads, not handoffs.
    static func destinations(for session: OpenedSession, machines: [OpenedMachine], nowMs: Int64) -> [Destination] {
        let input = FidelityOptions.input(of: session)
        let all = machines.flatMap { machine in
            Harness.allCases.map { harness in
                Destination(
                    machine: machine,
                    harness: harness,
                    isOnline: isOnline(machine, nowMs: nowMs),
                    hasCheckout: hasCheckout(machine, for: session.header),
                    options: FidelityOptions.options(for: input, destinationHarness: harness)
                )
            }
        }
        return all.sorted { left, right in
            if left.isOnline != right.isOnline { return left.isOnline }
            if left.machine.label != right.machine.label { return left.machine.label < right.machine.label }
            return left.harness.rawValue < right.harness.rawValue
        }
    }

    /// The handoff request for a destination and level, carrying the session's history and project reference.
    static func handoffRequest(for session: OpenedSession, destinationHarness: Harness, level: FidelityLevel) -> HandoffRequest {
        HandoffRequest(
            sourceArchiveSessionId: session.archiveSessionId,
            destinationHarness: destinationHarness,
            level: level,
            header: session.header,
            turns: session.turns,
            // Only Full continuation reads the native lines; the other levels leave them behind to keep the request small.
            nativeLines: level == .full ? session.nativeLines : []
        )
    }
}
