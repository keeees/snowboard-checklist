#!/usr/bin/env bash
# Run from apps/mobile/ios/App.
# Retry only when Xcode cannot discover the simulator before any test starts.
# Build errors and failed UI tests are not retried.
set -u
: "${UDID:?}" "${RUNNER_TEMP:?}"

xcrun simctl terminate "$UDID" com.snowpack.checklist || true
xcrun simctl uninstall "$UDID" com.snowpack.checklist || true

log="$RUNNER_TEMP/xcodebuild-test.log"
result="$RUNNER_TEMP/ChecklistPath.xcresult"
max=3
attempt=1
status=1
while true; do
  xcodebuild test -project App.xcodeproj -scheme ChecklistPathUITests \
    -destination "id=$UDID" -derivedDataPath "$RUNNER_TEMP/DerivedData" \
    -resultBundlePath "$result" \
    CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" \
    2>&1 | tee "$log"
  status=${PIPESTATUS[0]}
  echo "UI test exit status: $status"

  if [ "$status" -eq 70 ] && [ "$attempt" -lt "$max" ] &&
     grep -Fq 'xcodebuild: error: Unable to find a device matching the provided destination specifier' "$log" &&
     ! grep -Eq 'Testing started|Test Suite |Test Case ' "$log"; then
    echo "::warning::Xcode could not discover simulator $UDID before testing (attempt $attempt of $max). Retrying."
    cp "$log" "$RUNNER_TEMP/xcodebuild-device-error-$attempt.log"
    xcrun simctl list devices || true
    xcrun simctl boot "$UDID" >/dev/null 2>&1 || true
    sleep $((attempt * 20))
    rm -rf "$result"
    attempt=$((attempt + 1))
    continue
  fi
  break
done
exit "$status"
