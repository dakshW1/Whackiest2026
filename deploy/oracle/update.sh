#!/usr/bin/env bash
# Pull the latest main, rebuild and restart KaiseHo on the Oracle VM. Your .env and data are kept.
#   bash /opt/kaiseho/deploy/oracle/update.sh
set -euo pipefail
APP_DIR="${APP_DIR:-/opt/kaiseho}"
RUN_USER="${RUN_USER:-kaiseho}"
sudo -u "$RUN_USER" git -C "$APP_DIR" fetch -q origin main
sudo -u "$RUN_USER" git -C "$APP_DIR" reset -q --hard origin/main
sudo -u "$RUN_USER" bash -c "cd '$APP_DIR' && CI=1 pnpm install --frozen-lockfile && pnpm --filter @kaiseho/dashboard build"
sudo systemctl restart kaiseho-api kaiseho-web
sleep 5
curl -fsS --max-time 5 http://127.0.0.1:8787/health >/dev/null && echo "✓ updated to $(sudo -u "$RUN_USER" git -C "$APP_DIR" log --oneline -1)" || echo "✖ API not answering: sudo journalctl -u kaiseho-api -n 50"
