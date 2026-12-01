import { beforeEach, describe, expect, it } from "vitest";
import { runTool } from "../src/control/tiers";
import { bridgeLog, signBridge, verifyBridge } from "../src/engine/bridge";
import { addDays, localDate } from "../src/engine/ids";
import * as auto from "../src/packs/kaiseho/automations";
import { ingestBill, readBillRules, readBillText, sweepBills, billsNote } from "../src/packs/kaiseho/bills";
import { buildContext } from "../src/packs/kaiseho/context";
import * as errands from "../src/packs/kaiseho/errands";
import { buildFamilyBrief, takeDecision } from "../src/packs/kaiseho/familyBrief";
import { calendarItems, doctorBriefHtml, doctorShareOk, ensureDoctorShare, ensureFeedToken, familyByFeedToken, gcalLink, healthCsv, renderIcs } from "../src/packs/kaiseho/feeds";
import { doctorBrief } from "../src/packs/kaiseho/health";
import { initJobs } from "../src/packs/kaiseho/jobs";
import { addPlan, familyPlansNote, markPlansTold, parsePlan, parsePlanDate } from "../src/packs/kaiseho/plans";
import { DEMO, seedDemo } from "../src/packs/kaiseho/seed";
import { handleUpdate } from "../src/packs/kaiseho/telegramBot";
import { logVital } from "../src/packs/kaiseho/vitals";
import { AGENT_TOOLS } from "../src/packs/kaiseho/tools";
import { FAMILY_TOOLS } from "../src/packs/kaiseho/tools/familyTools";
import { getRepo } from "../src/repo";

/** Automations (docs/n8n.md): built in today, n8n-ready. */
const repo = getRepo();
const elder = async () => (await repo.getElder(DEMO.elderId))!;
const parse = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const family = (name: keyof typeof FAMILY_TOOLS, args: Record<string, unknown> = {}, actor = "family:mem_ravi") => runTool(FAMILY_TOOLS[name].spec as any, { elder_id: DEMO.elderId, ...args }, { actor, familyId: DEMO.familyId });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const agent = (name: keyof typeof AGENT_TOOLS, args: Record<string, unknown>) => runTool(AGENT_TOOLS[name].spec as any, { elder_id: DEMO.elderId, call_id: "call_p11", ...args }, { actor: "agent" });
const alerts = async (type: string) => (await repo.listAlerts(DEMO.familyId)).filter((a) => a.type === type);
const today = () => localDate("Asia/Kolkata");

beforeEach(async () => {
  process.env.ERRAND_ANYTIME = "true";
  errands.ERRAND_LIMITS.simDelayMs = 30;
  await initJobs();
  await seedDemo({ resetEvents: true });
  bridgeLog.length = 0;
});

describe("the automations themselves", () => {
  it("seeds all eight, built in, with consent recorded where they reach outside the family", async () => {
    const list = await auto.listAutomations(DEMO.familyId);
    expect(list.map((a) => a.automationId)).toEqual(auto.AUTOMATION_ORDER);
    expect(list.every((a) => a.enabled && a.engine === "builtin")).toBe(true);
    for (const a of list) if (auto.AUTOMATIONS[a.automationId].needsConsent) expect(a.consentBy).toBeTruthy();
    // Each one says what it shares.
    expect(Object.values(auto.AUTOMATIONS).every((d) => d.shares.length > 0)).toBe(true);
  });

  it("only a family member can switch them; consent is recorded; settings are validated", async () => {
    await expect(auto.setAutomation(DEMO.familyId, "neighbour_sms", { enabled: false }, { actor: "agent", name: "agent" })).rejects.toThrow(/family member/);
    await expect(auto.setAutomation(DEMO.familyId, "heat_watch", { params: { heatC: 60 } }, { actor: "family:mem_ravi", name: "Ravi" })).rejects.toThrow(/between/);
    await auto.setAutomation(DEMO.familyId, "doctor_brief", { enabled: false }, { actor: "family:mem_ravi", name: "Ravi" });
    expect((await auto.getAutomation(DEMO.familyId, "doctor_brief")).consentBy).toBeUndefined();
    const r = parse(await family("set_automation", { automation: "doctor_brief", on: true }, "family:mem_priya"));
    expect(r).toMatchObject({ ok: true, on: true, consent_by: "Priya" });
    expect(parse(await family("set_automation", { automation: "neighbour_sms", settings: { waitMin: 45 } })).settings.waitMin).toBe(45);
  });

  it("every 'Try it' button runs and is labelled as a test", async () => {
    for (const id of auto.AUTOMATION_ORDER) {
      const r = await auto.runTest(await elder(), id, "family:mem_ravi");
      expect(r.ok).toBe(true);
      expect((await auto.getAutomation(DEMO.familyId, id)).lastRun?.test).toBe(true);
    }
  });
});

describe("heat and storm watch", () => {
  it("turns a forecast into advice for an older person", () => {
    const base = { date: "", tempMin: 22, rainMm: 0, rainChance: 0, uv: 7, code: 1, gust: 10 };
    const e = { age: 68, city: "Mysuru" };
    expect(auto.evaluateForecast({ ...base, tempMax: 41, feelsLike: 44 }, e)).toMatchObject({ kind: "heat", severity: "warning" });
    expect(auto.evaluateForecast({ ...base, tempMax: 37, feelsLike: 37 }, e)).toMatchObject({ kind: "heat", severity: "watch" });
    expect(auto.evaluateForecast({ ...base, tempMax: 30, feelsLike: 31, code: 96, rainMm: 30 }, e)).toMatchObject({ kind: "storm", severity: "warning" });
    expect(auto.evaluateForecast({ ...base, tempMax: 29, feelsLike: 30, rainMm: 60 }, e)).toMatchObject({ kind: "rain", severity: "warning" });
    expect(auto.evaluateForecast({ ...base, tempMax: 29, feelsLike: 30 }, e)).toBeNull();
  });

  it("a 41°C day reaches her call and the family gets a card with a one-tap ORS order", async () => {
    const r = await auto.runTest(await elder(), "heat_watch", "family:mem_ravi");
    expect(r.result).toMatch(/stay indoors from 12 to 4/);
    const ctx = await buildContext(await elder(), "daily", "call_heat");
    expect(ctx.advisory_note).toMatch(/41 degrees.*stay indoors/);
    const card = (await alerts("advisory"))[0];
    expect(card.title).toMatch(/Hot day/);
    // ORS from the card: added to her list.
    await repo.putMember({ ...(await repo.listMembers(DEMO.familyId)).find((m) => m.memberId === "mem_ravi")!, telegramChatId: "901" });
    await handleUpdate({ callback_query: { id: "c1", data: `ao:${DEMO.elderId}`, message: { message_id: 1, chat: { id: 901 } } } });
    expect((await repo.listNeeds(DEMO.elderId)).some((n) => /ORS/.test(n.item))).toBe(true);
    // Cleared by the family: gone from her call.
    await auto.clearAdvisory(await elder());
    expect((await buildContext(await elder(), "daily", "call_heat2")).advisory_note).toBe("none");
  });

  it("the morning ticker checks once and retries an unreachable forecast only every 15 minutes", async () => {
    const at = new Date(`${today()}T01:00:00Z`); // 06:30 IST
    await auto.tickAutomations(at);
    const a = await auto.getAutomation(DEMO.familyId, "heat_watch");
    expect(a.lastRun?.ok).toBe(false); // tests never touch the network
    const runs = a.runs;
    await auto.tickAutomations(new Date(at.getTime() + 60_000));
    expect((await auto.getAutomation(DEMO.familyId, "heat_watch")).runs).toBe(runs);
  });
});

describe("BP watch", () => {
  it("three high readings in three days → one calm card with 'Book Dr. Rao'; nothing booked by itself", async () => {
    const e = await elder();
    for (const [s, d] of [[152, 96], [149, 95], [155, 97]]) await logVital(e, { kind: "bp", value: s, value2: d, source: "voice" });
    const cards = (await alerts("vital")).filter((a) => /high 3 times/.test(a.title));
    expect(cards).toHaveLength(1);
    expect(cards[0].body).toMatch(/Book|book/);
    expect((await repo.listAppointments(DEMO.elderId)).filter((a) => a.status === "requested" || a.status === "calling")).toHaveLength(0);
    await logVital(e, { kind: "bp", value: 158, value2: 98, source: "voice" });
    expect((await alerts("vital")).filter((a) => /high \d times/.test(a.title))).toHaveLength(1);
  });

  it("switched off, it stays quiet", async () => {
    await auto.setAutomation(DEMO.familyId, "bp_watch", { enabled: false }, { actor: "family:mem_ravi", name: "Ravi" });
    for (const [s, d] of [[152, 96], [149, 95], [155, 97]]) await logVital(await elder(), { kind: "bp", value: s, value2: d, source: "voice" });
    expect((await alerts("vital")).filter((a) => /high \d times/.test(a.title))).toHaveLength(0);
  });
});

describe("bills and pension", () => {
  const t = () => today();
  it("reads a BESCOM SMS: amount, due date, masked reference", () => {
    const r = readBillRules("BESCOM: Bill of Rs.1,240.50 for A/c No XXXXXX4411 is generated. Due date 15-Dec-2026. Pay via BESCOM Mithra.", "2026-12-01");
    expect(r).toMatchObject({ docType: "bill", category: "electricity", provider: "BESCOM", amount: 1240.5, dueDate: "2026-12-15", refLast4: "4411" });
  });
  it("spots scams, pensions and deliveries", () => {
    expect(readBillRules("Dear consumer your electricity will be disconnected tonight at 9.30 pm. Call officer 9876543210 immediately and update KYC: bit.ly/xyz", t()).docType).toBe("scam");
    expect(readBillRules("Your a/c XX1234 is credited with Rs 31,400.00 on 01-12-2026 towards PENSION. SBI", t())).toMatchObject({ docType: "pension", amount: 31400 });
    expect(readBillRules("Your Indane LPG refill has been delivered. Thank you.", t())).toMatchObject({ docType: "delivery", category: "gas" });
  });

  it("a forwarded bill becomes a card with ✅ Paid; the same bill twice is one card; reminders 2 days before", async () => {
    const e = await elder();
    const due = addDays(t(), 2);
    const sms = `Jio: Your bill of Rs.599 is due on ${due}. Pay on MyJio.`;
    const a = await ingestBill(e, await readBillText(sms, t()), { source: "telegram", addedBy: "family:mem_ravi", byName: "Ravi" });
    expect(a.bill).toMatchObject({ docType: "bill", amount: 599, dueDate: due, status: "due" });
    const b = await ingestBill(e, await readBillText(sms, t()), { source: "telegram", addedBy: "family:mem_priya", byName: "Priya" });
    expect(b.duplicate).toBe(true);
    const done = await sweepBills(e, 2);
    expect(done.join(" ")).toMatch(/reminded Jio/);
    expect(await sweepBills(e, 2)).not.toContain("reminded Jio");
  });

  it("a bill she pays herself is mentioned in her call once; the family's bills never are", async () => {
    const e = await elder();
    await repo.putBill({ ...(await repo.getBill(DEMO.elderId, "bill_seed_water"))!, dueDate: addDays(t(), 2) });
    expect(await billsNote(e)).toMatch(/Mysuru City Corporation.*₹180/);
    expect(await billsNote(e)).not.toMatch(/BESCOM/);
  });

  it("a scam message warns her in her next call; a delivery message closes the gas errand", async () => {
    const e = await elder();
    await ingestBill(e, await readBillText("URGENT: Your power will be disconnected tonight. Call 9876543210 and pay at bit.ly/pay-now to avoid", t()), { source: "telegram", addedBy: "family:mem_ravi", byName: "Ravi" });
    const ctx = await buildContext(e, "daily", "call_scam");
    expect(ctx.family_messages).toMatch(/fake message/);
    // A booked gas errand, then the "delivered" SMS.
    const { errand } = await errands.createErrand(e, { kind: "gas", intent: "order", requestedBy: "family:mem_ravi", byName: "Ravi" });
    await repo.putErrand({ ...(await repo.getErrand(DEMO.elderId, errand.errandId))!, status: "booked", outcome: { summary: "Booked", etaLocalIso: `${addDays(t(), 1)}T10:00` } });
    const r = await ingestBill(e, await readBillText("Your Indane LPG cylinder has been delivered. Thank you for choosing Indane.", t()), { source: "telegram", addedBy: "family:mem_ravi", byName: "Ravi" });
    expect(r.actions.join(" ")).toMatch(/closed the errand/);
    expect((await repo.getErrand(DEMO.elderId, errand.errandId))!.status).toBe("delivered");
  });

  it("she can mention a bill in her call; Claude can paste one", async () => {
    const r = parse(await agent("note_bill", { what: "the electricity bill came, 840 rupees, due on 20 Dec", she_pays_herself: true }));
    expect(r.ok).toBe(true);
    const c = parse(await family("read_bill", { text: "Airtel: Rs 449 due on 25-12-2026 for your mobile. Ignore if paid." }));
    expect(c).toMatchObject({ ok: true, type: "bill", amount: 449 });
    expect(parse(await family("get_bills")).due.length).toBeGreaterThanOrEqual(2);
  });
});

describe("family plans", () => {
  it("understands how families write dates", () => {
    expect(parsePlanDate("tomorrow", "2026-12-01")).toBe("2026-12-02");
    expect(parsePlanDate("this saturday", "2026-12-01")).toBe("2026-12-05"); // 1 Dec 2026 is a Tuesday
    expect(parsePlanDate("12 dec", "2026-12-01")).toBe("2026-12-12");
    expect(parsePlanDate("5 jan", "2026-12-01")).toBe("2027-01-05");
    const me = { memberId: "mem_priya", name: "Priya" } as never;
    const p = parsePlan("Ravi visiting Saturday 6pm", "2026-12-01", me, [{ name: "Ravi" }, { name: "Priya" }] as never);
    expect(p).toMatchObject({ who: "Ravi", date: "2026-12-05", time: "18:00", kind: "visit" });
  });

  it("she hears a new plan once, and KaiseHo can answer 'when is Ravi coming?'", async () => {
    const e = await elder();
    await addPlan(e, { who: "Priya", what: "coming for Sankranti", date: addDays(today(), 3) }, "family:mem_priya");
    const note = await familyPlansNote(e);
    expect(note).toMatch(/Priya: coming for Sankranti.*NEW/);
    await markPlansTold(e);
    expect(await familyPlansNote(e)).not.toMatch(/NEW/);
    const r = parse(await agent("get_family_plans", {}));
    expect(r.plans.join(" ")).toMatch(/Ravi: coming home/);
  });

  it("Telegram: /plan saves it with an 'Add to Google Calendar' button", async () => {
    await repo.putMember({ ...(await repo.listMembers(DEMO.familyId)).find((m) => m.memberId === "mem_priya")!, telegramChatId: "902" });
    await handleUpdate({ message: { message_id: 1, chat: { id: 902 }, text: "/plan I am visiting next saturday evening" } });
    const plan = (await repo.listPlans(DEMO.familyId)).find((p) => p.who === "Priya" && p.kind === "visit");
    expect(plan?.time).toBe("18:00");
  });
});

describe("plugging into the family's own apps (no OAuth)", () => {
  it("calendar feed: doctor visits, deliveries and family plans; works only while the automation is on", async () => {
    const token = await ensureFeedToken(DEMO.familyId);
    expect((await familyByFeedToken(token))?.familyId).toBe(DEMO.familyId);
    expect(await familyByFeedToken("nope")).toBeUndefined();
    const items = await calendarItems(DEMO.familyId);
    expect(items.some((i) => i.kind === "visit" && /Ravi/.test(i.title))).toBe(true);
    const ics = renderIcs("Amma · KaiseHo", items);
    expect(ics).toMatch(/BEGIN:VCALENDAR[\s\S]*SUMMARY:Ravi: coming home[\s\S]*END:VCALENDAR/);
    expect(ics).not.toMatch(/\+91/);
    await auto.setAutomation(DEMO.familyId, "calendar_sync", { enabled: false }, { actor: "family:mem_ravi", name: "Ravi" });
    expect(await auto.isOn(DEMO.familyId, "calendar_sync")).toBe(false);
  });

  it("'Add to Google Calendar' links are prefilled in her time zone", () => {
    const url = gcalLink({ title: "Amma: Dr. Rao", startLocal: "2026-12-04T11:00", minutes: 60, tz: "Asia/Kolkata", location: "Rao Clinic" });
    expect(url).toMatch(/action=TEMPLATE/);
    expect(decodeURIComponent(url)).toMatch(/dates=20261204T110000\/20261204T120000/);
    expect(url).toMatch(/ctz=Asia%2FKolkata/);
  });

  it("health sheet CSV: readings always, medicines only if she shares them", async () => {
    const e = await elder();
    await logVital(e, { kind: "bp", value: 138, value2: 86, source: "voice" });
    let csv = await healthCsv(DEMO.familyId);
    expect(csv.split("\n")[0]).toBe("Date,Time,Who,Type,What,Value,Status");
    expect(csv).toMatch(/Blood pressure.*138\/86/);
    expect(csv).toMatch(/Medicine/);
    await repo.putElder({ ...e, privacy: { ...e.privacy, shareMedicines: false } });
    csv = await healthCsv(DEMO.familyId);
    expect(csv).not.toMatch(/,Medicine,/);
  });

  it("the doctor's link works until the day after the visit, then expires", async () => {
    const e = await elder();
    const link = await ensureDoctorShare(e, "appt_x", addDays(today(), 1));
    const k = new URL(link).searchParams.get("k")!;
    const fresh = (await repo.getElder(DEMO.elderId))!;
    expect(doctorShareOk(fresh, k)).toBe(true);
    expect(doctorShareOk(fresh, "wrong")).toBe(false);
    await repo.putElder({ ...fresh, doctorShare: { ...fresh.doctorShare!, expiresAt: `${addDays(today(), -1)}T23:59:00` } });
    expect(doctorShareOk((await repo.getElder(DEMO.elderId))!, k)).toBe(false);
    const html = doctorBriefHtml(await doctorBrief(e, 30));
    expect(html).toMatch(/Questions for the doctor/);
    expect(html).not.toMatch(/\+91/);
  });

  it("the evening before a visit, the brief goes out once with a WhatsApp button and she's reminded", async () => {
    const e = await elder();
    await repo.putAppointment({ elderId: e.elderId, familyId: e.familyId, appointmentId: "appt_tmrw", clinicId: "clinic_rao", clinicName: "Rao Clinic, Mysuru", doctor: "Dr. Rao", preferred: "tomorrow", reason: "follow-up visit", status: "confirmed", slotLocalIso: `${addDays(today(), 1)}T11:00`, slotSpoken: "tomorrow at 11 AM", requestedBy: "family:mem_ravi", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    const at = new Date(`${today()}T13:00:00Z`); // 18:30 IST
    await auto.tickAutomations(at);
    await auto.tickAutomations(new Date(at.getTime() + 60_000));
    const briefs = (await repo.listAlerts(DEMO.familyId)).filter((a) => /Doctor brief for Dr. Rao/.test(a.title));
    expect(briefs).toHaveLength(1);
    expect((await repo.listMessages(DEMO.elderId)).some((m) => /seeing Dr. Rao/.test(m.text))).toBe(true);
  });
});

describe("neighbour check", () => {
  it("SMS only if nobody said 'I'm on it' (simulated without Twilio)", async () => {
    const e = await elder();
    const a1 = (await repo.listAlerts(DEMO.familyId))[0];
    const open = await repo.putAlert({ ...a1, alertId: "alr_missed", type: "no_answer", status: "open" }).then(() => "alr_missed");
    const r = await auto.neighbourCheck(e.elderId, open);
    expect(r).toMatchObject({ status: "simulated", to: "Kamala aunty" });
    expect(r.text).toMatch(/knock on her door/);
    expect(r.text).not.toMatch(/\+91|Saraswathipuram/);
    // Same day: not again.
    expect((await auto.neighbourCheck(e.elderId, open)).status).toBe("already_sent_today");
    // Acked alert: not needed.
    await repo.putAlert({ ...a1, alertId: "alr_acked", type: "no_answer", status: "acked", ackedBy: "Priya" });
    expect((await auto.neighbourCheck(e.elderId, "alr_acked")).status).toBe("not_needed");
  });
});

describe("Sunday family brief", () => {
  it("facts → headline, sections and decisions; 'I'll take it' sets an owner once", async () => {
    const b = await buildFamilyBrief(await elder(), { useLlm: false });
    expect(b.headline).toMatch(/Amma's week/);
    expect(b.sections.length).toBeGreaterThanOrEqual(2);
    expect(b.decisions.length).toBeGreaterThan(0);
    expect(b.decisions.map((d) => d.text).join(" ")).toMatch(/BESCOM|list|calls/);
    const t = await takeDecision(await elder(), b.briefId, 0, "Priya");
    expect(t.decisions[0].owner).toBe("Priya");
    await expect(takeDecision(await elder(), b.briefId, 0, "Ravi")).rejects.toThrow(/already took/);
    expect(parse(await family("get_family_brief")).decisions[0].owner).toBe("Priya");
  });
});

describe("n8n-ready, with the same guard rails", () => {
  it("events are signed, offered only for switched-on automations, and never carry phone numbers", async () => {
    const body = JSON.stringify({ a: 1 });
    const ts = Math.floor(Date.now() / 1000);
    expect(verifyBridge(body, ts, signBridge(body, ts, "s3cret"), "s3cret")).toBe(true);
    expect(verifyBridge(`${body} `, ts, signBridge(body, ts, "s3cret"), "s3cret")).toBe(false);
    expect(verifyBridge(body, ts - 900, signBridge(body, ts - 900, "s3cret"), "s3cret")).toBe(false);
    const e = await elder();
    await auto.automationEvent(e, "plan.added", { who: "Ravi", phone: "+919999999999", what: "call me on 98765 43210" });
    expect(bridgeLog.at(-1)).toMatchObject({ type: "plan.added", automations: ["calendar_sync"] });
    expect(JSON.stringify(bridgeLog.at(-1))).not.toMatch(/9999999999|98765/);
    await auto.setAutomation(DEMO.familyId, "calendar_sync", { enabled: false }, { actor: "family:mem_ravi", name: "Ravi" });
    const n = bridgeLog.length;
    await auto.automationEvent(e, "plan.added", { who: "Ravi" });
    expect(bridgeLog.length).toBe(n);
  });

  it("an n8n workflow can read and log, never approve, call or change automations", async () => {
    const n8n = "n8n:heat_watch";
    expect(parse(await family("get_bills", {}, n8n)).due.length).toBeGreaterThan(0);
    const adv = parse(await family("set_day_advisory", { kind: "heat", severity: "watch", say_to_her: "Very hot today. Stay in from 12 to 4 and drink water. Details: https://x.io call 9876543210" }, n8n));
    expect(adv.she_will_hear).not.toMatch(/https|9876543210/);
    expect(parse(await family("run_errand", { kind: "gas" }, n8n))).toMatchObject({ ok: false, reason: "not allowed for n8n workflows" });
    expect(parse(await family("set_automation", { automation: "bp_watch", on: false }, n8n))).toMatchObject({ ok: false });
    expect(parse(await family("call_now", {}, n8n))).toMatchObject({ ok: false });
    const audit = await repo.listAudit(DEMO.elderId);
    expect(audit.some((a) => a.actor === n8n && a.tool === "run_errand" && !a.ok)).toBe(true);
  });
});

describe("Telegram", () => {
  it("/auto toggles with one tap; a forwarded bill SMS is offered and tracked", async () => {
    await repo.putMember({ ...(await repo.listMembers(DEMO.familyId)).find((m) => m.memberId === "mem_ravi")!, telegramChatId: "903" });
    await handleUpdate({ callback_query: { id: "c2", data: `au:${DEMO.elderId}:health_sheet`, message: { message_id: 2, chat: { id: 903 } } } });
    expect(await auto.isOn(DEMO.familyId, "health_sheet")).toBe(false);
    await handleUpdate({ message: { message_id: 3, chat: { id: 903 }, text: `BWSSB: Water bill of Rs.320 for RR no XX9921 due on ${addDays(today(), 6)}. Pay online.` } });
    await handleUpdate({ callback_query: { id: "c3", data: `bt:${DEMO.elderId}`, message: { message_id: 4, chat: { id: 903 } } } });
    const bill = (await repo.listBills(DEMO.elderId)).find((b) => b.amount === 320);
    expect(bill).toMatchObject({ docType: "bill", category: "water", refMasked: "••9921", status: "due" });
    await handleUpdate({ callback_query: { id: "c4", data: `bp:${bill!.billId}`, message: { message_id: 5, chat: { id: 903 } } } });
    expect((await repo.getBill(DEMO.elderId, bill!.billId))!.status).toBe("paid");
  });

  it("tool counts: 70 for the family door, 33 for the voice agents", () => {
    expect(Object.keys(FAMILY_TOOLS)).toHaveLength(70);
    expect(Object.keys(AGENT_TOOLS)).toHaveLength(33);
  });

  it("delete-all-data removes automations, bills, plans, briefs and advisories", async () => {
    await auto.runTest(await elder(), "heat_watch", "family:mem_ravi");
    await repo.deleteFamilyData(DEMO.familyId);
    expect(await repo.listAutomations(DEMO.familyId)).toHaveLength(0);
    expect(await repo.listBills(DEMO.elderId)).toHaveLength(0);
    expect(await repo.listPlans(DEMO.familyId)).toHaveLength(0);
    expect(await repo.listBriefs(DEMO.elderId)).toHaveLength(0);
    expect(await repo.listAdvisories(DEMO.elderId)).toHaveLength(0);
  });
});
