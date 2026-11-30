// CocoaPods glue for the vendored GhosttyTerminal sources (not upstream code).
//
// SwiftPM generates `Bundle.module` for targets with resources; CocoaPods does
// not. GhosttyTerminal.podspec packs the same resources (localized strings,
// shell integration, terminfo) into a `GhosttyTerminal.bundle`, which this
// accessor finds next to the code or in the app's resources.

import Foundation

private final class GhosttyTerminalBundleToken {}

extension Bundle {
  static let module: Bundle = {
    let code = Bundle(for: GhosttyTerminalBundleToken.self)
    for directory in [code.resourceURL, Bundle.main.resourceURL] {
      if let url = directory?.appendingPathComponent("GhosttyTerminal.bundle"),
        let bundle = Bundle(url: url)
      {
        return bundle
      }
    }
    return code
  }()
}
