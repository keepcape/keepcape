require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

Pod::Spec.new do |s|
  s.name = 'KeepcapePlugin'
  s.version = package['version']
  s.summary = package['description']
  s.license = package['license']
  s.homepage = package['repository']['url']
  s.author = package['author']
  s.source = { :git => package['repository']['url'], :tag => s.version.to_s }
  s.source_files = 'ios/Plugin/**/*.{swift,h,m,c,cc,mm,cpp}'
  s.ios.deployment_target = '14.0'
  s.dependency 'Capacitor'
  s.dependency 'Starscream'
  s.swift_version = '5.1'
  s.libraries = 'c++', 'z','sqlite3.0'
  s.vendored_frameworks = 'ios/Plugin/OpenSDK2.0.9/WechatOpenSDK.xcframework'
  s.xcconfig = { 'OTHER_LDFLAGS' => '-ObjC -all_load' }
  s.frameworks = 'Security','CoreGraphics','SystemConfiguration','CoreTelephony','WebKit'
  s.public_header_files = ['ios/Plugin/KeepcapePlugin.h']
end
