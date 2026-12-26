require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name             = 'ProductScanner'
  s.version          = package['version']
  s.summary          = package['description']
  s.license          = package['license']
  s.author           = package['author']
  s.homepage         = package['homepage']
  s.source           = { path: '.' }
  s.platforms        = { :ios => '16.4' }
  s.swift_version    = '6.0'
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # The matcher is built for arm64 simulators only.
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'EXCLUDED_ARCHS[sdk=iphonesimulator*]' => 'x86_64',
  }
  s.user_target_xcconfig = { 'EXCLUDED_ARCHS[sdk=iphonesimulator*]' => 'x86_64' }

  # A recursive glob would also pick up the headers inside the xcframework.
  s.source_files        = '*.swift', 'Generated/*.swift'
  s.vendored_frameworks = 'Frameworks/MatcherFfiC.xcframework'
  s.resource_bundles    = { 'ProductScannerResources' => ['Resources/*'] }
  s.frameworks          = 'Accelerate', 'AVFoundation', 'CoreImage', 'CoreML', 'Vision'
end
