#!/usr/bin/env bash
set -euo pipefail
umask 022
cd /opt/zetavnc-worker
exec 9>/run/lock/zetavnc-worker-install.lock
flock -n 9 || exit 0
origin=https://github.com/sannforvnc/vnc.git
branch=coderabbit/zetavnc-j2me-rental-platform/b3a08e2c
[[ $(git remote get-url origin) == "$origin" && $(git branch --show-current) == "$branch" ]]
[[ -z $(git status --porcelain --untracked-files=no) ]]
control=$(sed -n 's/^ZETA_CONTROL_URL=//p' /etc/zetavnc-worker.env)
[[ $control =~ ^https://[a-zA-Z0-9.-]+(:[0-9]+)?$ ]]
wanted=$(curl -fsS --max-time 10 --max-filesize 128 "$control/api/worker-release")
[[ $wanted =~ ^[0-9a-f]{40}$ ]]
current=$(git rev-parse HEAD)
[[ $wanted != "$current" ]] || exit 0
idle() {
  local running
  running=$(docker ps --filter 'name=^/zeta-' -q) || return 2
  [[ -z $running ]]
}
if ! idle; then echo 'Worker sedang dipakai atau Docker tidak siap. Akan dicoba lagi.'; exit 0; fi
git fetch origin "$branch"
git merge-base --is-ancestor "$current" "$wanted"
git merge-base --is-ancestor "$wanted" FETCH_HEAD
stage=$(mktemp -d /opt/.zetavnc-stage.XXXXXX)
paused=0
cleanup() {
  if ((paused)); then systemctl start zetavnc-worker || true; fi
  git worktree remove --force "$stage/source" || true
  rm -r -- "$stage"
}
trap cleanup EXIT
git worktree add --detach "$stage/source" "$wanted"
(cd "$stage/source" && npm ci --omit=dev && node --check backend/src/region-worker.js)
systemctl stop zetavnc-worker
paused=1
# No new sessions can arrive after disconnect. Recheck for a session that won the race.
if ! idle; then echo 'Ada sesi aktif. Pembaruan ditunda.'; exit 0; fi
git diff --quiet "$current" "$wanted" -- deployment/Dockerfile deployment/run.sh deployment/freej2me deployment/scripts/emulator.sh || (
  cd "$stage/source"
  bash deployment/scripts/emulator.sh
)
git merge --ff-only "$wanted"
if [[ -d node_modules ]]; then mv node_modules "$stage/previous-deps"; fi
mv "$stage/source/node_modules" node_modules
bash deployment/scripts/setup-egress.sh
systemctl start zetavnc-worker
paused=0
echo "Worker diperbarui ke $wanted."
