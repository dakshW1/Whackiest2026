# Deploy KaiseHo on Azure for Students (no credit card)

Same result as [the Oracle guide](deploy-oracle.md): one Ubuntu VM runs the API server, the dashboard, and free HTTPS (Caddy on `sslip.io` names), 24/7. The same setup script works on both.

## Cost

- **Azure for Students gives $100 of credit for 12 months, with no card.** When the credit runs out, the subscription is **disabled, not billed**.
- **The free services used here:**
  - **B1s VM:** 1 vCPU, 1 GB, 750 hours a month, which covers it running all month.
  - **A 64 GB P6 SSD disk.**
  - **A public IP.**
- 1 GB is enough to *run* KaiseHo. The script adds 3 GB of swap so the dashboard can be *built* on it.
- **Check spending:** Cost Management → Cost analysis, or the credit balance at https://www.microsoftazuresponsorships.com/balance.

## Step 1: Create the VM

Go to https://portal.azure.com → **Create a resource** → **Virtual machine** → **Create**.

**Basics tab**

| Field | Value |
|---|---|
| Subscription | **Azure for Students** |
| Resource group | **Create new** → `kaiseho` |
| Virtual machine name | `kaiseho` |
| Region | **(Asia Pacific) Central India**. If it says the size or region isn't allowed for your subscription, try **South India**, then **Southeast Asia**. |
| Availability options | No infrastructure redundancy required |
| Security type | Standard |
| Image | **Ubuntu Server 24.04 LTS – x64 Gen2** |
| Size | **See all sizes** → **Standard_B1s** (1 vCPU, 1 GiB), labelled **"Free services eligible"**. If B1s isn't offered, use **Standard_B2ats_v2** (also free-eligible). |
| Authentication type | **SSH public key** |
| Username | `azureuser` |
| SSH public key source | **Generate new key pair**; Key pair name `kaiseho-key` |
| Public inbound ports | **Allow selected ports** → tick **HTTP (80)**, **HTTPS (443)**, **SSH (22)** |

**Disks tab:** OS disk type **Premium SSD**, OS disk size **64 GiB (P6)**. That's the size the free offer covers.

**Networking tab:** keep the defaults (new virtual network and a new **public IP**).

**Management tab:** make sure **Auto-shutdown** is **off**. KaiseHo has to run all day to make scheduled calls.

Click **Review + create** → **Create**. When it asks, click **Download private key and create resource**, and keep the downloaded `kaiseho-key.pem` safe. Move it to `C:\Users\<you>\.ssh\kaiseho-key.pem`.

When it says **Your deployment is complete** → **Go to resource** → copy the **Public IP address**.

## Step 2: Copy settings and data (laptop, PowerShell)

Stop the laptop server first (Ctrl + C on `pnpm dev`), so both machines don't place the same scheduled calls.

```powershell
icacls "$env:USERPROFILE\.ssh\kaiseho-key.pem" /inheritance:r /grant:r "$($env:USERNAME):R"
$IP = "20.xx.xx.xx"   # your VM's public IP
scp -i "$env:USERPROFILE\.ssh\kaiseho-key.pem" apps\server\.env "azureuser@${IP}:~/kaiseho.env"
scp -i "$env:USERPROFILE\.ssh\kaiseho-key.pem" apps\server\.data\kaiseho.db "azureuser@${IP}:~/kaiseho.db"
```

## Step 3: Run the setup

```powershell
ssh -i "$env:USERPROFILE\.ssh\kaiseho-key.pem" azureuser@$IP
```

On the VM:

```bash
curl -fsSL https://raw.githubusercontent.com/shouryez/Whackiest2026/main/deploy/oracle/setup.sh -o setup.sh
PUBLIC_IP=20.xx.xx.xx DASH_PASSWORD='choose-a-password' bash setup.sh
```

It takes about 10–15 minutes on a B1s; the dashboard build is the slow part.

## Step 4 onwards

These are the same as in the Oracle guide, from [Step 6: After the script](deploy-oracle.md#step-6-after-the-script):
- connect ElevenLabs and Telegram;
- re-pair the watch;
- update the Claude connector;
- run the checks.

Everyday commands (`update.sh`, logs, backups) are the same too. Use `azureuser` in place of `ubuntu`.
