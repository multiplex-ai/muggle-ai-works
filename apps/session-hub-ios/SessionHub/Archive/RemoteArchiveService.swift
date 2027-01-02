import Foundation

/// The account's archive over HTTPS, signed in with a Muggle API key.
struct RemoteArchiveService: ArchiveService {
    let baseUrl: URL
    let apiKey: String
    let urlSession: URLSession

    init(apiKey: String, baseUrl: URL = ArchiveConstants.productionBaseUrl, urlSession: URLSession = .shared) {
        self.apiKey = apiKey
        self.baseUrl = baseUrl
        self.urlSession = urlSession
    }

    private func request(_ method: String, _ path: String, body: Encodable? = nil) throws -> URLRequest {
        var request = URLRequest(url: baseUrl.appendingPathComponent(ArchiveConstants.apiPath + path), timeoutInterval: ArchiveConstants.requestTimeoutSeconds)
        request.httpMethod = method
        request.setValue(apiKey, forHTTPHeaderField: ArchiveConstants.apiKeyHeader)
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(body)
        }
        return request
    }

    @discardableResult
    private func send(_ request: URLRequest) async throws -> Data {
        let (body, response) = try await urlSession.data(for: request)
        let statusCode = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(statusCode) else {
            let errorBody = try? JSONDecoder().decode(ArchiveErrorBody.self, from: body)
            throw ArchiveError(statusCode: statusCode, code: errorBody?.code, message: errorBody?.message ?? HTTPURLResponse.localizedString(forStatusCode: statusCode))
        }
        return body
    }

    private func fetch<Body: Decodable>(_ type: Body.Type, _ path: String) async throws -> Body {
        try await JSONDecoder().decode(type, from: send(request("GET", path)))
    }

    func archivePublicKey() async throws -> String? {
        do {
            return try await fetch(ArchiveKeyBody.self, "/archive-key").publicKey
        } catch let error as ArchiveError where error.statusCode == ArchiveConstants.notFoundStatusCode {
            return nil
        }
    }

    func putArchivePublicKey(_ publicKey: String) async throws {
        try await send(request("PUT", "/archive-key", body: ArchiveKeyBody(publicKey: publicKey)))
    }

    func listMachines() async throws -> [ArchiveMachine] {
        try await fetch(ArchiveMachinesBody.self, "/machines").machines
    }

    func setSyncPaused(machineId: String, isSyncPaused: Bool) async throws {
        try await send(request("PATCH", "/machines/\(machineId)", body: ArchivePauseBody(isSyncPaused: isSyncPaused)))
    }

    func removeMachine(machineId: String) async throws {
        try await send(request("DELETE", "/machines/\(machineId)"))
    }

    func listSessions() async throws -> [ArchiveSession] {
        try await fetch(ArchiveSessionsBody.self, "/sessions").sessions
    }

    func sessionSegments(archiveSessionId: String) async throws -> ArchiveSessionSegments {
        try await fetch(ArchiveSessionSegments.self, "/sessions/\(archiveSessionId)/segments")
    }

    func createHandoff(destinationMachineId: String, sealedRequest: String) async throws -> ArchiveHandoff {
        let body = ArchiveCreateHandoffBody(destinationMachineId: destinationMachineId, sealedRequest: sealedRequest)
        return try await JSONDecoder().decode(ArchiveHandoff.self, from: send(request("POST", "/handoffs", body: body)))
    }

    func listHandoffs() async throws -> [ArchiveHandoff] {
        try await fetch(ArchiveHandoffsBody.self, "/handoffs").handoffs
    }
}
