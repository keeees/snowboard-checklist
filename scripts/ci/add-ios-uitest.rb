# Adds a UI test target (ChecklistPathUITests) to the Capacitor Xcode project at CI time.
require 'xcodeproj'

project_path = ARGV[0] or abort 'usage: add-ios-uitest.rb <App.xcodeproj> <test source dir>'
source_dir = ARGV[1] or abort 'missing test source dir'
project = Xcodeproj::Project.open(project_path)
app = project.targets.find { |t| t.name == 'App' } or abort 'App target not found'
abort 'test target already exists' if project.targets.any? { |t| t.name == 'ChecklistPathUITests' }

test = project.new_target(:ui_test_bundle, 'ChecklistPathUITests', :ios, '16.0')
test.add_dependency(app)
group = project.main_group.new_group('ChecklistPathUITests', source_dir)
Dir.glob(File.join(source_dir, '*.swift')).sort.each do |file|
  ref = group.new_reference(File.basename(file))
  test.source_build_phase.add_file_reference(ref)
end

test.build_configurations.each do |config|
  config.build_settings['TEST_TARGET_NAME'] = 'App'
  config.build_settings['PRODUCT_NAME'] = '$(TARGET_NAME)'
  config.build_settings['PRODUCT_BUNDLE_IDENTIFIER'] = 'com.snowpack.checklist.uitests'
  config.build_settings['GENERATE_INFOPLIST_FILE'] = 'YES'
  config.build_settings['SWIFT_VERSION'] = '5.0'
  config.build_settings['TARGETED_DEVICE_FAMILY'] = '1,2'
  config.build_settings['CODE_SIGNING_ALLOWED'] = 'NO'
  config.build_settings['LD_RUNPATH_SEARCH_PATHS'] = ['$(inherited)', '@executable_path/Frameworks', '@loader_path/Frameworks']
end
project.save

scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(app)
scheme.add_test_target(test)
scheme.set_launch_target(app)
scheme.save_as(project_path, 'ChecklistPathUITests', true)
puts 'Added ChecklistPathUITests UI test target'
