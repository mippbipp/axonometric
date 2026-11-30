#!/usr/bin/env bash
# Launch, check and tear down an isolated axonometric serve for verification.
# Usage:
#   verify.sh launch [fixture]   # default fixture: flake-pipeline
#   verify.sh doctor <run-dir>
#   verify.sh cleanup <run-dir>
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
bin="$repo/packages/cli/dist/bin.mjs"
fixtures="$repo/packages/cli/test/fixtures"
root="${VERIFY_AXONOMETRIC_ROOT:-/tmp/verify-axonometric}"

die() {
  echo "verify: $*" >&2
  exit 1
}

home_of() { echo "$1/home/map"; }

status_json() { node "$bin" status --json "$(home_of "$1")"; }

json_field() { node -e 'const j=JSON.parse(require("fs").readFileSync(0,"utf8"));const v=j[process.argv[1]];process.stdout.write(v===undefined||v===null?"":String(v))' "$1"; }

launch() {
  local fixture="${1:-flake-pipeline}"
  [[ -d "$fixtures/$fixture/map" ]] || die "no fixture $fixtures/$fixture/map"
  [[ -f "$bin" ]] || die "no CLI bundle at $bin. Run 'bun run build' first."

  local run
  run="$root/$(date +%Y%m%dT%H%M%S)-$$"
  mkdir -p "$run/evidence"
  cp -r "$fixtures/$fixture" "$run/home"

  node "$bin" serve --port 0 "$(home_of "$run")" >"$run/serve.log" 2>&1 &
  echo $! >"$run/serve.pid"

  local url=""
  for _ in $(seq 1 60); do
    url="$(sed -n 's/.* at \(http:[^ ]*\)\. Press Ctrl-C.*/\1/p' "$run/serve.log")"
    [[ -n "$url" ]] && break
    kill -0 "$(cat "$run/serve.pid")" 2>/dev/null || {
      cat "$run/serve.log" >&2
      die "serve exited before it was ready"
    }
    sleep 0.5
  done
  [[ -n "$url" ]] || die "serve printed no URL within 30s. See $run/serve.log"

  echo "$url" >"$run/url"
  echo "RUN=$run"
  echo "URL=$url"
  echo "HOME_DIR=$(home_of "$run")"
  echo "EVIDENCE=$run/evidence"
}

doctor() {
  local run="${1:?usage: verify.sh doctor <run-dir>}"
  [[ -f "$run/serve.pid" ]] || die "$run was not started by verify.sh launch"
  local pid url status running status_pid status_url
  pid="$(cat "$run/serve.pid")"
  url="$(cat "$run/url")"

  kill -0 "$pid" 2>/dev/null || die "serve (pid $pid) is not running"
  status="$(status_json "$run")"
  running="$(json_field running <<<"$status")"
  status_pid="$(json_field pid <<<"$status")"
  status_url="$(json_field url <<<"$status")"
  [[ "$running" == "true" ]] || die "status says no server runs for $(home_of "$run")"
  [[ "$status_pid" == "$pid" ]] || die "the server for this home is pid $status_pid, not ours ($pid)"
  [[ "$status_url" == "$url" ]] || die "status URL $status_url differs from launch URL $url"

  local title
  title="$(curl -fsS "$url/" | sed -n 's:.*<title>\(.*\)</title>.*:\1:p' | head -1)" || die "GET $url/ failed"
  [[ "$title" == *"axonometric"* ]] || die "page title '$title' is not an axonometric map"

  echo "ok: pid $pid, $url, '$title', version $(node "$bin" --version)"
}

cleanup() {
  local run="${1:?usage: verify.sh cleanup <run-dir>}"
  [[ "$run" == "$root"/* ]] || die "refusing to clean $run, which is outside $root"
  if [[ -f "$run/serve.pid" ]]; then
    local pid
    pid="$(cat "$run/serve.pid")"
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid"
      for _ in $(seq 1 20); do
        kill -0 "$pid" 2>/dev/null || break
        sleep 0.25
      done
    fi
  fi
  if [[ -d "$run/home" ]]; then
    cp -r "$run/home" "$run/evidence/home-final"
    rm -rf "$run/home"
  fi
  rm -f "$run/serve.pid" "$run/url"
  [[ -f "$run/serve.log" ]] && mv "$run/serve.log" "$run/evidence/serve.log"
  echo "cleaned. Evidence kept in $run/evidence"
}

case "${1:-}" in
  launch) shift; launch "$@" ;;
  doctor) shift; doctor "$@" ;;
  cleanup) shift; cleanup "$@" ;;
  *) die "usage: verify.sh launch [fixture] | doctor <run-dir> | cleanup <run-dir>" ;;
esac
