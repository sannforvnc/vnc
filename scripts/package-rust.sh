#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git archive HEAD database/migrations server/assets deployment/Dockerfile deployment/run.sh deployment/.dockerignore deployment/scripts/{emulator,game-egress,setup-egress}.sh deployment/egress deployment/freej2me scripts/{install,update,recovery,vps-selftest,vps_slots,build-plus}.sh scripts/zeta-ops.* scripts/ops.py scripts/probe.py scripts/rust-only.sql scripts/GameProbe.java scripts/vps_checks.py tests/slot-recovery.sh | tar -x -C "$tmp"
javac --release 17 -cp deployment/freej2me.jar -d "$tmp/scripts" scripts/GameProbe.java
mkdir "$tmp/fixtures"
cp game/Orbit.jar "$tmp/fixtures/probe.jar"
strip -o "$tmp/zetavnc-port" "$1"
chmod -R a+rX "$tmp"
chmod 755 "$tmp/zetavnc-port"
tar czf "$2" -C "$tmp" .
sha256sum "$2"
