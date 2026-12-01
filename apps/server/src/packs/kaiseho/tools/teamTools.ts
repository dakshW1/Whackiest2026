import { z } from "zod";
import { ToolRejected } from "../../../control/tiers";
import { localDate } from "../../../engine/ids";
import { sendTelegramMsg } from "../../../engine/notify/telegram";
import { env } from "../../../env";
import { getRepo } from "../../../repo";
import { addService, findService, logService, markPaid, monthlyHisaab, SERVICE_LABEL } from "../household";
import { bookLabTests, labStatus, logFast, logSymptomCheck, setFastingPlan } from "../careplus";
import { connectFamily, connectShop, endBridge, joinLiveCall, lineSummary, postBridgeCard, startGroupCall } from "../familyLine";
import { vendorsFor } from "../errands";
import { memberName } from "../rota";
import { card } from "../tgui";
import type { FamilyTool } from "./familyTools";
import { ensureCall, type AgentTool } from "./agentTools";

/**
 * The agent team's tools (Saathi, Sehat Didi, Chaukidar, Munshi ji share the /mcp/agent door)
 * and the family's tools for the family line, the household and care plus (/mcp/family).
 */
const elder_id = z.string().describe("The elder_id from your instructions. Never say it aloud.");
const call_id = z.string().describe("The call_id from your instructions.");
const who = z.enum(["primary", "secondary", "neighbour"]).describe("primary = her main child (family_contact_name), secondary = the other child, neighbour");

// ---------------------------------------------------------------- agent door

const symptomShape = {
  elder_id, call_id,
  symptom: z.string().min(2).max(200).describe("What she feels, in her words (English)"),
  onset: z.string().max(60).optional().describe("When it started, e.g. '10 minutes ago', 'since morning'"),
  face: z.enum(["normal", "droop", "unsure"]).optional().describe("Stroke check: is her smile even? droop = one side drooping or numb"),
  arms: z.enum(["normal", "weak", "unsure"]).optional().describe("Stroke check: can she raise both arms? weak = one drifts down or feels weak"),
  speech: z.enum(["normal", "slurred", "unsure"]).optional().describe("Stroke check: does her speech sound slurred or strange to her or to you"),
  extra_flags: z.array(z.string().max(60)).max(5).optional().describe("Other red flags you heard: chest pain, can't breathe, fainted, fell, confused"),
};
export const log_symptom_check: AgentTool<typeof symptomShape> = {
  description: "Sehat Didi's structured check. Call after asking about the symptom and, for any dizziness, weakness, confusion, speech or face change, the 3 stroke questions (smile, both arms up, repeat a sentence). Red flags raise an emergency automatically and ring the family. Follow the 'say' field exactly. Never diagnose.",
  shape: symptomShape,
  spec: {
    name: "log_symptom_check", tier: "T3", maxResultChars: 700,
    label: (a, r) => `🩺 Sehat check: ${a.symptom.slice(0, 40)} → ${String(r.outcome ?? "")}`,
    run: async (a, { elder }) => {
      await ensureCall(elder.elderId, a.call_id);
      const { check, say } = await logSymptomCheck(elder, { ...a, callId: a.call_id });
      return { ok: true, outcome: check.outcome, red_flags: check.redFlags, say };
    },
  },
};

const connectShape = {
  elder_id, call_id, who,
  reason: z.string().min(3).max(140).describe("One line for the family member, e.g. 'Amma is feeling low and wants to talk' or 'possible stroke signs, she's alone'"),
  elder_consented: z.boolean().describe("true if she asked for it or said yes to 'shall I get Ravi on the line?'"),
  emergency: z.boolean().optional().describe("true for an emergency: connect even without a yes"),
};
export const connect_family: AgentTool<typeof connectShape> = {
  description: "Put her son, daughter or neighbour on THIS call right now (Setu). Use when she asks to talk to them, says yes to 'shall I get Ravi on the line?', or in an emergency. Tell her 'Connecting you to <name> now, stay on the line', then stop talking: KaiseHo steps out and they talk directly. If the result says transfer_needed, call transfer_to_number for the same person.",
  shape: connectShape,
  spec: {
    name: "connect_family", tier: "T3", maxResultChars: 500,
    label: (a, r) => `🤝 Connecting ${String(r.to ?? a.who)}: ${a.reason.slice(0, 50)}`,
    run: async (a, { elder }) => {
      if (!a.elder_consented && !a.emergency) throw new ToolRejected("she hasn't said yes", "ask: 'Shall I get them on the line now?' and retry with elder_consented=true");
      const call = await ensureCall(elder.elderId, a.call_id);
      const members = await getRepo().listMembers(elder.familyId);
      const m = members.find((x) => x.role === a.who) ?? members.find((x) => x.role === "primary");
      if (!m?.phone) throw new ToolRejected("no phone saved for them", "tell her you'll message them instead (send_family_message)");
      const chat = m.telegramChatId ?? (m.role === "primary" ? env.TELEGRAM_DEMO_CHAT_ID : undefined);
      if (chat) await sendTelegramMsg(chat, card({ icon: "📞", title: `Pick up: KaiseHo is connecting you to ${elder.preferredName}`, sub: a.emergency ? "Emergency · now" : "She asked for you · now", quote: a.reason, note: `The call comes from KaiseHo's number (${env.TWILIO_PHONE_NUMBER ?? "the KaiseHo line"}).` }));
      if (call.callSid) {
        // Give the agent ~6 s to say "connecting you now", then move her call into a bridge and ring them.
        await joinLiveCall(elder, m.memberId, `agent:${a.emergency ? "emergency" : "asked"}`, a.reason, 6000);
        return { ok: true, to: m.name, say: `Say: "Connecting you to ${m.name} now, stay on the line." Then say nothing more.` };
      }
      return { ok: true, to: m.name, transfer_needed: true, say: `Say: "Connecting you to ${m.name} now." Then call transfer_to_number for ${a.who} with agent_message: "${a.reason}".` };
    },
  },
};

const shopShape = {
  elder_id, call_id,
  kind: z.enum(["gas", "chemist", "grocery", "repair", "lab", "driver", "other"]).describe("Which of her saved shops: gas agency, chemist, kirana/grocery, repair (electrician, plumber), lab, driver"),
  shop_name: z.string().max(60).optional().describe("The shop's name if she said it, e.g. 'Raju Electricals'"),
  reason: z.string().min(3).max(140).describe("Why she wants to talk to them, in English, e.g. 'wants to ask the electrician when he is coming'"),
  elder_consented: z.boolean().describe("true only if she asked to talk to the shop herself"),
};
export const connect_shop: AgentTool<typeof shopShape> = {
  description: "She wants to talk to one of her SAVED shops herself ('dukaan wale se baat karao', 'connect me to the electrician'). Her call moves to the shop: KaiseHo rings them, says their customer wants to talk, and steps out. Say 'Connecting you to <shop> now, please stay on the line', then say nothing more. For simply booking or ordering, use request_errand instead.",
  shape: shopShape,
  spec: {
    name: "connect_shop", tier: "T2", maxResultChars: 400,
    label: (a, r) => `🏪 Connecting her to ${String(r.shop ?? a.shop_name ?? a.kind)}: ${a.reason.slice(0, 50)}`,
    run: async (a, { elder }) => {
      if (!a.elder_consented) throw new ToolRejected("she hasn't asked to talk to the shop", "only connect her if she asks to speak to them herself");
      await ensureCall(elder.elderId, a.call_id);
      const shops = (await vendorsFor(elder)).filter((v) => !v.optedOut);
      const byName = a.shop_name ? shops.find((v) => v.name.toLowerCase().includes(a.shop_name!.toLowerCase().split(" ")[0])) : undefined;
      const v = byName ?? shops.find((x) => x.kind === a.kind);
      if (!v) throw new ToolRejected(`no saved ${a.kind} shop for her`, "offer to have the family add it, or request_errand if she just needs something booked");
      // ~5 s for "connecting you now", then her call moves to the shop.
      await connectShop(elder, v.vendorId, "agent:asked", a.reason, 5000);
      const shop = v.name.replace(/\s*\(.*\)\s*$/, "");
      return { ok: true, shop, say: `Say: "Connecting you to ${shop} now, please stay on the line." Then say nothing more.` };
    },
  },
};

const householdShape = {
  elder_id, call_id,
  service: z.string().min(2).max(40).describe("maid / cook / milk / newspaper / driver, or the person's name (e.g. Sunita)"),
  status: z.enum(["came", "absent", "extra", "partial"]).describe("absent = didn't come / milk not delivered; extra = extra milk etc."),
  qty: z.number().positive().max(20).optional().describe("extra litres/packets, if any"),
  date: z.enum(["today", "yesterday"]).optional(),
};
export const log_household: AgentTool<typeof householdShape> = {
  description: "She mentions household help or deliveries: 'Sunita didn't come today', 'no milk today', 'took 1 extra packet of milk'. Keeps the monthly hisaab for the family. Don't lecture; just acknowledge.",
  shape: householdShape,
  spec: {
    name: "log_household", tier: "T1",
    label: (a) => `🧹 ${a.service}: ${a.status}${a.qty ? ` (${a.qty})` : ""}`,
    run: async (a, { elder }) => {
      await ensureCall(elder.elderId, a.call_id);
      const date = a.date === "yesterday" ? (await import("../../../engine/ids")).addDays(localDate(elder.tz), -1) : undefined;
      const r = await logService(elder, a.service, a.status, { date, qty: a.qty, source: "voice" });
      return { ok: true, service: r.service.name, say: r.streak >= 3 ? `Say you've told the family ${r.service.name} hasn't come for a few days, so they can arrange help.` : "Acknowledge in a few words." };
    },
  },
};

const fastShape = { elder_id, call_id, when: z.enum(["today", "tomorrow"]), occasion: z.string().max(40).optional().describe("Ekadashi, Navratri, Karva Chauth, Shivratri, Monday vrat…") };
export const log_fast: AgentTool<typeof fastShape> = {
  description: "She says she is fasting today or tomorrow ('kal Ekadashi ka vrat hai'). The family is told, and if she takes diabetes medicines her doctor's fasting plan is repeated to her. Never suggest dose changes yourself.",
  shape: fastShape,
  spec: {
    name: "log_fast", tier: "T1", maxResultChars: 600,
    label: (a) => `🪔 Fasting ${a.when}${a.occasion ? ` (${a.occasion})` : ""}`,
    run: async (a, { elder }) => {
      await ensureCall(elder.elderId, a.call_id);
      const { addDays } = await import("../../../engine/ids");
      const today = localDate(elder.tz);
      const r = await logFast(elder, { date: a.when === "today" ? today : addDays(today, 1), occasion: a.occasion, source: "voice" });
      return { ok: true, say: r.meds.length ? (r.planText ? `Wish her well and repeat her doctor's plan word for word: "${r.planText}". If she feels shaky or sweaty she should eat something sweet and tell the family.` : "Wish her well. Say her family will check with her doctor about her diabetes medicines for the fast and tell her. If she feels shaky or sweaty she should eat something sweet.") : "Wish her well; remind her to drink water." };
    },
  },
};

const vendorShape = {
  elder_id, call_id,
  errand_id: z.string().describe("errand_id from vendor_note, or 'none'"),
  update: z.string().min(3).max(240).describe("What the shop said, in English"),
  outcome: z.enum(["booked", "answered", "unavailable", "message"]),
  eta: z.string().max(60).optional().describe("Delivery or visit time they gave, in words"),
  price: z.number().nonnegative().max(100000).optional(),
};
export const vendor_callback_update: AgentTool<typeof vendorShape> = {
  description: "A shop called the KaiseHo number back (call_reason inbound_vendor). Record what they said on the errand. Never share payment details or phone numbers.",
  shape: vendorShape,
  spec: {
    name: "vendor_callback_update", tier: "T1",
    label: (a) => `🏪 Shop called back: ${a.outcome} · ${a.update.slice(0, 50)}`,
    run: async (a, { elder }) => {
      const repo = getRepo();
      const e = a.errand_id !== "none" ? await repo.getErrand(elder.elderId, a.errand_id) : undefined;
      const { createAlert } = await import("../alerts");
      if (e && (a.outcome === "booked" || a.outcome === "answered")) {
        e.status = a.outcome; e.outcome = { ...(e.outcome ?? { summary: "" }), summary: `${e.vendorName} called back: ${a.update}`, etaSpoken: a.eta, price: a.price, answer: a.outcome === "answered" ? a.update : e.outcome?.answer };
        e.updatedAt = new Date().toISOString();
        await repo.putErrand(e);
        const { refreshErrandCards } = await import("../errands");
        await refreshErrandCards(e, elder);
      }
      await createAlert({ elder, severity: "info", type: "errand", title: `${e?.vendorName ?? "A shop"} called back`, body: `${a.update}${a.eta ? ` · ${a.eta}` : ""}${a.price ? ` · ₹${a.price}` : ""}`, data: { errandId: e?.errandId } });
      return { ok: true, say: "Thank them, confirm the detail once, and end the call politely." };
    },
  },
};

export const TEAM_AGENT_TOOLS = { log_symptom_check, connect_family, connect_shop, log_household, log_fast, vendor_callback_update };

// ---------------------------------------------------------------- family door

const f_elder = z.string().optional().describe("Elder id from list_elders; defaults to the family's first elder");
const t = <S extends z.ZodRawShape>(x: FamilyTool<S>) => x;
const memberIdOf = async (familyId: string, actor: string, name?: string) => {
  const members = await getRepo().listMembers(familyId);
  if (name) return members.find((m) => m.name.toLowerCase().startsWith(name.toLowerCase()))?.memberId;
  const id = actor.replace(/^(family|claude):/, "");
  return members.find((m) => m.memberId === id)?.memberId ?? members.find((m) => m.role === "primary")?.memberId;
};

export const TEAM_FAMILY_TOOLS = {
  connect_me_to_elder: t({
    description: "Phone bridge: ring the family member first, then her, and join them on one call (works on any phone, no app). Use for 'connect me with Amma'. If KaiseHo is on a call with her right now, use join_live_call instead.",
    shape: { elder_id: f_elder, member: z.string().optional().describe("Who to connect (name); defaults to you"), reason: z.string().max(120).optional() },
    spec: {
      name: "connect_me_to_elder", tier: "T2", label: (_a, r) => `🤝 Family line: ${String(r.to ?? "")} ↔ her`,
      run: async (a, { elder, actor }) => {
        const mid = await memberIdOf(elder.familyId, actor, a.member);
        if (!mid) throw new ToolRejected("unknown family member");
        const b = await connectFamily(elder, mid, actor, a.reason ?? "wants to talk");
        await postBridgeCard(b);
        return { ok: true, bridge_id: b.bridgeId, to: b.legs[0].who, mode: b.mode, next: "Their phone rings first; she's dialled as soon as they pick up." };
      },
    },
  }),
  join_live_call: t({
    description: "Join the call KaiseHo is having with her RIGHT NOW: her call becomes a family call (KaiseHo steps out) and your phone rings.",
    shape: { elder_id: f_elder, member: z.string().optional() },
    spec: {
      name: "join_live_call", tier: "T2", label: () => "📞 Family joined her live call",
      run: async (a, { elder, actor }) => {
        const mid = await memberIdOf(elder.familyId, actor, a.member);
        if (!mid) throw new ToolRejected("unknown family member");
        const b = await joinLiveCall(elder, mid, actor, "joining her call");
        await postBridgeCard(b);
        return { ok: true, bridge_id: b.bridgeId, mode: b.mode };
      },
    },
  }),
  start_family_call: t({
    description: "Ring her and all her children together right now (the Sunday family call): KaiseHo opens with a short update, then leaves you to talk.",
    shape: { elder_id: f_elder },
    spec: {
      name: "start_family_call", tier: "T2", label: () => "👨‍👩‍👧 Family call started",
      run: async (_a, { elder, actor }) => {
        const { latestBrief } = await import("../familyBrief");
        const br = await latestBrief(elder);
        const b = await startGroupCall(elder, "parivaar", actor, { intro: br ? `This week: ${br.headline}` : undefined });
        await postBridgeCard(b);
        return { ok: true, bridge_id: b.bridgeId, ringing: b.legs.map((l) => l.who), mode: b.mode };
      },
    },
  }),
  start_story_call: t({
    description: "Dadi ki Kahani: ring her and the grandchild together; KaiseHo asks her one story question (yours, or a waiting one) and stays quiet. record=true saves it to her story book (both are told it's recorded).",
    shape: { elder_id: f_elder, question: z.string().min(8).max(160).optional(), record: z.boolean().optional() },
    spec: {
      name: "start_story_call", tier: "T2", label: (a) => `📖 Story call${a.question ? `: ${a.question.slice(0, 40)}` : ""}`,
      run: async (a, { elder, actor }) => {
        const b = await startGroupCall(elder, "kahani", actor, { question: a.question, record: a.record });
        await postBridgeCard(b);
        return { ok: true, bridge_id: b.bridgeId, question: b.storyQuestion, ringing: b.legs.map((l) => l.who), mode: b.mode };
      },
    },
  }),
  end_family_call: t({
    description: "End a running family-line call or bridge.",
    shape: { elder_id: f_elder, bridge_id: z.string() },
    spec: { name: "end_family_call", tier: "T1", label: () => "⏹ Family call ended", run: async (a, { actor }) => { const b = await endBridge(a.bridge_id, actor); return { ok: true, status: b?.status ?? "unknown" }; } },
  }),
  get_family_line: t({
    description: "The family line: recent bridges and family calls with who picked up, calls she made to the KaiseHo number (check-ins), and whether KaiseHo is on a call with her right now.",
    shape: { elder_id: f_elder },
    spec: {
      name: "get_family_line", tier: "T0", label: () => "🤝 Family checked the family line",
      run: async (_a, { elder }) => {
        const s = await lineSummary(elder);
        return {
          live_call_now: s.liveCall, twilio_live: s.twilio,
          bridges: s.bridges.slice(0, 6).map((b) => ({ id: b.bridgeId, kind: b.kind, status: b.status, when: b.createdAt, claimed_by: b.claimedBy ?? null, legs: b.legs.map((l) => `${l.who}: ${l.status}`) })),
          inbound: s.inbound.slice(0, 6),
        };
      },
    },
  }),
  get_hisaab: t({
    description: "Ghar ka hisaab: this month's (or a given month's) maid/cook attendance and milk/newspaper counts, the exact amount owed, and what's paid.",
    shape: { elder_id: f_elder, month: z.string().regex(/^\d{4}-\d{2}$/).optional() },
    spec: {
      name: "get_hisaab", tier: "T0", label: () => "🧹 Family checked the hisaab",
      run: async (a, { elder }) => {
        const h = await monthlyHisaab(elder, a.month);
        return { month: h.month, total: h.total, lines: h.lines.map((l) => ({ service_id: l.service.serviceId, name: l.service.name, kind: l.service.kind, amount: l.amount, detail: l.detail, paid: l.paid ?? null })) };
      },
    },
  }),
  add_household_service: t({
    description: "Add household help or a delivery to her hisaab: a maid/cook/driver (monthly pay + paid leaves) or milk/newspaper (rate per unit + daily quantity).",
    shape: {
      elder_id: f_elder, kind: z.enum(["maid", "cook", "milk", "newspaper", "driver", "watchman", "other"]), name: z.string().min(2).max(40),
      monthly: z.number().positive().max(200000).optional(), paid_leaves: z.number().int().min(0).max(10).optional(),
      rate: z.number().positive().max(5000).optional(), daily_qty: z.number().positive().max(10).optional(), pay_day: z.number().int().min(1).max(28).optional(),
    },
    spec: {
      name: "add_household_service", tier: "T1", label: (a) => `🧹 Added ${a.name} (${a.kind})`,
      run: async (a, { elder }) => {
        const s = await addService(elder, { kind: a.kind, name: a.name, monthly: a.monthly, paidLeaves: a.paid_leaves, rate: a.rate, dailyQty: a.daily_qty, payDay: a.pay_day });
        return { ok: true, service_id: s.serviceId, kind: SERVICE_LABEL[s.kind] };
      },
    },
  }),
  log_household_for_elder: t({
    description: "Note that household help didn't come (or extra milk) on a date, e.g. when she tells you directly.",
    shape: { elder_id: f_elder, service: z.string().min(2).max(40), status: z.enum(["came", "absent", "extra", "partial"]), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), qty: z.number().positive().max(20).optional() },
    spec: {
      name: "log_household_for_elder", tier: "T1", label: (a) => `🧹 ${a.service}: ${a.status}`,
      run: async (a, { elder }) => { const r = await logService(elder, a.service, a.status, { date: a.date, qty: a.qty, source: "family" }); return { ok: true, service: r.service.name, absent_streak: r.streak }; },
    },
  }),
  mark_hisaab_paid: t({
    description: "Mark a household service paid for a month (stops the pay-day reminder).",
    shape: { elder_id: f_elder, service: z.string(), month: z.string().regex(/^\d{4}-\d{2}$/) },
    spec: {
      name: "mark_hisaab_paid", tier: "T1", label: (a) => `✅ Hisaab paid: ${a.service} ${a.month}`,
      run: async (a, { elder, actor }) => {
        const s = await findService(elder, a.service);
        if (!s) throw new ToolRejected("unknown service", "use get_hisaab");
        await markPaid(elder, s.serviceId, a.month, await memberName(elder.familyId, actor));
        return { ok: true };
      },
    },
  }),
  set_fasting_plan: t({
    description: "Save her doctor's plan for fasting days (what to do with her diabetes medicines). KaiseHo repeats it word for word on fast days and never changes doses itself.",
    shape: { elder_id: f_elder, plan: z.string().min(10).max(300) },
    spec: {
      name: "set_fasting_plan", tier: "T1", label: () => "🪔 Fasting plan saved",
      run: async (a, { elder, actor }) => { await setFastingPlan(elder, a.plan, await memberName(elder.familyId, actor)); return { ok: true }; },
    },
  }),
  get_lab_tests: t({
    description: "Her regular lab tests (HbA1c, thyroid, lipids…): last done, due date, whether a home collection is booked.",
    shape: { elder_id: f_elder },
    spec: {
      name: "get_lab_tests", tier: "T0", label: () => "🧪 Family checked lab tests",
      run: async (_a, { elder }) => ({ tests: (await labStatus(elder)).map((x) => ({ test_id: x.testId, name: x.name, last_done: x.lastDone ?? null, due_on: x.dueOn, due: x.due, booked: x.booked, fasting: x.fasting })) }),
    },
  }),
  book_lab_test: t({
    description: "Ask KaiseHo to phone her saved lab and book a home sample collection for the given tests (needs a family tap if you're Claude). She's told when to stop eating and who to let in.",
    shape: { elder_id: f_elder, test_ids: z.array(z.string()).min(1).max(5) },
    spec: {
      name: "book_lab_test", tier: "T2", label: () => "🧪 Lab home collection requested",
      run: async (a, { elder, actor }) => {
        const e = await bookLabTests(elder, a.test_ids, { actor: actor.replace(/^family:/, "claude:"), name: await memberName(elder.familyId, actor) });
        return { ok: true, errand_id: e.errandId, status: e.status, next: e.status === "awaiting_approval" ? "Tap ✅ Go ahead on Telegram or the Errands page." : "KaiseHo is calling the lab." };
      },
    },
  }),
  get_health_checks: t({
    description: "Sehat Didi's recent symptom checks: what she felt, stroke-check answers, red flags and the outcome.",
    shape: { elder_id: f_elder },
    spec: {
      name: "get_health_checks", tier: "T0", label: () => "🩺 Family checked health checks",
      run: async (_a, { elder }) => ({ checks: (await getRepo().listHealthChecks(elder.elderId)).slice(0, 8).map((h) => ({ when: h.createdAt, symptom: h.symptom, stroke_check: h.fast, red_flags: h.redFlags, outcome: h.outcome })) }),
    },
  }),
};
