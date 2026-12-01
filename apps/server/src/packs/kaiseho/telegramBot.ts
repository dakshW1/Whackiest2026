import type { Call, Elder, Member } from "@kaiseho/shared";
import { redactPII } from "../../control/redact";
import { env } from "../../env";
import { emit } from "../../engine/events";
import { addDays, localDate, newId, nowIso } from "../../engine/ids";
import { llmTranscribe } from "../../engine/llm";
import {
  answerCallback, editTelegram, escapeHtml as esc, getTelegramFile, sendTelegramAudio, sendTelegramMsg, type InlineButton,
} from "../../engine/notify/telegram";
import { readAudio } from "../../engine/tts";
import { getRepo } from "../../repo";
import { ackAlert, alertHtml, refreshAlertCopies } from "./alerts";
import { callElder } from "./calls";
import { refills } from "./health";
import { mindSummary } from "./mindgym";
import { claimNeed, completeNeed, gasStatus } from "./needs";
import { logFamilyCall } from "./nudges";
import { createReminder, localToUtc } from "./reminders";
import { DEMO } from "./seed";
import { STORY_BANK, askStory } from "./stories";
import { todayView } from "./views";
import { vitalsSummary } from "./vitals";
import * as errands from "./errands";
import * as auto from "./automations";
import { ingestBill, readBillImage, readBillText, updateBill, billButtons } from "./bills";
import { addPlan, parsePlan, upcomingPlans } from "./plans";
import { buildFamilyBrief, latestBrief, sendFamilyBrief, takeDecision } from "./familyBrief";
import { ensureFeedToken, feedUrls } from "./feeds";
import { requestAppointment } from "./clinic";
import { addNeeds } from "./needs";

/**
 * KaiseHo on Telegram: the family's remote control. Clean cards, one-tap actions that
 * update everyone's copy ("✅ Ravi is on it"), and commands for the things families do daily:
 * how is she today, tell her something, who's buying the gas, remind her, ask her for a story.
 */
export const BOT_COMMANDS = [
  { command: "today", description: "How she is today" },
  { command: "tell", description: "A message she hears in her next call" },
  { command: "needs", description: "Her shopping & household list" },
  { command: "meds", description: "Today's medicines" },
  { command: "call", description: "Ask KaiseHo to call her now" },
  { command: "remind", description: "e.g. /remind tomorrow 9am eye drops" },
  { command: "story", description: "Ask her for a story from her life" },
  { command: "stories", description: "Her latest stories" },
  { command: "errand", description: "KaiseHo phones her shops (gas, chemist…)" },
  { command: "bill", description: "Forward a bill, pension or scam SMS / photo" },
  { command: "plan", description: "e.g. /plan Ravi visiting Saturday 6pm" },
  { command: "brief", description: "This week's family brief" },
  { command: "auto", description: "Automations: heat watch, BP watch, calendar…" },
  { command: "away", description: "Pause calls (travelling / staying with you)" },
  { command: "digest", description: "This week's audio digest" },
  { command: "help", description: "Everything I can do" },
];

const LINK_CODES: Record<string, string> = { ravi: "mem_ravi", priya: "mem_priya" };
const MOOD = ["", "very low", "low", "okay", "good", "very good"];
const MOOD_FACE = ["", "😞", "😕", "😐", "🙂", "😄"];
const SLEEP: Record<string, string> = { good: "slept well", ok: "slept okay", poor: "slept poorly" };
const dots = (n: number, of = 5) => "●".repeat(Math.max(0, Math.min(of, n))) + "○".repeat(Math.max(0, of - n));
const hm = (tz: string, d = new Date()) => new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(d);
const dayName = (tz: string, d = new Date()) => new Intl.DateTimeFormat("en-IN", { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(d);
const sentences = (s: string, n: number) => s.split(/(?<=[.!?])\s+/).slice(0, n).join(" ");

// What the user is typing next ("💬 What should KaiseHo tell her?"), per chat, 15 min.
type Pending = { kind: "tell" | "story" | "confirm_tell" | "errand" | "bill" | "plan"; elderId: string; text?: string; vendorId?: string; at: number };
const pending = new Map<string, Pending>();
const takePending = (chatId: string) => {
  const p = pending.get(chatId);
  pending.delete(chatId);
  return p && Date.now() - p.at < 15 * 60_000 ? p : undefined;
};

// HTML of messages we sent, so a tap can edit them without losing formatting.
const sentHtml = new Map<string, string>();
async function send(chatId: string, html: string, buttons?: InlineButton[][], forceReply?: string): Promise<number | null> {
  const id = await sendTelegramMsg(chatId, html, buttons, { forceReply });
  if (id) { sentHtml.set(`${chatId}:${id}`, html); if (sentHtml.size > 500) sentHtml.delete(sentHtml.keys().next().value!); }
  return id;
}
async function edit(chatId: string, messageId: number, html: string, buttons: InlineButton[][] = []) {
  sentHtml.set(`${chatId}:${messageId}`, html);
  return editTelegram(chatId, messageId, html, buttons);
}

interface Ctx { me: Member; elder: Elder; members: Member[]; chatId: string }

async function ctxFor(chatId: string, elderId?: string): Promise<Ctx | null> {
  const repo = getRepo();
  const members = await repo.listMembers(DEMO.familyId);
  const me = members.find((m) => m.telegramChatId === chatId)
    ?? (chatId === env.TELEGRAM_DEMO_CHAT_ID ? members.find((m) => m.role === "primary") : undefined);
  if (!me) return null;
  const elders = await repo.listEldersByFamily(me.familyId);
  const elder = (elderId ? elders.find((e) => e.elderId === elderId) : undefined) ?? elders.find((e) => e.status !== "pending_consent") ?? elders[0];
  return elder ? { me, elder, members, chatId } : null;
}

// ---------------------------------------------------------------- cards

export async function todayCard(elder: Elder): Promise<{ html: string; buttons: InlineButton[][] }> {
  const repo = getRepo();
  const n = elder.preferredName;
  const v = await todayView(elder);
  const today = localDate(elder.tz);
  const lastCall = (await repo.listCalls(elder.elderId)).find((c) => c.status === "completed" && c.summary);
  const open = (await repo.listNeeds(elder.elderId)).filter((x) => x.status === "open");
  const vit = (await vitalsSummary(elder, 1)).kinds.filter((k) => k.latest?.date === today);
  const L: string[] = [`☀️ <b>${esc(n)} today</b>  ·  <i>${dayName(elder.tz)}</i>`, ""];
  const w = v.wellbeing;
  if (w?.mood) L.push(`${MOOD_FACE[w.mood]} <b>Mood</b>   ${dots(w.mood)}  ${MOOD[w.mood]}`);
  if (w?.sleep) L.push(`😴 <b>Sleep</b>   ${SLEEP[w.sleep] ?? w.sleep}`);
  if (v.meds.length) {
    const taken = v.meds.filter((m) => m.status === "taken").length;
    const missed = v.meds.filter((m) => m.status === "missed");
    const later = v.meds.filter((m) => m.status === "pending" || m.status === "unsure").length;
    L.push(`💊 <b>Medicines</b>   ${taken}/${v.meds.length} taken${missed.length ? ` · ✗ ${esc(missed.map((m) => m.name.split(" ")[0]).join(", "))}` : ""}${later ? ` · ⏳ ${later} later` : ""}`);
  }
  if (w?.pain && w.pain.level > 0) L.push(`🦵 <b>Pain</b>   ${esc(w.pain.where)} ${w.pain.level}/10`);
  for (const k of vit) L.push(`🩸 <b>${esc(k.label)}</b>   ${esc(k.latest!.text)}${k.latest!.status !== "normal" ? " ⚠️" : " ✓"}`);
  if (w?.social) L.push(`👥 <b>Company</b>   ${esc(w.social.replace(/_/g, " "))}`);
  if (open.length) L.push(`🛒 <b>Her list</b>   ${esc(open.map((x) => x.item).join(", "))}`);
  const errs = (await repo.listErrands(elder.elderId)).filter((e) => errands.isActive(e) || e.status === "booked" || e.status === "needs_family").slice(0, 3);
  for (const e of errs) L.push(`🤖 <b>${esc(errands.KIND_LABEL[e.kind])}</b>   ${e.status === "booked" ? `booked${e.outcome?.etaSpoken ? `, ${esc(e.outcome.etaSpoken)}` : ""}` : e.status === "awaiting_approval" ? "waiting for your OK" : e.status === "needs_family" ? "needs you" : "KaiseHo is on it"}`);
  const adv = await auto.todayAdvisory(elder);
  if (adv) L.push(`${adv.kind === "heat" ? "🌡️" : adv.kind === "storm" ? "⛈️" : adv.kind === "rain" ? "🌧️" : "🧣"} <b>Today</b>   ${esc(adv.forFamily.replace(/^\S+\s/, ""))}`);
  const plan = (await upcomingPlans(elder, 7))[0];
  if (plan) L.push(`🗓️ <b>Coming up</b>   ${esc(plan.who)}: ${esc(plan.what)}, ${esc(plan.spoken)}`);
  if (w?.highlight) L.push("", `✨ <i>“${esc(w.highlight)}”</i>`);
  if (!w && !v.meds.some((m) => m.status !== "pending")) L.push(`<i>No check-in yet today. KaiseHo calls ${esc(n)} at ${esc(elder.callTimeLocal)}.</i>`);
  if (lastCall?.summary) {
    const at = lastCall.startedAt ? new Date(lastCall.startedAt) : new Date();
    L.push("", `📞 <b>Latest check-in</b> · ${dayName(elder.tz, at)}, ${hm(elder.tz, at)}${lastCall.durationSec ? ` · ${Math.max(1, Math.round(lastCall.durationSec / 60))} min` : ""}`, esc(sentences(lastCall.summary.family_en, 2)));
  }
  const buttons: InlineButton[][] = [
    [{ text: `📞 Call ${n} now`, callback_data: `ca:${elder.elderId}` }, { text: `💬 Message ${n}`, callback_data: `rp:${elder.elderId}` }],
    [{ text: `🛒 List${open.length ? ` (${open.length})` : ""}`, callback_data: `nl:${elder.elderId}` }, { text: "💊 Meds", callback_data: `md:${elder.elderId}` }, { text: "📖 Story", callback_data: `sq:${elder.elderId}` }],
  ];
  return { html: L.join("\n"), buttons };
}

/** After every completed call: the one message a busy child actually reads. */
export async function callCard(elder: Elder, call: Call): Promise<{ html: string; buttons: InlineButton[][] }> {
  const repo = getRepo();
  const n = elder.preferredName;
  const ci = await repo.getCheckIn(elder.elderId, call.callId);
  const v = await todayView(elder);
  const open = (await repo.listNeeds(elder.elderId)).filter((x) => x.status === "open");
  const s = call.summary!;
  const mins = call.durationSec ? Math.max(1, Math.round(call.durationSec / 60)) : null;
  const bits: string[] = [];
  if (ci?.mood) bits.push(`${MOOD_FACE[ci.mood]} ${MOOD[ci.mood]}`);
  if (ci?.sleep) bits.push(`😴 ${SLEEP[ci.sleep] ?? ci.sleep}`);
  if (v.meds.length) bits.push(`💊 ${v.meds.filter((m) => m.status === "taken").length}/${v.meds.length}`);
  const L = [
    `📞 <b>${esc(n)}'s check-in is done</b>`,
    `<i>${hm(elder.tz, call.startedAt ? new Date(call.startedAt) : new Date())}${mins ? ` · ${mins} min` : ""}${call.reason === "consent" ? " · welcome call" : ""}</i>`,
    "",
    esc(sentences(s.family_en, 3)),
  ];
  if (bits.length) L.push("", bits.join("  ·  "));
  if (ci?.highlight) L.push(`✨ <i>“${esc(ci.highlight)}”</i>`);
  const flags = s.flags;
  if (flags.length) L.push("", `⚠️ <b>Worth a look:</b> ${esc(flags.map((f) => f.evidence).join(" · ").slice(0, 200))}`);
  const buttons: InlineButton[][] = [
    [{ text: `💬 Reply to ${n}`, callback_data: `rp:${elder.elderId}` }, { text: "☎️ I'll call her", callback_data: `called:${elder.elderId}` }],
    [{ text: "☀️ Full day", callback_data: `td:${elder.elderId}` }, ...(open.length ? [{ text: `🛒 List (${open.length})`, callback_data: `nl:${elder.elderId}` }] : [])],
  ];
  return { html: L.join("\n"), buttons };
}

export async function sendCallCard(elder: Elder, call: Call): Promise<void> {
  if (!call.summary || call.reason === "quicktest") return;
  const card = await callCard(elder, call);
  const members = (await getRepo().listMembers(elder.familyId)).filter((m) => m.role === "primary" || m.role === "secondary");
  for (const m of members) {
    const chatId = m.telegramChatId ?? (m.role === "primary" ? env.TELEGRAM_DEMO_CHAT_ID : undefined);
    if (chatId) await send(chatId, card.html, card.buttons);
  }
}

async function needsCard(elder: Elder, me: Member): Promise<{ html: string; buttons: InlineButton[][] }> {
  const needs = (await getRepo().listNeeds(elder.elderId)).filter((x) => x.status !== "done" || Date.now() - Date.parse(x.updatedAt) < 3 * 86400_000).slice(0, 10);
  const n = elder.preferredName;
  const L = [`🛒 <b>${esc(n)}'s list</b>`, ""];
  if (!needs.length) L.push("<i>Nothing on the list. KaiseHo adds things when she mentions them in a call.</i>");
  for (const x of needs) {
    const who = x.claimedBy?.replace(/^family:\w+$/, "family");
    L.push(x.status === "open" ? `⬜ ${esc(x.item)}${x.urgency === "soon" ? " · <b>soon</b>" : ""}` : x.status === "claimed" ? `🙋 ${esc(x.item)} · <i>${esc(who ?? "")} is arranging</i>` : `✅ <s>${esc(x.item)}</s> · ${esc(who ?? "done")}`);
  }
  const gas = gasStatus(elder);
  if (gas && gas.daysLeft <= 10) L.push("", `⛽ Gas cylinder: refilled ${gas.daysSince} days ago, usually lasts ~${gas.intervalDays}.`);
  L.push("", `<i>Tap an item to take it. ${esc(n)} hears who's arranging it in her next call.</i>`);
  const rows: InlineButton[][] = [];
  const shops = (await errands.vendorsFor(elder)).filter((v) => !v.optedOut);
  const shopFor = (cat: string) => shops.find((v) => ({ gas: "gas", medicine: "chemist", groceries: "grocery", repair: "repair" } as Record<string, string>)[cat] === v.kind);
  for (const x of needs) {
    if (x.status === "open") {
      const shop = shopFor(x.category);
      rows.push([{ text: `🙋 I'll get: ${x.item}`.slice(0, 40), callback_data: `nc:${elder.elderId}:${x.needId}` }, ...(shop ? [{ text: `🤖 Call ${shop.name.replace(/\s*\(.*\)$/, "")}`.slice(0, 34), callback_data: `ek:${x.needId}` }] : [])]);
    }
    else if (x.status === "claimed" && x.claimedBy === me.name) rows.push([{ text: `✅ Done: ${x.item}`.slice(0, 60), callback_data: `nd:${elder.elderId}:${x.needId}` }]);
  }
  return { html: L.join("\n"), buttons: rows.slice(0, 8) };
}

async function medsCard(elder: Elder): Promise<{ html: string; buttons: InlineButton[][] }> {
  const v = await todayView(elder);
  const n = elder.preferredName;
  const L = [`💊 <b>${esc(n)}'s medicines today</b>`, ""];
  if (!elder.privacy.shareMedicines) L.push(`<i>${esc(n)} chose to keep medicines private.</i>`);
  const ICON: Record<string, string> = { taken: "✅", missed: "✗", unsure: "❔", pending: "⏳" };
  const SLOT: Record<string, string> = { morning: "morning", afternoon: "afternoon", evening: "evening", night: "night" };
  for (const m of v.meds) L.push(`${ICON[m.status]} ${esc(m.name)} · ${SLOT[m.slot] ?? m.slot}${m.status === "pending" ? " <i>(not asked yet)</i>" : ""}`);
  if (v.adherence14d !== null) L.push("", `📈 Last 14 days: <b>${v.adherence14d}%</b> of doses taken`);
  const low = (await refills(elder)).filter((r) => r.daysLeft <= 7);
  if (low.length) L.push(`🔁 Refill soon: ${esc(low.map((r) => `${r.name} (${r.daysLeft} days left)`).join(", "))}`);
  return { html: L.join("\n"), buttons: [[{ text: "☀️ Today", callback_data: `td:${elder.elderId}` }, { text: "🛒 List", callback_data: `nl:${elder.elderId}` }]] };
}

function storyPicker(elder: Elder): { html: string; buttons: InlineButton[][] } {
  const n = elder.preferredName;
  const picks = STORY_BANK.slice(0, 18).sort(() => Math.random() - 0.5).slice(0, 3);
  return {
    html: `📖 <b>What would you like to hear from ${esc(n)}?</b>\n\nPick a question or write your own. KaiseHo asks it in her next call and sends you the story here.`,
    buttons: [...picks.map((b) => [{ text: b.en.slice(0, 60), callback_data: `sb:${elder.elderId}:${b.id}` }]), [{ text: "✍️ Write my own question", callback_data: `sw:${elder.elderId}` }]],
  };
}

function helpCard(ctx: Ctx): { html: string; buttons: InlineButton[][] } {
  const n = esc(ctx.elder.preferredName);
  return {
    html: [
      `🙏 <b>Namaste ${esc(ctx.me.name)}!</b>`,
      `I'm KaiseHo. I call ${n} every day at ${esc(ctx.elder.callTimeLocal)} and tell you here how she is.`,
      "",
      `☀️ /today: how ${n} is right now`,
      `💬 /tell: a message she hears in her next call`,
      `🛒 /needs: her list (tap to take an item)`,
      `💊 /meds: today's medicines and refills`,
      `⏰ /remind tomorrow 9am eye drops`,
      `📖 /story: ask her for a story from her life`,
      `🤖 /errand: KaiseHo phones her shops (gas, chemist, kirana)`,
      `🧾 /bill: forward a bill, pension or scam SMS (or a photo)`,
      `🗓️ /plan Ravi visiting Saturday: she'll hear it in her call`,
      `🗒️ /brief: this week's family brief`,
      `⚙️ /auto: heat watch, BP watch, calendar, neighbour check…`,
      `🗓️ /away: pause calls while she travels`,
      `🎧 /digest: this week's audio digest`,
      "",
      `<i>Tip: just type or send a voice note and I'll offer to pass it to ${n}.</i>`,
    ].join("\n"),
    buttons: [
      [{ text: "☀️ Today", callback_data: `td:${ctx.elder.elderId}` }, { text: `💬 Message ${ctx.elder.preferredName}`, callback_data: `rp:${ctx.elder.elderId}` }],
      [{ text: "🛒 Her list", callback_data: `nl:${ctx.elder.elderId}` }, { text: "📖 Ask a story", callback_data: `sq:${ctx.elder.elderId}` }],
    ],
  };
}

// ---------------------------------------------------------------- actions

async function queueMessage(ctx: Ctx, text: string, kind: "text" | "voice" = "text") {
  const repo = getRepo();
  const msg = { elderId: ctx.elder.elderId, messageId: newId("msg"), direction: "to_elder" as const, fromName: ctx.me.name, relation: ctx.me.relation, kind, text: redactPII(text).slice(0, 300), delivered: false, createdAt: nowIso() };
  await repo.putMessage(msg);
  emit("message.queued", ctx.elder.familyId, { message: msg, label: `💬 ${ctx.me.name} → ${ctx.elder.preferredName} (Telegram)` }, ctx.elder.elderId);
  return msg;
}

/** "/remind tomorrow 9am eye drops", "/remind 18:30 BP tablet", "/remind in 2 hours call Priya". */
export function parseRemind(input: string, tz: string, now = new Date()): { when: Date; what: string } | null {
  let t = input.trim();
  const rel = t.match(/^in\s+(\d{1,3})\s*(m|min|mins|minutes?|h|hr|hrs|hours?)\b\s*(.*)$/i);
  if (rel) {
    const n = Number(rel[1]);
    const ms = /^h/i.test(rel[2]) ? n * 3600_000 : n * 60_000;
    return rel[3].trim().length >= 2 ? { when: new Date(now.getTime() + ms), what: rel[3].trim() } : null;
  }
  let dayOffset: number | null = null;
  const d = t.match(/^(today|tonight|aaj|tomorrow|tmrw|kal)\b\s*/i);
  if (d) { dayOffset = /^(tomorrow|tmrw|kal)$/i.test(d[1]) ? 1 : 0; t = t.slice(d[0].length); }
  const tm = t.match(/^(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\b\s*/i);
  if (!tm) return null;
  let h = Number(tm[1]);
  const min = Number(tm[2] ?? 0);
  const ap = tm[3]?.toLowerCase();
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  if (!ap && d && /tonight/i.test(d[1]) && h < 12) h += 12;
  if (h > 23 || min > 59) return null;
  const what = t.slice(tm[0].length).trim();
  if (what.length < 2) return null;
  const today = localDate(tz, now);
  const pad = (x: number) => String(x).padStart(2, "0");
  let when = localToUtc(`${addDays(today, dayOffset ?? 0)}T${pad(h)}:${pad(min)}:00`, tz);
  if (dayOffset === null && when.getTime() < now.getTime()) when = localToUtc(`${addDays(today, 1)}T${pad(h)}:${pad(min)}:00`, tz);
  return { when, what };
}

async function setAway(ctx: Ctx, days: number): Promise<string> {
  const repo = getRepo();
  const e = ctx.elder;
  const n = e.preferredName;
  if (days <= 0) {
    e.status = "active"; e.pausedUntil = undefined;
  } else {
    e.status = "paused"; e.pausedUntil = addDays(localDate(e.tz), days + 1);
  }
  await repo.putElder(e);
  emit("schedule.updated", e.familyId, { status: e.status, pausedUntil: e.pausedUntil, callTimeLocal: e.callTimeLocal, by: ctx.me.name, label: `🗓️ ${ctx.me.name} ${days ? `paused calls until ${e.pausedUntil}` : "resumed daily calls"} (Telegram)` }, e.elderId);
  return days <= 0
    ? `▶️ <b>Daily calls are back on.</b> KaiseHo calls ${esc(n)} at ${esc(e.callTimeLocal)}.`
    : `🗓️ <b>Calls paused.</b> No calls for ${days === 1 ? "a day" : `${days} days`}; they restart on ${new Date(`${e.pausedUntil}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" })}.\n<i>Scam and emergency protection don't need calls and stay on.</i>`;
}

async function sendDigest(ctx: Ctx): Promise<void> {
  const d = (await getRepo().listDigests(ctx.elder.elderId)).at(-1);
  if (!d) { await send(ctx.chatId, `🎧 No digest yet. It arrives every Sunday at 8 PM: a 60-second spoken update on ${esc(ctx.elder.preferredName)}'s week.`); return; }
  const mp3 = d.audio ? await readAudio(d.audio.file) : null;
  const caption = `🎧 <b>This week with ${esc(ctx.elder.preferredName)}</b> (${d.weekStart.slice(5)} → ${d.weekEnd.slice(5)})`;
  if (mp3) await sendTelegramAudio(ctx.chatId, mp3, `this-week-with-${ctx.elder.preferredName.toLowerCase()}.mp3`, caption);
  else await send(ctx.chatId, `${caption}\n\n${esc(d.script)}`);
}

async function storiesCard(ctx: Ctx): Promise<void> {
  const n = ctx.elder.preferredName;
  if (!ctx.elder.privacy.shareMemories) { await send(ctx.chatId, `📖 ${esc(n)} chose to keep her stories private.`); return; }
  const stories = (await getRepo().listStories(ctx.elder.elderId)).slice(0, 3);
  if (!stories.length) { await send(ctx.chatId, `📖 No stories yet. Ask ${esc(n)} for one with /story.`, storyPicker(ctx.elder).buttons); return; }
  const L = [`📖 <b>From ${esc(n)}'s story book</b>`];
  for (const s of stories) L.push("", `<b>${esc(s.title)}</b>${s.era ? ` · <i>${esc(s.era)}</i>` : ""}`, `<i>“${esc(s.text.length > 260 ? `${s.text.slice(0, 257)}…` : s.text)}”</i>`);
  await send(ctx.chatId, L.join("\n"), [[{ text: "📖 Ask her another", callback_data: `sq:${ctx.elder.elderId}` }]]);
}

// ---------------------------------------------------------------- errands

async function errandPicker(elder: Elder): Promise<{ html: string; buttons: InlineButton[][] }> {
  const shops = await errands.vendorsFor(elder);
  const n = elder.preferredName;
  if (!shops.length) return { html: `🤖 <b>No shops saved for ${esc(n)} yet.</b>\nAdd her gas agency, chemist or kirana on the dashboard's Errands page. KaiseHo only ever calls shops you saved.`, buttons: [] };
  return {
    html: `🤖 <b>Which shop should KaiseHo call for ${esc(n)}?</b>\nKaiseHo tells them it's an AI calling for her, shares only her name, address and the order, and never pays anything.`,
    buttons: shops.slice(0, 6).map((v) => [{ text: `${errands.KIND_ICON[v.kind]} ${v.name}${v.optedOut ? " (prefers a person)" : ""}`.slice(0, 60), callback_data: `eb:${elder.elderId}:${v.vendorId}` }]),
  };
}

/** "Metformin 500 x 30, BP strip" → items; a trailing "?" makes it a question instead. */
function parseErrandText(text: string): { intent: "order" | "ask"; items?: { name: string; qty?: string }[]; question?: string } {
  const t = text.trim();
  if (t.endsWith("?")) return { intent: "ask", question: t };
  return { intent: "order", items: t.split(/,|\n| and /i).map((x) => x.trim()).filter((x) => x.length >= 2).slice(0, 8).map((x) => { const m = x.match(/^(.*?)\s*[x×]\s*(\d+\s*\w*)$/i); return m ? { name: m[1], qty: m[2] } : { name: x }; }) };
}

async function startErrand(ctx: Ctx, vendorId: string, input: { intent: "order" | "ask"; items?: { name: string; qty?: string }[]; question?: string }): Promise<void> {
  try {
    const { errand: e, merged } = await errands.createErrand(ctx.elder, { vendorId, ...input, requestedBy: `family:${ctx.me.memberId}`, byName: ctx.me.name });
    await send(ctx.chatId, merged
      ? `🧺 Added to the order for ${esc(e.vendorName)} that's waiting to be called: <i>${esc(errands.itemsText(e))}</i>`
      : `🤖 <b>On it.</b> KaiseHo will call ${esc(e.vendorName)}${e.status === "queued" ? "" : " (see the card)"} and update the card above as it goes.`);
  } catch (err) { await send(ctx.chatId, `🤖 ${esc((err as Error).message)}`); }
}

async function elderOfErrand(errandId?: string): Promise<string | undefined> {
  if (!errandId) return undefined;
  for (const e of await getRepo().listEldersByFamily(DEMO.familyId)) if (await getRepo().getErrand(e.elderId, errandId)) return e.elderId;
  return undefined;
}
async function elderOfNeed(needId?: string): Promise<string | undefined> {
  if (!needId) return undefined;
  for (const e of await getRepo().listEldersByFamily(DEMO.familyId)) if (await getRepo().getNeed(e.elderId, needId)) return e.elderId;
  return undefined;
}

// ---------------------------------------------------------------- automations, bills, plans

const BILL_HINT = /(₹|\brs\.?\s?\d|\binr\b|\bdue (date|on|by)\b|\bbill (of|amount|generated)\b|\bpension\b.*\bcredit|\bcredited\b|\bkyc\b|\botp\b|\bdisconnect|\bdelivered\b|\bbescom\b|\bindane\b|\bconsumer no)/i;
function looksLikeBill(text: string): boolean {
  return text.length >= 25 && BILL_HINT.test(text);
}

async function replyBill(ctx: Ctx, reading: Awaited<ReturnType<typeof readBillText>>, shePays: boolean): Promise<void> {
  try {
    const r = await ingestBill(ctx.elder, reading, { source: "telegram", addedBy: `family:${ctx.me.memberId}`, byName: ctx.me.name, payer: shePays ? "elder" : "family" });
    await send(ctx.chatId, `${esc(r.reply)}${r.duplicate ? "" : "\n<i>The card above has the buttons; everyone who needs to know has it.</i>"}`, r.duplicate ? billButtons(r.bill) : undefined);
  } catch (err) { await send(ctx.chatId, `🧾 ${esc((err as Error).message)}`); }
}

async function startPlan(ctx: Ctx, text: string): Promise<void> {
  const p = parsePlan(text, localDate(ctx.elder.tz), ctx.me, ctx.members);
  if (!p) { await send(ctx.chatId, "🗓️ I couldn't find a day in that. Try <code>/plan Ravi visiting Saturday 6pm</code> or <code>/plan Priya video call 12 Dec</code>."); return; }
  try {
    const r = await addPlan(ctx.elder, p, `family:${ctx.me.memberId}`);
    const day = (await upcomingPlans(ctx.elder, 200)).find((x) => x.planId === r.plan.planId)?.spoken ?? r.plan.date;
    await send(ctx.chatId, `🗓️ <b>Saved:</b> ${esc(r.plan.who)}: ${esc(r.plan.what)}, ${esc(day)}.\n${esc(ctx.elder.preferredName)} will hear it in her next call, and KaiseHo can answer “when is ${esc(r.plan.who.split(" ")[0])} coming?”.`, [[{ text: "📅 Add to Google Calendar", url: r.calendarLink }]]);
  } catch (err) { await send(ctx.chatId, `🗓️ ${esc((err as Error).message)}`); }
}

async function autoCard(ctx: Ctx): Promise<{ html: string; buttons: InlineButton[][] }> {
  const list = await auto.listAutomations(ctx.elder.familyId);
  const L = [`⚙️ <b>Automations for ${esc(ctx.elder.preferredName)}</b>`, "<i>Tap to switch on or off. Ones that reach outside the family record you as consenting.</i>", ""];
  for (const a of list) L.push(auto.automationLine(a));
  const buttons: InlineButton[][] = [];
  for (let i = 0; i < list.length; i += 2) {
    buttons.push(list.slice(i, i + 2).map((a) => ({ text: `${a.enabled ? "✅" : "⬜"} ${auto.AUTOMATIONS[a.automationId].title}`.slice(0, 32), callback_data: `au:${ctx.elder.elderId}:${a.automationId}` })));
  }
  buttons.push([{ text: "📅 Calendar & sheet links", callback_data: `cl:${ctx.elder.elderId}` }]);
  return { html: L.join("\n"), buttons };
}

async function sendLinks(ctx: Ctx): Promise<void> {
  const n = ctx.elder.preferredName;
  const v = await auto.automationsView(ctx.elder);
  const urls = feedUrls(await ensureFeedToken(ctx.elder.familyId));
  const rows: InlineButton[][] = v.feeds.calendar ? [[{ text: "📅 Subscribe in Google Calendar", url: urls.googleSubscribe }]] : [];
  await send(ctx.chatId, [
    `📅 <b>${esc(n)} in your own apps</b>`,
    v.feeds.calendar ? `Calendar: tap below once. Doctor visits, deliveries and family visits then appear by themselves.\nApple/Outlook: <code>${esc(urls.webcal)}</code>` : "Calendar: switch on <b>Family calendar</b> in /auto first.",
    "",
    v.feeds.sheet ? `Health sheet: in Google Sheets, paste into cell A1:\n<code>${esc(urls.sheetsFormula)}</code>` : "Health sheet: switch on <b>Health sheet</b> in /auto first.",
  ].join("\n"), rows);
}

async function elderOfBill(billId?: string): Promise<string | undefined> {
  if (!billId) return undefined;
  for (const e of await getRepo().listEldersByFamily(DEMO.familyId)) if (await getRepo().getBill(e.elderId, billId)) return e.elderId;
  return undefined;
}
async function elderOfBrief(briefId?: string): Promise<string | undefined> {
  if (!briefId) return undefined;
  for (const e of await getRepo().listEldersByFamily(DEMO.familyId)) if ((await getRepo().listBriefs(e.elderId)).some((b) => b.briefId === briefId)) return e.elderId;
  return undefined;
}

// ---------------------------------------------------------------- update handler

type TgUpdate = {
  message?: { message_id: number; chat: { id: number }; text?: string; caption?: string; photo?: { file_id: string; width?: number }[]; document?: { file_id: string; mime_type?: string }; voice?: { file_id: string; duration?: number; mime_type?: string }; reply_to_message?: { text?: string }; from?: { first_name?: string } };
  callback_query?: { id: string; data?: string; message?: { message_id: number; chat: { id: number }; text?: string }; from?: { first_name?: string } };
};

export async function handleUpdate(update: TgUpdate): Promise<void> {
  if (update.callback_query) return handleCallback(update.callback_query);
  const m = update.message;
  if (!m) return;
  const chatId = String(m.chat.id);
  const text = (m.text ?? "").trim();

  if (text.startsWith("/start")) {
    const code = text.split(/\s+/)[1]?.toLowerCase() ?? "";
    const repo = getRepo();
    const memberId = LINK_CODES[code];
    const member = memberId ? (await repo.listMembers(DEMO.familyId)).find((x) => x.memberId === memberId) : undefined;
    if (member) { member.telegramChatId = chatId; await repo.putMember(member); }
    const ctx = await ctxFor(chatId);
    if (!ctx) { await send(chatId, "🙏 <b>Welcome to KaiseHo.</b>\nOpen the family dashboard, tap <b>Link Telegram</b> to get your code, then send <code>/start your-code</code>."); return; }
    const h = helpCard(ctx);
    await send(chatId, `${member ? "✅ <b>Linked!</b> " : ""}${h.html}`, h.buttons);
    return;
  }

  const ctx = await ctxFor(chatId);
  if (!ctx) { await send(chatId, "🔗 This chat isn't linked yet. Send <code>/start your-code</code> (from the dashboard's Family page)."); return; }
  const n = ctx.elder.preferredName;

  const photoId = m.photo?.length ? m.photo[m.photo.length - 1].file_id : m.document?.mime_type?.startsWith("image/") ? m.document.file_id : undefined;
  if (photoId) {
    takePending(chatId);
    await send(chatId, "🧾 Reading it…");
    const img = await getTelegramFile(photoId);
    const reading = img ? await readBillImage({ mediaType: "image/jpeg", base64: img.toString("base64") }, localDate(ctx.elder.tz)) : null;
    if (!reading || reading.docType === "other") { await send(chatId, "🧾 I couldn't find a bill, pension credit or delivery note in that photo. Try a clearer photo, or paste the SMS text after /bill."); return; }
    await replyBill(ctx, reading, /\b(she pays|amma pays|elder pays)\b/i.test(m.caption ?? ""));
    return;
  }

  if (m.voice) {
    const audio = await getTelegramFile(m.voice.file_id);
    const said = audio ? await llmTranscribe({ mimeType: m.voice.mime_type ?? "audio/ogg", base64: audio.toString("base64") }, `A family member's short voice note for ${n}`) : null;
    if (!said) { await send(chatId, `🎙️ I couldn't make out the voice note right now. Type the message and I'll pass it to ${esc(n)} in her next call.`); return; }
    pending.set(chatId, { kind: "confirm_tell", elderId: ctx.elder.elderId, text: said, at: Date.now() });
    await send(chatId, `🎙️ I heard:\n<i>“${esc(said)}”</i>\n\nShall KaiseHo tell ${esc(n)} this in her next call?`, [[{ text: `✅ Yes, tell ${n}`, callback_data: "ty" }, { text: "✖ No", callback_data: "tn" }]]);
    return;
  }

  const [cmdRaw, ...rest] = text.split(/\s+/);
  const cmd = cmdRaw?.startsWith("/") ? cmdRaw.slice(1).split("@")[0].toLowerCase() : "";
  const arg = rest.join(" ").trim();

  if (!cmd && text) {
    const p = takePending(chatId);
    if (p?.kind === "tell" || (!p && m.reply_to_message?.text?.startsWith("💬"))) {
      const msg = await queueMessage(ctx, text);
      await send(chatId, `✅ <b>Saved for ${esc(n)}.</b> KaiseHo will say it warmly in her next call (${esc(ctx.elder.callTimeLocal)}) and tell you when she's heard it.\n<i>“${esc(msg.text)}”</i>`);
      return;
    }
    if (p?.kind === "bill") {
      await replyBill(ctx, await readBillText(text, localDate(ctx.elder.tz)), false);
      return;
    }
    if (p?.kind === "plan") {
      await startPlan(ctx, text);
      return;
    }
    if (!p && looksLikeBill(text)) {
      pending.set(chatId, { kind: "confirm_tell", elderId: ctx.elder.elderId, text, at: Date.now() });
      await send(chatId, `🧾 <b>This looks like a bill or a bank/utility message.</b> What should I do with it?\n\n<i>“${esc(text.slice(0, 200))}${text.length > 200 ? "…" : ""}”</i>`, [[{ text: "🧾 Read & track it", callback_data: `bt:${ctx.elder.elderId}` }, { text: `💬 Tell ${n}`, callback_data: "ty" }], [{ text: "✖ Nothing", callback_data: "tn" }]]);
      return;
    }
    if (p?.kind === "errand" && p.vendorId) {
      await startErrand(ctx, p.vendorId, parseErrandText(text));
      return;
    }
    if (p?.kind === "story") {
      try {
        const ask = await askStory(ctx.elder, text, ctx.me.name);
        await send(chatId, `📖 <b>Done!</b> KaiseHo will ask ${esc(n)} in her next call:\n<i>“${esc(ask.question)}”</i>\nYou'll get her story right here.`);
      } catch (err) { await send(chatId, `📖 ${esc((err as Error).message)}`); }
      return;
    }
    pending.set(chatId, { kind: "confirm_tell", elderId: ctx.elder.elderId, text, at: Date.now() });
    await send(chatId, `💬 Send this to ${esc(n)} in her next call?\n\n<i>“${esc(text.slice(0, 300))}”</i>`, [[{ text: `✅ Yes, tell ${n}`, callback_data: "ty" }, { text: "✖ No", callback_data: "tn" }]]);
    return;
  }

  switch (cmd) {
    case "today": { const c = await todayCard(ctx.elder); await send(chatId, c.html, c.buttons); return; }
    case "needs": case "list": { const c = await needsCard(ctx.elder, ctx.me); await send(chatId, c.html, c.buttons); return; }
    case "meds": { const c = await medsCard(ctx.elder); await send(chatId, c.html, c.buttons); return; }
    case "call": await send(chatId, `📞 <b>Call ${esc(n)} now?</b>\nKaiseHo will ring her in a few seconds and send you the summary when the call ends.`, [[{ text: "✅ Yes, call now", callback_data: `cy:${ctx.elder.elderId}` }, { text: "✖ Not now", callback_data: "cx" }]]); return;
    case "tell": case "msg":
      if (arg) { const msg = await queueMessage(ctx, arg); await send(chatId, `✅ <b>Saved for ${esc(n)}.</b> She'll hear it in her next call:\n<i>“${esc(msg.text)}”</i>`); return; }
      pending.set(chatId, { kind: "tell", elderId: ctx.elder.elderId, at: Date.now() });
      await send(chatId, `💬 What should KaiseHo tell ${esc(n)}? Type it below.`, undefined, `Message for ${n}`); return;
    case "remind": {
      const r = arg ? parseRemind(arg, ctx.elder.tz) : null;
      if (!r) { await send(chatId, "⏰ Try: <code>/remind tomorrow 9am eye drops</code>, <code>/remind 18:30 BP tablet</code> or <code>/remind in 2 hours call Priya</code>"); return; }
      try {
        const rem = await createReminder(ctx.elder, { kind: "reminder", text: redactPII(r.what), when: r.when, createdBy: `family:${ctx.me.memberId}` });
        await send(chatId, `⏰ <b>Reminder set.</b> KaiseHo will call ${esc(n)} ${esc(rem.whenSpoken)}:\n<i>“${esc(rem.text)}”</i>`, [[{ text: "✖ Cancel it", callback_data: `rc:${ctx.elder.elderId}:${rem.reminderId}` }]]);
      } catch (err) { await send(chatId, `⏰ ${esc((err as Error).message)}`); }
      return;
    }
    case "story": case "ask":
      if (arg) {
        try { const ask = await askStory(ctx.elder, arg, ctx.me.name); await send(chatId, `📖 <b>Done!</b> KaiseHo will ask ${esc(n)} in her next call:\n<i>“${esc(ask.question)}”</i>`); }
        catch (err) { await send(chatId, `📖 ${esc((err as Error).message)}`); }
        return;
      }
      { const c = storyPicker(ctx.elder); await send(chatId, c.html, c.buttons); return; }
    case "stories": await storiesCard(ctx); return;
    case "errand": case "errands": case "shop": { const c = await errandPicker(ctx.elder); await send(chatId, c.html, c.buttons); return; }
    case "away": case "pause":
      await send(chatId, `🗓️ <b>Pause ${esc(n)}'s daily calls?</b>\nUseful when she's travelling or staying with you.${ctx.elder.status === "paused" && ctx.elder.pausedUntil ? `\n<i>Currently paused until ${esc(ctx.elder.pausedUntil)}.</i>` : ""}`, [
        [{ text: "Tomorrow", callback_data: `aw:${ctx.elder.elderId}:1` }, { text: "3 days", callback_data: `aw:${ctx.elder.elderId}:3` }, { text: "1 week", callback_data: `aw:${ctx.elder.elderId}:7` }],
        [{ text: "▶️ Resume calls", callback_data: `aw:${ctx.elder.elderId}:0` }],
      ]); return;
    case "digest": await sendDigest(ctx); return;
    case "bill": case "bills":
      if (arg.length >= 10) { await replyBill(ctx, await readBillText(arg, localDate(ctx.elder.tz)), false); return; }
      pending.set(chatId, { kind: "bill", elderId: ctx.elder.elderId, at: Date.now() });
      await send(chatId, `🧾 <b>Forward or paste the message</b> (electricity, water, phone, gas, pension credit, a delivery note, or anything that looks like a scam). A photo of a paper bill works too.\n<i>I'll set the due-date reminder, log pensions, close deliveries and warn ${esc(n)} about scams.</i>`, undefined, "Paste the bill / SMS here");
      return;
    case "plan": case "plans": case "visit":
      if (arg) { await startPlan(ctx, arg); return; }
      {
        const plans = await upcomingPlans(ctx.elder, 30);
        pending.set(chatId, { kind: "plan", elderId: ctx.elder.elderId, at: Date.now() });
        await send(chatId, `🗓️ <b>Coming up for ${esc(n)}</b>\n${plans.length ? plans.map((x) => `• ${esc(x.who)}: ${esc(x.what)}, ${esc(x.spoken)}${x.elderTold ? " ✓ told" : ""}`).join("\n") : "<i>Nothing planned yet.</i>"}\n\nType a new plan, e.g. <code>Ravi visiting Saturday 6pm</code> or <code>Priya video call Sunday evening</code>. ${esc(n)} hears it in her next call.`, undefined, "e.g. Ravi visiting Saturday 6pm");
      }
      return;
    case "brief": {
      await send(chatId, "🗒️ Putting this week's brief together…");
      const cur = await latestBrief(ctx.elder);
      const b = cur && Date.now() - Date.parse(cur.createdAt) < 6 * 3600_000 ? cur : await buildFamilyBrief(ctx.elder);
      const sent = await sendFamilyBrief(ctx.elder, b);
      if (!sent.length) { const fb = await import("./familyBrief"); await send(chatId, fb.briefHtml(b, n), fb.briefButtons(b)); }
      return;
    }
    case "auto": case "automations": case "recipes": { const c = await autoCard(ctx); await send(chatId, c.html, c.buttons); return; }
    case "calendar": case "sheet": await sendLinks(ctx); return;
    case "brain": case "mind": {
      const s = await mindSummary(ctx.elder);
      await send(chatId, `🧩 <b>${esc(n)}'s mind gym</b>\n${esc(s.headline)}\n${s.kinds.filter((k) => k.played).map((k) => `• ${esc(k.label)}: ${k.recentAvg ?? "–"}% lately${k.usualAvg !== null ? ` (usual ${k.usualAvg}%)` : ""}`).join("\n")}\n<i>${esc(s.note)}</i>`);
      return;
    }
    default: { const h = helpCard(ctx); await send(chatId, h.html, h.buttons); }
  }
}

async function handleCallback(cb: NonNullable<TgUpdate["callback_query"]>): Promise<void> {
  const chatId = String(cb.message?.chat.id ?? "");
  const msgId = cb.message?.message_id ?? 0;
  const [action, a1, a2] = (cb.data ?? "").split(":");
  const repo = getRepo();
  try {
    // Alert-scoped actions carry the alert id; find its elder first.
    const alert = ["ack", "nh", "lv"].includes(action) && a1 ? await repo.getAlert(a1) : undefined;
    const ERRAND_ACTIONS = ["ea", "ex", "em", "ev", "es", "er", "ed", "et"];
    const errandElder = ERRAND_ACTIONS.includes(action) ? await elderOfErrand(a1) : action === "ek" ? await elderOfNeed(a1)
      : ["bp", "be", "bx"].includes(action) ? await elderOfBill(a1) : action === "dt" ? await elderOfBrief(a1) : undefined;
    const ctx = await ctxFor(chatId, alert?.elderId ?? errandElder ?? (a1?.startsWith("eld_") ? a1 : undefined));
    if (!ctx) { await answerCallback(cb.id, "This chat isn't linked yet. Send /start your-code."); return; }
    const { elder, me } = ctx;
    const n = elder.preferredName;
    const now = hm(elder.tz);
    const pressedHtml = sentHtml.get(`${chatId}:${msgId}`) ?? (alert ? alertHtml.get(alert.alertId) : undefined) ?? esc(cb.message?.text ?? "");

    switch (action) {
      case "ack": {
        if (!alert) break;
        if (alert.status !== "open") { await answerCallback(cb.id, `Already handled by ${alert.ackedBy?.replace("family:mem_", "") ?? "the family"} ✓`); return; }
        await ackAlert(alert.alertId, `family:${me.memberId}`);
        const loud = alert.severity === "urgent" || alert.severity === "emergency";
        const footer = `✅ <b>${esc(me.name)}</b> ${loud ? "is on it" : "has seen this"} · ${now}`;
        const buttons = loud ? [[{ text: `📞 Call ${n} now`, callback_data: `ca:${elder.elderId}` }]] : [];
        const edited = await refreshAlertCopies(alert, elder, footer, buttons);
        if (!edited && msgId) await edit(chatId, msgId, `${pressedHtml}\n\n${footer}`, buttons);
        await answerCallback(cb.id, loud ? "Thank you. The whole family can see you're on it." : "Marked as seen ✓");
        return;
      }
      case "ca": case "callnow":
        await send(chatId, `📞 <b>Call ${esc(n)} now?</b>\nKaiseHo will ring her in a few seconds and send you the summary when the call ends.`, [[{ text: "✅ Yes, call now", callback_data: `cy:${elder.elderId}` }, { text: "✖ Not now", callback_data: "cx" }]]);
        await answerCallback(cb.id, "");
        return;
      case "cy": {
        const live = (await repo.listCalls(elder.elderId)).find((c) => (c.status === "ringing" || c.status === "in_progress") && Date.now() - Date.parse(c.startedAt ?? "") < 6 * 60_000);
        if (live) { await answerCallback(cb.id, `KaiseHo is already on a call with ${n} 📞`); return; }
        await callElder(elder, "checkin");
        await edit(chatId, msgId, `📞 <b>Calling ${esc(n)} now…</b>\n<i>Requested by ${esc(me.name)} · ${now}. The summary will arrive here when the call ends.</i>`);
        await answerCallback(cb.id, `Calling ${n} 📞`);
        return;
      }
      case "cx": await edit(chatId, msgId, "👍 Okay, not calling now."); await answerCallback(cb.id, ""); return;
      case "called":
        await logFamilyCall(elder, me.name, "button");
        if (msgId) await edit(chatId, msgId, `${pressedHtml}\n\n☎️ <b>${esc(me.name)}</b> is calling ${esc(n)} · ${now}`);
        await answerCallback(cb.id, `Lovely ❤️ Logged your call with ${n}.`);
        return;
      case "rp":
        pending.set(chatId, { kind: "tell", elderId: elder.elderId, at: Date.now() });
        await send(chatId, `💬 What should KaiseHo tell ${esc(n)}? Type it below.`, undefined, `Message for ${n}`);
        await answerCallback(cb.id, "");
        return;
      case "ty": {
        const p = takePending(chatId);
        if (!p?.text) { await answerCallback(cb.id, "That message expired. Just type it again."); return; }
        const msg = await queueMessage(ctx, p.text);
        await edit(chatId, msgId, `✅ <b>Saved for ${esc(n)}.</b> She'll hear it in her next call (${esc(elder.callTimeLocal)}).\n<i>“${esc(msg.text)}”</i>`);
        await answerCallback(cb.id, "Saved ✓");
        return;
      }
      case "tn": takePending(chatId); await edit(chatId, msgId, "👍 Okay, not sent."); await answerCallback(cb.id, ""); return;
      case "td": { const c = await todayCard(elder); await send(chatId, c.html, c.buttons); await answerCallback(cb.id, ""); return; }
      case "md": { const c = await medsCard(elder); await send(chatId, c.html, c.buttons); await answerCallback(cb.id, ""); return; }
      case "nl": { const c = await needsCard(elder, me); await send(chatId, c.html, c.buttons); await answerCallback(cb.id, ""); return; }
      case "nh": case "needs": {
        const ids = (alert?.data.needIds as string[] | undefined) ?? (await repo.listNeeds(elder.elderId)).filter((x) => x.status === "open").map((x) => x.needId);
        const claimed: string[] = [];
        for (const id of ids) { const x = await repo.getNeed(elder.elderId, id); if (x?.status === "open") { await claimNeed(elder, id, me.name); claimed.push(x.item); } }
        if (!claimed.length) { await answerCallback(cb.id, "Already covered by the family ✓"); return; }
        const footer = `🙋 <b>${esc(me.name)}</b> is arranging: ${esc(claimed.join(", "))} · ${now}`;
        const buttons = [[{ text: "🛒 See the list", callback_data: `nl:${elder.elderId}` }]];
        const edited = alert ? await refreshAlertCopies(alert, elder, footer, buttons) : 0;
        if (!edited && msgId) await edit(chatId, msgId, `${pressedHtml}\n\n${footer}`, buttons);
        await answerCallback(cb.id, `Thank you ❤️ ${n} will hear that you're arranging it.`);
        return;
      }
      case "nc": case "nd": {
        if (!a2) break;
        const x = action === "nc" ? await claimNeed(elder, a2, me.name) : await completeNeed(elder, a2, me.name);
        const c = await needsCard(elder, me);
        await edit(chatId, msgId, c.html, c.buttons);
        await answerCallback(cb.id, action === "nc" ? `You're getting ${x.item} 🙋` : `${x.item}: done ✅`);
        return;
      }
      case "sq": { const c = storyPicker(elder); await send(chatId, c.html, c.buttons); await answerCallback(cb.id, ""); return; }
      case "sb": {
        const b = STORY_BANK.find((x) => x.id === a2);
        if (!b) break;
        const ask = await askStory(elder, b.en, me.name);
        await edit(chatId, msgId, `📖 <b>Done!</b> KaiseHo will ask ${esc(n)} in her next call:\n<i>“${esc(ask.question)}”</i>\nYou'll get her story right here.`);
        await answerCallback(cb.id, "Question saved 📖");
        return;
      }
      case "sw":
        pending.set(chatId, { kind: "story", elderId: elder.elderId, at: Date.now() });
        await send(chatId, `✍️ What would you like ${esc(n)} to tell you about? Type your question.`, undefined, "e.g. How did you learn to cook?");
        await answerCallback(cb.id, "");
        return;
      case "lv": {
        if (!alert) break;
        const title = String(alert.title.split(": ").slice(1).join(": ") || "your story");
        await queueMessage(ctx, `${me.name} read your story "${title}" and loved it ❤️`);
        await edit(chatId, msgId, `${pressedHtml}\n\n❤️ <b>${esc(me.name)}</b> loved it · ${n} will hear that in her next call`, [[{ text: "📖 Ask her another", callback_data: `sq:${elder.elderId}` }]]);
        await answerCallback(cb.id, `❤️ ${n} will hear that you loved it.`);
        return;
      }
      // ---- errands: every card copy updates itself (refreshErrandCards), so these just act ----
      case "ea": {
        const e = await errands.approveErrand(elder, a1, me.name, `family:${me.memberId}`);
        await answerCallback(cb.id, e.approvedBy === me.name ? `Approved ✅ KaiseHo will call ${e.vendorName.replace(/\s*\(.*\)$/, "")}.` : `Already ${e.status.replace(/_/g, " ")} ✓`);
        return;
      }
      case "ex": await errands.cancelErrand(elder, a1, me.name); await answerCallback(cb.id, "Cancelled ✖"); return;
      case "em": {
        const r = await errands.takeOver(elder, a1, me.name);
        await send(chatId, `☎️ <b>${esc(r.errand.vendorName)}</b>: <code>${esc(r.phone)}</code>\nSay: <i>${esc(r.script)}</i>\n\n<i>Tap "It arrived" on the card later, or tell KaiseHo with /needs.</i>`);
        await answerCallback(cb.id, "Number sent to you ☎️");
        return;
      }
      case "ev": { if (!a2) break; const e = await errands.tryOtherVendor(elder, a1, a2, me.name); await answerCallback(cb.id, `Trying ${e.vendorName} 🔁`); return; }
      case "es": await errands.acceptSubstitute(elder, a1, me.name); await answerCallback(cb.id, "OK. KaiseHo will call back to order the substitute."); return;
      case "er": await errands.retryErrand(elder, a1, me.name); await answerCallback(cb.id, "Trying again 🔁"); return;
      case "ed": await errands.markDelivered(elder, a1, "family", true, undefined, me.name); await answerCallback(cb.id, "Marked as arrived 📦"); return;
      case "et": {
        const t = await errands.errandTranscript(elder, a1);
        const lines = [`📝 <b>What was said</b>`, esc(t.summary), "", `<b>Shared with the shop:</b> ${esc(t.disclosed.join(" · ") || "nothing yet")}`];
        if (t.turns.length) lines.push("", ...t.turns.slice(0, 14).map((x) => `<b>${x.who}:</b> ${esc(x.text.slice(0, 200))}`), "", "<i>Redacted, and deleted automatically after 24 hours.</i>");
        else lines.push("", "<i>No transcript for this one (simulated call, or already deleted after 24 hours).</i>");
        await send(chatId, lines.join("\n"));
        await answerCallback(cb.id, "");
        return;
      }
      case "ek": {
        const need = a1 ? await repo.getNeed(elder.elderId, a1) : undefined;
        if (!need || need.status !== "open") { await answerCallback(cb.id, "Already covered by the family ✓"); return; }
        const kind = ({ gas: "gas", medicine: "chemist", groceries: "grocery", repair: "repair" } as const)[need.category as "gas" | "medicine" | "groceries" | "repair"];
        if (!kind) { await answerCallback(cb.id, "No saved shop for this one"); return; }
        await errands.createErrand(elder, { kind, intent: "order", items: kind === "gas" ? [] : [{ name: need.item }], needIds: [need.needId], requestedBy: `family:${me.memberId}`, byName: me.name });
        await answerCallback(cb.id, "🤖 KaiseHo is on it. Watch the card.");
        return;
      }
      case "eb": {
        if (!a2) break;
        const v = await repo.getVendor(elder.familyId, a2);
        if (!v) break;
        if (v.kind === "gas") { await startErrand(ctx, v.vendorId, { intent: "order", items: [] }); await answerCallback(cb.id, ""); return; }
        pending.set(chatId, { kind: "errand", elderId: elder.elderId, vendorId: v.vendorId, at: Date.now() });
        await send(chatId, `🤖 What should KaiseHo order from <b>${esc(v.name)}</b>?\nType the items, e.g. <code>Metformin 500 mg x 30, BP strip</code>. End with <b>?</b> to ask them a question instead.`, undefined, v.kind === "chemist" ? "Metformin 500 mg x 30" : "What to order or ask");
        await answerCallback(cb.id, "");
        return;
      }
      case "bp": case "be": case "bx": {
        const cur = await repo.getBill(elder.elderId, a1);
        if (!cur) break;
        const b = await updateBill(elder, a1, action === "bp" ? "paid" : action === "bx" ? "dismiss" : cur.payer === "elder" ? "family_pays" : "elder_pays", me.name);
        const foot = action === "bp" ? `✅ <i>Paid · ${esc(me.name)}, ${now}</i>` : action === "bx" ? `✓ <i>Seen by ${esc(me.name)}</i>` : b.payer === "elder" ? `👵 <i>${esc(n)} pays it herself; she'll be reminded 2 days before</i>` : "👨‍👩‍👧 <i>The family pays it</i>";
        await edit(chatId, msgId, `${pressedHtml}\n\n${foot}`, action === "be" ? billButtons(b) : []);
        await answerCallback(cb.id, action === "bp" ? "Marked paid ✅" : "Done ✓");
        return;
      }
      case "bt": {
        const p = takePending(chatId);
        if (!p?.text) { await answerCallback(cb.id, "That message expired. Send it again with /bill."); return; }
        await edit(chatId, msgId, "🧾 <i>Reading it…</i>");
        await replyBill(ctx, await readBillText(p.text, localDate(elder.tz)), false);
        await answerCallback(cb.id, "");
        return;
      }
      case "bk": {
        const appt = await requestAppointment(elder, { preferred: "this week, morning", reason: "BP review: high readings this week", requestedBy: `family:${me.memberId}` });
        await edit(chatId, msgId, `${pressedHtml}\n\n📞 <i>${esc(me.name)} asked KaiseHo to book ${esc(appt.doctor)} · ${now}. You'll get the time here.</i>`);
        await answerCallback(cb.id, `Calling ${appt.clinicName} 📞`);
        return;
      }
      case "ao": {
        await addNeeds(elder, [{ item: "ORS sachets and glucose", category: "medicine", urgency: "soon" }], "family");
        await edit(chatId, msgId, `${pressedHtml}\n\n🛒 <i>${esc(me.name)} added ORS &amp; glucose to her list</i>`, [[{ text: "🤖 Chemist: send ORS", callback_data: `ar:${elder.elderId}` }]]);
        await answerCallback(cb.id, "Added to her list 🛒");
        return;
      }
      case "ar": {
        const chemist = (await errands.vendorsFor(elder)).find((v) => v.kind === "chemist");
        if (!chemist) { await answerCallback(cb.id, "No chemist saved yet. Add one on the Errands page.", true); return; }
        await startErrand(ctx, chemist.vendorId, { intent: "order", items: [{ name: "ORS sachets", qty: "10" }, { name: "Glucose powder", qty: "1" }] });
        await edit(chatId, msgId, `${pressedHtml}\n\n🤖 <i>${esc(me.name)} asked KaiseHo to order ORS from ${esc(chemist.name)}</i>`);
        await answerCallback(cb.id, "KaiseHo will call the chemist 🤖");
        return;
      }
      case "ax": await edit(chatId, msgId, `${pressedHtml}\n\n✓ <i>Seen by ${esc(me.name)}</i>`); await answerCallback(cb.id, "👍"); return;
      case "dt": {
        await takeDecision(elder, a1, Number(a2 ?? 0), me.name);
        await answerCallback(cb.id, "Thanks! Everyone can see you've got it 🙋");
        return;
      }
      case "au": {
        if (!a2 || !(a2 in auto.AUTOMATIONS)) break;
        const id = a2 as keyof typeof auto.AUTOMATIONS;
        const cur = await auto.getAutomation(elder.familyId, id);
        await auto.setAutomation(elder.familyId, id, { enabled: !cur.enabled }, { actor: `family:${me.memberId}`, name: me.name });
        const c = await autoCard(ctx);
        await edit(chatId, msgId, c.html, c.buttons);
        const def = auto.AUTOMATIONS[id];
        await answerCallback(cb.id, !cur.enabled ? `${def.title} is on.${def.consentText ? ` ${def.consentText}` : ""}` : `${def.title} is off`, Boolean(!cur.enabled && def.consentText));
        return;
      }
      case "cl": await sendLinks(ctx); await answerCallback(cb.id, ""); return;
      case "aw": {
        const html = await setAway(ctx, Number(a2 ?? 0));
        await edit(chatId, msgId, html);
        await answerCallback(cb.id, Number(a2) ? "Calls paused 🗓️" : "Calls resumed ▶️");
        return;
      }
      case "rc": {
        if (!a2) break;
        const { cancelReminder } = await import("./reminders");
        await cancelReminder(elder, a2, `family:${me.memberId}`);
        await edit(chatId, msgId, `${pressedHtml}\n\n✖ <i>Cancelled by ${esc(me.name)}</i>`);
        await answerCallback(cb.id, "Reminder cancelled");
        return;
      }
    }
    await answerCallback(cb.id, "Done ✓");
  } catch (err) {
    console.warn("[telegram] callback failed", action, (err as Error).message);
    await answerCallback(cb.id, (err as Error).message.slice(0, 180), true);
  }
}

