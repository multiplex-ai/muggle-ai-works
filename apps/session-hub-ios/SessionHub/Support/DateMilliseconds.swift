import Foundation

extension Date {
    /// Milliseconds since 1970, the clock the archive API uses.
    static var nowMs: Int64 { Int64(Date().timeIntervalSince1970 * 1000) }

    /// The date of an archive timestamp in milliseconds.
    init(milliseconds: Int64) {
        self.init(timeIntervalSince1970: TimeInterval(milliseconds) / 1000)
    }
}
