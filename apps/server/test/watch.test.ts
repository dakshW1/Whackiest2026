import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { DEMO, seedDemo } from "../src/packs/kaiseho/seed";
import { setRepo, getRepo } from "../src/repo";
import { MemoryRepo } from "../src/repo/memoryRepo";
import { env } from "../src/env";
import { fillDemoDays, localParts, summarize } from "../src/packs/kaiseho/watch";
import { watchApi, watchWebhook } from "../src/routes/watch";

(env as { HEALTH_SYNC_TOKEN?: string }).HEALTH_SYNC_TOKEN = "test-watch-token";

/** A payload shaped like the Life Dashboard Companion app's webhook (docs/webhook.md). */
const payload = {
  timestamp: "2026-12-01T06:00:00Z", app_version: "1.34.0", source: "health_connect", sequence: 7, timezone: "Asia/Kolkata",
  daily_totals: [{ date: "2026-11-30", steps: 6120, distance_meters: 4300 }, { date: "2026-12-01", steps: 850 }],
  heart_rate: [
    { bpm: 64, time: "2026-11-30T20:00:00Z", uuid: "hr1#1", source: "com.sec.android.app.shealth" }, // 01:30 local, 1 Dec
    { bpm: 72, time: "2026-11-30T20:01:00Z", uuid: "hr1#2", source: "com.sec.android.app.shealth" },
    { bpm: 300, time: "2026-11-30T20:02:00Z", uuid: "hr1#3", source: "x" }, // implausible → dropped
  ],
  resting_heart_rate: [{ bpm: 61, time: "2026-12-01T02:00:00Z", uuid: "rhr1" }],
  sleep: [{
    uuid: "sl1", source: "com.sec.android.app.shealth", session_end_time: "2026-12-01T01:00:00Z", duration_seconds: 7 * 3600,
    stages: [
      { stage: "light", duration_seconds: 4 * 3600 }, { stage: "deep", duration_seconds: 3600 },
      { stage: "rem", duration_seconds: 5400 }, { stage: "awake", duration_seconds: 1800 },
    ],
  }],
  oxygen_saturation: [{ percentage: 97, time: "2026-12-01T00:30:00Z", uuid: "o1" }],
  blood_pressure: [{ systolic: 128, diastolic: 82, time: "2026-12-01T03:00:00Z", uuid: "bp1" }],
};

const post = (body: unknown, token = "test-watch-token") =>
  watchWebhook.request("/", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });

beforeAll(async () => {
  setRepo(new MemoryRepo());
  await seedDemo({ resetEvents: true });
});

describe("smartwatch sync (Health Connect → Life Dashboard webhook)", () => {
  it("refuses a wrong token and accepts the app's test ping", async () => {
    expect((await post(payload, "wrong")).status).toBe(401);
    const r = await post({ test: true, message: "hello" });
    expect(r.status).toBe(200);
    expect((await r.json()).test).toBe(true);
  });

  it("files heart rate, steps, sleep and readings under her local days", async () => {
    const r = await post(payload);
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.heartRate).toBe(2); // the 300 bpm sample is dropped
    expect(body.vitals).toBe(2);

    const dec1 = await getRepo().getWatchDay(DEMO.elderId, "2026-12-01");
    const s = summarize(dec1!, "Asia/Kolkata");
    expect(s.steps).toBe(850);
    expect(s.restingHr).toBe(61);
    expect([s.minHr, s.maxHr, s.avgHr]).toEqual([64, 72, 68]);
    expect(s.hourlyHr[1]).toBe(68); // 01:30 IST
    expect(s.sleepMinutes).toBe(390); // 7 h minus 30 min awake
    expect(s.sleepStages).toEqual({ light: 240, deep: 60, rem: 90, awake: 30 });
    expect(s.wakeTime).toBe("06:30");
    expect((await getRepo().getWatchDay(DEMO.elderId, "2026-11-30"))?.steps).toBe(6120);

    const watchVitals = (await getRepo().listVitals(DEMO.elderId, "2026-12-01")).filter((v) => v.source === "watch");
    expect(watchVitals.map((v) => `${v.kind}:${v.value}${v.value2 ? `/${v.value2}` : ""}:${v.status}`).sort()).toEqual(["bp:128/82:normal", "spo2:97:normal"]);
  });

  it("a re-sent payload changes nothing (no double counting)", async () => {
    const before = JSON.stringify(await getRepo().listWatchDays(DEMO.elderId, "2026-11-30"));
    const vitalsBefore = (await getRepo().listVitals(DEMO.elderId, "2026-12-01")).length;
    await post(payload);
    const after = (await getRepo().listWatchDays(DEMO.elderId, "2026-11-30")).map((d) => ({ ...d, updatedAt: "" }));
    expect(JSON.stringify(after)).toBe(JSON.stringify(JSON.parse(before).map((d: { updatedAt: string }) => ({ ...d, updatedAt: "" }))));
    expect((await getRepo().listVitals(DEMO.elderId, "2026-12-01")).length).toBe(vitalsBefore);
  });

  it("the dashboard endpoint returns daily summaries", async () => {
    const r = await watchApi.request(`/elders/${DEMO.elderId}/watch?days=60`);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.connected).toBe(true);
    expect(j.days.map((d: { date: string }) => d.date)).toEqual(expect.arrayContaining(["2026-11-30", "2026-12-01"]));
  });

  it("a QR-paired phone is accepted by its HMAC signature alone (no header typed)", async () => {
    (env as { HEALTH_SYNC_SECRET?: string }).HEALTH_SYNC_SECRET = "pairing-secret-for-tests";
    const raw = JSON.stringify({ test: true, message: "Test ping from Life Dashboard" });
    const sign = (secret: string) => `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
    const send = (sig: string) => watchWebhook.request("/", { method: "POST", headers: { "Content-Type": "application/json", "X-Signature": sig }, body: raw });
    expect((await send(sign("pairing-secret-for-tests"))).status).toBe(200);
    expect((await send(sign("someone-else"))).status).toBe(401);
    (env as { HEALTH_SYNC_SECRET?: string }).HEALTH_SYNC_SECRET = undefined;
  });

  it("demo fill completes the charts, never overrides real data, and is stable", () => {
    const real = [{ date: "2026-12-01", steps: 9059, hourlyHr: Array.from({ length: 24 }, (_, h) => (h === 10 ? 88 : null)) as (number | null)[] }];
    const a = fillDemoDays("eld_x", real, "2026-12-01", 14 * 60 + 30, 7);
    const b = fillDemoDays("eld_x", real, "2026-12-01", 14 * 60 + 30, 7);
    expect(a).toEqual(b); // same date → same numbers on every reload
    expect(a).toHaveLength(7);
    const today = a.at(-1)!;
    expect(today.steps).toBe(9059); // real steps kept
    expect(today.hourlyHr[10]).toBe(88); // real hour kept
    expect(today.hourlyHr.slice(15).every((v) => v === null)).toBe(true); // nothing invented for hours that haven't happened
    expect(today.filled).toEqual(expect.arrayContaining(["hourlyHr", "sleep", "restingHr"]));
    expect(today.filled).not.toContain("steps");
    const old = a[0];
    expect(old.sleepMinutes! > 300 && old.sleepMinutes! < 520).toBe(true);
    expect(old.restingHr! >= 60 && old.restingHr! <= 75).toBe(true);
  });

  it("local time conversion uses her time zone", () => {
    expect(localParts("2026-11-30T20:00:00Z", "Asia/Kolkata")).toEqual({ date: "2026-12-01", minute: 90 });
  });
});
