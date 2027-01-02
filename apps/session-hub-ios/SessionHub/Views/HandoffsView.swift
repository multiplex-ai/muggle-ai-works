import SwiftUI

/// Handoffs in flight: waiting for the destination, preparing, started with a link to the new session.
struct HandoffsView: View {
    @Environment(ArchiveStore.self) private var store

    var body: some View {
        List {
            if store.handoffs.isEmpty {
                ContentUnavailableView("No handoffs", systemImage: "arrow.uturn.forward", description: Text("Reactivate a session to send one."))
            }
            ForEach(store.handoffs) { handoff in
                HandoffRow(handoff: handoff)
                    .accessibilityIdentifier(AccessibilityIds.handoffRowPrefix + handoff.handoffId)
            }
        }
        .navigationTitle("Handoffs")
        .navigationDestination(for: String.self) { archiveSessionId in
            if let session = store.session(withId: archiveSessionId) {
                SessionDetailView(session: session)
            }
        }
        .refreshable { try? await store.refresh() }
    }
}

/// One handoff: what it carries, where to, and how far it got.
struct HandoffRow: View {
    @Environment(ArchiveStore.self) private var store
    let handoff: OpenedHandoff

    private var statusColor: Color {
        switch handoff.status {
        case .waiting: return .gray
        case .preparing: return .orange
        case .started: return .green
        case .failed: return .red
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(store.session(withId: handoff.summary?.sourceArchiveSessionId)?.header.title ?? "Session").font(.headline).lineLimit(1)
            Text(destinationText).font(.caption).foregroundStyle(.secondary)
            Label(handoff.status.displayName, systemImage: "circle.fill")
                .font(.subheadline)
                .foregroundStyle(statusColor)
            if let handoffResult = handoff.handoffResult {
                if let prepared = handoffResult.prepared {
                    Text(prepared.command).font(.caption.monospaced()).textSelection(.enabled)
                }
                if let checkout = handoffResult.checkout, !checkout.isOnBranch || !checkout.hasCommit {
                    Text(checkout.isOnBranch ? "The checkout lacks the session's last commit." : "The checkout is on another branch than the session was.")
                        .font(.caption)
                        .foregroundStyle(.orange)
                }
                if handoff.status == .failed {
                    Text(handoffResult.message).font(.caption).foregroundStyle(.red)
                }
            }
            if handoff.status == .started {
                if let newSession = store.preparedSession(of: handoff) {
                    NavigationLink(value: newSession.archiveSessionId) {
                        Label("Open the new session", systemImage: "arrow.right.circle").font(.subheadline)
                    }
                } else {
                    Text("The new session appears here once its machine syncs it.").font(.caption).foregroundStyle(.secondary)
                }
            }
        }
    }

    private var destinationText: String {
        let machineLabel = store.machine(withId: handoff.destinationMachineId)?.label ?? "a removed machine"
        guard let summary = handoff.summary else { return "To \(machineLabel)" }
        return "\(summary.level.displayName) to \(summary.destinationHarness.displayName) on \(machineLabel) · \(relativeTime(fromMs: handoff.createdAtMs))"
    }
}
