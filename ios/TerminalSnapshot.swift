import Foundation

struct TerminalSnapshot {
  private struct Entry: Decodable {
    let id: String
    let title: String
    let workspace: String
    let cwd: String
    let screen: Screen?
  }

  private struct Screen: Decodable {
    let cols: Int
    let rows: Int
    let cursorStyle: String
    let vt: String
  }

  private final class RejectRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(
      _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
      newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
      completionHandler(nil)
    }
  }

  private static let session = URLSession(configuration: .ephemeral, delegate: RejectRedirects(), delegateQueue: nil)

  let metadata: [String: Any]
  let redraw: Data

  private static func failure(_ message: String) -> NSError {
    NSError(domain: "TerminalSnapshot", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
  }

  static func load(url: String, key: String?, terminal: String) async throws -> Self {
    guard let url = URL(string: url) else { throw failure("Invalid terminal snapshot URL.") }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 8)
    if let key { request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization") }
    let (data, response) = try await session.data(for: request)
    switch (response as? HTTPURLResponse)?.statusCode {
    case 200: break
    case 401: throw failure("The Mac rejected this access key.")
    default: throw failure("The Mac service is unavailable.")
    }
    guard data.count <= 12_000_000 else { throw failure("Terminal snapshot is too large.") }
    let entries = try JSONDecoder().decode([Entry].self, from: data)
    guard let entry = entries.first(where: { $0.id == terminal }) else { throw failure("This terminal is no longer running.") }
    guard let screen = entry.screen else { throw failure("Terminal output is unavailable.") }
    guard (1...500).contains(screen.cols), (1...500).contains(screen.rows),
      screen.cols * screen.rows <= 100_000, screen.vt.utf16.count <= 2_000_000
    else { throw failure("Terminal snapshot is too large.") }
    guard let shape = ["block": 2, "underline": 4, "bar": 6][screen.cursorStyle] else {
      throw failure("Invalid terminal cursor style.")
    }
    return TerminalSnapshot(
      metadata: ["title": entry.title, "workspace": entry.workspace, "cwd": entry.cwd,
        "cols": screen.cols, "rows": screen.rows],
      redraw: Data("\u{1b}[\(shape) q\(screen.vt)\u{1b}[3J".utf8)
    )
  }
}
