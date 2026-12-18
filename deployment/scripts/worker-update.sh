#!/usr/bin/env bash
set -euo pipefail
umask 022
cd /opt/zetavnc-worker
exec 9>/run/lock/zetavnc-worker-install.lock
flock -n 9 || exit 0
origin=https://github.com/sannforvnc/vnc.git
legacy=coderabbit/zetavnc-j2me-rental-platform/b3a08e2c
branch=coderabbit/fix-package-activation/6ac1678d
checkout=$(git branch --show-current)
[[ $(git remote get-url origin) == "$origin" && ( $checkout == "$legacy" || $checkout == "$branch" ) ]]
[[ -z $(git status --porcelain --untracked-files=no) ]]
config=/etc/zetavnc-worker.env
[[ -f $config && ! -L $config ]]
saved_control=$(sed -n 's/^ZETA_CONTROL_URL=//p' "$config")
control=$saved_control
wanted= enable_network=0
while (( $# )); do
  case "$1" in
    --release) [[ $# -ge 2 ]]; wanted=$2; shift;;
    --controller) [[ $# -ge 2 ]]; control=$2; shift;;
    --enable-game-network) enable_network=1;;
    *) echo 'Opsi update worker tidak dikenal.' >&2; exit 1;;
  esac
  shift
done
[[ $control =~ ^https://[a-zA-Z0-9.-]+(:[0-9]+)?$ ]]
deployed=$(curl -fsS --max-time 10 --max-filesize 128 "$control/api/worker-release")
[[ -z $wanted || $wanted == "$deployed" ]] || { echo 'Perbarui portal utama dahulu.' >&2; exit 1; }
wanted=$deployed
[[ $wanted =~ ^[0-9a-f]{40}$ ]]
current=$(git rev-parse HEAD)
settings=0
if [[ $control != "$saved_control" ]] || { ((enable_network)) && ! grep -qx 'GAME_NETWORK=restricted' "$config"; }; then settings=1; fi
[[ $wanted != "$current" || $settings == 1 ]] || exit 0
idle() {
  local running
  running=$(docker ps --filter 'name=^/zeta-' -q) || return 2
  [[ -z $running ]]
}
if ! idle; then echo 'Worker sedang dipakai atau Docker tidak siap. Akan dicoba lagi.'; exit 0; fi
if [[ $current != "$wanted" ]]; then
  git fetch --no-tags origin "refs/heads/$branch:refs/remotes/origin/$branch" "refs/heads/$legacy:refs/remotes/origin/$legacy"
  git merge-base --is-ancestor "$current" "$wanted"
  git merge-base --is-ancestor "$wanted" "origin/$branch" || git merge-base --is-ancestor "$wanted" "origin/$legacy"
fi
stage=$(mktemp -d /opt/.zetavnc-stage.XXXXXX)
paused=0
config_saved=0
cleanup() {
  if ((config_saved)); then mv -f "$stage/config.old" "$config"; fi
  if ((paused)); then systemctl start zetavnc-worker || true; fi
  if [[ -d $stage/source ]]; then git worktree remove --force "$stage/source" || true; fi
  rm -r -- "$stage"
}
trap cleanup EXIT
if [[ $current != "$wanted" ]]; then
  git worktree add --detach "$stage/source" "$wanted"
  (cd "$stage/source" && npm ci --omit=dev && node --check backend/src/region-worker.js)
fi
systemctl stop zetavnc-worker
paused=1
# No new sessions can arrive after disconnect. Recheck for a session that won the race.
if ! idle; then echo 'Ada sesi aktif. Pembaruan ditunda.'; exit 0; fi
git diff --quiet "$current" "$wanted" -- deployment/Dockerfile deployment/run.sh deployment/freej2me deployment/scripts/emulator.sh || (
  cd "$stage/source"
  if [[ -f /etc/zetavnc-worker.image ]]; then
    read -r image </etc/zetavnc-worker.image
    [[ $image =~ ^[a-z0-9][a-z0-9./:_-]+@sha256:[a-f0-9]{64}$ ]]
    docker pull "$image"
    docker tag "$image" zetavnc
  else
    bash deployment/scripts/emulator.sh
  fi
)
if [[ $current != "$wanted" ]]; then
  git merge --ff-only "$wanted"
  if [[ -d node_modules ]]; then mv node_modules "$stage/previous-deps"; fi
  mv "$stage/source/node_modules" node_modules
fi
bash deployment/scripts/setup-egress.sh
if ((settings)); then
  cp -p "$config" "$stage/config.old"
  config_saved=1
  (umask 077
   awk -v network="$enable_network" '!/^ZETA_CONTROL_URL=/ && !(network && /^GAME_NETWORK=/)' "$config"
   printf 'ZETA_CONTROL_URL=%s\n' "$control"
   if ((enable_network)); then printf 'GAME_NETWORK=restricted\n'; fi
  ) > "$stage/config.new"
  chmod 600 "$stage/config.new"
  mv -f "$stage/config.new" "$config"
fi
systemctl start zetavnc-worker
config_saved=0
paused=0
echo "Worker diperbarui ke $wanted."
if ((enable_network)); then
  if /usr/local/libexec/zeta-egress --check; then echo 'Firewall game terverifikasi.'
  else echo 'Jaringan game belum siap. Periksa journalctl -u zeta-egress; sesi tetap dibatasi.' >&2; fi
fi
