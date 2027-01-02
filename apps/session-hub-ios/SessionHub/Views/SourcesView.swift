import SwiftUI

/// Machines and harnesses connected, last sync, session count, a switch to pause a machine, and removal that also
/// deletes that machine's sessions from the archive.
struct SourcesView: View {
    @Environment(ArchiveStore.self) private var store
    @State private var machinePendingRemoval: OpenedMachine?
    @State private var apiKeyEntry = ""

    var body: some View {
        List {
            Section("Machines") {
                if store.machines.isEmpty {
                    Text("No machine is syncing. Run `muggle session-hub enable` on a machine to turn it on.")
                }
                ForEach(store.machines) { machine in
                    MachineRow(machine: machine) { machinePendingRemoval = machine }
                }
            }
            Section("Harnesses") {
                ForEach(Harness.allCases) { harness in
                    LabeledContent(harness.displayName, value: "\(store.sessions.filter { $0.header.harness == harness }.count) sessions")
                }
            }
            Section {
                LabeledContent("Archive key", value: store.archiveKeyFingerprint)
                if store.isSampleArchive {
                    SecureField("Muggle API key", text: $apiKeyEntry)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Button("Sign in") {
                        let enteredKey = apiKeyEntry
                        apiKeyEntry = ""
                        Task { await store.signIn(apiKey: enteredKey) }
                    }
                    .disabled(apiKeyEntry.isEmpty)
                } else {
                    Text("Signed in. Compare the archive key with what `muggle session-hub status` prints on each machine.").font(.footnote)
                }
            } header: {
                Text("Account")
            } footer: {
                Text("The archive key was made on this phone and stays in its Keychain. The archive holds only content sealed to it.")
            }
        }
        .navigationTitle("Sources")
        .confirmationDialog(
            "Remove \(machinePendingRemoval?.label ?? "")?",
            isPresented: Binding(get: { machinePendingRemoval != nil }, set: { if !$0 { machinePendingRemoval = nil } }),
            titleVisibility: .visible
        ) {
            Button("Remove and delete its sessions", role: .destructive) {
                guard let machine = machinePendingRemoval else { return }
                Task { await store.remove(machine) }
            }
        } message: {
            Text("This deletes \(machinePendingRemoval.map { store.sessionCount(on: $0) } ?? 0) sessions from the archive. The originals stay on the machine.")
        }
        .refreshable { try? await store.refresh() }
    }
}

/// One machine: label, last sync, session count, the pause switch and removal.
struct MachineRow: View {
    @Environment(ArchiveStore.self) private var store
    let machine: OpenedMachine
    let onRemove: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(machine.label).font(.headline)
                Spacer()
                Circle().fill(Destinations.isOnline(machine, nowMs: Date.nowMs) ? .green : .gray).frame(width: 8, height: 8)
            }
            Text("Last sync \(relativeTime(fromMs: store.lastSyncMs(of: machine))) · \(store.sessionCount(on: machine)) sessions")
                .font(.caption)
                .foregroundStyle(.secondary)
            Toggle("Sync", isOn: Binding(get: { !machine.isSyncPaused }, set: { isOn in Task { await store.setSyncPaused(machine, isSyncPaused: !isOn) } }))
                .accessibilityIdentifier(AccessibilityIds.pauseSwitchPrefix + machine.machineId)
            Button("Remove machine", role: .destructive, action: onRemove)
                .accessibilityIdentifier(AccessibilityIds.removeMachinePrefix + machine.machineId)
        }
        .buttonStyle(.borderless)
    }
}
