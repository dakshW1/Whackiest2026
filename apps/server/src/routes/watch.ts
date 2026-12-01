import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { env } from "../env";
import { getRepo } from "../repo";
import { localDate } from "../engine/ids";
import { fillDemoDays, ingestHealthPayload, lastWatchSync, localParts, watchContextLine, watchSummaries } from "../packs/kaiseho/watch";

const eq = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

/**
 * POST /webhooks/health: the Life Dashboard Companion app (Health Connect) sends watch data here.
 * Auth (either): the HMAC signature of a QR-paired app (HEALTH_SYNC_SECRET, `pnpm watch:pair`), or the
 * per-address header "Authorization: Bearer <HEALTH_SYNC_TOKEN>" typed into the app. X-Signature = sha256=<hex> of the raw body.
 * Any 2xx = delivered (the app then moves on); 400 = refused and not retried.
 */
export const watchWebhook = new Hono();
watchWebhook.post("/", async (c) => {
  const token = env.HEALTH_SYNC_TOKEN, secret = env.HEALTH_SYNC_SECRET?.trim();
  if (!token && !secret) return c.json({ error: "watch sync is not set up on this server (HEALTH_SYNC_TOKEN or HEALTH_SYNC_SECRET)" }, 503);
  const raw = await c.req.text();
  // Either proof is enough: the HMAC signature a QR-paired app sends, or the Bearer header typed by hand.
  const sig = (c.req.header("x-signature") ?? "").toLowerCase();
  const signed = Boolean(secret && sig && eq(sig, `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`));
  const given = (c.req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const bearer = Boolean(token && given && eq(given, token));
  if (!signed && !bearer) return c.json({ error: "unauthorized" }, 401);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return c.json({ error: "not JSON" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return c.json({ error: "expected a JSON object" }, 400);

  const elder = await getRepo().getElder(env.HEALTH_SYNC_ELDER);
  if (!elder) return c.json({ error: `unknown elder ${env.HEALTH_SYNC_ELDER}` }, 404);

  // Keep the latest payload on this machine only (git-ignored) so the mapping can be checked against real data.
  try {
    const dir = join(env.DATA_DIR, "health-sync");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "last.json"), raw);
  } catch { /* best effort */ }

  const r = await ingestHealthPayload(elder, body);
  console.log(r.test ? "[watch] test ping from the phone ✓"
    : `[watch] synced ${r.days.length} day(s): ${r.heartRate} heart-rate, ${r.steps} steps, ${r.sleep} sleep, ${r.restingHr} resting HR, ${r.vitals} readings${r.ignored.length ? ` · not used yet: ${r.ignored.join(", ")}` : ""}`);
  return c.json({ ok: true, ...r });
});

/** GET /api/elders/:id/watch?days=14 → daily summaries for the Health page (family token, via /api/*). */
export const watchApi = new Hono();
watchApi.get("/elders/:id/watch", async (c) => {
  const elder = await getRepo().getElder(c.req.param("id"));
  if (!elder) return c.json({ error: "not found" }, 404);
  const days = Math.min(60, Math.max(1, Number(c.req.query("days")) || 14));
  const real = await watchSummaries(elder, days);
  // Demo mode completes the charts where the watch hasn't sent data yet (see fillDemoDays); the call context stays real-only.
  const now = localParts(new Date().toISOString(), elder.tz || "Asia/Kolkata");
  const list = env.DEMO_MODE && now ? fillDemoDays(elder.elderId, real, localDate(elder.tz), now.minute, days) : real;
  return c.json({
    connected: Boolean(env.HEALTH_SYNC_TOKEN || env.HEALTH_SYNC_SECRET),
    lastSyncAt: (await lastWatchSync(elder)) ?? null,
    days: list,
    context: (await watchContextLine(elder)) ?? null,
  });
});
