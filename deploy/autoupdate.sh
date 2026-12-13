#!/usr/bin/env bash
# Actualiza Nimbo desde GitHub si hay commits nuevos y reconstruye el contenedor.
# Uso (cron cada 10 min):  */10 * * * * /ruta/a/Nimbo/deploy/autoupdate.sh >> /var/log/nimbo-update.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."
git fetch -q origin main
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
  echo "$(date '+%F %T') actualizando a $(git rev-parse --short origin/main)"
  git reset -q --hard origin/main
  docker compose up -d --build
  docker image prune -f >/dev/null
fi
