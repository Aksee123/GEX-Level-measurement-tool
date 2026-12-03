#!/usr/bin/env bash
# Smoke test of every endpoint in docs/API.md against a running API.
# Usage: scripts/smoke.sh [base_url]   (default http://localhost:8000)
set -uo pipefail

BASE="${1:-http://localhost:8000}"
FAIL=0

# check <expected HTTP status> <path> [jq-free grep pattern that the body must contain]
check() {
  local want="$1" path="$2" pattern="${3:-}"
  local body status
  body="$(curl -s -w $'\n%{http_code}' "$BASE$path")" || { echo "FAIL  $path  (curl error)"; FAIL=1; return; }
  status="${body##*$'\n'}"
  body="${body%$'\n'*}"
  if [ "$status" != "$want" ]; then
    echo "FAIL  $status (want $want)  $path"
    FAIL=1
  elif [ -n "$pattern" ] && ! grep -q -- "$pattern" <<<"$body"; then
    echo "FAIL  $status  $path  (body lacks: $pattern)"
    FAIL=1
  else
    echo "ok    $status  $path"
  fi
}

check 200 /api/health '"status":"ok"'
check 200 /api/methodology '"topN"'
check 200 /api/snapshots '"/api/snapshots/SPX/2026-12-02"'

for snap in SPX/2026-12-02 SPX/2026-12-01 NDX/2026-12-02 NDX/2026-12-01; do
  check 200 "/api/snapshots/$snap" '"status":"ok"'
done
check 200 "/api/snapshots/SPX/2026-12-01" '"status":"stale"'
check 200 "/api/snapshots/NDX/2026-12-01" '"status":"missing"'
check 200 "/api/snapshots/SPX/2026-12-02?callWallMethod=call_oi&topN=5" '"method":"call_oi"'
check 422 "/api/snapshots/SPX/2026-12-02?topN=0"
check 422 "/api/snapshots/SPX/2026-12-02?callWallMethod=bogus"
check 422 /api/snapshots/RUT/2026-12-02 '"UNSUPPORTED_SYMBOL"'
check 404 /api/snapshots/SPX/1999-01-01 '"NOT_FOUND"'

check 200 "/api/candles/SPX/2026-12-02?scale=futures" '"symbol":"ES"'
check 200 "/api/candles/SPX/2026-12-02" '"scale":"futures"'
check 200 "/api/candles/SPX/2026-12-01?scale=futures" '"synthetic":true'
check 200 "/api/candles/NDX/2026-12-02?scale=futures" '"symbol":"NQ"'
check 200 "/api/candles/NDX/2026-12-01?scale=index" '"symbol":"NDX"'
check 404 "/api/candles/NDX/2026-12-01?scale=futures" '"NO_FUTURES"'
check 404 "/api/candles/SPX/1999-01-01?scale=futures" '"NOT_FOUND"'

if [ "$FAIL" -ne 0 ]; then
  echo "Smoke test FAILED"
  exit 1
fi
echo "Smoke test passed"
