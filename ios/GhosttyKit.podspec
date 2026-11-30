# Vendored from https://github.com/Lakr233/libghostty-spm (MIT) — see ios/vendor/README.md.
# Re-exports the libghostty C API from the pre-built XCFramework, which
# scripts/download-xcframework.mjs fetches (checksum-pinned) at install time.
require 'json'

manifest = JSON.parse(File.read(File.join(__dir__, '..', 'vendor-manifest.json')))

Pod::Spec.new do |s|
  s.name    = 'GhosttyKit'
  s.version = manifest['libghostty-spm']['tag']
  s.summary = "Ghostty's libghostty C API for Apple platforms (vendored by expo-libghostty)."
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

  s.source_files = 'vendor/GhosttyKit/**/*.swift'
  s.vendored_frameworks = 'vendor/Frameworks/GhosttyKit.xcframework'
  s.libraries = 'c++'
  s.resource_bundles = { 'GhosttyKit_privacy' => 'privacy/GhosttyKit/PrivacyInfo.xcprivacy' }
end
