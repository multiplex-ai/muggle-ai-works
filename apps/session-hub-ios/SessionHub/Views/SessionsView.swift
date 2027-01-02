import SwiftUI

/// Every session, newest first, with a search field and filters for harness, machine, project and state.
struct SessionsView: View {
    @Environment(ArchiveStore.self) private var store
    @State private var query = SessionQuery()

    private var results: [OpenedSession] {
        SessionSearch.results(store.sessions, query: query, nowMs: Date.nowMs)
    }

    private var projectNames: [String] {
        Array(Set(store.sessions.map { SessionSearch.projectName(of: $0.header) })).sorted()
    }

    var body: some View {
        List {
            if store.isSampleArchive {
                SampleBanner()
            }
            if results.isEmpty {
                ContentUnavailableView(store.sessions.isEmpty ? "No sessions yet" : "No matching sessions", systemImage: "bubble.left.and.bubble.right")
            }
            ForEach(results) { session in
                NavigationLink(value: session.archiveSessionId) {
                    SessionRow(session: session)
                }
                .accessibilityIdentifier(AccessibilityIds.sessionRowPrefix + session.archiveSessionId)
            }
        }
        .navigationTitle("Sessions")
        .navigationDestination(for: String.self) { archiveSessionId in
            if let session = store.session(withId: archiveSessionId) {
                SessionDetailView(session: session)
            }
        }
        .searchable(text: $query.searchText, prompt: "Search sessions")
        .accessibilityIdentifier(AccessibilityIds.sessionsSearch)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) { filterMenu }
        }
        .refreshable { try? await store.refresh() }
    }

    private var filterMenu: some View {
        Menu {
            Picker("Harness", selection: $query.harness) {
                Text("All harnesses").tag(Harness?.none)
                ForEach(Harness.allCases) { harness in Text(harness.displayName).tag(Harness?.some(harness)) }
            }
            Picker("Machine", selection: $query.machineId) {
                Text("All machines").tag(String?.none)
                ForEach(store.machines) { machine in Text(machine.label).tag(String?.some(machine.machineId)) }
            }
            Picker("Project", selection: $query.projectName) {
                Text("All projects").tag(String?.none)
                ForEach(projectNames, id: \.self) { projectName in Text(projectName).tag(String?.some(projectName)) }
            }
            Picker("State", selection: $query.activity) {
                Text("Any state").tag(SessionActivity?.none)
                ForEach(SessionActivity.allCases, id: \.self) { activity in Text(activity.displayName).tag(SessionActivity?.some(activity)) }
            }
        } label: {
            Label("Filters", systemImage: isFiltered ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease.circle")
        }
    }

    private var isFiltered: Bool {
        query.harness != nil || query.machineId != nil || query.projectName != nil || query.activity != nil
    }
}

/// One session in the list: title, where it ran, when, and its newest words.
struct SessionRow: View {
    @Environment(ArchiveStore.self) private var store
    let session: OpenedSession

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                if SessionSearch.activity(of: session, nowMs: Date.nowMs) == .live {
                    Circle().fill(.green).frame(width: 8, height: 8).accessibilityLabel("Live")
                }
                if session.header.parentArchiveSessionId != nil {
                    Image(systemName: "arrow.triangle.branch").accessibilityLabel("Reactivated")
                }
                Text(session.header.title).font(.headline).lineLimit(1)
            }
            Text("\(session.header.harness.displayName) · \(store.machine(withId: session.machineId)?.label ?? "Removed machine") · \(SessionSearch.projectName(of: session.header)) · \(relativeTime(fromMs: session.updatedAtMs))")
                .font(.caption)
                .foregroundStyle(.secondary)
            Text(SessionSearch.preview(of: session)).font(.subheadline).lineLimit(2)
        }
    }
}

/// Says the app is showing the bundled sample until the user signs in.
struct SampleBanner: View {
    var body: some View {
        Label("Sample archive. Sign in on Sources to see your own sessions.", systemImage: "info.circle")
            .font(.footnote)
            .accessibilityIdentifier(AccessibilityIds.sampleBanner)
    }
}
