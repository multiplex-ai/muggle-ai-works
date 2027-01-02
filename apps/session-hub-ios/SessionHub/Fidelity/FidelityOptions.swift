import Foundation

/// The fidelity levels offered for a session on a destination harness, the same rule Muggle Works enforces when it
/// prepares the handoff; both sides assert it against the shared `fidelity-cases.json`.
enum FidelityOptions {
    // Losses that make a rebuilt conversation misleading rather than merely plainer, so Briefed is recommended instead.
    private static let rebuildBlockingKinds: [OmittedKind] = [.subAgentRun, .attachment, .image]

    private static let omittedItemByKind: [OmittedKind: CarryOverItem] = [
        .reasoning: .reasoning,
        .subAgentRun: .subAgentRuns,
        .attachment: .attachments,
        .image: .images,
        .abandonedBranch: .abandonedBranches,
    ]

    private static func omittedItems(_ input: FidelityInput) -> [CarryOverItem] {
        OmittedKind.allCases
            .filter { (input.omitted[$0] ?? 0) > 0 }
            .compactMap { omittedItemByKind[$0] }
    }

    private static func convertedOption(_ level: FidelityLevel, _ input: FidelityInput, isRecommended: Bool) -> FidelityOption {
        var carried: [CarryOverItem] = level == .briefed ? [.transcriptReference] : [.turns]
        var lost: [CarryOverItem] = level == .briefed ? [.turns] : []
        if input.toolCallCount > 0 {
            carried.append(.toolCallsAsText)
            lost.append(.nativeToolCalls)
        }
        return FidelityOption(level: level, isRecommended: isRecommended, carried: carried, lost: lost + omittedItems(input) + [.workingFiles])
    }

    /// The options best first. Same harness: Full, when the native lines are in the archive. Another harness: Rebuilt,
    /// recommended unless the session ran sub-agents or held attachments or images. Briefed is always offered, and
    /// exactly one option is recommended. Working files are never carried.
    static func options(for input: FidelityInput, destinationHarness: Harness) -> [FidelityOption] {
        var options: [FidelityOption] = []
        if destinationHarness == input.harness {
            if input.hasNativeLines {
                // The native lines hold every record the source file held, so what other levels lose rides along.
                options.append(FidelityOption(level: .full, isRecommended: true, carried: [CarryOverItem.turns, .nativeToolCalls] + omittedItems(input), lost: [.workingFiles]))
            }
        } else {
            let isRebuildFaithful = rebuildBlockingKinds.allSatisfy { (input.omitted[$0] ?? 0) == 0 }
            options.append(convertedOption(.rebuilt, input, isRecommended: isRebuildFaithful))
        }
        let hasRecommendation = options.contains { $0.isRecommended }
        options.append(convertedOption(.briefed, input, isRecommended: !hasRecommendation))
        return options
    }

    /// The fidelity input of an opened session.
    static func input(of session: OpenedSession) -> FidelityInput {
        var omitted: [OmittedKind: Int] = [:]
        for kind in OmittedKind.allCases { omitted[kind] = session.header.omittedCount(kind) }
        return FidelityInput(harness: session.header.harness, omitted: omitted, toolCallCount: session.toolCallCount, hasNativeLines: !session.nativeLines.isEmpty)
    }
}
