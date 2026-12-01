import { z } from "zod";
import type { AutomationId, DayAdvisory } from "@kaiseho/shared";
import { ToolRejected } from "../../../control/tiers";
import { redactPII } from "../../../control/redact";
import { localDate, nowIso } from "../../../engine/ids";
import { AUTOMATIONS, AUTOMATION_ORDER, automationsView, runTest, setAdvisory, setAutomation } from "../automations";
import { billsSummary, ingestBill, readBillText, updateBill } from "../bills";
import { latestBrief } from "../familyBrief";
import { ensureFeedToken, feedUrls } from "../feeds";
import { addPlan, parsePlanDate, upcomingPlans } from "../plans";
import { memberName } from "../rota";
import type { FamilyTool } from "./familyTools";
import { ensureCall, type AgentTool } from "./agentTools";

/**
 * MCP tools for Automations (docs/n8n.md). Family door: Claude (and later n8n, read/log only)
 * can see and switch automations, read a forwarded bill, add family plans, get the Sunday brief.
 * Agent door: she can tell KaiseHo about a bill, and ask when someone is coming.
 */
const elder_id = z.string().optional().describe("Elder id from list_elders; defaults to the family's first elder");
const t = <S extends z.ZodRawShape>(x: FamilyTool<S>) => x;
const AID = z.enum(AUTOMATION_ORDER as [AutomationId, ...AutomationId[]]);

export const AUTOMATION_FAMILY_TOOLS = {
  get_automations: t({
    description: "The family's automations (heat & storm watch, BP watch, doctor brief, family calendar, bills & pension, Sunday brief, neighbour check, health sheet): which are on, what each shares, who consented, and the last run.",
    shape: { elder_id },
    spec: {
      name: "get_automations", tier: "T0", label: () => "⚙️ Family checked automations",
      run: async (_a, { elder }) => {
        const v = await automationsView(elder);
        return {
          automations: v.automations.map((a) => ({ id: a.automationId, title: a.title, on: a.enabled, when: a.when, then: a.then, shares: a.shares, needs_consent: a.needsConsent, consent_by: a.consentBy ?? null, settings: a.params, last_run: a.lastRun ?? null, engine: a.engine })),
          today_advice_for_her: v.advisory?.sayToHer ?? null,
          n8n_connected: v.engines.n8n.connected,
        };
      },
    },
  }),
  set_automation: t({
    description: "Switch an automation on or off, or change its settings (e.g. heat_watch heatC=40, neighbour_sms waitMin=45, sunday_brief time='19:00'). Switching on one that shares outside the family records you as consenting.",
    shape: { elder_id, automation: AID, on: z.boolean().optional(), settings: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional() },
    spec: {
      name: "set_automation", tier: "T1",
      label: (a) => `⚙️ ${AUTOMATIONS[a.automation].title} ${a.on === undefined ? "settings changed" : a.on ? "switched on" : "switched off"} via Claude`,
      run: async (a, { elder, actor }) => {
        const x = await setAutomation(elder.familyId, a.automation, { enabled: a.on, params: a.settings }, { actor, name: await memberName(elder.familyId, actor) });
        return { ok: true, automation: a.automation, on: x.enabled, settings: x.params, consent_by: x.consentBy ?? null, shares: AUTOMATIONS[a.automation].shares };
      },
    },
  }),
  try_automation: t({
    description: "Run a clearly-labelled TEST of one automation now (e.g. a sample 41°C day, a sample BESCOM bill, this week's brief, the doctor brief card, the calendar or sheet links). neighbour_sms sends a real SMS marked [TEST] if SMS is set up.",
    shape: { elder_id, automation: AID },
    spec: {
      name: "try_automation", tier: "T1", label: (a) => `⚙️ Test run: ${AUTOMATIONS[a.automation].title}`,
      run: async (a, { elder, actor }) => runTest(elder, a.automation, actor),
    },
  }),
  read_bill: t({
    description: "Paste a bill SMS/email, a pension credit message, a delivery message or a suspicious message her family received. KaiseHo reads it: a bill becomes a due-date reminder with ✅ Paid, a pension credit is logged, a delivery closes the matching errand, a scam is flagged and she's warned about it in her next call. Never paste full account or card numbers.",
    shape: { elder_id, text: z.string().min(10).max(1500), she_pays_herself: z.boolean().optional() },
    spec: {
      name: "read_bill", tier: "T1", label: (_a, r) => `🧾 Bill read: ${String(r.summary ?? "").slice(0, 60)}`,
      run: async (a, { elder, actor }) => {
        const reading = await readBillText(a.text, localDate(elder.tz));
        const r = await ingestBill(elder, reading, { source: actor.startsWith("n8n:") ? "n8n" : "claude", addedBy: actor, byName: await memberName(elder.familyId, actor), payer: a.she_pays_herself ? "elder" : "family" });
        return { ok: true, type: r.bill.docType, provider: r.bill.provider, amount: r.bill.amount ?? null, due: r.bill.dueDate ?? null, status: r.bill.status, summary: r.reply, duplicate: r.duplicate, bill_id: r.bill.billId };
      },
    },
  }),
  get_bills: t({
    description: "Her bills: what's due (with dates and who pays), recently paid, pension credits and scam messages flagged.",
    shape: { elder_id },
    spec: {
      name: "get_bills", tier: "T0", label: () => "🧾 Family checked bills",
      run: async (_a, { elder }) => {
        const s = await billsSummary(elder);
        return {
          due: s.due.map((b) => ({ bill_id: b.billId, provider: b.provider, amount: b.amount ?? null, due: b.dueLabel ?? null, overdue: b.overdue, payer: b.payer })),
          recent: s.recent.slice(0, 8).map((b) => ({ type: b.docType, provider: b.provider, amount: b.amount ?? null, status: b.status, paid_by: b.paidBy ?? null, when: b.createdAt.slice(0, 10) })),
          due_total: s.stats.dueTotal, scams_flagged: s.stats.scamsFlagged, last_pension: s.stats.lastPension ? { amount: s.stats.lastPension.amount ?? null, on: s.stats.lastPension.createdAt.slice(0, 10) } : null,
        };
      },
    },
  }),
  mark_bill_paid: t({
    description: "Mark a bill paid (stops reminders), or switch who pays it ('elder' = she pays herself and is reminded in her call).",
    shape: { elder_id, bill_id: z.string(), action: z.enum(["paid", "elder_pays", "family_pays"]).default("paid") },
    spec: {
      name: "mark_bill_paid", tier: "T1", label: (a) => `🧾 Bill ${a.action === "paid" ? "marked paid" : "payer changed"}`,
      run: async (a, { elder, actor }) => { const b = await updateBill(elder, a.bill_id, a.action, await memberName(elder.familyId, actor)); return { ok: true, status: b.status, payer: b.payer }; },
    },
  }),
  add_family_plan: t({
    description: "Tell KaiseHo about a family plan she'd love to know: a visit, a video call, a trip or a function. She's told once, warmly, in her next call; if she asks 'when is Ravi coming?' KaiseHo answers. It also goes on the family calendar.",
    shape: { elder_id, who: z.string().min(2).max(40), what: z.string().min(3).max(80).describe("e.g. 'coming home for the weekend', 'video call with Aarav'"), date: z.string().describe("YYYY-MM-DD, or words like 'Saturday', 'tomorrow', '12 Dec'"), time: z.string().regex(/^\d{2}:\d{2}$/).optional() },
    spec: {
      name: "add_family_plan", tier: "T1", label: (a) => `🗓️ Family plan: ${a.who} ${a.what}`,
      run: async (a, { elder, actor }) => {
        const date = /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? a.date : parsePlanDate(a.date, localDate(elder.tz));
        if (!date) throw new ToolRejected("couldn't understand the date", "use YYYY-MM-DD or a weekday");
        const r = await addPlan(elder, { who: a.who, what: a.what, date, time: a.time }, actor);
        return { ok: true, plan_id: r.plan.planId, date: r.plan.date, she_will_hear: `${r.plan.who}: ${r.plan.what}`, add_to_google_calendar: r.calendarLink };
      },
    },
  }),
  get_family_plans: t({
    description: "Upcoming family plans (visits, calls, trips) and whether she's been told.",
    shape: { elder_id },
    spec: {
      name: "get_family_plans", tier: "T0", label: () => "🗓️ Family checked plans",
      run: async (_a, { elder }) => ({ plans: (await upcomingPlans(elder, 60)).map((p) => ({ plan_id: p.planId, who: p.who, what: p.what, when: p.spoken, date: p.date, told_her: Boolean(p.elderTold) })) }),
    },
  }),
  get_family_brief: t({
    description: "The latest Sunday family brief: how she was this week, what's coming, and the decisions that need an owner (and who took them).",
    shape: { elder_id },
    spec: {
      name: "get_family_brief", tier: "T0", label: () => "🗒️ Family read the Sunday brief",
      run: async (_a, { elder }) => {
        const b = await latestBrief(elder);
        if (!b) return { brief: null, hint: "No brief yet. Use try_automation with sunday_brief to make one now." };
        return { week: `${b.weekStart} to ${b.weekEnd}`, headline: b.headline, sections: b.sections, decisions: b.decisions.map((d, i) => ({ n: i + 1, text: d.text, owner: d.owner ?? null })) };
      },
    },
  }),
  set_day_advisory: t({
    description: "Give her advice for TODAY that KaiseHo says once in her call (e.g. a heatwave, heavy rain, a local power cut, a water-supply cut). Plain words, no medicines or doses, no links or numbers. A 'warning' also alerts the family.",
    shape: {
      elder_id, kind: z.enum(["heat", "rain", "storm", "cold", "air", "other"]), severity: z.enum(["info", "watch", "warning"]),
      say_to_her: z.string().min(10).max(220), for_family: z.string().max(160).optional(), source: z.string().max(40).optional(),
    },
    spec: {
      name: "set_day_advisory", tier: "T1", label: (a) => `🌡️ Today's advice for her: ${a.kind} ${a.severity}`,
      run: async (a, { elder, actor }) => {
        const say = redactPII(a.say_to_her).replace(/https?:\/\/\S+/g, "").replace(/\+?\d[\d\s-]{7,}\d/g, "").replace(/\b\d+\s*(mg|ml|tablets?|units?)\b/gi, "").replace(/\s{2,}/g, " ").trim();
        if (say.length < 10) throw new ToolRejected("advice too short after cleaning", "write it in plain words without links or numbers");
        const adv: DayAdvisory = {
          elderId: elder.elderId, date: localDate(elder.tz), kind: a.kind, severity: a.severity, sayToHer: say.slice(0, 220),
          forFamily: redactPII(a.for_family ?? say).slice(0, 160), facts: {}, source: a.source?.slice(0, 40) ?? (actor.startsWith("n8n:") ? "n8n" : "family"), createdBy: actor, createdAt: nowIso(),
        };
        await setAdvisory(elder, adv);
        return { ok: true, she_will_hear: adv.sayToHer, date: adv.date };
      },
    },
  }),
  get_calendar_links: t({
    description: "Links that plug KaiseHo into the family's own apps: subscribe to her calendar (doctor visits, deliveries, family visits) in Google/Apple Calendar, and a Google Sheets formula for a self-filling health log. Each works only while its automation is on.",
    shape: { elder_id },
    spec: {
      name: "get_calendar_links", tier: "T0", label: () => "📅 Family fetched calendar & sheet links",
      run: async (_a, { elder }) => {
        const v = await automationsView(elder);
        const urls = feedUrls(await ensureFeedToken(elder.familyId));
        return {
          calendar: v.feeds.calendar ? { google: urls.googleSubscribe, apple_outlook: urls.webcal } : "Switch on the 'Family calendar' automation first (set_automation calendar_sync on=true).",
          health_sheet: v.feeds.sheet ? { paste_in_google_sheets_A1: urls.sheetsFormula } : "Switch on the 'Health sheet' automation first (needs your consent).",
        };
      },
    },
  }),
};

// ---------------------------------------------------------------- agent door

const a_elder_id = z.string().describe("The elder_id from your instructions. Never say it aloud.");
const call_id = z.string().describe("The call_id from your instructions.");

const noteBillShape = {
  elder_id: a_elder_id, call_id,
  what: z.string().min(3).max(160).describe("What she said, e.g. 'electricity bill came, 840 rupees, due on the 10th'"),
  she_pays_herself: z.boolean().optional().describe("true if she says she'll pay it herself"),
};
export const note_bill: AgentTool<typeof noteBillShape> = {
  description: "She mentions a bill or a payment notice (electricity, water, phone, gas, tax). Records it for the family with the amount and due date. If she mentions a message asking for OTP/KYC or saying power will be cut tonight, use check_scam instead.",
  shape: noteBillShape,
  spec: {
    name: "note_bill", tier: "T1", label: (_a, r) => `🧾 She mentioned a bill: ${String(r.summary ?? "").slice(0, 60)}`,
    run: async (a, { elder }) => {
      await ensureCall(elder.elderId, a.call_id);
      const reading = await readBillText(a.what, localDate(elder.tz));
      if (reading.docType === "scam") return { ok: true, summary: "sounds like a scam", say: "Gently tell her this sounds like a fake message: don't pay, don't click, don't call back. Then call check_scam with her words." };
      const r = await ingestBill(elder, { ...reading, docType: reading.docType === "other" ? "bill" : reading.docType }, { source: "voice", addedBy: "elder", byName: elder.preferredName, payer: a.she_pays_herself ? "elder" : "family" });
      return { ok: true, summary: r.bill.summary, say: a.she_pays_herself ? "Tell her it's noted and you'll remind her two days before it's due." : "Tell her it's noted and her family will take care of it." };
    },
  },
};

const plansShape = { elder_id: a_elder_id, call_id };
export const get_family_plans_agent: AgentTool<typeof plansShape> = {
  description: "When she asks when someone is coming or calling ('Ravi kab aayega?'): the family's upcoming plans. If nobody's planned, say you'll ask them and use relay_wish.",
  shape: plansShape,
  spec: {
    name: "get_family_plans", tier: "T0", label: (_a, r) => `🗓️ She asked about family plans (${(r.plans as unknown[] | undefined)?.length ?? 0})`,
    run: async (a, { elder }) => {
      await ensureCall(elder.elderId, a.call_id);
      const plans = await upcomingPlans(elder, 30);
      return { plans: plans.slice(0, 4).map((p) => `${p.who}: ${p.what}, ${p.spoken}`), say: plans.length ? "Tell her warmly." : "Nothing planned yet: say you'll ask them for her (relay_wish)." };
    },
  },
};

export const AUTOMATION_AGENT_TOOLS = { note_bill, get_family_plans: get_family_plans_agent };
