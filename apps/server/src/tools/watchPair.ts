/**
 * pnpm watch:pair <https://your-public-address>
 *
 * Makes the Life Dashboard pairing QR code for this server (format: the app's docs/pairing.md).
 * One scan with the phone camera fills in the webhook address and the signing secret; nothing to type.
 * The secret lives in apps/server/.env (HEALTH_SYNC_SECRET, created here if missing) and the QR page is
 * written to .data/health-sync/pair.html (git-ignored). Neither is printed, because the link contains the secret.
 * Re-run it whenever the public address changes (a new tunnel); scanning again updates the phone.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import QRCode from "qrcode";

const PAIR_PAGE = "https://owen282000.github.io/life-dashboard-companion-app/pair";

const base = (process.argv[2] ?? process.env.PUBLIC_BASE_URL ?? "").trim().replace(/\/+$/, "").replace(/\/webhooks\/health$/, "");
if (!/^https?:\/\/[^\s,]+$/.test(base) || /localhost|127\.0\.0\.1/.test(base)) {
  console.error("Give the server's public address, e.g.  pnpm watch:pair https://your-words.trycloudflare.com\n(the phone can't reach localhost; start one with `pnpm tunnel`)");
  process.exit(1);
}

// The signing secret: reuse the one in .env, or create it (32 random bytes).
let secret = process.env.HEALTH_SYNC_SECRET?.trim();
if (!secret) {
  secret = randomBytes(32).toString("base64url");
  const envFile = ".env";
  const before = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";
  writeFileSync(envFile, `${before.replace(/\s*$/, "\n")}HEALTH_SYNC_SECRET=${secret}   # watch pairing (pnpm watch:pair)\n`);
  console.log("Created HEALTH_SYNC_SECRET in apps/server/.env. Restart the server so it can check signatures.");
}

const url = `${base}/webhooks/health`;
const fields: [string, string][] = [["v", "1"], ["url", url], ["secret", secret], ["name", "KaiseHo"], ["sources", "health_connect"]];
// encodeURIComponent, not URLSearchParams: the app reads "+" as a plus sign.
const link = `${PAIR_PAGE}#${fields.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
const svg = await QRCode.toString(link, { type: "svg", errorCorrectionLevel: "M", margin: 4 });

const dir = join(process.env.DATA_DIR ?? ".data", "health-sync");
mkdirSync(dir, { recursive: true });
const file = resolve(dir, "pair.html");
writeFileSync(file, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pair the watch</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f3ee;color:#1c1917;font:16px/1.5 system-ui,sans-serif}
main{background:#fff;border-radius:20px;padding:28px 32px;max-width:460px;box-shadow:0 10px 40px -20px #0004;text-align:center}
.qr{width:320px;height:320px;margin:8px auto 4px}.qr svg{width:100%;height:100%}h1{font-size:22px;margin:0 0 4px}
ol{text-align:left;padding-left:20px;margin:14px 0}code{background:#f1ede6;border-radius:6px;padding:1px 6px;font-size:13px;word-break:break-all}
.warn{font-size:13px;color:#9a3412;background:#fff1e6;border-radius:10px;padding:8px 12px}</style></head>
<body><main><h1>Pair Amma's watch with KaiseHo</h1>
<div class="qr">${svg}</div>
<p>Sends to <code>${url.replace(/[<>&"]/g, "")}</code></p>
<ol><li>Open the <b>phone camera</b> (or Life Dashboard → <b>Scan a pairing code</b>) and point it at this code.</li>
<li>On <b>Pair with this receiver?</b>, keep <b>Health</b> on and tap <b>Pair</b>.</li>
<li>It sends a test ping: <b>Connected.</b> means it worked.</li>
<li>In the app, pick the data (steps, heart rate, sleep…) and tap <b>Sync now</b>.</li></ol>
<p class="warn">This code contains the secret that lets a phone send data to KaiseHo. Don't share or post it.</p>
</main></body></html>`);

console.log(`Pairing QR code for ${url}\nOpened: ${file}`);
const opener = process.platform === "win32" ? ["cmd", ["/c", "start", "", file]] : process.platform === "darwin" ? ["open", [file]] : ["xdg-open", [file]];
spawn(opener[0] as string, opener[1] as string[], { stdio: "ignore", detached: true }).unref();
