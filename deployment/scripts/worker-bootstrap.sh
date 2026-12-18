#!/bin/bash
set -euo pipefail
[[ $EUID == 0 && ! -d /opt/zetavnc ]]
source /etc/os-release
case "$ID:$VERSION_ID" in ubuntu:22.04|ubuntu:24.04|debian:12) ;; *) exit 1;; esac
exec 7>/run/lock/zeta-bootstrap.lock
flock -n 7
base=/var/lib/zeta-deploy
if id zeta-deploy >/dev/null 2>&1; then
 [[ -f /usr/local/libexec/zeta-managed && $(getent passwd zeta-deploy | cut -d: -f6) == "$base" ]]
else
 [[ ! -e $base && ! -L $base ]]
 if ! command -v sudo >/dev/null; then apt-get update; apt-get install -y sudo; fi
 useradd --system --home-dir "$base" --shell /bin/sh --password '*' zeta-deploy
fi
install -d -m755 /usr/local/libexec "$base" "$base/.ssh"
install -m755 "$stage/managed" /usr/local/libexec/zeta-managed
if [[ -f $stage/image ]]; then
 install -m600 "$stage/image" /etc/zetavnc-worker.image
fi
install -m755 "$stage/install" /usr/local/libexec/zeta-install
printf '%s\n' 'zeta-deploy ALL=(root) NOPASSWD: /usr/local/libexec/zeta-managed ""' >"$stage/sudo"
visudo -cf "$stage/sudo"
install -m440 "$stage/sudo" /etc/sudoers.d/zeta-deploy
printf 'restrict,command="sudo -n /usr/local/libexec/zeta-managed" %s\n' "$pub" >"$stage/keys"
install -m644 "$stage/keys" "$base/.ssh/authorized_keys"
