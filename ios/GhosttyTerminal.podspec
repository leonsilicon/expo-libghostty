# Vendored from https://github.com/Lakr233/libghostty-spm (MIT) — see ios/vendor/README.md.
# Swift wrapper layer: native terminal views, input/IME handling, display link.
require 'json'

manifest = JSON.parse(File.read(File.join(__dir__, '..', 'vendor-manifest.json')))

Pod::Spec.new do |s|
  s.name    = 'GhosttyTerminal'
  s.version = manifest['libghostty-spm']['tag']
  s.summary = 'Ghostty-powered native terminal view (vendored by expo-libghostty).'
  s.author  = { 'Lakr233' => 'https://github.com/Lakr233' }
  s.homepage = 'https://github.com/Lakr233/libghostty-spm'
  s.license  = { :type => 'MIT', :file => 'vendor/LICENSE-libghostty-spm.txt' }
  s.source   = { :git => 'https://github.com/leonsilicon/expo-libghostty.git' }
  s.static_framework = true

  s.ios.deployment_target = '15.1'
  s.swift_version = '6.0'
  # Upstream builds every target with these Swift 6.2 upcoming features (Package.swift).
  s.pod_target_xcconfig = {
    'OTHER_SWIFT_FLAGS' => '$(inherited) -enable-upcoming-feature NonisolatedNonsendingByDefault -enable-upcoming-feature InferIsolatedConformances -enable-upcoming-feature MemberImportVisibility -enable-upcoming-feature ExistentialAny',
  }

  s.dependency 'GhosttyKit'
  s.dependency 'DisplayLink'

  # shims/ holds CocoaPods-only glue: SwiftPM's Bundle.module accessor.
  s.source_files = 'vendor/GhosttyTerminal/**/*.swift', 'shims/GhosttyTerminal/**/*.swift'
  # The SwiftPM target's resources (.copy Ghostty and terminfo, .process
  # Localization), found through shims/GhosttyTerminal/Bundle+CocoaPods.swift.
  s.resource_bundles = {
    'GhosttyTerminal' => [
      'vendor/GhosttyTerminal/Resources/Ghostty',
      'vendor/GhosttyTerminal/Resources/terminfo',
      'vendor/GhosttyTerminal/Resources/Localization/*.lproj',
    ],
    'GhosttyTerminal_privacy' => 'privacy/GhosttyTerminal/PrivacyInfo.xcprivacy',
  }
end
