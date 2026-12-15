#!/bin/bash
set -euo pipefail
install -D -m755 deployment/scripts/game-egress.sh /usr/local/libexec/zeta-egress
install -m644 deployment/egress/zeta-egress* /etc/systemd/system/
systemctl daemon-reload
systemctl enable zeta-egress.service
systemctl enable --now zeta-egress.socket
if ! systemctl restart zeta-egress.service; then
  echo 'Aturan zeta-game gagal dipasang. Sesi akan tetap offline. Periksa journalctl -u zeta-egress.' >&2
fi
