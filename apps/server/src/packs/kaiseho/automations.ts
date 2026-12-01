import type { Appointment, Automation, AutomationId, DayAdvisory, Elder, Member } from "@kaiseho/shared";
import { ToolRejected } from "../../control/tiers";
import { env } from "../../env";
import { bridgeReady, sendBridgeEvent } from "../../engine/bridge";
import { emit } from "../../engine/events";
import { todayForecast, type DayForecast } from "../../engine/forecast";
import { addDays, localDate, newId, nowIso } from "../../engine/ids";
import { escapeHtml as esc, type InlineButton } from "../../engine/notify/telegram";
import { every, scheduleAt } from "../../engine/scheduler";
import { sendSms, smsReady } from "../../engine/sms";
import { isPlaceholderPhone } from "../../engine/calls";
import { getRepo } from "../../repo";
import { createAlert } from "./alerts";
import { ensureDoctorShare, ensureFeedToken, feedUrls, gcalLink } from "./feeds";

/**
 * Automations ("recipes", docs/n8n.md): the family switches on what KaiseHo should do for them
 * beyond the call. All eight run BUILT IN today (Open-Meteo, Twilio SMS, Telegram, calendar and
 * sheet feeds, Gemini). When the family connects n8n, each one can hand its side effects to an
 * n8n workflow (engine = "n8n"): every event below is already sent, signed, to the n8n bridge.
 * Every automation shows exactly what it shares, and the ones that reach outside the family
 * need a named family member's consent.
 */

export interface AutomationDef {
  id: AutomationId;
  icon: string;
  title: string;
  group: "health" | "home" | "family" | "safety";
  when: string;
  then: string;
  shares: string[];
  needsConsent: boolean;
  consentText?: string;
  defaults: Record<string, string | number | boolean>;
  /** What the "Try it" button does (always labelled as a test). */
  testLabel: string;
  /** The n8n workflow that can take over its side effects (docs/n8n.md §7). */
  n8n: string;
}

export const AUTOMATIONS: Record<AutomationId, AutomationDef> = {
  calendar_sync: {
    id: "calendar_sync", icon: "📅", title: "Family calendar", group: "family",
    when: "A doctor visit or delivery is booked, or someone plans a visit",
    then: "It shows up in everyone's Google or Apple Calendar by itself (subscribe once), and every booking card gets an 'Add to Google Calendar' button.",
    shares: ["what it is (Dr. Rao, gas delivery)", "when"], needsConsent: false, defaults: {},
    testLabel: "Send me the calendar links", n8n: "W2 Calendar sync",
  },
  doctor_brief: {
    id: "doctor_brief", icon: "🩺", title: "Doctor brief before visits", group: "health",
    when: "6 PM the evening before a booked doctor visit",
    then: "You get her 30-day summary with a private link to forward to the doctor on WhatsApp, and she's reminded in her call to keep her strips and BP notebook ready.",
    shares: ["name and age", "medicines and how often taken", "home readings", "what she said about her health"], needsConsent: true,
    consentText: "The doctor's link shows her health summary and expires the day after the visit.", defaults: { sendAt: "18:00" },
    testLabel: "Send tonight's brief now", n8n: "W2b Doctor brief",
  },
  heat_watch: {
    id: "heat_watch", icon: "🌡️", title: "Heat and storm watch", group: "safety",
    when: "Every morning at 6, KaiseHo checks today's forecast for her town",
    then: "On a very hot, stormy or heavy-rain day she's told what to do in her call (stay in 12–4, keep water close), and you get a heads-up with a one-tap ORS order.",
    shares: ["her town (for the forecast)"], needsConsent: false, defaults: { checkAt: "06:00", heatC: 38 },
    testLabel: "Try a 41°C day", n8n: "W4 Heat and storm watch",
  },
  bills_pension: {
    id: "bills_pension", icon: "🧾", title: "Bills and pension", group: "home",
    when: "You forward a bill SMS, email or photo to the bot (or she mentions one in a call)",
    then: "It becomes a due-date card with a ✅ Paid button and a reminder 2 days before. Pension credits are logged, delivery messages close errands, and fake KYC or power-cut messages are flagged and she's warned.",
    shares: ["nothing leaves KaiseHo"], needsConsent: false, defaults: { remindDaysBefore: 2 },
    testLabel: "Read a sample electricity bill", n8n: "W5 Bills and pension (Gmail)",
  },
  bp_watch: {
    id: "bp_watch", icon: "💓", title: "BP watch", group: "health",
    when: "Her BP is high 3 times within 3 days",
    then: "You get one calm card with '📞 Book Dr. Rao'. One tap and KaiseHo phones the clinic. Nothing is booked without you.",
    shares: ["nothing leaves KaiseHo"], needsConsent: false, defaults: { count: 3, days: 3 },
    testLabel: "Show me the card", n8n: "(built in; calendar hold via W2)",
  },
  sunday_brief: {
    id: "sunday_brief", icon: "🗒️", title: "Sunday family brief", group: "family",
    when: "Sunday at 6 PM",
    then: "A one-page brief for the siblings' call: how she was, what's coming, and the 2–4 decisions that need an owner, each with 'I'll take it'.",
    shares: ["stays inside the family"], needsConsent: false, defaults: { day: 0, time: "18:00" },
    testLabel: "Make this week's brief now", n8n: "W6 Sunday brief agent (MCP client)",
  },
  neighbour_sms: {
    id: "neighbour_sms", icon: "🏘️", title: "Neighbour check", group: "safety",
    when: "She misses 2 calls and nobody taps 'I'm on it' within 30 minutes",
    then: "Your neighbour gets an SMS asking them to knock once. You're told when it went.",
    shares: ["her first name", "that she missed her calls today"], needsConsent: true,
    consentText: "An SMS goes to the neighbour saved on the Family page.", defaults: { waitMin: 30 },
    testLabel: "Send a test SMS", n8n: "W7 Neighbour SMS",
  },
  health_sheet: {
    id: "health_sheet", icon: "📊", title: "Health sheet", group: "health",
    when: "She tells KaiseHo a reading, or her medicines are logged",
    then: "A Google Sheet that fills itself: paste one formula, no login, no app. Dates, readings and medicines, refreshed hourly.",
    shares: ["readings", "medicine log (only if she shares medicines)"], needsConsent: true,
    consentText: "Anyone with the sheet link can see her readings.", defaults: {},
    testLabel: "Get my sheet formula", n8n: "W8 Health sheet",
  },
  checkin_call: {
    id: "checkin_call", icon: "📲", title: "Morning check-in", group: "safety",
    when: "By 10 AM, if she hasn't called KaiseHo and hasn't had her call yet",
    then: "KaiseHo calls her. A call from her to the KaiseHo number, even a missed call, counts as 'main theek hoon', no smartphone needed.",
    shares: ["nothing leaves KaiseHo"], needsConsent: false, defaults: { by: "10:00" },
    testLabel: "Simulate her missed call", n8n: "(built in)",
  },
  voice_watch: {
    id: "voice_watch", icon: "🗣️", title: "Voice watch", group: "health",
    when: "After every call, her speaking pace and pauses are compared with her own usual",
    then: "If she sounds much slower, you're told the same hour, and her next call starts with a 1-minute check by Sehat Didi (including the stroke check).",
    shares: ["nothing leaves KaiseHo"], needsConsent: false, defaults: {},
    testLabel: "Simulate a slow-speech call", n8n: "(built in)",
  },
  lab_due: {
    id: "lab_due", icon: "🧪", title: "Lab tests at home", group: "health",
    when: "HbA1c, thyroid or lipid tests fall due",
    then: "A card with 'Book home collection'. KaiseHo phones her lab, then tells her in her call when to stop eating and who to let in.",
    shares: ["her name and address with her saved lab", "the test names"], needsConsent: false, defaults: {},
    testLabel: "Show what's due", n8n: "(built in)",
  },
  refill_autopilot: {
    id: "refill_autopilot", icon: "💊", title: "Medicine autopilot", group: "health",
    when: "A medicine has 5 days left",
    then: "KaiseHo orders the refill from her chemist (straight away if you allowed routine refills, otherwise after your tap) and tells her when it arrives.",
    shares: ["the medicine name with her saved chemist"], needsConsent: false, defaults: { daysLeft: 5 },
    testLabel: "Run the refill check now", n8n: "(built in)",
  },
  parivaar_call: {
    id: "parivaar_call", icon: "👨‍👩‍👧", title: "Sunday family call", group: "family",
    when: "Sunday 7 PM",
    then: "KaiseHo rings Amma, Ravi and Priya together, opens with a 20-second update from the week, then leaves you to talk.",
    shares: ["stays inside the family"], needsConsent: false, defaults: { day: 0, time: "19:00" },
    testLabel: "Start a family call now", n8n: "(built in)",
  },
  kahani_call: {
    id: "kahani_call", icon: "📖", title: "Dadi ki Kahani", group: "family",
    when: "Saturday 8 PM",
    then: "Amma and her grandchild on one call: KaiseHo asks Dadi one story question, then stays quiet. With recording on, the story lands in her story book.",
    shares: ["stays inside the family"], needsConsent: false, defaults: { day: 6, time: "20:00", record: false },
    testLabel: "Start story time now", n8n: "(built in)",
  },
  hisaab: {
    id: "hisaab", icon: "🧹", title: "Ghar ka hisaab", group: "home",
    when: "She mentions the maid didn't come, or the milk or newspaper was missed",
    then: "Attendance and milk counts kept for you; on pay day a card with the exact amount and ✅ Paid; 3 absences in a row and you're told.",
    shares: ["nothing leaves KaiseHo"], needsConsent: false, defaults: {},
    testLabel: "Show this month's hisaab", n8n: "(built in)",
  },
  fasting_guard: {
    id: "fasting_guard", icon: "🪔", title: "Fasting guard", group: "health",
    when: "She says she's fasting (Ekadashi, Navratri, Karva Chauth…)",
    then: "You're told the day before. On the day, her call repeats her doctor's plan for her diabetes medicines. KaiseHo never changes a dose itself.",
    shares: ["nothing leaves KaiseHo"], needsConsent: false, defaults: {},
    testLabel: "Simulate 'tomorrow is Ekadashi'", n8n: "(built in)",
  },
};
export const AUTOMATION_ORDER: AutomationId[] = [
  "heat_watch", "checkin_call", "neighbour_sms", "voice_watch", "bp_watch", "doctor_brief", "lab_due", "refill_autopilot", "fasting_guard",
  "calendar_sync", "bills_pension", "hisaab", "sunday_brief", "parivaar_call", "kahani_call", "health_sheet",
];

/** Which automations care about which event (also the n8n bridge routing). */
const LISTENS: Record<string, AutomationId[]> = {
  "appointment.confirmed": ["calendar_sync"], "appointment.cancelled": ["calendar_sync"], "errand.booked": ["calendar_sync"], "plan.added": ["calendar_sync"],
  "appointment.tomorrow": ["doctor_brief"], "advisory.set": ["heat_watch"], "bill.added": ["bills_pension"],
  "vital.logged": ["bp_watch", "health_sheet"], "medication.logged": ["health_sheet"], "calls.missed": ["neighbour_sms"], "brief.ready": ["sunday_brief"],
};

// ---------------------------------------------------------------- state

function fresh(familyId: string, id: AutomationId): Automation {
  return { familyId, automationId: id, enabled: false, params: { ...AUTOMATIONS[id].defaults }, engine: "builtin", runs: 0, marks: {}, createdAt: nowIso(), updatedAt: nowIso() };
}

export async function getAutomation(familyId: string, id: AutomationId): Promise<Automation> {
  const a = await getRepo().getAutomation(familyId, id);
  return a ? { ...a, params: { ...AUTOMATIONS[id].defaults, ...a.params }, marks: a.marks ?? {} } : fresh(familyId, id);
}

export async function listAutomations(familyId: string): Promise<Automation[]> {
  return Promise.all(AUTOMATION_ORDER.map((id) => getAutomation(familyId, id)));
}

export async function isOn(familyId: string, id: AutomationId): Promise<boolean> {
  return (await getAutomation(familyId, id)).enabled;
}

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
function cleanParams(id: AutomationId, params: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, def] of Object.entries(AUTOMATIONS[id].defaults)) {
    if (!(k in params)) continue;
    const v = params[k];
    if (typeof def === "number") {
      const n = Number(v);
      const range: Record<string, [number, number]> = { heatC: [32, 48], waitMin: [1, 240], count: [2, 6], days: [2, 7], remindDaysBefore: [0, 7], day: [0, 6], daysLeft: [1, 14] };
      const [lo, hi] = range[k] ?? [0, 1000];
      if (!Number.isFinite(n) || n < lo || n > hi) throw new ToolRejected(`${k} must be between ${lo} and ${hi}`);
      out[k] = n;
    } else if (typeof def === "string") {
      if (typeof v !== "string" || (HM.test(String(def)) && !HM.test(v))) throw new ToolRejected(`${k} must look like 18:00`);
      out[k] = v;
    } else out[k] = Boolean(v);
  }
  return out;
}

/** Switch on/off or change settings. Consent-needing automations record who said yes. */
export async function setAutomation(familyId: string, id: AutomationId, change: { enabled?: boolean; params?: Record<string, unknown>; engine?: "builtin" | "n8n" }, by: { actor: string; name: string }): Promise<Automation> {
  const def = AUTOMATIONS[id];
  if (!def) throw new ToolRejected("unknown automation", "use get_automations for the list");
  if (by.actor.startsWith("n8n:") || by.actor === "agent") throw new ToolRejected("only a family member can change automations", "ask the family to switch it on");
  const a = await getAutomation(familyId, id);
  if (change.params) a.params = { ...a.params, ...cleanParams(id, change.params) };
  if (change.engine) {
    if (change.engine === "n8n" && !bridgeReady()) throw new ToolRejected("n8n isn't connected yet", "set N8N_WEBHOOK_URL and N8N_SECRET first");
    a.engine = change.engine;
  }
  if (change.enabled !== undefined && change.enabled !== a.enabled) {
    a.enabled = change.enabled;
    if (change.enabled && def.needsConsent) { a.consentBy = by.name; a.consentAt = nowIso(); }
    if (!change.enabled) { a.consentBy = undefined; a.consentAt = undefined; }
  }
  a.updatedAt = nowIso();
  await getRepo().putAutomation(a);
  if (id === "calendar_sync" || id === "health_sheet") await ensureFeedToken(familyId);
  emit("automation.ran", familyId, { automationId: id, enabled: a.enabled, label: `⚙️ ${def.title} ${change.enabled === undefined ? "updated" : a.enabled ? `switched on by ${by.name}` : `switched off by ${by.name}`}` });
  return a;
}

/** Records a run ("Last run 2 min ago ✓ ...") and shows it in the live feed. */
export async function noteRun(familyId: string, id: AutomationId, note: string, ok = true, test = false, elderId?: string): Promise<void> {
  const a = await getAutomation(familyId, id);
  a.lastRun = { at: nowIso(), ok, note: note.slice(0, 160), test };
  a.runs += 1;
  a.updatedAt = nowIso();
  await getRepo().putAutomation(a);
  emit("automation.ran", familyId, { automationId: id, ok, test, label: `⚙️ ${AUTOMATIONS[id].title}: ${note}${test ? " (test)" : ""}` }, elderId);
}

async function mark(familyId: string, id: AutomationId, key: string, value: string): Promise<void> {
  const a = await getAutomation(familyId, id);
  a.marks = { ...a.marks, [key]: value };
  // Keep the marks small: drop anything older than 60 days.
  const cutoff = addDays(new Date().toISOString().slice(0, 10), -60);
  for (const [k, v] of Object.entries(a.marks)) if (/^\d{4}-\d{2}-\d{2}/.test(v) && v < cutoff) delete a.marks[k];
  await getRepo().putAutomation(a);
}

/**
 * A domain event: notes a run for each enabled automation listening to it, and offers it to n8n
 * (signed) when connected. Data must already be minimal; we never send phones, addresses or transcripts.
 */
export async function automationEvent(elder: Elder, type: string, data: Record<string, unknown>, opts: { note?: string; test?: boolean } = {}): Promise<AutomationId[]> {
  const ids = LISTENS[type] ?? [];
  const on: AutomationId[] = [];
  for (const id of ids) if (await isOn(elder.familyId, id)) on.push(id);
  if (!on.length) return on;
  sendBridgeEvent({ v: 1, id: `evt_${type}_${newId("x").slice(2)}`, type, ts: nowIso(), familyId: elder.familyId, elderId: elder.elderId, elderFirstName: elder.preferredName, tz: elder.tz, automations: on, test: opts.test, data: stripContact(data) });
  if (opts.note) for (const id of on) await noteRun(elder.familyId, id, opts.note, true, opts.test, elder.elderId);
  return on;
}

function stripContact(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (/phone|address|transcript|aadhaar|account|token/i.test(k)) continue;
    out[k] = typeof v === "string" ? v.replace(/\+?\d[\d\s-]{8,}\d/g, "[number removed]") : v;
  }
  return out;
}

// ---------------------------------------------------------------- calendar (N1, N9)

export async function onAppointmentConfirmed(elder: Elder, appt: Appointment): Promise<InlineButton[][] | undefined> {
  if (!appt.slotLocalIso) return undefined;
  const on = await automationEvent(elder, "appointment.confirmed", { doctor: appt.doctor, clinic: appt.clinicName, slot: appt.slotLocalIso, reason: appt.reason },
    { note: `Added "${elder.preferredName}: ${appt.doctor}" (${appt.slotSpoken}) to the family calendar` });
  const link = gcalLink({ title: `${elder.preferredName}: ${appt.doctor} (${appt.reason})`, startLocal: appt.slotLocalIso, minutes: 60, tz: elder.tz, location: appt.clinicName, details: `Booked by KaiseHo. Take her medicine strips and BP notebook.` });
  return on.length ? [[{ text: "📅 Add to Google Calendar", url: link }]] : [[{ text: "📅 Add to Google Calendar", url: link }]];
}

export function errandCalendarButton(elder: Elder, e: { kind: string; vendorName: string; outcome?: { etaLocalIso?: string; summary?: string } }): InlineButton | undefined {
  if (!e.outcome?.etaLocalIso) return undefined;
  return { text: "📅 Add to calendar", url: gcalLink({ title: `${elder.preferredName}: ${e.kind === "gas" ? "Gas cylinder" : "Delivery"} from ${e.vendorName}`, startLocal: e.outcome.etaLocalIso, minutes: 180, tz: elder.tz, details: e.outcome.summary }) };
}

// ---------------------------------------------------------------- heat and storm watch (N2)

/** Turns a forecast into advice for an older person; null when nothing is worth saying. */
export function evaluateForecast(f: DayForecast, elder: Pick<Elder, "age" | "city">, heatC = 38): Omit<DayAdvisory, "elderId" | "date" | "source" | "createdBy" | "createdAt"> | null {
  const t = Math.round(f.tempMax), feels = Math.round(Math.max(f.feelsLike, f.tempMax));
  const older = (elder.age ?? 70) >= 65;
  const h = older ? heatC : heatC + 2;
  const facts = { tempMax: t, feelsLike: feels, rainMm: Math.round(f.rainMm), rainChance: Math.round(f.rainChance), uv: Math.round(f.uv), code: f.code };
  if (f.code >= 95) {
    return { kind: "storm", severity: "warning", facts,
      sayToHer: "Thunderstorms are expected today. Please stay inside once it starts, keep away from windows and trees, and keep a torch and your medicines close in case the power goes.",
      forFamily: `⛈️ Thunderstorms forecast in ${elder.city} today (${facts.rainMm} mm). She'll be told to stay in and keep a torch and her medicines handy.` };
  }
  if (feels >= h + 2 || t >= 40) {
    return { kind: "heat", severity: "warning", facts,
      sayToHer: `It's going to be very hot today, about ${t} degrees. Please stay indoors from 12 to 4, keep sipping water or nimbu-paani even if you're not thirsty, and keep a wet cloth handy. If you feel dizzy or very weak, call the family straight away.`,
      forFamily: `🌡️ ${t}°C in ${elder.city} today (feels like ${feels}°C). She'll be told to stay in from 12 to 4 and keep drinking water.` };
  }
  if (feels >= h || t >= 37) {
    return { kind: "heat", severity: "watch", facts,
      sayToHer: `It'll be hot today, around ${t} degrees. Drink water through the day and finish any outside work before 11.`,
      forFamily: `☀️ ${t}°C in ${elder.city} today. She'll be reminded to drink water and finish outside work early.` };
  }
  if (f.rainMm >= 50) {
    return { kind: "rain", severity: "warning", facts,
      sayToHer: "Heavy rain is expected today. Please don't go out unless you have to, take care on wet floors and steps, and keep a torch and your medicines handy.",
      forFamily: `🌧️ Heavy rain in ${elder.city} today (${facts.rainMm} mm). She'll be told to stay in and mind slippery floors.` };
  }
  if (f.rainMm >= 15 && f.rainChance >= 60) {
    return { kind: "rain", severity: "watch", facts,
      sayToHer: "It may rain today. Take an umbrella if you go out and watch your step on wet floors.",
      forFamily: `🌦️ Rain likely in ${elder.city} today (${facts.rainChance}%). She'll be told to mind wet floors.` };
  }
  if (f.tempMin <= 10) {
    return { kind: "cold", severity: "watch", facts: { ...facts },
      sayToHer: `It'll be cold tonight, about ${Math.round(f.tempMin)} degrees. Keep a shawl and warm water close and shut the windows in the evening.`,
      forFamily: `🧣 Cold night in ${elder.city} (${Math.round(f.tempMin)}°C). She'll be reminded to keep warm.` };
  }
  return null;
}

export const SAMPLE_HOT_DAY: DayForecast = { date: "", tempMax: 41, tempMin: 28, feelsLike: 44, rainMm: 0, rainChance: 5, uv: 11, code: 1, gust: 18 };

export async function runHeatCheck(elder: Elder, opts: { test?: boolean; fake?: DayForecast } = {}): Promise<{ advisory: DayAdvisory | null; checked: string }> {
  const repo = getRepo();
  const today = localDate(elder.tz);
  const a = await getAutomation(elder.familyId, "heat_watch");
  const f = opts.fake ?? (await todayForecast(elder.lat, elder.lon));
  if (!f) { await noteRun(elder.familyId, "heat_watch", "Couldn't reach the forecast; will try again", false, opts.test, elder.elderId); return { advisory: null, checked: "unavailable" }; }
  const checked = `${Math.round(f.tempMax)}°C${f.rainMm >= 1 ? `, ${Math.round(f.rainMm)} mm rain` : ""}`;
  const ev = evaluateForecast(f, elder, Number(a.params.heatC ?? 38));
  if (!ev) {
    if (!opts.test) await mark(elder.familyId, "heat_watch", `heat:${elder.elderId}`, today);
    await noteRun(elder.familyId, "heat_watch", `Checked ${elder.city}: ${checked}, nothing to tell her`, true, opts.test, elder.elderId);
    return { advisory: null, checked };
  }
  const advisory: DayAdvisory = { ...ev, elderId: elder.elderId, date: today, source: opts.test ? "test: sample 41°C day" : "Open-Meteo forecast", createdBy: opts.test ? "test" : "automation:heat_watch", createdAt: nowIso() };
  await setAdvisory(elder, advisory);
  if (!opts.test) await mark(elder.familyId, "heat_watch", `heat:${elder.elderId}`, today);
  await noteRun(elder.familyId, "heat_watch", `${advisory.kind === "heat" ? "Heat" : advisory.kind === "storm" ? "Storm" : advisory.kind === "rain" ? "Rain" : "Cold"} ${advisory.severity}: ${checked}. She'll be told in her call`, true, opts.test, elder.elderId);
  return { advisory, checked };
}

/** Stores today's advice for her call and, for watch/warning, gives the family one useful card. */
export async function setAdvisory(elder: Elder, advisory: DayAdvisory): Promise<DayAdvisory> {
  const repo = getRepo();
  await repo.putAdvisory(advisory);
  emit("advisory.set", elder.familyId, { advisory, label: `${advisory.kind === "heat" ? "🌡️" : advisory.kind === "storm" ? "⛈️" : advisory.kind === "rain" ? "🌧️" : "🧣"} Today's advice set for ${elder.preferredName}: ${advisory.kind} ${advisory.severity}` }, elder.elderId);
  if (advisory.severity !== "info") {
    const buttons: InlineButton[][] = advisory.kind === "heat"
      ? [[{ text: "🛒 Add ORS to her list", callback_data: `ao:${elder.elderId}` }, { text: "🤖 Chemist: send ORS", callback_data: `ar:${elder.elderId}` }], [{ text: `📞 Call ${elder.preferredName} now`, callback_data: `ca:${elder.elderId}` }]]
      : [[{ text: `📞 Call ${elder.preferredName} now`, callback_data: `ca:${elder.elderId}` }, { text: "✓ Got it", callback_data: `ax:${elder.elderId}` }]];
    await createAlert({
      elder, severity: advisory.severity === "warning" ? "watch" : "info", type: "advisory",
      title: `${advisory.kind === "heat" ? "Hot day" : advisory.kind === "storm" ? "Storm today" : advisory.kind === "rain" ? "Heavy rain today" : "Cold night"}${advisory.source.startsWith("test") ? " (test)" : ""}`,
      body: `${advisory.forFamily} In her call KaiseHo will say: “${advisory.sayToHer}”`,
      data: { date: advisory.date, kind: advisory.kind, severity: advisory.severity, test: advisory.source.startsWith("test") }, buttons,
    });
  }
  await automationEvent(elder, "advisory.set", { kind: advisory.kind, severity: advisory.severity, facts: advisory.facts, date: advisory.date });
  return advisory;
}

export async function clearAdvisory(elder: Elder): Promise<void> {
  const repo = getRepo();
  const today = localDate(elder.tz);
  const a = await repo.getAdvisory(elder.elderId, today);
  if (a) await repo.putAdvisory({ ...a, severity: "info", sayToHer: "", forFamily: "Cleared by the family." });
  emit("advisory.set", elder.familyId, { cleared: true, label: "🌤️ Today's advice cleared" }, elder.elderId);
}

export async function todayAdvisory(elder: Elder): Promise<DayAdvisory | undefined> {
  const a = await getRepo().getAdvisory(elder.elderId, localDate(elder.tz));
  return a?.sayToHer ? a : undefined;
}

/** For her call. */
export async function advisoryNote(elder: Elder): Promise<string> {
  const a = await todayAdvisory(elder);
  return a ? `${a.sayToHer} (Say it once, warmly, near the end of the call, in her language. Don't alarm her.)` : "none";
}

export async function markAdvisoryTold(elder: Elder): Promise<void> {
  const a = await todayAdvisory(elder);
  if (a && !a.toldAt) await getRepo().putAdvisory({ ...a, toldAt: nowIso() });
}

// ---------------------------------------------------------------- doctor brief (N1, U8)

export async function sendDoctorBrief(elder: Elder, opts: { appointment?: Appointment; test?: boolean } = {}): Promise<{ link: string; whatsapp: string }> {
  const repo = getRepo();
  const today = localDate(elder.tz);
  const appt = opts.appointment ?? (await repo.listAppointments(elder.elderId)).filter((a) => a.status === "confirmed" && (a.slotLocalIso ?? "") >= today).sort((a, b) => (a.slotLocalIso ?? "").localeCompare(b.slotLocalIso ?? ""))[0];
  const link = await ensureDoctorShare(elder, appt?.appointmentId, appt?.slotLocalIso?.slice(0, 10));
  const primary = (await repo.listMembers(elder.familyId)).find((m) => m.role === "primary");
  const who = primary ? `${primary.name} (${elder.preferredName}'s ${primary.relation})` : `${elder.preferredName}'s family`;
  const doctor = appt?.doctor ?? elder.clinics?.[0]?.doctor ?? "Doctor";
  const msg = `Namaste ${doctor}, this is ${who}. Here is ${elder.name}'s 30-day summary from her daily check-in calls (medicines, BP and sugar readings, and what she's mentioned), for ${appt?.slotSpoken ? `the visit ${appt.slotSpoken}` : "her next visit"}: ${link}`;
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(msg)}`;
  const buttons: InlineButton[][] = [[{ text: "🔗 Open the brief", url: link }, { text: "📲 Send to doctor (WhatsApp)", url: whatsapp }]];
  if (appt?.slotLocalIso) buttons.push([{ text: "📅 Add visit to calendar", url: gcalLink({ title: `${elder.preferredName}: ${appt.doctor}`, startLocal: appt.slotLocalIso, minutes: 60, tz: elder.tz, location: appt.clinicName }) }]);
  await createAlert({
    elder, severity: "info", type: "appointment",
    title: `${opts.test ? "(Test) " : ""}Doctor brief for ${appt?.slotSpoken ? `${appt.doctor}, ${appt.slotSpoken}` : "her next visit"}`,
    body: `${elder.preferredName}'s 30-day summary is ready: questions for the doctor, medicines and how often she took them, home readings, and what she said about her health. Forward the private link to ${doctor}; it expires the day after the visit.`,
    data: { appointmentId: appt?.appointmentId, test: Boolean(opts.test) }, buttons,
  });
  if (appt && !opts.test) {
    await repo.putMessage({ elderId: elder.elderId, messageId: newId("msg"), direction: "to_elder", fromName: "KaiseHo", kind: "text", delivered: false, createdAt: nowIso(),
      text: `A reminder for tomorrow: you're seeing ${appt.doctor} at ${appt.clinicName} ${appt.slotSpoken}. Keep your medicine strips and your BP notebook ready. Your family has your summary for the doctor.` });
    await mark(elder.familyId, "doctor_brief", `doc:${appt.appointmentId}`, today);
  }
  await automationEvent(elder, "appointment.tomorrow", { doctor: appt?.doctor, slot: appt?.slotLocalIso, briefUrl: link }, { note: `Brief sent${appt ? ` for ${appt.doctor} ${appt.slotSpoken}` : ""}; doctor link ready`, test: opts.test });
  if (!(await isOn(elder.familyId, "doctor_brief"))) await noteRun(elder.familyId, "doctor_brief", "Brief sent (automation is off; sent on request)", true, opts.test, elder.elderId);
  return { link, whatsapp };
}

// ---------------------------------------------------------------- BP watch (U4) + health sheet (N8)

export async function onVitalLogged(elder: Elder, v: { kind: string; value: number; value2?: number; status: string; date: string }): Promise<void> {
  const reading = v.kind === "bp" ? `BP ${v.value}/${v.value2}` : `${v.kind} ${v.value}`;
  await automationEvent(elder, "vital.logged", { kind: v.kind, value: v.value, value2: v.value2, status: v.status, date: v.date }, {});
  if (await isOn(elder.familyId, "health_sheet")) await noteRun(elder.familyId, "health_sheet", `Row added: ${reading}`, true, false, elder.elderId);
  if (v.kind !== "bp" || (v.status !== "high" && v.status !== "very_high")) return;
  const a = await getAutomation(elder.familyId, "bp_watch");
  if (!a.enabled) return;
  await bpCheck(elder, a);
}

async function bpCheck(elder: Elder, a: Automation, test = false): Promise<boolean> {
  const repo = getRepo();
  const today = localDate(elder.tz);
  const days = Number(a.params.days ?? 3), count = Number(a.params.count ?? 3);
  const highs = (await repo.listVitals(elder.elderId, addDays(today, -(days - 1)))).filter((x) => x.kind === "bp" && (x.status === "high" || x.status === "very_high"));
  if (!test && highs.length < count) return false;
  const lastCard = a.marks[`bp:${elder.elderId}`];
  if (!test && lastCard && lastCard >= addDays(today, -6)) return false; // one card a week at most
  const busy = (await repo.listAppointments(elder.elderId)).some((x) => ["requested", "calling"].includes(x.status) || (x.status === "confirmed" && (x.slotLocalIso ?? "") >= today));
  if (!test && busy) { await noteRun(elder.familyId, "bp_watch", `BP high ${highs.length}× in ${days} days; a visit is already booked`, true, false, elder.elderId); return false; }
  const doctor = elder.clinics?.[0]?.doctor ?? "the doctor";
  const list = highs.slice(0, 4).map((x) => `${x.value}/${x.value2}`).join(", ") || "152/96, 148/94, 155/97";
  await createAlert({
    elder, severity: "watch", type: "vital",
    title: `${test ? "(Test) " : ""}${elder.preferredName}'s BP has been high ${test ? 3 : highs.length} times in ${days} days`,
    body: `Readings: ${list}. Nothing urgent if she feels fine, but worth a doctor's look this week. One tap and KaiseHo phones ${elder.clinics?.[0]?.name ?? "her clinic"} to book ${doctor} (she'll be told the time in her call).`,
    data: { test, readings: highs.length },
    buttons: [[{ text: `📞 Book ${doctor}`, callback_data: `bk:${elder.elderId}` }, { text: `☎️ I'll call ${elder.preferredName}`, callback_data: `called:${elder.elderId}` }]],
  });
  if (!test) await mark(elder.familyId, "bp_watch", `bp:${elder.elderId}`, today);
  await noteRun(elder.familyId, "bp_watch", `High ${test ? "(sample)" : `${highs.length}×`} in ${days} days: card sent with "Book ${doctor}"`, true, test, elder.elderId);
  return true;
}

export async function onMedicationLogged(elder: Elder, medName: string, status: string): Promise<void> {
  if (!elder.privacy.shareMedicines || !(await isOn(elder.familyId, "health_sheet"))) return;
  await automationEvent(elder, "medication.logged", { medicine: medName, status }, { note: `Row added: ${medName} ${status}` });
}

// ---------------------------------------------------------------- neighbour SMS (N7)

const neighbourOf = (members: Member[]) => members.find((m) => m.role === "neighbour");

export async function onCallsMissed(elder: Elder, alertId: string): Promise<void> {
  const a = await getAutomation(elder.familyId, "neighbour_sms");
  if (!a.enabled) return;
  const wait = Number(a.params.waitMin ?? 30);
  await automationEvent(elder, "calls.missed", { alertId, waitMin: wait });
  scheduleAt(`neighbour-${elder.elderId}`, new Date(Date.now() + wait * 60_000), () => neighbourCheck(elder.elderId, alertId).then(() => undefined));
  await noteRun(elder.familyId, "neighbour_sms", `${elder.preferredName} missed 2 calls; neighbour SMS in ${wait} min unless someone taps "I'm on it"`, true, false, elder.elderId);
}

/** Sends the SMS if the missed-calls alert is still open (nobody said "I'm on it"). */
export async function neighbourCheck(elderId: string, alertId: string | undefined, test = false): Promise<{ status: string; to?: string; text?: string }> {
  const repo = getRepo();
  const elder = await repo.getElder(elderId);
  if (!elder) return { status: "no elder" };
  if (!test) {
    const alert = alertId ? await repo.getAlert(alertId) : undefined;
    if (alert && alert.status !== "open") { await noteRun(elder.familyId, "neighbour_sms", `Not needed: ${alert.ackedBy ?? "someone"} was on it`, true, false, elderId); return { status: "not_needed" }; }
    const today = localDate(elder.tz);
    const a = await getAutomation(elder.familyId, "neighbour_sms");
    if (a.marks[`sms:${elderId}`] === today) return { status: "already_sent_today" };
  }
  const members = await repo.listMembers(elder.familyId);
  const nb = neighbourOf(members);
  const primary = members.find((m) => m.role === "primary");
  if (!nb) { await noteRun(elder.familyId, "neighbour_sms", "No neighbour saved on the Family page", false, test, elderId); return { status: "no_neighbour" }; }
  if ((nb.phone ?? "").replace(/\D/g, "").slice(-10) === elder.phone.replace(/\D/g, "").slice(-10)) { await noteRun(elder.familyId, "neighbour_sms", `${nb.name}'s number is the same as ${elder.preferredName}'s: not sent`, false, test, elderId); return { status: "same_as_elder", to: nb.name }; }
  const text = `${test ? "[TEST] " : ""}Namaste ${nb.name}, KaiseHo here for ${primary?.name ?? "the"}'s family. ${elder.preferredName} hasn't answered her check-in calls today. Could you please knock on her door once and ask her to call ${primary?.name ?? "her family"}? Thank you!`;
  const r = await sendSms(nb.phone, text);
  const how = r.status === "sent" ? "sent by SMS" : r.status === "simulated" ? "simulated (no SMS set up for this number)" : `failed (${r.error})`;
  if (!test) await mark(elder.familyId, "neighbour_sms", `sms:${elderId}`, localDate(elder.tz));
  await createAlert({
    elder, severity: "info", type: "automation",
    title: `${test ? "(Test) " : ""}${nb.name} was asked to knock on ${elder.preferredName}'s door`,
    body: `Message ${how}: “${text}”`, data: { test, sms: r.status },
    buttons: [[{ text: `📞 Call ${elder.preferredName} now`, callback_data: `ca:${elder.elderId}` }]],
  });
  await noteRun(elder.familyId, "neighbour_sms", `${nb.name}: ${how}`, r.status !== "failed", test, elderId);
  return { status: r.status, to: nb.name, text };
}

// ---------------------------------------------------------------- the ticker

const hmNow = (tz: string, d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

/** Runs every minute: morning heat check, evening doctor briefs, Sunday brief, bill reminders. */
export async function tickAutomations(now = new Date()): Promise<string[]> {
  const repo = getRepo();
  const done: string[] = [];
  for (const elder of await repo.listAllElders()) {
    if (elder.status === "pending_consent" || elder.status === "stopped") continue;
    const today = localDate(elder.tz, now);
    const hm = hmNow(elder.tz, now);
    const autos = Object.fromEntries((await listAutomations(elder.familyId)).map((a) => [a.automationId, a])) as Record<AutomationId, Automation>;

    const heat = autos.heat_watch;
    const lastTry = heat.marks[`heattry:${elder.elderId}`] ?? "";
    if (heat.enabled && heat.engine === "builtin" && hm >= String(heat.params.checkAt ?? "06:00") && heat.marks[`heat:${elder.elderId}`] !== today
      && lastTry < new Date(now.getTime() - 15 * 60_000).toISOString()) {
      await mark(elder.familyId, "heat_watch", `heattry:${elder.elderId}`, now.toISOString());
      const r = await runHeatCheck(elder); done.push(`heat:${r.checked}`);
    }

    const doc = autos.doctor_brief;
    if (doc.enabled && doc.engine === "builtin" && hm >= String(doc.params.sendAt ?? "18:00")) {
      const tomorrow = addDays(today, 1);
      for (const appt of await repo.listAppointments(elder.elderId)) {
        if (appt.status === "confirmed" && appt.slotLocalIso?.slice(0, 10) === tomorrow && !doc.marks[`doc:${appt.appointmentId}`]) {
          await sendDoctorBrief(elder, { appointment: appt }); done.push(`doctor:${appt.appointmentId}`);
        }
      }
    }

    const sb = autos.sunday_brief;
    const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
    if (sb.enabled && sb.engine === "builtin" && dow === Number(sb.params.day ?? 0) && hm >= String(sb.params.time ?? "18:00") && sb.marks[`brief:${elder.elderId}`] !== today) {
      await mark(elder.familyId, "sunday_brief", `brief:${elder.elderId}`, today);
      await runFamilyBrief(elder); done.push("brief");
    }

    // Scheduled outgoing calls (morning check-in, family and story calls, autopilot orders) only run when
    // daily calls are enabled: a demo server never rings anyone on its own.
    const callsOn = env.ENABLE_DAILY_CALLS;
    const ck = autos.checkin_call;
    if (callsOn && ck.enabled && hm >= String(ck.params.by ?? "10:00") && ck.marks[`ck:${elder.elderId}`] !== today && elder.status === "active") {
      await mark(elder.familyId, "checkin_call", `ck:${elder.elderId}`, today);
      const calls = await repo.listCalls(elder.elderId);
      const todays = calls.filter((c) => c.startedAt && localDate(elder.tz, new Date(c.startedAt)) === today);
      if (!todays.some((c) => c.status === "completed" || c.reason === "inbound" || c.status === "in_progress")) {
        const { callElder } = await import("./calls");
        await callElder(elder, "checkin");
        await noteRun(elder.familyId, "checkin_call", `No word from ${elder.preferredName} by ${ck.params.by}: KaiseHo called her`, true, false, elder.elderId);
        done.push("checkin-call");
      } else await noteRun(elder.familyId, "checkin_call", `${elder.preferredName} already checked in today`, true, false, elder.elderId);
    }
    for (const id of ["parivaar_call", "kahani_call"] as const) {
      const g = autos[id];
      if (callsOn && g.enabled && dow === Number(g.params.day) && hm >= String(g.params.time) && g.marks[`grp:${elder.elderId}`] !== today) {
        await mark(elder.familyId, id, `grp:${elder.elderId}`, today);
        await runGroupCall(elder, id === "parivaar_call" ? "parivaar" : "kahani", "automation", Boolean(g.params.record)).catch((err) => noteRun(elder.familyId, id, (err as Error).message, false, false, elder.elderId));
        done.push(id);
      }
    }
    const rf = autos.refill_autopilot;
    if (rf.enabled && hm >= "09:30" && rf.marks[`rf:${elder.elderId}`] !== today) {
      await mark(elder.familyId, "refill_autopilot", `rf:${elder.elderId}`, today);
      const r = await refillCheck(elder, Number(rf.params.daysLeft ?? 5), callsOn);
      if (r.length) done.push(...r);
    }
    const lab = autos.lab_due;
    if (lab.enabled && hm >= "10:00" && lab.marks[`lab:${elder.elderId}`] !== today) {
      await mark(elder.familyId, "lab_due", `lab:${elder.elderId}`, today);
      const r = await labDueCard(elder);
      if (r) done.push(r);
    }
    const hs = autos.hisaab;
    if (hs.enabled && hm >= "09:00" && hs.marks[`pay:${elder.elderId}`] !== today) {
      await mark(elder.familyId, "hisaab", `pay:${elder.elderId}`, today);
      const { payDayCards } = await import("./household");
      const r = await payDayCards(elder, today);
      if (r.length) { await noteRun(elder.familyId, "hisaab", `Pay-day card: ${r.join(", ")}`, true, false, elder.elderId); done.push(...r); }
    }

    const bills = autos.bills_pension;
    if (bills.enabled && hm >= "09:00") {
      const { sweepBills } = await import("./bills");
      const r = await sweepBills(elder, Number(bills.params.remindDaysBefore ?? 2));
      if (r.length) { await noteRun(elder.familyId, "bills_pension", r.join(", "), true, false, elder.elderId); done.push(...r); }
    }
  }
  return done;
}

export async function runFamilyBrief(elder: Elder, test = false) {
  const { buildFamilyBrief, sendFamilyBrief } = await import("./familyBrief");
  const brief = await buildFamilyBrief(elder);
  const sent = await sendFamilyBrief(elder, brief);
  await automationEvent(elder, "brief.ready", { headline: brief.headline, decisions: brief.decisions.map((d) => d.text) });
  await noteRun(elder.familyId, "sunday_brief", `Brief sent${sent.length ? ` to ${sent.map((s) => s.replace("telegram:", "")).join(", ")}` : ""}: ${brief.decisions.length} things to decide`, true, test, elder.elderId);
  return brief;
}

export async function runGroupCall(elder: Elder, kind: "parivaar" | "kahani", by: string, record = false) {
  const { startGroupCall, postBridgeCard } = await import("./familyLine");
  let intro: string | undefined;
  if (kind === "parivaar") {
    const { latestBrief } = await import("./familyBrief");
    const b = await latestBrief(elder);
    intro = b ? `This week: ${b.headline}` : undefined;
  }
  const bridge = await startGroupCall(elder, kind, by, { record, intro });
  await postBridgeCard(bridge);
  await noteRun(elder.familyId, kind === "parivaar" ? "parivaar_call" : "kahani_call", `${kind === "parivaar" ? "Family call" : "Story call"} started: ${bridge.legs.map((l) => l.who).join(", ")}${bridge.mode === "simulated" ? " (simulated)" : ""}`, true, by === "test", elder.elderId);
  return bridge;
}

/** Medicine autopilot: anything with ≤ N days left and no open order gets a chemist errand. */
export async function refillCheck(elder: Elder, daysLeft = 5, dial = true, test = false): Promise<string[]> {
  const { refills } = await import("./health");
  const errands = await import("./errands");
  const low = (await refills(elder)).filter((r) => r.daysLeft <= daysLeft);
  const chemist = (await errands.vendorsFor(elder)).find((v) => v.kind === "chemist" && !v.optedOut);
  if (!low.length) { await noteRun(elder.familyId, "refill_autopilot", "All medicines have more than 5 days left", true, test, elder.elderId); return []; }
  if (!chemist) { await noteRun(elder.familyId, "refill_autopilot", "Low on medicine but no chemist saved", false, test, elder.elderId); return []; }
  const open = (await getRepo().listErrands(elder.elderId)).filter((e) => e.kind === "chemist" && errands.isActive(e));
  const todo = low.filter((r) => !open.some((e) => e.items.some((i) => i.name.toLowerCase().includes(r.name.split(" ")[0].toLowerCase()))));
  if (!todo.length) { await noteRun(elder.familyId, "refill_autopilot", "Refill already ordered", true, test, elder.elderId); return []; }
  const { errand } = await errands.createErrand(elder, { vendorId: chemist.vendorId, intent: "order", items: todo.map((r) => ({ name: r.name, qty: "1 month's supply" })), requestedBy: "automation:refill_autopilot", byName: "Medicine autopilot", noDial: !dial });
  await noteRun(elder.familyId, "refill_autopilot", `${todo.map((r) => `${r.name} (${r.daysLeft} days left)`).join(", ")}: order ${errand.status === "awaiting_approval" ? "waiting for your OK" : "placed with " + chemist.name}`, true, test, elder.elderId);
  return todo.map((r) => r.name);
}

export async function labDueCard(elder: Elder, test = false): Promise<string | undefined> {
  const { labStatus } = await import("./careplus");
  const due = (await labStatus(elder)).filter((t) => t.due && !t.booked);
  if (!due.length) { await noteRun(elder.familyId, "lab_due", "No tests due", true, test, elder.elderId); return undefined; }
  await createAlert({
    elder, severity: "info", type: "lab",
    title: `${test ? "(Test) " : ""}Due: ${due.map((t) => t.name).join(", ")}`,
    body: `${due.map((t) => `${t.name}: ${t.lastDone ? `last done ${t.lastDone}` : "never recorded"}${t.overdueDays ? `, ${t.overdueDays} days overdue` : ""}${t.fasting ? " · fasting sample" : ""}`).join("\n")}\nOne tap and KaiseHo phones her lab for a home collection; she's told when to stop eating and who to let in.`,
    data: { tests: due.map((t) => t.testId), test },
    buttons: [[{ text: "🧪 Book home collection", callback_data: `lb:${elder.elderId}` }, { text: "✓ Already done", callback_data: `ld:${elder.elderId}` }]],
  });
  await noteRun(elder.familyId, "lab_due", `Card sent: ${due.map((t) => t.name).join(", ")} due`, true, test, elder.elderId);
  return due.map((t) => t.name).join(", ");
}

/** Post-call: voice watch (called from postcall with the finished call). */
export async function onCallVoice(elder: Elder, call: import("@kaiseho/shared").Call, test = false): Promise<boolean> {
  const a = await getAutomation(elder.familyId, "voice_watch");
  if (!a.enabled && !test) return false;
  const { voiceCheck } = await import("./careplus");
  const r = test ? { flagged: true, text: "spoke 38% slower than usual (71 vs 115 words/min) and took longer to reply (3.4s vs 1.6s)" } : await voiceCheck(elder, call);
  if (!r.flagged) return false;
  await mark(elder.familyId, "voice_watch", `voice:${elder.elderId}`, localDate(elder.tz));
  await createAlert({
    elder, severity: "watch", type: "voice",
    title: `${test ? "(Test) " : ""}${elder.preferredName} sounded different today`,
    body: `In today's call she ${r.text}. It can be tiredness or a cold, but a sudden change is worth a check. Her next call starts with a 1-minute Sehat Didi check (including the stroke signs).`,
    data: { callId: call.callId, test },
    buttons: [[{ text: `☎️ I'll call ${elder.preferredName} now`, callback_data: `called:${elder.elderId}` }, { text: `🤝 Connect me`, callback_data: `lc:${elder.elderId}` }]],
  });
  await noteRun(elder.familyId, "voice_watch", `Flagged: ${r.text}`, true, test, elder.elderId);
  return true;
}

export function startAutomationTicker(): void {
  every("automations", 60_000, async () => { await tickAutomations(); });
  // Her messages for the family at the time she chose ("tell Ravi at 3:15"): checked every 20 s.
  every("relays", 20_000, async () => { const { deliverDueRelays } = await import("./relays"); await deliverDueRelays(); });
}

// ---------------------------------------------------------------- "Try it" (every automation, labelled as a test)

export async function runTest(elder: Elder, id: AutomationId, by: string): Promise<{ ok: true; result: string; links?: Record<string, string>; data?: unknown }> {
  const n = elder.preferredName;
  switch (id) {
    case "calendar_sync": {
      const urls = feedUrls(await ensureFeedToken(elder.familyId));
      await noteRun(elder.familyId, id, "Calendar links sent", true, true, elder.elderId);
      return { ok: true, result: `Subscribe once and ${n}'s doctor visits, deliveries and family visits appear by themselves.`, links: { "Add to Google Calendar": urls.googleSubscribe, "Apple / Outlook (webcal)": urls.webcal, "Feed URL": urls.ics } };
    }
    case "doctor_brief": {
      const r = await sendDoctorBrief(elder, { test: true });
      return { ok: true, result: "The brief card is on Telegram. Open the link to see what the doctor sees.", links: { "Open the doctor's page": r.link, "Send on WhatsApp": r.whatsapp } };
    }
    case "heat_watch": {
      const r = await runHeatCheck(elder, { test: true, fake: { ...SAMPLE_HOT_DAY, date: localDate(elder.tz) } });
      return { ok: true, result: `Sample 41°C day: ${n} will hear this in her next call: “${r.advisory?.sayToHer ?? ""}”`, data: r.advisory };
    }
    case "bills_pension": {
      const { readBillText, ingestBill } = await import("./bills");
      const due = addDays(localDate(elder.tz), 5);
      const d = new Date(`${due}T00:00:00Z`);
      const sms = `BESCOM: Dear Customer, bill of Rs.840.00 for A/c No XXXXXX4411 for Nov-2026 is generated. Due date ${d.getUTCDate()}-${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]}-${d.getUTCFullYear()}. Pay via BESCOM Mithra app or bescom.co.in`;
      const r = await ingestBill(elder, await readBillText(sms, localDate(elder.tz)), { source: "dashboard", addedBy: by, byName: "Test", test: true });
      return { ok: true, result: r.reply, data: { sms, bill: r.bill } };
    }
    case "bp_watch": {
      await bpCheck(elder, await getAutomation(elder.familyId, id), true);
      return { ok: true, result: `The BP card is on Telegram with "📞 Book ${elder.clinics?.[0]?.doctor ?? "the doctor"}". Tapping it really phones the clinic.` };
    }
    case "sunday_brief": {
      const b = await runFamilyBrief(elder, true);
      return { ok: true, result: b.headline, data: b };
    }
    case "neighbour_sms": {
      const r = await neighbourCheck(elder.elderId, undefined, true);
      return { ok: true, result: r.status === "sent" ? `Test SMS sent to ${r.to}.` : r.status === "simulated" ? `Simulated: ${r.to}'s number isn't set up for SMS (add DEMO_NEIGHBOUR_PHONE or a real number).` : `SMS ${r.status}.`, data: r };
    }
    case "checkin_call": {
      const { initiationData } = await import("./inbound");
      const r = await initiationData({ caller_id: elder.phone, call_sid: `SIM_${Date.now()}`, conversation_id: `test_${Date.now()}` });
      await noteRun(elder.familyId, id, `${n} gave a missed call: counted as today's check-in`, true, true, elder.elderId);
      return { ok: true, result: `Simulated: ${n} rang the KaiseHo number. That counts as "main theek hoon" for today, so the 10 AM call is skipped. (The agent would have greeted her with call_reason=${(r.dynamic_variables as Record<string, string>).call_reason}.)` };
    }
    case "voice_watch": {
      const last = (await getRepo().listCalls(elder.elderId)).find((c) => c.status === "completed");
      await onCallVoice(elder, last ?? ({ callId: "test" } as import("@kaiseho/shared").Call), true);
      return { ok: true, result: `The family card is on Telegram, and ${n}'s next call will start with a short Sehat Didi check.` };
    }
    case "lab_due": {
      const r = await labDueCard(elder, true);
      return { ok: true, result: r ? `Due: ${r}. Tap "Book home collection" on Telegram and KaiseHo phones her lab.` : "Nothing due right now." };
    }
    case "refill_autopilot": {
      const r = await refillCheck(elder, 30, false, true);
      return { ok: true, result: r.length ? `Order created for ${r.join(", ")} (see Errands; it waits for your OK unless routine refills are allowed).` : "Nothing needs a refill (or it's already ordered)." };
    }
    case "parivaar_call": case "kahani_call": {
      const b = await runGroupCall(elder, id === "parivaar_call" ? "parivaar" : "kahani", "test", false);
      return { ok: true, result: `${b.mode === "simulated" ? "Simulated" : "Ringing"}: ${b.legs.map((l) => l.who).join(", ")}. Watch it on the Family line page and Telegram.` };
    }
    case "hisaab": {
      const { monthlyHisaab } = await import("./household");
      const h = await monthlyHisaab(elder);
      await noteRun(elder.familyId, id, `This month so far: ₹${h.total.toLocaleString("en-IN")}`, true, true, elder.elderId);
      return { ok: true, result: h.lines.map((l) => `${l.service.name}: ₹${l.amount.toLocaleString("en-IN")} (${l.detail})`).join(" · ") || "No household help added yet.", data: h };
    }
    case "fasting_guard": {
      const { logFast } = await import("./careplus");
      const r = await logFast(elder, { occasion: "Ekadashi", source: "family" });
      await noteRun(elder.familyId, id, `Fast noted for ${r.date}${r.meds.length ? `; she takes ${r.meds.join(", ")}` : ""}`, true, true, elder.elderId);
      return { ok: true, result: r.planText ? `Her call on ${r.date} will repeat her doctor's plan: “${r.planText}”.` : r.meds.length ? "No fasting plan from her doctor yet: the family card asks you to add one." : "Noted; she takes no diabetes medicines." };
    }
    case "health_sheet": {
      const urls = feedUrls(await ensureFeedToken(elder.familyId));
      await noteRun(elder.familyId, id, "Sheet formula shared", true, true, elder.elderId);
      return { ok: true, result: "In Google Sheets, paste this into cell A1. It refreshes about every hour.", links: { "Sheets formula": urls.sheetsFormula, "CSV link": urls.csv } };
    }
  }
}

// ---------------------------------------------------------------- views

export async function automationsView(elder: Elder) {
  const repo = getRepo();
  const fam = await repo.getFamily(elder.familyId);
  const autos = await listAutomations(elder.familyId);
  const token = fam?.feedToken;
  const urls = token ? feedUrls(token) : undefined;
  const nb = neighbourOf(await repo.listMembers(elder.familyId));
  return {
    automations: autos.map((a) => ({ ...AUTOMATIONS[a.automationId], ...a, marks: undefined })),
    feeds: {
      calendar: (autos.find((a) => a.automationId === "calendar_sync")?.enabled && urls) ? { googleSubscribe: urls.googleSubscribe, webcal: urls.webcal, ics: urls.ics } : null,
      sheet: (autos.find((a) => a.automationId === "health_sheet")?.enabled && urls) ? { formula: urls.sheetsFormula, csv: urls.csv } : null,
    },
    advisory: (await todayAdvisory(elder)) ?? null,
    neighbour: nb ? { name: nb.name, smsReady: smsReady() && !isPlaceholderPhone(nb.phone) } : null,
    engines: {
      builtin: ["Open-Meteo forecast", "Telegram", smsReady() ? "Twilio SMS" : "SMS (simulated)", "Calendar feed (.ics)", "Sheets feed (.csv)", env.LLM_PROVIDER !== "none" ? `${env.LLM_PROVIDER} reading` : "rules reading"],
      n8n: { connected: bridgeReady(), door: Boolean(env.N8N_FAMILY_TOKEN), tools: Boolean(env.N8N_MCP_URL) },
    },
  };
}

export function automationLine(a: Automation): string {
  const def = AUTOMATIONS[a.automationId];
  return `${a.enabled ? "✅" : "⬜"} ${def.icon} <b>${esc(def.title)}</b>${a.lastRun ? `\n   <i>${esc(a.lastRun.note.slice(0, 70))}</i>` : ""}`;
}
