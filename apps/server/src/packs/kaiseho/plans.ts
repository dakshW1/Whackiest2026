import type { Elder, FamilyPlan, Member } from "@kaiseho/shared";
import { ToolRejected } from "../../control/tiers";
import { redactPII } from "../../control/redact";
import { emit } from "../../engine/events";
import { addDays, localDate, newId, nowIso } from "../../engine/ids";
import { getRepo } from "../../repo";
import { gcalLink } from "./feeds";

/**
 * Family plans ("Ravi is coming on Saturday"). The single question parents ask most is
 * "when is someone coming?". KaiseHo tells her once, warmly, answers when she asks,
 * and the plan lands on the family calendar feed.
 */
const DOW = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DOW_HI: Record<string, number> = { ravivar: 0, somvar: 1, mangalvar: 2, budhvar: 3, guruvar: 4, shukravar: 5, shanivar: 6 };
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "saturday", "tomorrow", "kal", "12 dec", "12/12", "2026-12-12" → YYYY-MM-DD (always today or later). */
export function parsePlanDate(text: string, today: string): string | null {
  const t = text.toLowerCase();
  const iso = t.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  if (iso) return iso[0];
  if (/\b(today|aaj)\b/.test(t)) return today;
  if (/\b(day after tomorrow|parso|parson)\b/.test(t)) return addDays(today, 2);
  if (/\b(tomorrow|kal)\b/.test(t)) return addDays(today, 1);
  const todayDow = new Date(`${today}T00:00:00Z`).getUTCDay();
  const nextWeek = /\bnext\s+(week|sun|mon|tue|wed|thu|fri|sat)/.test(t);
  for (let i = 0; i < 7; i++) {
    if (new RegExp(`\\b${DOW[i].slice(0, 3)}(${DOW[i].slice(3)})?\\b`).test(t)) {
      let ahead = (i - todayDow + 7) % 7;
      if (ahead === 0 && !/\btoday\b/.test(t)) ahead = 7;
      if (nextWeek && ahead < 7) ahead += 7;
      return addDays(today, ahead);
    }
  }
  for (const [w, i] of Object.entries(DOW_HI)) if (t.includes(w)) return addDays(today, ((i - todayDow + 7) % 7) || 7);
  if (/\bnext week\b/.test(t)) return addDays(today, 7);
  if (/\bweekend\b/.test(t)) return addDays(today, ((6 - todayDow + 7) % 7) || 7);
  const dm = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/) ?? t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})\b/);
  const slash = t.match(/\b(\d{1,2})[/.](\d{1,2})\b/);
  let day: number | undefined, month: number | undefined;
  if (dm) { const a = dm[1], b = dm[2]; if (/^\d/.test(a)) { day = +a; month = MONTHS.indexOf(b.slice(0, 3)) + 1; } else { month = MONTHS.indexOf(a.slice(0, 3)) + 1; day = +b; } }
  else if (slash) { day = +slash[1]; month = +slash[2]; }
  if (day && month && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
    let year = Number(today.slice(0, 4));
    let d = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (d < today) { year += 1; d = `${year}-${d.slice(5)}`; }
    return d;
  }
  return null;
}

/** "6pm", "6:30 pm", "18:00", "shaam" → "HH:MM" or undefined. */
export function parsePlanTime(text: string): string | undefined {
  const t = text.toLowerCase();
  const m = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/) ?? t.match(/\b(\d{1,2}):(\d{2})\b/);
  if (m) {
    let h = Number(m[1]); const min = Number(m[2] ?? 0);
    if (m[3] === "pm" && h < 12) h += 12;
    if (m[3] === "am" && h === 12) h = 0;
    if (h <= 23 && min <= 59) return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  }
  if (/\b(morning|subah)\b/.test(t)) return "10:00";
  if (/\b(evening|shaam|sham)\b/.test(t)) return "18:00";
  if (/\b(night|raat)\b/.test(t)) return "20:00";
  return undefined;
}

export function guessKind(text: string): FamilyPlan["kind"] {
  const t = text.toLowerCase();
  if (/\b(video ?call|call|phone)\b/.test(t)) return "call";
  if (/\b(trip|travel|temple|yatra|holiday|outing)\b/.test(t)) return "trip";
  if (/\b(visit|visiting|coming|come|aa raha|aa rahi|aayega|aayegi|staying|home)\b/.test(t)) return "visit";
  if (/\b(wedding|function|puja|pooja|party|birthday)\b/.test(t)) return "event";
  return "other";
}

/** "/plan Ravi visiting Saturday 6pm" → a plan. "I"/"me" = the sender. */
export function parsePlan(text: string, today: string, me: Member, members: Member[]): { who: string; what: string; date: string; time?: string; kind: FamilyPlan["kind"] } | null {
  const date = parsePlanDate(text, today);
  if (!date) return null;
  const first = text.trim().split(/\s+/)[0] ?? "";
  const named = members.find((m) => m.name.toLowerCase().startsWith(first.toLowerCase()) && first.length >= 3);
  const who = /^(i|me|main|mai)$/i.test(first) ? me.name : named ? named.name : me.name;
  const kind = guessKind(text);
  const strip = text
    .replace(new RegExp(`^${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+`, "i"), named || /^(i|me|main|mai)$/i.test(first) ? "" : `${first} `)
    .replace(/\b(on|this|next|coming)\s+(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/gi, "")
    .replace(/\b(today|tomorrow|day after tomorrow|kal|parso|aaj|next week|this weekend|weekend)\b/gi, "")
    .replace(/\b(sun|mon|tue|wed|thu|fri|sat)(day|nesday|urday|sday|rsday)?\b/gi, "")
    .replace(/\b\d{1,2}(:\d{2})?\s*(am|pm)\b|\b\d{1,2}:\d{2}\b|\bat\b/gi, "")
    .replace(/\s{2,}/g, " ").trim();
  const what = strip.length >= 3 ? strip : kind === "visit" ? "coming home" : kind === "call" ? "video call" : "plan";
  return { who, what: what.slice(0, 80), date, time: parsePlanTime(text), kind };
}

export async function addPlan(elder: Elder, input: { who: string; what: string; date: string; time?: string; kind?: FamilyPlan["kind"] }, by: string): Promise<{ plan: FamilyPlan; calendarLink: string }> {
  const today = localDate(elder.tz);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || input.date < today) throw new ToolRejected("that date is in the past", "give a date from today on, e.g. 2026-12-12 or 'Saturday'");
  if (input.date > addDays(today, 180)) throw new ToolRejected("that's more than 6 months away", "add it nearer the time");
  const plan: FamilyPlan = {
    familyId: elder.familyId, planId: newId("plan"), elderIds: [elder.elderId],
    who: redactPII(input.who).slice(0, 40), what: redactPII(input.what).slice(0, 80), kind: input.kind ?? guessKind(input.what),
    date: input.date, time: input.time && /^\d{2}:\d{2}$/.test(input.time) ? input.time : undefined, createdBy: by, createdAt: nowIso(),
  };
  const repo = getRepo();
  const dup = (await repo.listPlans(elder.familyId)).find((p) => p.date === plan.date && p.who.toLowerCase() === plan.who.toLowerCase() && p.kind === plan.kind);
  if (dup) return { plan: dup, calendarLink: planCalendarLink(elder, dup) };
  await repo.putPlan(plan);
  emit("plan.updated", elder.familyId, { plan, label: `🗓️ ${plan.who}: ${plan.what} (${spokenDay(plan.date, today)})` }, elder.elderId);
  const { automationEvent } = await import("./automations");
  await automationEvent(elder, "plan.added", { who: plan.who, what: plan.what, date: plan.date, time: plan.time, kind: plan.kind });
  return { plan, calendarLink: planCalendarLink(elder, plan) };
}

export const planCalendarLink = (elder: Elder, p: FamilyPlan) =>
  gcalLink({ title: `${p.who}: ${p.what} (${elder.preferredName})`, startLocal: p.time ? `${p.date}T${p.time}` : p.date, allDay: !p.time, minutes: 120, tz: elder.tz, details: "Shared with KaiseHo so she knows it's coming." });

export async function removePlan(elder: Elder, planId: string): Promise<void> {
  await getRepo().deletePlan(elder.familyId, planId);
  emit("plan.updated", elder.familyId, { planId, removed: true, label: "🗓️ A family plan was removed" }, elder.elderId);
}

export async function upcomingPlans(elder: Elder, days = 30): Promise<(FamilyPlan & { spoken: string })[]> {
  const today = localDate(elder.tz);
  return (await getRepo().listPlans(elder.familyId))
    .filter((p) => p.elderIds.includes(elder.elderId) && p.date >= today && p.date <= addDays(today, days))
    .map((p) => ({ ...p, spoken: `${spokenDay(p.date, today)}${p.time ? ` at ${spokenTime(p.time)}` : ""}` }));
}

export function spokenDay(date: string, today: string): string {
  if (date === today) return "today";
  if (date === addDays(today, 1)) return "tomorrow";
  const d = new Date(`${date}T00:00:00Z`);
  const days = Math.round((d.getTime() - Date.parse(`${today}T00:00:00Z`)) / 86400_000);
  const name = new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "UTC" }).format(d);
  const dm = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(d);
  return days < 7 ? `this ${name} (${dm})` : `${name} ${dm}`;
}
const spokenTime = (hm: string) => { const [h, m] = hm.split(":").map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`; };

/** For her call: what's coming in the next 10 days, and which plans she hasn't been told yet. */
export async function familyPlansNote(elder: Elder): Promise<string> {
  const plans = await upcomingPlans(elder, 10);
  if (!plans.length) return "none";
  const lines = plans.slice(0, 4).map((p) => `${p.who}: ${p.what}, ${p.spoken}${p.elderTold ? "" : " [NEW: tell her once, warmly]"}`);
  return `${lines.join("; ")}. If she asks when someone is coming, answer from this list. If someone she asks about isn't here, say you'll ask them and call relay_wish.`;
}

export async function markPlansTold(elder: Elder): Promise<void> {
  const repo = getRepo();
  for (const p of await upcomingPlans(elder, 10)) if (!p.elderTold) {
    const { spoken: _s, ...plan } = p;
    await repo.putPlan({ ...plan, elderTold: true });
  }
}
