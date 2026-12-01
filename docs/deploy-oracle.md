# Deploy KaiseHo on Oracle Cloud (Always Free)

One small Oracle VM runs everything, all day, without your laptop:
- the API server: phone calls, the MCP doors, Telegram, and watch sync;
- the family dashboard;
- HTTPS, on free addresses (no domain to buy).

```
Phone calls (ElevenLabs + Twilio) ─┐
Telegram bot ──────────────────────┤
Claude (MCP connector) ────────────┼──▶  https://api.<ip>.sslip.io  ─▶ Caddy ─▶ API server :8787 ─▶ SQLite file
Watch (Life Dashboard app) ────────┘
Family (browser) ────────────────────▶  https://kaiseho.<ip>.sslip.io ─▶ Caddy ─▶ dashboard :3000 (password)
```

## Will it work on the free tier?

Yes. KaiseHo needs about 1 GB of memory and very little CPU. Know these limits first:

| Limit | What it means for us | What to do |
|---|---|---|
| **Free ARM allowance halved in 2026: now 2 CPUs and 12 GB** in total (it was 4 / 24) | Still far more than we need | Create **one** VM, 1–2 CPUs and 6–12 GB. Don't go above the allowance, or Oracle disables the VM. |
| **"Out of host capacity"** when creating ARM VMs is common | You may have to retry | Try another availability domain, a smaller shape, or another time of day. Upgrading to Pay As You Go helps (see below). |
| **Idle VMs can be reclaimed**: if the CPU stays below 20% (95th percentile) for 7 days | KaiseHo is mostly idle, so a free-only account is at risk after about a week | **Upgrade the account to Pay As You Go.** Always Free resources stay free; you only pay if you go beyond them. Set a budget alert of ₹1. |
| **Home region is permanent** | Data location is fixed when you sign up | Pick **India West (Mumbai)** or **India South (Hyderabad)**, so "data stays in India" stays true. |
| One VM, no automatic backups | Your data is one file on that VM | Copy `kaiseho.db` now and then (see "Backups"). |
| Not Oracle limits | Twilio trial only calls verified numbers and plays a trial message; Gemini's free key has daily limits; ElevenLabs uses credits | Same as on your laptop |

## Step 1: Oracle account

1. Sign up at https://www.oracle.com/cloud/free/. You need a card for verification; Always Free use isn't charged.
2. Choose the **home region**: **India West (Mumbai)** or **India South (Hyderabad)**. You can't change this later.
3. Recommended: **Billing → Upgrade to Pay As You Go**. This stops idle reclamation and usually avoids capacity errors. Then **Billing → Budgets → Create budget** with an alert at ₹1.

## Step 2: Create the VM

**Compute → Instances → Create instance**:

1. **Name:** `kaiseho`.
2. **Image:** Canonical Ubuntu **24.04**. Pick the **aarch64** build for an Ampere shape.
3. **Shape:** **Ampere → VM.Standard.A1.Flex**, **2 OCPUs, 12 GB**. 1 OCPU and 6 GB also works. Check "Always Free-eligible" is shown.
4. **Networking:** create a new virtual cloud network with a **public subnet**, and tick **Assign a public IPv4 address**.
5. **SSH keys:** **Generate a key pair for me**, then **download the private key**. Save it as `C:\Users\<you>\.ssh\oracle-kaiseho.key`.
6. **Create.** When it shows **Running**, copy the **Public IP address**, e.g. `140.238.10.20`.

## Step 3: Open the web ports

**Networking → Virtual cloud networks → (your VCN) → Subnets → (public subnet) → Security List → Add Ingress Rules**. Add two rules:

| Source CIDR | Protocol | Destination port |
|---|---|---|
| `0.0.0.0/0` | TCP | `80` |
| `0.0.0.0/0` | TCP | `443` |

The setup script opens the VM's own firewall (iptables) too. Oracle blocks traffic in both places.

## Step 4: Copy your settings and data (from the laptop)

Stop the laptop server first (Ctrl + C on `pnpm dev`). Otherwise both machines would place the same scheduled calls.

In **PowerShell**, in the project folder:

```powershell
# Windows only accepts a private key that only you can read:
icacls "$env:USERPROFILE\.ssh\oracle-kaiseho.key" /inheritance:r /grant:r "$($env:USERNAME):R"

$IP = "140.238.10.20"   # your VM's public IP
scp -i "$env:USERPROFILE\.ssh\oracle-kaiseho.key" apps\server\.env "ubuntu@${IP}:~/kaiseho.env"
scp -i "$env:USERPROFILE\.ssh\oracle-kaiseho.key" apps\server\.data\kaiseho.db "ubuntu@${IP}:~/kaiseho.db"   # optional: keeps your current data
```

Answer `yes` the first time it asks about the host's fingerprint.

## Step 5: Run the setup (one command)

```powershell
ssh -i "$env:USERPROFILE\.ssh\oracle-kaiseho.key" ubuntu@$IP
```

On the VM:

```bash
curl -fsSL https://raw.githubusercontent.com/shouryez/Whackiest2026/main/deploy/oracle/setup.sh -o setup.sh
PUBLIC_IP=140.238.10.20 DASH_PASSWORD='choose-a-password' bash setup.sh
```

It takes 5–10 minutes. It installs Node 22, pnpm and Caddy, downloads the code, builds the dashboard, and starts both as services that survive reboots. It ends with your addresses:

- **Dashboard:** `https://kaiseho.140-238-10-20.sslip.io`, with user `family` and your password.
- **API:** `https://api.140-238-10-20.sslip.io`

## Step 6: After the script

Still on the VM:

```bash
# Phone calls: point all ElevenLabs agents, MCP tools, webhooks and the Twilio number at the VM
cd /opt/kaiseho && sudo -u kaiseho pnpm setup:elevenlabs && sudo systemctl restart kaiseho-api

# Telegram: point the bot at the VM
T=$(sudo sed -n 's/^INTERNAL_TOKEN=\([^ #]*\).*/\1/p' /opt/kaiseho/apps/server/.env)
curl -s -X POST -H "Authorization: Bearer $T" http://127.0.0.1:8787/internal/telegram/set-webhook
```

Then, on the laptop:

```powershell
pnpm watch:pair https://api.140-238-10-20.sslip.io   # opens a new QR code
```

1. In the Life Dashboard app, **delete the old trycloudflare address**, then scan the QR and tap **Pair**.
2. In **Claude → Settings → Connectors**, replace the KaiseHo URL with `https://api.140-238-10-20.sslip.io/mcp/family?token=<FAMILY_TOKEN_DEMO>`.

## Step 7: Check everything works

| Check | How |
|---|---|
| Dashboard | Open the dashboard address and log in |
| Free demo call | Live Ops → **Play demo call** |
| Real call | Live Ops → **Quick test call** (rings Amma's number; press a key after the Twilio trial message) |
| Telegram | Send the bot a message |
| Watch | In the app, **Sync now**, then Health → "From her watch" shows "synced just now" |
| Claude | Ask Claude "How is Amma today?" with the KaiseHo connector on |

## Everyday commands (on the VM)

```bash
bash /opt/kaiseho/deploy/oracle/update.sh      # deploy the latest main (keeps .env and data)
sudo journalctl -u kaiseho-api -f              # live server log (calls, watch syncs, errors)
sudo journalctl -u kaiseho-web -n 50           # dashboard log
sudo systemctl restart kaiseho-api             # restart after editing /opt/kaiseho/apps/server/.env
sudo nano /opt/kaiseho/apps/server/.env        # change settings
```

**Backups:** from the laptop:
```powershell
scp -i "$env:USERPROFILE\.ssh\oracle-kaiseho.key" ubuntu@${IP}:/opt/kaiseho/apps/server/.data/kaiseho.db backup-kaiseho.db
```
The file is owned by the app user. If scp says "permission denied", first run `sudo cp /opt/kaiseho/apps/server/.data/kaiseho.db ~ && sudo chown ubuntu ~/kaiseho.db` on the VM, then copy `~/kaiseho.db`.

## If something goes wrong

- **"Out of host capacity"** when creating the VM: choose another availability domain, try 1 OCPU / 6 GB, or try again later. Upgrading to Pay As You Go usually fixes it.
- **HTTPS doesn't work** (the script says "HTTPS: not yet"):
  - check the Step 3 rules for ports 80 and 443;
  - then `sudo journalctl -u caddy -n 50`;
  - if Let's Encrypt refuses the sslip.io name, get a free name at https://www.duckdns.org pointing to the IP, and re-run the script with `API_HOST=kaiseho-api.duckdns.org DASH_HOST=kaiseho.duckdns.org` (two DuckDNS names).
- **Calls don't reach the server:** run `pnpm setup:elevenlabs` again (Step 6) after any address change.
- **Laptop development afterwards:** don't run the laptop server with the same `.env` while the VM is live (duplicate scheduled calls). Use `DEMO_MODE=true` with the Telegram and ElevenLabs keys removed, or stop the VM service (`sudo systemctl stop kaiseho-api`).
