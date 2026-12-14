#!/bin/bash
set -euo pipefail
curl -fsS --retry 8 --retry-connrefused http://127.0.0.1:3000/api/health
docker run --rm --network none --memory=512m --cpus=1 --pids-limit=128 --entrypoint id zetavnc -u | grep -x 12001
