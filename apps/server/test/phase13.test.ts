import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { LANG_NAME } from "@kaiseho/shared";
import { runTool } from "../src/control/tiers";
import { addDays, localDate } from "../src/engine/ids";
import { twilioSignature, validTwilioSignature } from "../src/engine/twilio";
import * as auto from "../src/packs/kaiseho/automations";
import * as care from "../src/packs/kaiseho/careplus";
import { buildContext, GREETING } from "../src/packs/kaiseho/context";
import * as errands from "../src/packs/kaiseho/errands";
import * as line from "../src/packs/kaiseho/familyLine";
import * as home from "../src/packs/kaiseho/household";
import { initiationData } from "../src/packs/kaiseho/inbound";
import { initJobs } from "../src/packs/kaiseho/jobs";
import { DEMO, seedDemo } from "../src/packs/kaiseho/seed";
import { handleUpdate } from "../src/packs/kaiseho/telegramBot";
import { card, menuCommand } from "../src/packs/kaiseho/tgui";
import { AGENT_TOOLS } from "../src/packs/kaiseho/tools";
import { FAMILY_TOOLS } from "../src/packs/kaiseho/tools/familyTools";
import { getRepo } from "../src/repo";
import { createAlert } from "../src/packs/kaiseho/alerts";
const anAlert = async () => createAlert({ elder: (await getRepo().getElder(DEMO.elderId))!, severity: "emergency", type: "emergency", title: "EMERGENCY: test", body: "test" });

/**
 * Agent team, family line (Setu), inbound calls, household and care plus: played the way a real
 * family would hit them. All phone legs are simulated in tests (no Twilio, no ElevenLabs).
 */
const repo = getRepo();
const elder = async () => (await repo.getElder(DEMO.elderId))!;
const parse = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const agent = (name: keyof typeof AGENT_TOOLS, args: Record<string, unknown>) => runTool(AGENT_TOOLS[name].spec as any, { elder_id: DEMO.elderId, call_id: "call_p13", ...args }, { actor: "agent" });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const family = (name: keyof typeof FAMILY_TOOLS, args: Record<string, unknown> = {}) => runTool(FAMILY_TOOLS[name].spec as any, { elder_id: DEMO.elderId, ...args }, { actor: "family:mem_ravi", familyId: DEMO.familyId });
const until = async (fn: () => Promise<boolean>, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 30)); } return false; };
const bridges = async () => repo.listBridges(DEMO.elderId);
const today = () => localDate("Asia/Kolkata");

beforeEach(async () => {
  process.env.ERRAND_ANYTIME = "true";
  errands.ERRAND_LIMITS.simDelayMs = 60_000;
  await initJobs();
  await seedDemo({ resetEvents: true });
});

describe("Setu: Ravi and Amma on one phone call", () => {
  it("'Connect me': Ravi's phone rings first; Amma is dialled only once he picks up; then it's live", async () => {
    const b0 = await line.connectFamily(await elder(), "mem_ravi", "family:mem_ravi");
    expect(b0.kind).toBe("connect");
    expect(b0.legs.map((l) => [l.who, l.status])).toEqual([["Ravi", "ringing"], ["Amma", "queued"]]);
    const ravi = b0.legs[0];
    await line.onConferenceEvent(b0.bridgeId, { StatusCallbackEvent: "participant-join", CallSid: ravi.callSid! });
    let b = (await repo.getBridge(b0.bridgeId))!;
    expect(b.legs.find((l) => l.role === "elder")!.status).toBe("ringing");
    await line.onConferenceEvent(b0.bridgeId, { StatusCallbackEvent: "participant-join", CallSid: b.legs[1].callSid! });
    b = (await repo.getBridge(b0.bridgeId))!;
    expect(b.status).toBe("live");
    await line.onConferenceEvent(b0.bridgeId, { StatusCallbackEvent: "conference-end" });
    expect((await repo.getBridge(b0.bridgeId))!.status).toBe("ended");
  });

  it("Ravi can join the call KaiseHo is on with Amma right now (her call moves into the bridge)", async () => {
    const e = await elder();
    await repo.putCall({ elderId: e.elderId, callId: "call_live", reason: "daily", status: "in_progress", attempt: 1, startedAt: new Date().toISOString(), familyMessagesSent: 0, mode: "live", callSid: "SIMlivecall" });
    const b = await line.joinLiveCall(e, "mem_ravi", "family:mem_ravi");
    expect(b.kind).toBe("join_live");
    expect(b.legs.find((l) => l.role === "elder")).toMatchObject({ callSid: "SIMlivecall", status: "joined" });
    expect(b.legs.find((l) => l.role === "family")!.status).toBe("ringing");
    expect((await repo.getCall(e.elderId, "call_live"))!.joinedBy).toBe("Ravi");
    await expect(line.connectFamily(e, "mem_priya", "family:mem_priya")).resolves.toBeTruthy(); // the simulated one is replaced, never stuck
  });

  it("Saathi connects family mid-call only after her yes (or in an emergency)", async () => {
    expect(parse(await agent("connect_family", { who: "primary", reason: "she's feeling low", elder_consented: false }))).toMatchObject({ ok: false });
    const r = parse(await agent("connect_family", { who: "primary", reason: "she's feeling low and wants to talk", elder_consented: true }));
    expect(r).toMatchObject({ ok: true, to: "Ravi" });
    expect(r.say).toMatch(/Connecting you to Ravi/);
  });
});

describe("Emergency: every phone rings at once, first '1' wins", () => {
  it("raise_emergency rings Ravi, Priya and Kamala aunty; Priya presses 1; the others stop; the alert is hers", async () => {
    await agent("raise_emergency", { kind: "chest_pain", details: "chest feels heavy since ten minutes" });
    expect(await until(async () => (await bridges()).some((b) => b.kind === "emergency"))).toBe(true);
    const b = (await bridges()).find((x) => x.kind === "emergency")!;
    expect(b.legs.filter((l) => l.role !== "hospital").map((l) => l.who).sort()).toEqual(["Kamala aunty", "Priya", "Ravi"]);
    expect(b.legs.some((l) => l.role === "hospital")).toBe(true);
    expect(b.reason).toMatch(/chest pain/);
    const priya = b.legs.find((l) => l.who === "Priya")!;
    const twiml = await line.onGather(b.bridgeId, priya.legId, "1");
    expect(twiml).toMatch(/Everyone has been told you are going/);
    const after = (await repo.getBridge(b.bridgeId))!;
    expect(after.claimedBy).toBe("Priya");
    expect(after.legs.filter((l) => l.who !== "Priya" && l.role !== "hospital").every((l) => l.status === "cancelled")).toBe(true);
    expect(after.legs.find((l) => l.role === "hospital")!.status).toBe("ringing"); // the hospital keeps ringing
    const alert = (await repo.listAlerts(DEMO.familyId)).find((a) => a.alertId === after.alertId)!;
    expect(alert).toMatchObject({ status: "acked", ackedBy: "Priya" });
    // Ravi presses 1 a second later: told Priya is already on the way.
    expect(await line.onGather(b.bridgeId, after.legs.find((l) => l.who === "Ravi")!.legId, "1")).toMatch(/Priya is already on the way/);
  });

  it("press 2 puts the caller straight through to Amma (her live call moves into the bridge)", async () => {
    const e = await elder();
    await repo.putCall({ elderId: e.elderId, callId: "call_em", reason: "daily", status: "in_progress", attempt: 1, startedAt: new Date().toISOString(), familyMessagesSent: 0, mode: "live", callSid: "SIMamma" });
    const b = await line.emergencyRingAll(e, await anAlert(), "Amma fell in the bathroom.");
    const ravi = b.legs.find((l) => l.who === "Ravi")!;
    const twiml = await line.onGather(b.bridgeId, ravi.legId, "2");
    expect(twiml).toMatch(/<Conference/);
    const after = (await repo.getBridge(b.bridgeId))!;
    expect(after.legs.find((l) => l.role === "elder")).toMatchObject({ callSid: "SIMamma" });
    expect(after.legs.find((l) => l.who === "Ravi")!.status).toBe("pressed2");
  });

  it("Telegram 'I'm going' works like pressing 1", async () => {
    const b = await line.emergencyRingAll(await elder(), await anAlert(), "Amma reported dizziness.");
    await line.claimFromTelegram(b.bridgeId, "Ravi");
    expect((await repo.getBridge(b.bridgeId))!.claimedBy).toBe("Ravi");
  });
});

describe("Sehat Didi: symptom and stroke check", () => {
  it("a weak arm is a red flag: emergency raised, family rung, she's told what to do", async () => {
    const r = parse(await agent("log_symptom_check", { symptom: "feeling dizzy and my left hand feels weak", onset: "15 minutes ago", face: "normal", arms: "weak", speech: "unsure" }));
    expect(r.outcome).toBe("emergency");
    expect(r.red_flags.join(" ")).toMatch(/arm weakness/);
    expect(r.say).toMatch(/connect_family/);
    expect((await repo.listAlerts(DEMO.familyId)).some((a) => a.severity === "emergency" && /stroke/.test(a.title))).toBe(true);
    expect(await until(async () => (await bridges()).some((b) => b.kind === "emergency"))).toBe(true);
    expect((await repo.listHealthChecks(DEMO.elderId))[0].fast).toMatchObject({ arms: "weak" });
  });

  it("a mild knee ache is 'watch', no alarm", async () => {
    const r = parse(await agent("log_symptom_check", { symptom: "knee pain after walking", face: "normal", arms: "normal", speech: "normal" }));
    expect(r.outcome).toBe("watch");
    expect((await repo.listAlerts(DEMO.familyId)).some((a) => a.severity === "emergency")).toBe(false);
  });
});

describe("Inbound: whoever rings the KaiseHo number", () => {
  const placeholderKeys = () => {
    const src = readFileSync(resolve(__dirname, "../../../scripts/setup-elevenlabs.ts"), "utf8");
    const block = src.slice(src.indexOf("const CALLER_PLACEHOLDERS = {"), src.indexOf("};", src.indexOf("const CALLER_PLACEHOLDERS = {")));
    return [...block.matchAll(/(\w+):\s*["'{]/g)].map((m) => m[1]).filter((k) => k !== "CALLER_PLACEHOLDERS");
  };

  it("every variable the agent defines is always sent (a missing one would drop the call)", async () => {
    const r = await initiationData({ caller_id: (await elder()).phone, call_sid: "CA1", conversation_id: "conv_in_1" });
    const vars = r.dynamic_variables as Record<string, string>;
    for (const k of placeholderKeys()) expect(vars, `missing ${k}`).toHaveProperty(k);
    for (const k of Object.keys(vars)) expect(placeholderKeys(), `undeclared ${k}`).toContain(k);
  });

  it("Amma calls: her helpline, and it counts as today's check-in", async () => {
    const r = await initiationData({ caller_id: (await elder()).phone, call_sid: "CA2", conversation_id: "conv_in_2" });
    const v = r.dynamic_variables as Record<string, string>;
    expect(v.call_reason).toBe("inbound");
    expect(v.greeting).toMatch(/Amma/);
    const call = (await repo.listCalls(DEMO.elderId)).find((c) => c.conversationId === "conv_in_2")!;
    expect(call).toMatchObject({ reason: "inbound", inbound: { kind: "elder" } });
  });

  it("Ravi calls: status in 20 seconds and 'shall I connect you to her?'", async () => {
    const ravi = (await repo.listMembers(DEMO.familyId)).find((m) => m.memberId === "mem_ravi")!;
    const v = (await initiationData({ caller_id: ravi.phone, call_sid: "CA3", conversation_id: "conv_in_3" })).dynamic_variables as Record<string, string>;
    expect(v).toMatchObject({ call_reason: "inbound_family", caller_name: "Ravi" });
    expect(v.family_status.length).toBeGreaterThan(10);
    expect(v.greeting).toMatch(/connect you to her/);
  });

  it("a shop calls back: the agent knows which order; a stranger learns nothing about her", async () => {
    const e = await elder();
    const gas = (await repo.listVendors(DEMO.familyId)).find((x) => x.vendorId === "vnd_gas")!;
    await repo.putVendor({ ...gas, phone: "+919000000123" });
    const { errand } = await errands.createErrand(e, { kind: "gas", intent: "order", requestedBy: "family:mem_ravi", byName: "Ravi" });
    await repo.putErrand({ ...(await repo.getErrand(e.elderId, errand.errandId))!, status: "callback" });
    const v = (await initiationData({ caller_id: "+919000000123", call_sid: "CA4", conversation_id: "conv_in_4" })).dynamic_variables as Record<string, string>;
    expect(v.call_reason).toBe("inbound_vendor");
    expect(v.vendor_note).toContain(errand.errandId);
    const r = parse(await agent("vendor_callback_update", { errand_id: errand.errandId, update: "Cylinder will come tomorrow 10 to 1", outcome: "booked", eta: "tomorrow 10–1", price: 905 }));
    expect(r.ok).toBe(true);
    expect((await repo.getErrand(e.elderId, errand.errandId))!.status).toBe("booked");
    const u = (await initiationData({ caller_id: "+919999999999", call_sid: "CA5", conversation_id: "conv_in_5" })).dynamic_variables as Record<string, string>;
    expect(u.call_reason).toBe("inbound_unknown");
    expect(u.greeting).not.toMatch(/Lakshmi|Amma/);
  });
});

describe("Ghar ka hisaab", () => {
  it("maid absent 3 days running → the family is told; milk/newspaper counts; pay-day amount is exact", async () => {
    const e = await elder();
    await repo.putService({ familyId: e.familyId, elderId: e.elderId, serviceId: "svc_cook", kind: "cook", name: "Meena (cook)", pay: { type: "monthly", amount: 3100, paidLeaves: 1 }, days: [], payDay: 1, askInCall: true, active: true, createdAt: "2020-01-01T00:00:00Z" });
    for (const d of [-2, -1]) await home.logService(e, "svc_cook", "absent", { date: addDays(today(), d), source: "voice" });
    const r = parse(await agent("log_household", { service: "cook", status: "absent" }));
    expect(r.say).toMatch(/told the family/);
    expect((await repo.listAlerts(DEMO.familyId)).some((a) => a.type === "household" && /3 days/.test(a.title))).toBe(true);
    // A fixed past month: 31 days, cook absent 3 days with 1 paid leave → 2 days deducted.
    for (const d of ["2026-10-05", "2026-10-06", "2026-10-07"]) await home.logService(e, "svc_cook", "absent", { date: d, source: "family" });
    await repo.putService({ ...(await repo.listServices(e.elderId)).find((s) => s.serviceId === "svc_milk")!, createdAt: "2020-01-01T00:00:00Z" });
    await home.logService(e, "milk", "absent", { date: "2026-10-10", source: "voice" });
    await home.logService(e, "milk", "extra", { date: "2026-10-11", qty: 1, source: "voice" });
    const h = await home.monthlyHisaab(e, "2026-10");
    expect(h.lines.find((l) => l.service.serviceId === "svc_cook")!.amount).toBe(Math.round(3100 - (3100 / 31) * 2));
    expect(h.lines.find((l) => l.service.serviceId === "svc_milk")!.amount).toBe(31 * 56); // 30 days + 1 extra litre
    await home.markPaid(e, "svc_cook", "2026-10", "Ravi");
    expect((await home.monthlyHisaab(e, "2026-10")).lines.find((l) => l.service.serviceId === "svc_cook")!.paid?.paidBy).toBe("Ravi");
  });

  it("her call asks about the maid only on days she's expected and not yet noted", async () => {
    const e = await elder();
    const note = await home.householdNote(e);
    const sunday = new Date(`${today()}T00:00:00Z`).getUTCDay() === 0;
    if (sunday) expect(note).toBe("none"); else expect(note).toMatch(/Sunita/);
    if (!sunday) { await home.logService(e, "Sunita", "came", { source: "voice" }); expect(await home.householdNote(e)).toBe("none"); }
  });
});

describe("Care plus", () => {
  it("fasting: diabetic meds + no doctor's plan → family asked; with a plan, her call repeats it word for word", async () => {
    const r = parse(await agent("log_fast", { when: "tomorrow", occasion: "Ekadashi" }));
    expect(r.say).toMatch(/check with her doctor/);
    expect((await repo.listAlerts(DEMO.familyId)).some((a) => a.type === "fasting" && a.severity === "watch")).toBe(true);
    parse(await family("set_fasting_plan", { plan: "On fast days take Metformin only after the evening meal" }));
    const ctx = await buildContext(await elder(), "daily", "c_fast");
    expect(ctx.fasting_note).toMatch(/Metformin only after the evening meal/);
  });

  it("lab tests: HbA1c is due; one tap books a home collection; her call gets the fasting instruction", async () => {
    const due = (await care.labStatus(await elder())).filter((t) => t.due).map((t) => t.testId);
    expect(due).toContain("lab_hba1c");
    const e = await care.bookLabTests(await elder(), due, { actor: "family:mem_ravi", name: "Ravi" });
    expect(e).toMatchObject({ vendorId: "vnd_lab", kind: "lab" });
    await repo.putErrand({ ...(await repo.getErrand(DEMO.elderId, e.errandId))!, status: "booked", outcome: { summary: "Booked", etaLocalIso: `${addDays(today(), 1)}T07:30` } });
    await care.onLabErrand(await elder(), (await repo.getErrand(DEMO.elderId, e.errandId))!);
    const note = (await buildContext(await elder(), "daily", "c_lab")).lab_note;
    expect(note).toMatch(/tomorrow/);
    expect(note).toMatch(/Nothing to eat after 10 PM/);
  });

  it("medicine autopilot: 4 days of Metformin left → an order waits for the family's OK", async () => {
    const r = await auto.refillCheck(await elder(), 5, false);
    expect(r[0]).toMatch(/Metformin/);
    const e = (await repo.listErrands(DEMO.elderId)).find((x) => x.requestedBy === "automation:refill_autopilot")!;
    expect(e.status).toBe("awaiting_approval");
    expect(await auto.refillCheck(await elder(), 5, false)).toHaveLength(0); // never ordered twice
  });

  it("voice watch: much slower than her usual → family told, next call starts with Sehat Didi", async () => {
    const e = await elder();
    for (let i = 0; i < 4; i++) await repo.putCall({ elderId: e.elderId, callId: `call_v${i}`, reason: "daily", status: "completed", attempt: 1, startedAt: `${addDays(today(), -i - 1)}T03:30:00Z`, familyMessagesSent: 0, voice: { wpm: 115, replyGapSec: 1.5, turns: 8 } });
    const slow = { elderId: e.elderId, callId: "call_slow", reason: "daily", status: "completed" as const, attempt: 1, startedAt: new Date().toISOString(), familyMessagesSent: 0, voice: { wpm: 70, replyGapSec: 3.6, turns: 8 } };
    await repo.putCall(slow);
    expect(await auto.onCallVoice(e, slow)).toBe(true);
    expect((await repo.listAlerts(DEMO.familyId)).some((a) => a.type === "voice")).toBe(true);
    expect((await buildContext(await elder(), "daily", "c_next")).health_check_note).toMatch(/Sehat Didi/);
  });
});

describe("one demo phone for several roles", () => {
  it("anyone sharing her number is skipped: ring-all rings only the children; story call says why it can't start", async () => {
    const e = await elder();
    for (const m of await repo.listMembers(DEMO.familyId)) if (m.role === "neighbour" || m.role === "grandchild") await repo.putMember({ ...m, phone: e.phone });
    const b = await line.emergencyRingAll(e, await anAlert(), "Amma reported dizziness.");
    expect(b.legs.filter((l) => l.role !== "hospital").map((l) => l.who).sort()).toEqual(["Priya", "Ravi"]);
    await expect(line.startGroupCall(e, "kahani", "family:mem_ravi")).rejects.toThrow(/own phone/);
    expect((await auto.neighbourCheck(e.elderId, undefined, true)).status).toBe("same_as_elder");
  });
});

describe("Group calls", () => {
  it("Sunday family call rings Amma + the children (not the neighbour, not the grandchild)", async () => {
    const b = await line.startGroupCall(await elder(), "parivaar", "family:mem_ravi");
    expect(b.legs.map((l) => l.who).sort()).toEqual(["Amma", "Priya", "Ravi"]);
  });
  it("Dadi ki Kahani rings Amma + Aarav with the waiting story question", async () => {
    const b = await line.startGroupCall(await elder(), "kahani", "family:mem_ravi");
    expect(b.legs.map((l) => l.who).sort()).toEqual(["Aarav", "Amma"]);
    expect(b.storyQuestion).toMatch(/first film/);
  });
});

describe("Telegram 3.0 and languages", () => {
  it("cards share one layout; the menu under the chat box maps to commands", () => {
    const html = card({ icon: "🧪", title: "Due: HbA1c", sub: "Amma · 10:00", body: "x", note: "tap below" });
    expect(html.split("\n").slice(0, 3)).toEqual(["🧪 <b>Due: HbA1c</b>", "<i>Amma · 10:00</i>", "───────────────"]);
    expect(menuCommand("🤝 Connect me")).toBe("connect");
    expect(menuCommand("📞 Call Amma")).toBe("call");
    expect(menuCommand("hello")).toBeUndefined();
  });

  it("menu taps start real flows: connect, family call, story call", async () => {
    await repo.putMember({ ...(await repo.listMembers(DEMO.familyId)).find((m) => m.memberId === "mem_ravi")!, telegramChatId: "1301" });
    await handleUpdate({ message: { message_id: 1, chat: { id: 1301 }, text: "🤝 Connect me" } });
    await handleUpdate({ callback_query: { id: "a", data: `lk:${DEMO.elderId}`, message: { message_id: 2, chat: { id: 1301 } } } });
    expect((await bridges()).some((b) => b.kind === "connect")).toBe(true);
    await handleUpdate({ callback_query: { id: "b", data: `fc:${DEMO.elderId}`, message: { message_id: 3, chat: { id: 1301 } } } });
    expect((await bridges()).some((b) => b.kind === "parivaar")).toBe(true);
    await handleUpdate({ message: { message_id: 4, chat: { id: 1301 }, text: "/hisaab" } });
    await handleUpdate({ message: { message_id: 5, chat: { id: 1301 }, text: "/lab" } });
  });

  it("English by default, her own language when she has one", async () => {
    expect((await buildContext(await elder(), "daily", "c1")).greeting).toMatch(/^Hello Amma, this is Saathi from KaiseHo/);
    await repo.putElder({ ...(await elder()), primaryLanguage: "kn" });
    expect((await buildContext(await elder(), "daily", "c2")).greeting).toBe(GREETING.kn("Amma", "Ravi"));
    expect(Object.keys(LANG_NAME)).toHaveLength(10);
  });

  it("Twilio webhooks are signed: a tampered request is rejected", () => {
    const url = "https://example.test/twilio/gather?b=brg_1&l=leg_1";
    const params = { CallSid: "CA123", Digits: "1" };
    const sig = twilioSignature(url, params, "tok");
    expect(validTwilioSignature(url, params, sig, "tok")).toBe(true);
    expect(validTwilioSignature(url, { ...params, Digits: "2" }, sig, "tok")).toBe(false);
    expect(validTwilioSignature(url, params, undefined, "tok")).toBe(false);
  });
});
