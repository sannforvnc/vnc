#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
runuser -u zetavnc -- deployment/scripts/backup.sh
npm ci
npm run build
runuser -u zetavnc -- npm run db
systemctl restart zetavnc
deployment/scripts/health-check.sh
