import SwiftUI

/// The chat read-only, tool output and sub-agent runs collapsed, with one action: Reactivate.
struct SessionDetailView: View {
    @Environment(ArchiveStore.self) private var store
    @State private var isReactivating = false
    let session: OpenedSession

    private var omittedKinds: [OmittedKind] {
        OmittedKind.allCases.filter { $0 != .harnessContext && session.header.omittedCount($0) > 0 }
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 12) {
                header
                ForEach(Array(session.turns.enumerated()), id: \.offset) { _, turn in
                    TurnView(turn: turn)
                }
                if !omittedKinds.isEmpty {
                    DisclosureGroup("Not shown") {
                        ForEach(omittedKinds, id: \.self) { kind in
                            Text("\(session.header.omittedCount(kind)) \(kind.displayName)").font(.caption)
                        }
                    }
                    .font(.footnote)
                }
            }
            .padding()
        }
        .navigationTitle(session.header.title)
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) {
            Button {
                isReactivating = true
            } label: {
                Label("Reactivate", systemImage: "arrow.uturn.forward").frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .padding()
            .accessibilityIdentifier(AccessibilityIds.reactivateButton)
        }
        .sheet(isPresented: $isReactivating) {
            ReactivateSheet(session: session)
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("\(session.header.harness.displayName) on \(store.machine(withId: session.machineId)?.label ?? "a removed machine")").font(.subheadline)
            Text([session.header.project.repositoryUrl ?? session.header.project.cwd, session.header.project.branch].compactMap { $0 }.joined(separator: " · "))
                .font(.caption)
                .foregroundStyle(.secondary)
            if let parent = store.session(withId: session.header.parentArchiveSessionId) {
                NavigationLink(value: parent.archiveSessionId) {
                    Label("Continued from \(parent.header.title) (\(parent.header.harness.displayName))", systemImage: "arrow.triangle.branch").font(.caption)
                }
            }
        }
    }
}

/// One turn; lines that record tool calls or their results fold into a collapsed group.
struct TurnView: View {
    let turn: NeutralTurn

    private var spokenText: String {
        turn.text.split(separator: "\n", omittingEmptySubsequences: false).filter { !Self.isToolLine($0) }.joined(separator: "\n")
    }

    private var toolLines: [String] {
        turn.text.split(separator: "\n").filter(Self.isToolLine).map(String.init)
    }

    private static func isToolLine(_ line: Substring) -> Bool {
        line.hasPrefix(HarnessCommandConstants.toolCallPrefix) || line.hasPrefix(HarnessCommandConstants.toolResultPrefix)
    }

    var body: some View {
        VStack(alignment: turn.role == .user ? .trailing : .leading, spacing: 6) {
            let trimmed = spokenText.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                Text(trimmed)
                    .padding(10)
                    .background(turn.role == .user ? Color.accentColor.opacity(0.15) : Color.secondary.opacity(0.1), in: RoundedRectangle(cornerRadius: 12))
                    .textSelection(.enabled)
            }
            if !toolLines.isEmpty {
                DisclosureGroup("\(toolLines.count) tool \(toolLines.count == 1 ? "record" : "records")") {
                    Text(toolLines.joined(separator: "\n")).font(.caption.monospaced()).textSelection(.enabled)
                }
                .font(.caption)
            }
        }
        .frame(maxWidth: .infinity, alignment: turn.role == .user ? .trailing : .leading)
    }
}
