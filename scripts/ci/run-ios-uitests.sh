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
snapdir="$RUNNER_TEMP/ios-snap"
max=3
attempt=1
status=1
snap_pid=""

stop_snap_server() {
  if [ -n "${snap_pid}" ]; then
    kill "$snap_pid" >/dev/null 2>&1 || true
    wait "$snap_pid" >/dev/null 2>&1 || true
    snap_pid=""
  fi
}
trap stop_snap_server EXIT

find_snap_request() {
  if [ -f "$snapdir/ios-snap-request.txt" ]; then
    printf '%s\n' "$snapdir/ios-snap-request.txt"
    return 0
  fi
  local root="$HOME/Library/Developer/CoreSimulator/Devices/$UDID/data/Containers"
  if [ -d "$root" ]; then
    find "$root" -name ios-snap-request.txt -print 2>/dev/null | head -n 1
  fi
}

snaplog="$RUNNER_TEMP/ios-snap-server.log"

# simctl screenshot can stall, and killing only the xcrun wrapper can leave
# simctl running while wait blocks the capture server. Run each attempt in its
# own process group and kill that group if it exceeds 35s, so a later request
# can still be served. A slow capture that finishes within 35s is kept.
capture_screenshot() {
  local dest="$1"
  python3 - "$UDID" "$dest" "$snaplog" <<'PY'
import os, signal, subprocess, sys, time
udid, dest, log = sys.argv[1], sys.argv[2], sys.argv[3]
started = time.time()
proc = subprocess.Popen(
    ["xcrun", "simctl", "io", udid, "screenshot", dest],
    stdout=subprocess.DEVNULL,
    stderr=subprocess.DEVNULL,
    start_new_session=True,
)
status = "ok"
try:
    rc = proc.wait(timeout=35)
except subprocess.TimeoutExpired:
    status = "timeout"
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    proc.wait()
    rc = 124
size = os.path.getsize(dest) if os.path.exists(dest) else 0
with open(log, "a", encoding="utf-8") as fh:
    fh.write(f"capture status={status} rc={rc} size={size} elapsed={time.time()-started:.2f} dest={dest}\n")
sys.exit(0 if rc == 0 and size > 0 else 1)
PY
}

serve_snaps() {
  while true; do
    req=$(find_snap_request || true)
    if [ -n "${req}" ] && [ -f "$req" ]; then
      echo "request $req" >> "$snaplog"
      seq=$(sed -n '1p' "$req" | tr -d '\r')
      dir=$(dirname "$req")
      if [ -n "$seq" ]; then
        tmp="$dir/ios-snap-response-$seq.tmp.png"
        if capture_screenshot "$tmp" && [ -s "$tmp" ]; then
          mv "$tmp" "$dir/ios-snap-response-$seq.png"
          rm -f "$req"
        else
          rm -f "$tmp"
        fi
      fi
    fi
    sleep 0.2
  done
}

while true; do
  rm -rf "$snapdir"
  mkdir -p "$snapdir"
  : > "$snaplog"
  serve_snaps &
  snap_pid=$!
  TEST_RUNNER_IOS_SNAP_DIR="$snapdir" xcodebuild test -project App.xcodeproj -scheme ChecklistPathUITests \
    -destination "id=$UDID" -derivedDataPath "$RUNNER_TEMP/DerivedData" \
    -resultBundlePath "$result" \
    CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" \
    2>&1 | tee "$log"
  status=${PIPESTATUS[0]}
  stop_snap_server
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
