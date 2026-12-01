import type { Elder, Vital, VitalKind, WatchDay, WatchDaySummary } from "@kaiseho/shared";
import { emit } from "../../engine/events";
import { addDays, localDate, nowIso } from "../../engine/ids";
import { getRepo } from "../../repo";
import { UNIT, classify, targetsFor } from "./vitals";

/**
 * Smartwatch data: Galaxy Watch → Samsung Health → Android Health Connect → the Life Dashboard
 * Companion app (F-Droid, MIT) → POST /webhooks/health. Payload format:
 * https://github.com/owen282000/life-dashboard-companion-app/blob/main/docs/webhook.md
 *
 * Everything is idempotent, because the app re-sends overlapping windows:
 *  - heart rate is stored per local minute (a re-sent sample overwrites itself);
 *  - sleep sessions and step records are keyed by their Health Connect id;
 *  - daily step totals come straight from Health Connect (phone + watch counted once);
 *  - SpO2, blood pressure and weight become Vitals with an id derived from the record id.
 * KaiseHo never diagnoses: watch readings are charted and mentioned gently, never turned into alerts here.
 */

type Rec = Record<string, unknown>;
const num = (v: unknown): number | undefined => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  if (v && typeof v === "object" && "value" in (v as Rec)) return num((v as Rec).value);
  return undefined;
};
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const arr = (v: unknown): Rec[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Rec[]) : []);
const pick = (r: Rec, ...keys: string[]) => { for (const k of keys) { const n = num(r[k]); if (n !== undefined) return n; } return undefined; };
const timeOf = (r: Rec) => str(r.time) ?? str(r.end_time) ?? str(r.bucket_start) ?? str(r.start_time);

/** Her local date and minute of the day for an instant. */
export function localParts(iso: string, tz: string): { date: string; minute: number } | undefined {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}
const hhmm = (iso: string, tz: string) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

/** A short stable id from a Health Connect record id (for vitals). */
function stableId(prefix: string, uuid: string) {
  let h = 2166136261;
  for (let i = 0; i < uuid.length; i++) { h ^= uuid.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${prefix}_${(h >>> 0).toString(36)}${uuid.length.toString(36)}`;
}

export interface IngestResult { test?: boolean; heartRate: number; steps: number; sleep: number; restingHr: number; vitals: number; days: string[]; ignored: string[] }

export async function ingestHealthPayload(elder: Elder, body: Rec): Promise<IngestResult> {
  const repo = getRepo();
  const tz = elder.tz || "Asia/Kolkata";
  const out: IngestResult = { heartRate: 0, steps: 0, sleep: 0, restingHr: 0, vitals: 0, days: [], ignored: [] };
  if (body.test === true) return { ...out, test: true };

  const days = new Map<string, WatchDay>();
  const day = async (date: string) => {
    let d = days.get(date);
    if (!d) { d = (await repo.getWatchDay(elder.elderId, date)) ?? { elderId: elder.elderId, date, updatedAt: nowIso() }; days.set(date, d); }
    return d;
  };

  // Heart rate: raw samples {bpm, time} or buckets {avg, bucket_start}.
  for (const r of arr(body.heart_rate)) {
    const bpm = pick(r, "bpm", "avg", "beats_per_minute");
    const t = timeOf(r);
    if (bpm === undefined || !t || bpm < 25 || bpm > 250) continue;
    const lp = localParts(t, tz);
    if (!lp) continue;
    const d = await day(lp.date);
    (d.hr ??= {})[String(lp.minute)] = Math.round(bpm);
    out.heartRate++;
  }

  // Resting heart rate: one value per day (the latest wins).
  for (const r of arr(body.resting_heart_rate)) {
    const bpm = pick(r, "bpm", "avg", "beats_per_minute");
    const t = timeOf(r);
    if (bpm === undefined || !t || bpm < 25 || bpm > 200) continue;
    const lp = localParts(t, tz);
    if (!lp) continue;
    (await day(lp.date)).restingHr = Math.round(bpm);
    out.restingHr++;
  }

  // Steps: Health Connect's daily totals are authoritative; raw records only fill days without one.
  const totals = new Set<string>();
  for (const r of arr(body.daily_totals)) {
    const date = str(r.date);
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const d = await day(date);
    const steps = num(r.steps);
    if (steps !== undefined) { d.steps = Math.round(steps); totals.add(date); out.steps++; }
    const meters = num(r.distance_meters);
    if (meters !== undefined) d.distanceM = Math.round(meters);
  }
  for (const r of arr(body.steps)) {
    const count = pick(r, "count", "total");
    const t = str(r.start_time) ?? str(r.bucket_start) ?? timeOf(r);
    const id = str(r.uuid) ?? (t ? `t:${t}` : undefined);
    if (count === undefined || !t || !id) continue;
    const lp = localParts(t, tz);
    if (!lp) continue;
    const d = await day(lp.date);
    (d.stepRecords ??= {})[id] = Math.round(count);
    if (!totals.has(lp.date)) d.steps = Object.values(d.stepRecords).reduce((a, b) => a + b, 0);
    out.steps++;
  }

  // Sleep sessions, filed under the day she woke up.
  for (const r of arr(body.sleep)) {
    const end = str(r.session_end_time) ?? str(r.end_time);
    const secs = pick(r, "duration_seconds");
    const start = str(r.start_time) ?? (end && secs !== undefined ? new Date(new Date(end).getTime() - secs * 1000).toISOString() : undefined);
    if (!end || !start) continue;
    const lp = localParts(end, tz);
    if (!lp) continue;
    const stages: Record<string, number> = {};
    for (const s of arr(r.stages)) {
      const name = str(s.stage) ?? "unknown";
      const sd = pick(s, "duration_seconds") ?? ((str(s.end_time) && str(s.start_time)) ? (new Date(str(s.end_time)!).getTime() - new Date(str(s.start_time)!).getTime()) / 1000 : 0);
      const key = name === "awake_in_bed" || name === "out_of_bed" ? "awake" : name;
      stages[key] = (stages[key] ?? 0) + Math.round(sd / 60);
    }
    const asleep = Object.entries(stages).filter(([k]) => k !== "awake").reduce((a, [, v]) => a + v, 0);
    const minutes = asleep || Math.round((secs ?? (new Date(end).getTime() - new Date(start).getTime()) / 1000) / 60);
    const d = await day(lp.date);
    (d.sleep ??= {})[str(r.uuid) ?? `${start}|${end}`] = { start, end, minutes, stages };
    out.sleep++;
  }

  // Readings that the rest of KaiseHo already understands: SpO2, blood pressure, weight.
  const vitals: [string, VitalKind, (r: Rec) => { value?: number; value2?: number }][] = [
    ["oxygen_saturation", "spo2", (r) => ({ value: pick(r, "percentage", "percent", "value") })],
    ["blood_pressure", "bp", (r) => ({ value: pick(r, "systolic", "systolic_mmhg"), value2: pick(r, "diastolic", "diastolic_mmhg") })],
    ["weight", "weight", (r) => ({ value: pick(r, "kilograms", "weight_kg", "kg", "value") })],
  ];
  const targets = targetsFor(elder);
  const plausible: Partial<Record<VitalKind, [number, number]>> = { spo2: [50, 100], bp: [50, 260], weight: [20, 250] };
  for (const [key, kind, read] of vitals) {
    for (const r of arr(body[key])) {
      const { value, value2 } = read(r);
      const t = timeOf(r);
      const [lo, hi] = plausible[kind]!;
      if (value === undefined || !t || value < lo || value > hi || (kind === "bp" && (!value2 || value2 < 30 || value2 > 160))) continue;
      const lp = localParts(t, tz);
      if (!lp) continue;
      const v: Vital = {
        elderId: elder.elderId, vitalId: stableId("wv", str(r.uuid) ?? `${key}|${t}`), kind, value: Math.round(value * 10) / 10,
        value2: kind === "bp" ? Math.round(value2!) : undefined, unit: UNIT[kind], date: lp.date, measuredAt: new Date(t).toISOString(),
        status: classify(kind, value, value2, undefined, targets), source: "watch",
      };
      await repo.putVital(v);
      out.vitals++;
    }
  }

  const known = new Set(["timestamp", "timezone", "app_version", "source", "sequence", "daily_totals", "heart_rate", "resting_heart_rate", "steps", "sleep", "oxygen_saturation", "blood_pressure", "weight", "_diagnostics", "_resolutions", "deleted_records", "deletions_unavailable", "records_outside_window", "backfill", "window_start", "window_end", "window_complete", "writeback", "test", "message"]);
  out.ignored = Object.keys(body).filter((k) => !known.has(k) && Array.isArray(body[k]) && (body[k] as unknown[]).length);

  for (const d of days.values()) { d.updatedAt = nowIso(); await repo.putWatchDay(d); }
  out.days = [...days.keys()].sort();
  if (out.days.length || out.vitals) {
    emit("watch.synced", elder.familyId, { days: out.days, heartRate: out.heartRate, steps: out.steps, sleep: out.sleep, vitals: out.vitals, label: `⌚ Watch synced: ${out.days.length} day${out.days.length === 1 ? "" : "s"}` }, elder.elderId);
  }
  return out;
}

export function summarize(d: WatchDay, tz = "Asia/Kolkata"): WatchDaySummary {
  const samples = Object.entries(d.hr ?? {}).map(([m, bpm]) => ({ m: Number(m), bpm }));
  const hourly: (number | null)[] = Array.from({ length: 24 }, (_, h) => {
    const hs = samples.filter((s) => Math.floor(s.m / 60) === h);
    return hs.length ? Math.round(hs.reduce((a, s) => a + s.bpm, 0) / hs.length) : null;
  });
  const bpms = samples.map((s) => s.bpm);
  const sessions = Object.values(d.sleep ?? {}).sort((a, b) => a.start.localeCompare(b.start));
  const main = [...sessions].sort((a, b) => b.minutes - a.minutes)[0];
  const stages: WatchDaySummary["sleepStages"] = {};
  for (const s of sessions) for (const k of ["awake", "light", "deep", "rem"] as const) if (s.stages[k]) stages[k] = (stages[k] ?? 0) + s.stages[k]!;
  return {
    date: d.date,
    steps: d.steps,
    restingHr: d.restingHr,
    avgHr: bpms.length ? Math.round(bpms.reduce((a, b) => a + b, 0) / bpms.length) : undefined,
    minHr: bpms.length ? Math.min(...bpms) : undefined,
    maxHr: bpms.length ? Math.max(...bpms) : undefined,
    hourlyHr: hourly,
    sleepMinutes: sessions.length ? sessions.reduce((a, s) => a + s.minutes, 0) : undefined,
    sleepStages: Object.keys(stages).length ? stages : undefined,
    bedtime: main ? hhmm(main.start, tz) : undefined,
    wakeTime: main ? hhmm(main.end, tz) : undefined,
  };
}

export async function watchSummaries(elder: Elder, days = 14): Promise<WatchDaySummary[]> {
  const since = addDays(localDate(elder.tz), -(days - 1));
  return (await getRepo().listWatchDays(elder.elderId, since)).map((d) => summarize(d, elder.tz));
}

/** When the phone last delivered real data (the newest day it touched). */
export async function lastWatchSync(elder: Elder): Promise<string | undefined> {
  const all = await getRepo().listWatchDays(elder.elderId);
  return all.reduce<string | undefined>((a, d) => (!a || d.updatedAt > a ? d.updatedAt : a), undefined);
}

// ---------------------------------------------------------------- demo fill
// DEMO_MODE only: fills the days and hours the watch hasn't sent yet with plausible readings for a 68-year-old,
// so the charts are complete for a demo. Deterministic (same date → same numbers), real data always wins,
// and every filled field is listed in `filled` on the day. Never used for the call context or the doctor brief.

function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}
const between = (r: () => number, lo: number, hi: number) => lo + r() * (hi - lo);

/** Her usual day, as bpm above resting heart rate by hour: asleep, morning walk, errands, afternoon rest, evening walk. */
const LIFT = [-3, -4, -4, -4, -3, -1, 4, 24, 20, 12, 13, 14, 10, 6, 5, 8, 12, 19, 12, 9, 8, 6, 3, 0];

export type FilledSummary = WatchDaySummary & { filled?: string[] };

export function fillDemoDays(elderId: string, real: WatchDaySummary[], today: string, nowMinute: number, days = 14): FilledSummary[] {
  const byDate = new Map(real.map((d) => [d.date, d]));
  const out: FilledSummary[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(today, -i);
    const isToday = date === today;
    const r = rng(`${elderId}|${date}`);
    const base = byDate.get(date);
    const d: FilledSummary = base ? { ...base, hourlyHr: [...base.hourlyHr] } : { date, hourlyHr: Array(24).fill(null) };
    const filled: string[] = [];

    if (d.restingHr === undefined) { d.restingHr = Math.round(between(r, 65, 71)); filled.push("restingHr"); }
    const rhr = d.restingHr;
    const lastHour = isToday ? Math.floor(nowMinute / 60) : 23;
    let hrFilled = false;
    for (let h = 0; h <= lastHour; h++) {
      if (d.hourlyHr[h] !== null) continue;
      d.hourlyHr[h] = Math.round(rhr + LIFT[h] + between(r, -3, 3));
      hrFilled = true;
    }
    if (hrFilled) {
      filled.push("hourlyHr");
      const vals = d.hourlyHr.filter((x): x is number => x !== null);
      d.avgHr = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
      d.minHr = Math.min(d.minHr ?? Infinity, ...vals);
      d.maxHr = Math.max(d.maxHr ?? -Infinity, ...vals);
    }

    if (d.steps === undefined) {
      const full = Math.round(between(r, 4300, 7900) / 10) * 10;
      d.steps = isToday ? Math.round((full * Math.min(1, Math.max(0, nowMinute - 360) / 900)) / 10) * 10 : full;
      filled.push("steps");
    }

    // Last night's sleep (filed under the morning she woke). Today's only once it's past her usual waking time.
    if (d.sleepMinutes === undefined && (!isToday || nowMinute >= 7 * 60)) {
      const bed = Math.round(between(r, 22 * 60 + 5, 23 * 60 + 5)); // minutes after midnight the night before
      const wake = Math.round(between(r, 5 * 60 + 35, 6 * 60 + 25));
      const inBed = 24 * 60 - bed + wake;
      const awake = Math.round(inBed * between(r, 0.04, 0.08));
      const deep = Math.round(inBed * between(r, 0.12, 0.18));
      const rem = Math.round(inBed * between(r, 0.17, 0.23));
      const light = inBed - awake - deep - rem;
      d.sleepMinutes = inBed - awake;
      d.sleepStages = { awake, light, deep, rem };
      d.bedtime = `${String(Math.floor(bed / 60)).padStart(2, "0")}:${String(bed % 60).padStart(2, "0")}`;
      d.wakeTime = `${String(Math.floor(wake / 60)).padStart(2, "0")}:${String(wake % 60).padStart(2, "0")}`;
      filled.push("sleep");
    }
    if (filled.length) d.filled = filled;
    out.push(d);
  }
  return out;
}

/** One gentle line for the call context: "Watch: slept 6 h 10 m (woke 06:40), 3,200 steps yesterday, resting HR 68." */
export async function watchContextLine(elder: Elder): Promise<string | undefined> {
  const today = localDate(elder.tz);
  const recent = (await watchSummaries(elder, 3)).filter((d) => d.date <= today);
  if (!recent.length) return undefined;
  const t = recent.find((d) => d.date === today);
  const y = recent.find((d) => d.date === addDays(today, -1));
  const bits: string[] = [];
  const sleep = t?.sleepMinutes ? t : undefined;
  if (sleep) bits.push(`slept ${Math.floor(sleep.sleepMinutes! / 60)} h ${sleep.sleepMinutes! % 60} m last night${sleep.wakeTime ? ` (woke ${sleep.wakeTime})` : ""}`);
  if (y?.steps !== undefined) bits.push(`${y.steps.toLocaleString("en-IN")} steps yesterday`);
  if (t?.steps !== undefined && t.steps > 0) bits.push(`${t.steps.toLocaleString("en-IN")} steps so far today`);
  const rhr = t?.restingHr ?? y?.restingHr;
  if (rhr) bits.push(`resting heart rate ${rhr}`);
  return bits.length ? `Watch: ${bits.join(", ")}. Mention gently, never as a diagnosis.` : undefined;
}
