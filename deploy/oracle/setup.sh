#!/usr/bin/env bash
# KaiseHo on ONE Ubuntu 22.04/24.04 VM: Oracle Cloud Always Free (Ampere A1) or Azure for Students (B1s), arm64 or x86.
# Runs the API server (:8787) and the dashboard (:3000) behind Caddy with automatic HTTPS on free
# sslip.io hostnames, as systemd services that restart on failure and on reboot. Safe to re-run.
#
# On the VM, after uploading your server .env as ~/kaiseho.env (and optionally ~/kaiseho.db):
#   curl -fsSL https://raw.githubusercontent.com/shouryez/Whackiest2026/main/deploy/oracle/setup.sh -o setup.sh
#   PUBLIC_IP=<the VM's public IP> DASH_PASSWORD=<a password for the dashboard> bash setup.sh
#
# Guides: docs/deploy-oracle.md · docs/deploy-azure.md
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/shouryez/Whackiest2026.git}"
BRANCH="${BRANCH:-main}"
APP_DIR="${APP_DIR:-/opt/kaiseho}"
RUN_USER="${RUN_USER:-kaiseho}"
PNPM_VERSION="${PNPM_VERSION:-12.6.0}"
DASH_USER="${DASH_USER:-family}"
DASH_PASSWORD="${DASH_PASSWORD:-}"
ENV_UPLOAD="${ENV_UPLOAD:-$HOME/kaiseho.env}"
DB_UPLOAD="${DB_UPLOAD:-$HOME/kaiseho.db}"

say() { printf '\n\033[1;33m▸ %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✖ %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -ne 0 ] || die "Run this as the normal 'ubuntu' user (it uses sudo where needed), not as root."
PUBLIC_IP="${PUBLIC_IP:-$(curl -4fsS --max-time 5 https://ifconfig.me || true)}"
[[ "$PUBLIC_IP" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "Set PUBLIC_IP=<the VM's public IP> (shown on the instance page in the Oracle console)."
DASHED="${PUBLIC_IP//./-}"
API_HOST="${API_HOST:-api.${DASHED}.sslip.io}"
DASH_HOST="${DASH_HOST:-kaiseho.${DASHED}.sslip.io}"

say "1/9  System packages, time zone (Asia/Kolkata)"
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y git curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https netfilter-persistent iptables-persistent
sudo timedatectl set-timezone Asia/Kolkata || true

say "2/9  Node.js 22 and pnpm $PNPM_VERSION"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".").map(Number).reduce((a,b,i)=>a+(i==0?b*1e6:i==1?b*1e3:b),0)')" -lt 22013000 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
sudo npm install -g "pnpm@${PNPM_VERSION}" >/dev/null
echo "node $(node -v) · pnpm $(pnpm -v)"

say "3/9  Caddy (automatic HTTPS)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --batch --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update -y && sudo apt-get install -y caddy
fi

say "4/9  App user and code ($REPO_URL, $BRANCH)"
id "$RUN_USER" >/dev/null 2>&1 || sudo useradd --system --create-home --shell /usr/sbin/nologin "$RUN_USER"
if [ -d "$APP_DIR/.git" ]; then
  sudo -u "$RUN_USER" git -C "$APP_DIR" fetch -q origin "$BRANCH" && sudo -u "$RUN_USER" git -C "$APP_DIR" reset -q --hard "origin/$BRANCH"
else
  sudo mkdir -p "$APP_DIR" && sudo chown "$RUN_USER:$RUN_USER" "$APP_DIR"
  sudo -u "$RUN_USER" git clone -q --depth 1 -b "$BRANCH" "$REPO_URL" "$APP_DIR"
fi

say "5/9  Server settings (.env) and data"
SERVER_ENV="$APP_DIR/apps/server/.env"
if [ -f "$ENV_UPLOAD" ]; then sudo install -o "$RUN_USER" -g "$RUN_USER" -m 600 "$ENV_UPLOAD" "$SERVER_ENV"; fi
sudo test -f "$SERVER_ENV" || die "No server settings. Upload your laptop's apps/server/.env to the VM as ~/kaiseho.env and run again."
set_env() { # set_env KEY VALUE: replace the line or append it
  if sudo grep -q "^$1=" "$SERVER_ENV"; then sudo sed -i "s#^$1=.*#$1=$2#" "$SERVER_ENV"; else echo "$1=$2" | sudo tee -a "$SERVER_ENV" >/dev/null; fi
}
set_env PUBLIC_BASE_URL "https://$API_HOST"
set_env DASHBOARD_URL "https://$DASH_HOST"
set_env DATA_STORE sqlite
set_env DATA_DIR .data
sudo -u "$RUN_USER" mkdir -p "$APP_DIR/apps/server/.data"
if [ -f "$DB_UPLOAD" ] && ! sudo test -f "$APP_DIR/apps/server/.data/kaiseho.db"; then
  sudo install -o "$RUN_USER" -g "$RUN_USER" -m 600 "$DB_UPLOAD" "$APP_DIR/apps/server/.data/kaiseho.db"
  echo "Copied your existing data (kaiseho.db)."
fi
FAMILY_TOKEN="$(sudo sed -n 's/^FAMILY_TOKEN_DEMO=\([^ #]*\).*/\1/p' "$SERVER_ENV")"
[ -n "$FAMILY_TOKEN" ] || die "FAMILY_TOKEN_DEMO is missing from the .env"
printf 'NEXT_PUBLIC_API_URL=https://%s\nNEXT_PUBLIC_FAMILY_TOKEN=%s\n' "$API_HOST" "$FAMILY_TOKEN" | sudo -u "$RUN_USER" tee "$APP_DIR/apps/dashboard/.env.production.local" >/dev/null
sudo chmod 600 "$APP_DIR/apps/dashboard/.env.production.local"

say "6/9  Install and build (a few minutes on the first run)"
# Small VMs (Azure B1s has 1 GB): add swap so the dashboard build doesn't run out of memory.
MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "$MEM_MB" -lt 3000 ] && ! swapon --show | grep -q /swapfile; then
  echo "Only ${MEM_MB} MB of RAM: adding a 3 GB swap file"
  sudo fallocate -l 3G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile >/dev/null && sudo swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi
BUILD_MEM=$([ "$MEM_MB" -lt 3000 ] && echo 1536 || echo 3072)
sudo -u "$RUN_USER" bash -c "cd '$APP_DIR' && CI=1 pnpm install --frozen-lockfile && NODE_OPTIONS=--max-old-space-size=$BUILD_MEM pnpm --filter @kaiseho/dashboard build"

say "7/9  Services (start on boot, restart on failure)"
PNPM_BIN="$(command -v pnpm)"
sudo tee /etc/systemd/system/kaiseho-api.service >/dev/null <<EOF
[Unit]
Description=KaiseHo API server
After=network-online.target
Wants=network-online.target
[Service]
User=$RUN_USER
WorkingDirectory=$APP_DIR/apps/server
Environment=NODE_ENV=production
ExecStart=$PNPM_BIN start
Restart=always
RestartSec=3
[Install]
WantedBy=multi-user.target
EOF
sudo tee /etc/systemd/system/kaiseho-web.service >/dev/null <<EOF
[Unit]
Description=KaiseHo dashboard
After=network-online.target kaiseho-api.service
[Service]
User=$RUN_USER
WorkingDirectory=$APP_DIR/apps/dashboard
Environment=NODE_ENV=production
ExecStart=$PNPM_BIN start
Restart=always
RestartSec=3
[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now kaiseho-api kaiseho-web
sudo systemctl restart kaiseho-api kaiseho-web

say "8/9  HTTPS (Caddy) and the VM firewall"
AUTH_BLOCK=""
if [ -n "$DASH_PASSWORD" ]; then
  HASH="$(caddy hash-password --plaintext "$DASH_PASSWORD")"
  AUTH_BLOCK="basic_auth {
    $DASH_USER $HASH
  }"
fi
sudo tee /etc/caddy/Caddyfile >/dev/null <<EOF
# API: phone calls (ElevenLabs/Twilio), Telegram, MCP doors, watch sync. Must stay public (each route checks its own token).
$API_HOST {
  encode gzip
  reverse_proxy 127.0.0.1:8787 {
    flush_interval -1
  }
}
# Dashboard (family app). The password keeps strangers out: the app's family token is inside its JavaScript.
$DASH_HOST {
  $AUTH_BLOCK
  encode gzip
  reverse_proxy 127.0.0.1:3000
}
EOF
sudo systemctl reload caddy || sudo systemctl restart caddy
# Oracle's Ubuntu images block everything except SSH in iptables, on top of the cloud Security List (harmless elsewhere).
for port in 80 443; do
  sudo iptables -C INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 1 -p tcp --dport "$port" -m state --state NEW -j ACCEPT
done
sudo netfilter-persistent save >/dev/null

say "9/9  Checks"
for i in $(seq 1 40); do curl -fsS --max-time 3 http://127.0.0.1:8787/health >/dev/null 2>&1 && break; sleep 2; done
curl -fsS --max-time 3 http://127.0.0.1:8787/health >/dev/null && echo "API server: running" || echo "API server: NOT answering yet (sudo journalctl -u kaiseho-api -n 50)"
curl -fsS --max-time 5 -o /dev/null http://127.0.0.1:3000 && echo "Dashboard: running" || echo "Dashboard: NOT answering yet (sudo journalctl -u kaiseho-web -n 50)"
echo "Waiting for HTTPS certificates…"
for i in $(seq 1 30); do curl -fsS --max-time 5 "https://$API_HOST/health" >/dev/null 2>&1 && break; sleep 3; done
curl -fsS --max-time 5 "https://$API_HOST/health" >/dev/null && echo "HTTPS: working" || echo "HTTPS: not yet. Check the Security List allows TCP 80 and 443, then: sudo journalctl -u caddy -n 50"

cat <<EOF

────────────────────────────────────────────────────────────
KaiseHo is deployed.
  Dashboard:  https://$DASH_HOST   ${DASH_PASSWORD:+(user: $DASH_USER, your password)}
  API:        https://$API_HOST
  Watch sync: https://$API_HOST/webhooks/health
  Claude:     https://$API_HOST/mcp/family?token=<FAMILY_TOKEN_DEMO>

Next (docs/deploy-oracle.md, "After the script"):
  cd $APP_DIR && sudo -u $RUN_USER pnpm setup:elevenlabs && sudo systemctl restart kaiseho-api
  then re-point Telegram and re-pair the watch.
────────────────────────────────────────────────────────────
EOF
