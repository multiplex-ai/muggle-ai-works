import SwiftUI

/// Destinations with their online state, fidelity level and what carries over. Confirm sends the handoff.
struct ReactivateSheet: View {
    @Environment(ArchiveStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var selectedDestinationId: String?
    @State private var selectedLevel: FidelityLevel?
    @State private var isSending = false
    let session: OpenedSession

    private var destinations: [Destination] {
        Destinations.destinations(for: session, machines: store.machines, nowMs: Date.nowMs)
    }

    private var selectedDestination: Destination? {
        destinations.first { $0.id == selectedDestinationId }
    }

    private var selectedOption: FidelityOption? {
        guard let selectedDestination else { return nil }
        return selectedDestination.options.first { $0.level == selectedLevel } ?? selectedDestination.recommendedOption
    }

    var body: some View {
        NavigationStack {
            List {
                Section("Destination") {
                    if destinations.isEmpty {
                        Text("No machine is syncing yet. Turn sync on in Muggle Works on a machine first.")
                    }
                    ForEach(destinations) { destination in
                        Button {
                            selectedDestinationId = destination.id
                            selectedLevel = destination.recommendedOption?.level
                        } label: {
                            DestinationRow(destination: destination, isSelected: destination.id == selectedDestinationId)
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier(AccessibilityIds.destinationRowPrefix + destination.id)
                    }
                }
                if let selectedDestination, let selectedOption {
                    Section("Fidelity") {
                        Picker("Level", selection: Binding(get: { selectedOption.level }, set: { selectedLevel = $0 })) {
                            ForEach(selectedDestination.options, id: \.level) { option in
                                Text(option.isRecommended ? "\(option.level.displayName) (recommended)" : option.level.displayName).tag(option.level)
                            }
                        }
                        Text(selectedOption.level.explanation).font(.footnote)
                        LabeledContent("Carries over", value: selectedOption.carried.map(\.displayName).joined(separator: ", "))
                        LabeledContent("Left behind", value: selectedOption.lost.map(\.displayName).joined(separator: ", "))
                    }
                    if !selectedDestination.hasCheckout {
                        Section {
                            Label("\(selectedDestination.machine.label) has no checkout of \(session.header.project.repositoryUrl ?? session.header.project.cwd). Clone it there first, or the handoff will fail.", systemImage: "exclamationmark.triangle")
                        }
                    }
                    if !selectedDestination.isOnline {
                        Section {
                            Label("\(selectedDestination.machine.label) is offline. The handoff waits and starts when it returns.", systemImage: "clock")
                        }
                    }
                }
            }
            .navigationTitle("Reactivate")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Confirm") {
                        guard let selectedDestination, let selectedOption else { return }
                        isSending = true
                        Task {
                            await store.reactivate(session, at: selectedDestination, level: selectedOption.level)
                            isSending = false
                            dismiss()
                        }
                    }
                    .disabled(selectedOption == nil || isSending)
                    .accessibilityIdentifier(AccessibilityIds.confirmHandoffButton)
                }
            }
        }
    }
}

/// One destination: machine and harness, online state and the level it would get.
struct DestinationRow: View {
    let destination: Destination
    let isSelected: Bool

    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text("\(destination.harness.displayName) on \(destination.machine.label)").font(.body)
                HStack(spacing: 6) {
                    Circle().fill(destination.isOnline ? .green : .gray).frame(width: 8, height: 8)
                    Text(destination.isOnline ? "Online" : "Offline")
                    if let recommended = destination.recommendedOption {
                        Text("· \(recommended.level.displayName)")
                    }
                    if !destination.hasCheckout {
                        Text("· no checkout").foregroundStyle(.orange)
                    }
                }
                .font(.caption)
                .foregroundStyle(.secondary)
            }
            Spacer()
            if isSelected {
                Image(systemName: "checkmark").foregroundStyle(Color.accentColor)
            }
        }
        .contentShape(Rectangle())
    }
}
