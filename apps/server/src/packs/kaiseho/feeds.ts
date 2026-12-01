import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Elder, Family } from "@kaiseho/shared";
import { env } from "../../env";
import { addDays, localDate } from "../../engine/ids";
import { escapeHtml } from "../../engine/notify/telegram";
import { getRepo } from "../../repo";
import { localToUtc } from "./reminders";

/**
 * Family feeds that plug straight into apps they already use, with no OAuth and no n8n:
 *  - "Add to Google Calendar" links on every booking card (one tap, prefilled event).
 *  - A calendar feed (.ics) they subscribe to once in Google/Apple Calendar: doctor visits,
 *    deliveries and family visits appear by themselves.
 *  - A health sheet (.csv) for Google Sheets' =IMPORTDATA(): a live log, refreshed hourly.
 *  - An expiring read-only doctor brief link to forward to the doctor on WhatsApp.
 * Each feed only works while its automation is switched on, behind a rotatable random token.
 */

// ---------------------------------------------------------------- tokens

/** Demo families get a stable token (so a calendar subscription survives a reseed); real ones a random one. */
export async function ensureFeedToken(familyId: string, rotate = false): Promise<string> {
  const repo = getRepo();
  const fam = await repo.getFamily(familyId);
  if (!fam) throw new Error("unknown family");
  if (fam.feedToken && !rotate) return fam.feedToken;
  fam.feedToken = env.DEMO_MODE && !rotate
    ? createHmac("sha256", env.INTERNAL_TOKEN).update(`feed:${familyId}`).digest("base64url").slice(0, 22)
    : randomBytes(16).toString("base64url");
  await repo.putFamily(fam);
  return fam.feedToken;
}

export function sameToken(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  const A = Buffer.from(a), B = Buffer.from(b);
  return A.length === B.length && timingSafeEqual(A, B);
}

export async function familyByFeedToken(token: string): Promise<Family | undefined> {
  const repo = getRepo();
  // Demo store has one family; a real deployment would index the token.
  for (const e of await repo.listAllElders()) {
    const f = await repo.getFamily(e.familyId);
    if (f && sameToken(f.feedToken, token)) return f;
  }
  return undefined;
}

export function feedUrls(token: string) {
  const ics = `${env.PUBLIC_BASE_URL}/feeds/${token}/calendar.ics`;
  const csv = `${env.PUBLIC_BASE_URL}/feeds/${token}/health.csv`;
  const webcal = ics.replace(/^https?:\/\//, "webcal://");
  return {
    ics, webcal, csv,
    googleSubscribe: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`,
    sheetsFormula: `=IMPORTDATA("${csv}")`,
  };
}

// ---------------------------------------------------------------- Google Calendar "add" links

const compact = (localIso: string) => localIso.slice(0, 16).replace(/[-:]/g, "") + "00";

/** A prefilled Google Calendar event (opens in the app on phones). Local times + ctz, no UTC maths. */
export function gcalLink(ev: { title: string; startLocal: string; minutes?: number; allDay?: boolean; tz: string; details?: string; location?: string }): string {
  let dates: string;
  if (ev.allDay || ev.startLocal.length <= 10) {
    const d = ev.startLocal.slice(0, 10);
    dates = `${d.replace(/-/g, "")}/${addDays(d, 1).replace(/-/g, "")}`;
  } else {
    const start = localToUtc(ev.startLocal, ev.tz);
    const end = new Date(start.getTime() + (ev.minutes ?? 60) * 60_000);
    const endLocal = new Intl.DateTimeFormat("sv-SE", { timeZone: ev.tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(end).replace(" ", "T");
    dates = `${compact(ev.startLocal)}/${compact(endLocal)}`;
  }
  const q = new URLSearchParams({ action: "TEMPLATE", text: ev.title.slice(0, 120), dates, ctz: ev.tz });
  if (ev.details) q.set("details", ev.details.slice(0, 400));
  if (ev.location) q.set("location", ev.location.slice(0, 120));
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

// ---------------------------------------------------------------- calendar feed (.ics)

export interface CalItem { uid: string; title: string; startLocal: string; minutes?: number; allDay?: boolean; tz: string; details?: string; location?: string; kind: "doctor" | "delivery" | "visit" | "occasion" }

/** Everything worth a calendar slot for this family, from 14 days ago to 60 days ahead. */
export async function calendarItems(familyId: string): Promise<CalItem[]> {
  const repo = getRepo();
  const items: CalItem[] = [];
  for (const elder of await repo.listEldersByFamily(familyId)) {
    const n = elder.preferredName;
    const today = localDate(elder.tz);
    const from = addDays(today, -14), to = addDays(today, 60);
    const inRange = (d?: string) => Boolean(d && d.slice(0, 10) >= from && d.slice(0, 10) <= to);
    for (const a of await repo.listAppointments(elder.elderId)) {
      if (a.status !== "confirmed" || !inRange(a.slotLocalIso)) continue;
      items.push({ uid: `${a.appointmentId}@kaiseho`, kind: "doctor", title: `${n}: ${a.doctor} (${a.reason})`, startLocal: a.slotLocalIso!, minutes: 60, tz: elder.tz, location: a.clinicName,
        details: `Booked by KaiseHo with ${a.clinicName}. ${n} has been told in her call. Take her medicine strips and BP notebook.` });
    }
    for (const e of await repo.listErrands(elder.elderId)) {
      if (e.status !== "booked" || !inRange(e.outcome?.etaLocalIso)) continue;
      items.push({ uid: `${e.errandId}@kaiseho`, kind: "delivery", title: `${n}: ${e.kind === "gas" ? "Gas cylinder" : "Delivery"} from ${e.vendorName}`, startLocal: e.outcome!.etaLocalIso!, minutes: 180, tz: elder.tz,
        details: `${e.outcome?.summary ?? ""}${e.kind === "gas" ? " Delivery code goes only to the person at her door." : ""}`.trim() });
    }
    for (const o of await repo.listOccasions(familyId)) {
      if (o.elderId && o.elderId !== elder.elderId) continue;
      const year = today.slice(0, 4);
      const date = o.date.length === 5 ? `${year}-${o.date}` : o.date;
      const d = date < from && o.date.length === 5 ? `${Number(year) + 1}-${o.date}` : date;
      if (!inRange(d)) continue;
      items.push({ uid: `${o.occasionId}-${d.slice(0, 4)}@kaiseho`, kind: "occasion", title: o.isElders ? `${n}'s ${o.kind}` : o.title, startLocal: d, allDay: true, tz: elder.tz, details: o.isElders ? `Call ${n} today!` : `${n} will remember to wish them.` });
    }
  }
  const tz = (await repo.listEldersByFamily(familyId))[0]?.tz ?? env.TIMEZONE_DEFAULT;
  for (const p of await repo.listPlans(familyId)) {
    items.push({ uid: `${p.planId}@kaiseho`, kind: "visit", title: `${p.who}: ${p.what}`, startLocal: p.time ? `${p.date}T${p.time}` : p.date, allDay: !p.time, minutes: 120, tz, details: "Family plan shared with KaiseHo (she hears about it in her call)." });
  }
  return items.sort((a, b) => a.startLocal.localeCompare(b.startLocal));
}

const icsEscape = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
/** RFC 5545 line folding at 73 octets-ish (ASCII-safe enough for our text). */
const fold = (line: string) => line.length <= 73 ? line : line.match(/.{1,73}/g)!.join("\r\n ");
const utcStamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export function renderIcs(name: string, items: CalItem[]): string {
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//KaiseHo//Ek Call//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(name)}`, "X-WR-CALDESC:Doctor visits\\, deliveries and family visits from KaiseHo", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"];
  const now = utcStamp(new Date());
  for (const it of items) {
    L.push("BEGIN:VEVENT", `UID:${it.uid}`, `DTSTAMP:${now}`);
    if (it.allDay || it.startLocal.length <= 10) {
      const d = it.startLocal.slice(0, 10);
      L.push(`DTSTART;VALUE=DATE:${d.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${addDays(d, 1).replace(/-/g, "")}`);
    } else {
      const start = localToUtc(it.startLocal, it.tz);
      L.push(`DTSTART:${utcStamp(start)}`, `DTEND:${utcStamp(new Date(start.getTime() + (it.minutes ?? 60) * 60_000))}`);
    }
    L.push(fold(`SUMMARY:${icsEscape(it.title)}`));
    if (it.details) L.push(fold(`DESCRIPTION:${icsEscape(it.details)}`));
    if (it.location) L.push(fold(`LOCATION:${icsEscape(it.location)}`));
    if (it.kind === "doctor") L.push("BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Doctor visit tomorrow", "TRIGGER:-PT18H", "END:VALARM");
    L.push("END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return `${L.join("\r\n")}\r\n`;
}

// ---------------------------------------------------------------- health sheet (.csv)

const csvCell = (v: unknown) => { const s = v === undefined || v === null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** One row per reading or medicine slot, newest first, last 90 days. Medicines only if she shares them. */
export async function healthCsv(familyId: string): Promise<string> {
  const repo = getRepo();
  const rows: (string | number | undefined)[][] = [["Date", "Time", "Who", "Type", "What", "Value", "Status"]];
  const out: { sort: string; row: (string | number | undefined)[] }[] = [];
  for (const e of await repo.listEldersByFamily(familyId)) {
    const since = addDays(localDate(e.tz), -89);
    const time = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: e.tz, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
    for (const v of await repo.listVitals(e.elderId, since)) {
      const label = { sugar: "Sugar", bp: "Blood pressure", weight: "Weight", spo2: "Oxygen (SpO2)", temperature: "Temperature" }[v.kind];
      out.push({ sort: v.measuredAt, row: [v.date, time(v.measuredAt), e.preferredName, "Reading", `${label}${v.context ? ` (${v.context.replace("_", " ")})` : ""}`, v.kind === "bp" ? `${v.value}/${v.value2} ${v.unit}` : `${v.value} ${v.unit}`, v.status.replace("_", " ")] });
    }
    if (e.privacy.shareMedicines) {
      for (const l of await repo.listMedLogs(e.elderId, since)) {
        out.push({ sort: l.loggedAt, row: [l.date, time(l.loggedAt), e.preferredName, "Medicine", `${l.medName} (${l.slot})`, "", l.status] });
      }
    }
  }
  out.sort((a, b) => b.sort.localeCompare(a.sort));
  for (const o of out) rows.push(o.row);
  return `${rows.map((r) => r.map(csvCell).join(",")).join("\n")}\n`;
}

// ---------------------------------------------------------------- doctor share link

/** An expiring link the family forwards to the doctor. Expires the day after the visit (or in 3 days). */
export async function ensureDoctorShare(elder: Elder, appointmentId?: string, visitDate?: string): Promise<string> {
  const today = localDate(elder.tz);
  const expires = `${addDays(visitDate && visitDate >= today ? visitDate : today, visitDate ? 1 : 3)}T23:59:00`;
  const cur = elder.doctorShare;
  if (!cur || cur.expiresAt < `${today}T00:00` || cur.appointmentId !== appointmentId) {
    elder.doctorShare = { token: randomBytes(12).toString("base64url"), expiresAt: expires, appointmentId };
  } else elder.doctorShare = { ...cur, expiresAt: expires > cur.expiresAt ? expires : cur.expiresAt };
  await getRepo().putElder(elder);
  return `${env.PUBLIC_BASE_URL}/share/doctor/${elder.elderId}?k=${elder.doctorShare.token}`;
}

export function doctorShareOk(elder: Elder | undefined, k?: string): elder is Elder {
  if (!elder?.doctorShare || !sameToken(elder.doctorShare.token, k)) return false;
  return elder.doctorShare.expiresAt >= localDate(elder.tz);
}

type Brief = Awaited<ReturnType<typeof import("./health").doctorBrief>>;

/** A clean, printable page for the doctor: what they need in one minute, nothing else. */
export function doctorBriefHtml(b: Brief): string {
  const e = escapeHtml;
  const li = (xs: string[]) => xs.length ? `<ul>${xs.map((x) => `<li>${e(x)}</li>`).join("")}</ul>` : `<p class="muted">Nothing recorded.</p>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Patient brief · ${e(b.elder.name)}</title>
<style>body{font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;color:#1d1a16;background:#faf7f2;margin:0;padding:16px}main{max-width:720px;margin:auto;background:#fff;border:1px solid #e8e0d4;border-radius:14px;padding:20px 22px}
h1{font-size:21px;margin:0 0 2px}h2{font-size:14px;text-transform:uppercase;letter-spacing:.06em;color:#9a5b13;margin:20px 0 6px}.muted{color:#6b645b}table{width:100%;border-collapse:collapse;font-size:14px}td,th{text-align:left;padding:5px 6px;border-bottom:1px solid #f0e9df}th{font-weight:600;color:#6b645b}
.pill{display:inline-block;background:#fdf0dc;border-radius:99px;padding:1px 9px;font-size:12px;margin-right:4px}.q li{margin:3px 0}footer{margin-top:18px;font-size:12px;color:#6b645b}@media print{body{background:#fff}main{border:0}}</style></head><body><main>
<h1>${e(b.elder.name)}${b.elder.age ? `, ${b.elder.age}` : ""}</h1>
<p class="muted">${e(b.elder.city)} · ${b.period.from} to ${b.period.to} · ${b.callsCompleted} check-in calls${b.nextAppointment ? ` · visit: ${e(b.nextAppointment.doctor)}, ${e(b.nextAppointment.when ?? "")}` : ""}</p>
${b.elder.conditions?.length ? `<p>${b.elder.conditions.map((c) => `<span class="pill">${e(c)}</span>`).join("")}</p>` : ""}
<h2>Questions for the doctor</h2><ol class="q">${b.questionsForDoctor.map((q) => `<li>${e(q)}</li>`).join("")}</ol>
<h2>Medicines and adherence</h2>${b.medicines.length ? `<table><tr><th>Medicine</th><th>When</th><th>Taken</th></tr>${b.medicines.map((m) => `<tr><td>${e(m.name)}</td><td>${e(m.schedule)}</td><td>${m.adherencePct === null ? "–" : `${m.adherencePct}% (${m.taken}/${m.logged})`}</td></tr>`).join("")}</table>` : `<p class="muted">Not shared.</p>`}
<h2>Home readings</h2>${b.vitals.length ? `<table><tr><th>Reading</th><th>Average</th><th>Range</th><th>Out of range</th><th>Latest</th></tr>${b.vitals.map((v) => `<tr><td>${e(v.label)}</td><td>${e(v.avg)} ${e(v.unit)}</td><td>${e(v.range)}</td><td>${v.outOfRange}/${v.count}</td><td>${e(v.latest ?? "–")}</td></tr>`).join("")}</table>` : `<p class="muted">No readings.</p>`}
<h2>Mood, pain and sleep</h2>${li([
    b.mood.average !== null ? `Mood averaged ${b.mood.average}/5${b.mood.lowDays.length ? `; low on ${b.mood.lowDays.join(", ")}` : ""}` : "",
    ...b.pain.slice(-3).map((p) => `${p.date}: ${p.where} pain ${p.level}/10`),
    b.sleepPoorDays ? `Slept poorly on ${b.sleepPoorDays} days` : "",
    ...b.changes.map((c) => c.text),
  ].filter(Boolean))}
<h2>In her own words</h2>${li(b.healthNotes.slice(-5).map((n) => `${n.date}: “${n.text}”`))}
<footer>${e(b.disclaimer)} Shared by her family through KaiseHo; this link expires after the visit.</footer>
</main></body></html>`;
}
