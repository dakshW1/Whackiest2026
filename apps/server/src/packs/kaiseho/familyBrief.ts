import { z } from "zod";
import type { Elder, FamilyBrief } from "@kaiseho/shared";
import { emit } from "../../engine/events";
import { addDays, localDate, newId, nowIso } from "../../engine/ids";
import { llmJson } from "../../engine/llm";
import { escapeHtml as esc, sendTelegramMsg, editTelegram, type InlineButton } from "../../engine/notify/telegram";
import { env } from "../../env";
import { getRepo } from "../../repo";
import { weeklySummary } from "./family";
import { refills } from "./health";
import { billsSummary } from "./bills";
import { upcomingPlans } from "./plans";
import { vitalsSummary } from "./vitals";

/**
 * The Sunday family brief (Automations: sunday_brief). Not another report: a short agenda for
 * the siblings' WhatsApp-call-on-Sunday. How she was, what's coming, and the 2–4 decisions that
 * need an owner, each with a one-tap "I'll take it" that updates everyone's copy.
 * Facts are computed here; the LLM (optional) only rewrites them in warm, plain words.
 */

interface Facts {
  elder: string;
  week: string;
  calls: string;
  mood?: string;
  medicines?: string;
  readings: string[];
  alerts: string[];
  needsOpen: string[];
  billsDue: string[];
  coming: string[];
  refillsLow: string[];
  familyCalls: string;
  highlights: string[];
  weather: string[];
}

async function gather(elder: Elder): Promise<{ facts: Facts; decisions: { text: string; owner?: string }[] }> {
  const repo = getRepo();
  const today = localDate(elder.tz);
  const weekStart = addDays(today, -6);
  const n = elder.preferredName;
  const w = await weeklySummary(elder, 7);
  const vit = await vitalsSummary(elder, 7);
  const needs = (await repo.listNeeds(elder.elderId)).filter((x) => x.status !== "done");
  const bills = await billsSummary(elder);
  const appts = (await repo.listAppointments(elder.elderId)).filter((a) => a.status === "confirmed" && (a.slotLocalIso ?? "") >= today && (a.slotLocalIso ?? "") <= `${addDays(today, 10)}T23:59`);
  const errands = (await repo.listErrands(elder.elderId)).filter((e) => e.status === "booked" || e.status === "needs_family" || e.status === "awaiting_approval");
  const plans = await upcomingPlans(elder, 10);
  const low = elder.privacy.shareMedicines ? (await refills(elder)).filter((r) => r.daysLeft <= 10) : [];
  const advisories = (await repo.listAdvisories(elder.elderId)).filter((a) => a.date >= weekStart);

  const facts: Facts = {
    elder: n,
    week: `${weekStart} to ${today}`,
    calls: `${w.numbers.callsCompleted} check-in calls answered this week`,
    mood: w.numbers.moodAvg !== null ? `mood ${w.numbers.moodAvg}/5${w.numbers.moodPrev !== null ? ` (${w.numbers.moodAvg >= w.numbers.moodPrev ? "up" : "down"} from ${w.numbers.moodPrev})` : ""}` : undefined,
    medicines: elder.privacy.shareMedicines && w.numbers.adherencePct !== null ? `medicines ${w.numbers.adherencePct}% taken` : undefined,
    readings: vit.kinds.filter((k) => k.count).map((k) => `${k.label}: avg ${k.kind === "bp" ? `${k.avg}/${k.avg2}` : k.avg} ${k.unit}${k.outOfRange ? `, ${k.outOfRange} of ${k.count} out of range` : ""}`),
    alerts: (await repo.listAlerts(elder.familyId)).filter((a) => a.elderId === elder.elderId && a.createdAt.slice(0, 10) >= weekStart && (a.severity === "urgent" || a.severity === "emergency" || a.type === "scam")).slice(0, 3).map((a) => `${a.title}${a.status === "open" ? " (still open)" : ""}`),
    needsOpen: needs.map((x) => `${x.item}${x.status === "claimed" ? ` (${x.claimedBy} has it)` : ""}`).slice(0, 5),
    billsDue: bills.due.slice(0, 4).map((b) => `${b.provider} ₹${(b.amount ?? 0).toLocaleString("en-IN")} due ${b.dueLabel ?? "soon"}${b.overdue ? " (overdue)" : ""}`),
    coming: [
      ...appts.map((a) => `${a.doctor} ${a.slotSpoken}`),
      ...errands.filter((e) => e.status === "booked").map((e) => `${e.vendorName} delivery ${e.outcome?.etaSpoken ?? ""}`.trim()),
      ...plans.map((p) => `${p.who}: ${p.what} ${p.spoken}`),
    ].slice(0, 6),
    refillsLow: low.map((r) => `${r.name} runs out in ${r.daysLeft} days`),
    familyCalls: `family called her ${w.numbers.familyCallsThisWeek} times (last week ${w.numbers.familyCallsLastWeek})`,
    highlights: [...new Set(w.highlights)].slice(0, 3),
    weather: advisories.filter((a) => a.severity !== "info").map((a) => a.forFamily).slice(0, 2),
  };

  const decisions: { text: string; owner?: string }[] = [];
  for (const a of appts.slice(0, 1)) decisions.push({ text: `Who goes with ${n} to ${a.doctor} (${a.slotSpoken})?` });
  const unclaimed = needs.filter((x) => x.status === "open");
  if (unclaimed.length) decisions.push({ text: `Who sorts her list: ${unclaimed.slice(0, 3).map((x) => x.item).join(", ")}?` });
  for (const b of bills.due.filter((b) => b.payer === "family").slice(0, 1)) decisions.push({ text: `Who pays ${b.provider} ₹${(b.amount ?? 0).toLocaleString("en-IN")} (due ${b.dueLabel})?` });
  for (const r of low.slice(0, 1)) decisions.push({ text: `Who reorders ${r.name} (about ${r.daysLeft} days left)?` });
  for (const e of errands.filter((e) => e.status === "needs_family" || e.status === "awaiting_approval").slice(0, 1)) decisions.push({ text: `${e.vendorName} errand is waiting for you: who takes it?` });
  if (w.numbers.familyCallsThisWeek < 3) decisions.push({ text: `Only ${w.numbers.familyCallsThisWeek} family call${w.numbers.familyCallsThisWeek === 1 ? "" : "s"} this week: who calls ${n} on Tuesday and Thursday?` });
  return { facts, decisions: decisions.slice(0, 4) };
}

function rulesBrief(f: Facts): { headline: string; sections: FamilyBrief["sections"] } {
  const worry = f.alerts.length || f.readings.some((r) => r.includes("out of range"));
  const headline = `${f.elder}'s week: ${worry ? "mostly fine, a couple of things to watch" : "a steady, good week"}. ${f.calls}${f.mood ? `, ${f.mood}` : ""}.`;
  const sections: FamilyBrief["sections"] = [
    { title: "How she was", lines: [f.calls, f.mood, f.medicines, f.familyCalls, ...f.highlights.map((h) => `“${h}”`)].filter(Boolean) as string[] },
    { title: "Health", lines: [...f.readings, ...f.refillsLow, ...f.alerts.map((a) => `⚠️ ${a}`)] },
    { title: "Home and money", lines: [...f.needsOpen.map((x) => `🛒 ${x}`), ...f.billsDue.map((b) => `🧾 ${b}`), ...f.weather] },
    { title: "Coming up", lines: f.coming },
  ];
  return { headline, sections: sections.map((s) => ({ ...s, lines: [...new Set(s.lines)] })).filter((s) => s.lines.length) };
}

const LlmBrief = z.object({
  headline: z.string().max(220),
  sections: z.array(z.object({ title: z.string().max(40), lines: z.array(z.string().max(200)).max(6) })).max(5),
});

export async function buildFamilyBrief(elder: Elder, opts: { useLlm?: boolean } = {}): Promise<FamilyBrief> {
  const repo = getRepo();
  const today = localDate(elder.tz);
  const { facts, decisions } = await gather(elder);
  let body = rulesBrief(facts);
  let source: FamilyBrief["source"] = "rules";
  if (opts.useLlm !== false) {
    const llm = await llmJson({
      system: "You write a short Sunday family brief about an elderly parent for her grown-up children, from FACTS only. Warm, plain, specific. No medical advice, no diagnosis, never invent numbers. Headline: one sentence. 3-4 sections (How she was / Health / Home and money / Coming up), 1-4 short lines each. Skip empty sections.",
      user: JSON.stringify(facts), schema: LlmBrief, timeoutMs: 12000,
    });
    if (llm?.sections.length) { body = { ...llm, sections: llm.sections.map((s) => ({ ...s, lines: [...new Set(s.lines)] })) }; source = "llm"; }
  }
  const brief: FamilyBrief = {
    elderId: elder.elderId, familyId: elder.familyId, briefId: newId("brf"), weekStart: addDays(today, -6), weekEnd: today,
    headline: body.headline, sections: body.sections, decisions, source, sentVia: [], createdAt: nowIso(),
  };
  await repo.putBrief(brief);
  emit("brief.ready", elder.familyId, { briefId: brief.briefId, label: `🗒️ Sunday family brief ready (${decisions.length} decisions)` }, elder.elderId);
  return brief;
}

export function briefHtml(b: FamilyBrief, n: string): string {
  const L = [`🗒️ <b>Family brief · ${esc(n)}</b>  <i>${b.weekStart.slice(5)} → ${b.weekEnd.slice(5)}</i>`, "", `<b>${esc(b.headline)}</b>`];
  for (const s of b.sections) { L.push("", `<u>${esc(s.title)}</u>`); for (const l of s.lines) L.push(`• ${esc(l)}`); }
  if (b.decisions.length) {
    L.push("", "<b>To decide this week</b>");
    b.decisions.forEach((d, i) => L.push(`${i + 1}. ${esc(d.text)}${d.owner ? `  ✅ <i>${esc(d.owner)}</i>` : ""}`));
  }
  return L.join("\n");
}

export const briefButtons = (b: FamilyBrief): InlineButton[][] =>
  b.decisions.map((d, i) => (d.owner ? null : [{ text: `🙋 I'll take #${i + 1}`, callback_data: `dt:${b.briefId}:${i}` }])).filter(Boolean) as InlineButton[][];

// Telegram copies of each brief, so a claim updates every sibling's message.
const copies = new Map<string, { chatId: string; messageId: number }[]>();

/** Sends the brief to the primary and secondary contacts (or the demo chat). */
export async function sendFamilyBrief(elder: Elder, b: FamilyBrief): Promise<string[]> {
  const repo = getRepo();
  const members = (await repo.listMembers(elder.familyId)).filter((m) => m.role === "primary" || m.role === "secondary");
  const sent: string[] = [];
  const html = briefHtml(b, elder.preferredName);
  const chats = new Set<string>();
  for (const m of members) {
    const chatId = m.telegramChatId ?? (m.role === "primary" ? env.TELEGRAM_DEMO_CHAT_ID : undefined);
    if (!chatId || chats.has(chatId)) continue;
    chats.add(chatId);
    const id = await sendTelegramMsg(chatId, html, briefButtons(b));
    if (id) { sent.push(`telegram:${m.name}`); copies.set(b.briefId, [...(copies.get(b.briefId) ?? []), { chatId, messageId: id }]); }
  }
  b.sentVia = [...new Set([...b.sentVia, "dashboard", ...sent])];
  await repo.putBrief(b);
  return sent;
}

/** "🙋 I'll take #2" from Telegram or the dashboard. */
export async function takeDecision(elder: Elder, briefId: string, index: number, owner: string): Promise<FamilyBrief> {
  const repo = getRepo();
  const b = (await repo.listBriefs(elder.elderId)).find((x) => x.briefId === briefId);
  if (!b || !b.decisions[index]) throw new Error("That brief has changed; open the latest one.");
  if (b.decisions[index].owner && b.decisions[index].owner !== owner) throw new Error(`${b.decisions[index].owner} already took that one.`);
  b.decisions[index].owner = owner;
  await repo.putBrief(b);
  for (const c of copies.get(b.briefId) ?? []) await editTelegram(c.chatId, c.messageId, briefHtml(b, elder.preferredName), briefButtons(b));
  emit("brief.ready", elder.familyId, { briefId, label: `🙋 ${owner} took: ${b.decisions[index].text}` }, elder.elderId);
  return b;
}

export async function latestBrief(elder: Elder): Promise<FamilyBrief | undefined> {
  return (await getRepo().listBriefs(elder.elderId))[0];
}
