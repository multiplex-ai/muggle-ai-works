import SwiftUI

/// Session Hub: browse, search and reactivate every archived agent session.
@main
struct SessionHubApp: App {
    @State private var store = ArchiveStore()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .task { await store.start() }
        }
    }
}

/// The three tabs; Session and Reactivate open from Sessions.
struct RootView: View {
    @Environment(ArchiveStore.self) private var store

    var body: some View {
        @Bindable var bindableStore = store
        TabView {
            NavigationStack { SessionsView() }
                .tabItem { Label("Sessions", systemImage: "bubble.left.and.bubble.right") }
            NavigationStack { HandoffsView() }
                .tabItem { Label("Handoffs", systemImage: "arrow.uturn.forward") }
            NavigationStack { SourcesView() }
                .tabItem { Label("Sources", systemImage: "desktopcomputer") }
        }
        .overlay {
            if !store.isLoaded { ProgressView() }
        }
        .alert("Something went wrong", isPresented: Binding(get: { bindableStore.errorMessage != nil }, set: { if !$0 { bindableStore.errorMessage = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(store.errorMessage ?? "")
        }
    }
}
