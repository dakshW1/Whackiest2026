import { beforeEach, describe, expect, it } from "vitest";
import { runTool } from "../src/control/tiers";
import { addDays, localDate } from "../src/engine/ids";
import { ERRAND_DOOR_TOOLS } from "../src/mcp/errandServer";
import { buildContext } from "../src/packs/kaiseho/context";
import * as errands from "../src/packs/kaiseho/errands";
import { initJobs } from "../src/packs/kaiseho/jobs";
import { localToUtc } from "../src/packs/kaiseho/reminders";
import { DEMO, seedDemo } from "../src/packs/kaiseho/seed";
import { handleUpdate } from "../src/packs/kaiseho/telegramBot";
import { AGENT_TOOLS } from "../src/packs/kaiseho/tools";
import { FAMILY_TOOLS } from "../src/packs/kaiseho/tools/familyTools";
import { getRepo } from "../src/repo";

/** Errands ("Ho Jayega"): KaiseHo phones her saved shops (docs/errands.md §14). */
const repo = getRepo();
const elder = async () => (await repo.getElder(DEMO.elderId))!;
const parse = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const agent = (name: keyof typeof AGENT_TOOLS, args: Record<string, unknown>) => runTool(AGENT_TOOLS[name].spec as any, { elder_id: DEMO.elderId, call_id: "call_p10", ...args }, { actor: "agent" });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const family = (name: keyof typeof FAMILY_TOOLS, args: Record<string, unknown> = {}) => runTool(FAMILY_TOOLS[name].spec as any, { elder_id: DEMO.elderId, ...args }, { actor: "family:mem_ravi", familyId: DEMO.familyId });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const door = (name: keyof typeof ERRAND_DOOR_TOOLS, args: Record<string, unknown>) => runTool(ERRAND_DOOR_TOOLS[name].spec as any, { elder_id: DEMO.elderId, ...args }, { actor: "errand-agent" });
const get = async (id: string) => (await repo.getErrand(DEMO.elderId, id))!;
const until = async (fn: () => Promise<boolean>, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 40)); }
  return false;
};
/** A family-created errand, dialled at once, with the simulated shop held back so the test plays the shop. */
async function calling(kind: "gas" | "chemist" | "grocery", items: { name: string }[] = []) {
  errands.ERRAND_LIMITS.simDelayMs = 60_000;
  const { errand } = await errands.createErrand(await elder(), { kind, intent: "order", items, requestedBy: "family:mem_priya", byName: "Priya" });
  await errands.dialErrand(DEMO.elderId, errand.errandId);
  expect((await get(errand.errandId)).status).toBe("calling");
  return errand.errandId;
}

beforeEach(async () => {
  process.env.ERRAND_ANYTIME = "true";
  errands.ERRAND_LIMITS.simDelayMs = 30;
  await initJobs();
  await seedDemo({ resetEvents: true });
});

describe("a human approves, never the model", () => {
  it("an errand from Claude waits for a family tap: nothing is dialled before it", async () => {
    const r = parse(await family("run_errand", { kind: "gas" }));
    expect(r).toMatchObject({ ok: true, status: "awaiting_approval" });
    expect(r.next_step).toMatch(/tap ✅/);
    expect(r.shared_with_shop.join(" ")).toMatch(/Lakshmi Amma.*Saraswathipuram.*Consumer no\. ••11.*cash on delivery/);
    await new Promise((res) => setTimeout(res, 300));
    const e = await get(r.errand_id);
    expect(e.status).toBe("awaiting_approval");
    expect(e.attempts).toHaveLength(0);
    // It landed on her household list so every sibling sees it.
    expect((await repo.listNeeds(DEMO.elderId)).some((n) => n.category === "gas" && e.needIds?.includes(n.needId))).toBe(true);
    // There is no approve tool on any MCP door.
    expect(Object.keys(FAMILY_TOOLS).some((k) => /approve/.test(k))).toBe(false);
  });

  it("phone numbers never cross the MCP boundary; unknown shops are refused", async () => {
    for (const t of [FAMILY_TOOLS.run_errand, FAMILY_TOOLS.ask_vendor, ...Object.values(ERRAND_DOOR_TOOLS)]) expect("phone" in t.shape).toBe(false);
    const list = JSON.stringify(parse(await family("list_vendors")));
    expect(list).toMatch(/Chamundi Gas/);
    expect(list).not.toMatch(/\+91\d{6,}/);
    const bad = parse(await family("run_errand", { vendor_id: "vnd_nope", items: [{ name: "rice" }] }));
    expect(bad).toMatchObject({ ok: false });
    expect(bad.reason).toMatch(/isn't saved/);
    const summary = await errands.errandsSummary(await elder());
    expect(JSON.stringify(summary.vendors)).not.toMatch(/\+910000000011/);
  });

  it("a family member creating it is the approval; standing OKs cover routine refills, never a shop's first errand", async () => {
    const { errand: mine } = await errands.createErrand(await elder(), { kind: "grocery", intent: "order", items: [{ name: "Toor dal 1 kg" }], requestedBy: "family:mem_priya", byName: "Priya" });
    expect(mine).toMatchObject({ status: "queued", approvedBy: "Priya" });

    // Shree Medicals has a standing OK and has delivered before → Amma's request goes straight through.
    const r = parse(await agent("request_errand", { kind: "chemist", items: [{ name: "Metformin 500 mg", qty: "30" }], elder_consented: true }));
    expect(r).toMatchObject({ ok: true, status: "queued" });
    const ordered = (await repo.listErrands(DEMO.elderId)).find((e) => e.vendorId === "vnd_chemist" && e.status !== "delivered")!;
    expect(ordered.approvedBy).toBe("standing:vnd_chemist");

    // A new chemist with a standing OK still needs a human for its first errand.
    const e = await elder();
    const apollo = await errands.addVendor(e, { name: "Apollo Pharmacy", kind: "chemist", phone: "+91 98450 12345" }, "family:mem_ravi");
    await errands.updateVendor(e, apollo.vendorId, { standing: { autoApprove: true, maxPerMonth: 4 } });
    const { errand: first } = await errands.createErrand(e, { vendorId: apollo.vendorId, intent: "ask", question: "Do you have Insulin Glargine in stock?", requestedBy: "elder" });
    expect(first.status).toBe("awaiting_approval");
  });

  it("request_errand needs her yes", async () => {
    const r = parse(await agent("request_errand", { kind: "gas" }));
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/consent/);
  });

  it("an Aadhaar- or card-shaped 'customer number' is never stored", async () => {
    await expect(errands.addVendor(await elder(), { name: "X", kind: "other", phone: "+919845012345", customerRef: "1234 5678 9012" }, "family:mem_ravi")).rejects.toThrow(/never stores/);
  });
});

describe("the call and its outcome", () => {
  it("approve → (simulated) call → booked: card, household list, price, and her next call hears it with the delivery-code warning", async () => {
    const { errand_id } = parse(await family("run_errand", { kind: "gas" }));
    await errands.approveErrand(await elder(), errand_id, "Ravi");
    expect(await until(async () => (await get(errand_id)).status === "booked")).toBe(true);
    const e = await get(errand_id);
    expect(e).toMatchObject({ approvedBy: "Ravi", callMode: "simulated" });
    expect(e.outcome).toMatchObject({ price: 905 }); // her usual, from history
    expect(e.outcome?.reference).toMatch(/^\d{4}$/);
    expect(e.alertIds?.length).toBeGreaterThan(0);
    const card = await repo.getAlert(e.alertIds![0]);
    expect(card?.title).toMatch(/Booked: gas cylinder/);
    const need = (await repo.listNeeds(DEMO.elderId)).find((n) => e.needIds?.includes(n.needId))!;
    expect(need).toMatchObject({ status: "claimed", claimedBy: "Chamundi Gas Agency", elderToldStatus: "claimed" });
    const v = await buildContext(await elder(), "daily", "c1");
    expect(v.errands_note).toMatch(/Chamundi Gas Agency \(Indane\) will bring the gas cylinder/);
    expect(v.errands_note).toMatch(/code.*only to that person at her door/);
    expect(v.errands_note).toMatch(/Expected at her door.*check_scam/);
    const audit = await repo.listAudit(DEMO.elderId);
    expect(audit.some((a) => a.tool === "errand.dial" && JSON.stringify(a.argsRedacted).includes("Consumer no."))).toBe(true);
    expect(audit.some((a) => a.tool === "errand.approve")).toBe(true);
  });

  it("the errand door only resolves the one errand being called", async () => {
    const { errand_id } = parse(await family("run_errand", { kind: "gas" }));
    const r = parse(await door("confirm_order", { errand_id, eta_text: "Thursday" }));
    expect(r).toMatchObject({ ok: false });
    expect(r.reason).toMatch(/not being called/);
  });

  it("the shop's answer, a fair-price flag, and a callback that respects limits", async () => {
    expect(errands.priceFlagFor(1200, [905])).toMatch(/\+33%/);
    expect(errands.priceFlagFor(950, [905])).toBeUndefined();
    const id = await calling("gas");
    const r = parse(await door("confirm_order", { errand_id: id, eta_text: "Thursday 10 AM to 1 PM", eta_local_iso: `${addDays(localDate(), 2)}T10:00`, price: 1200, reference: "4471" }));
    expect(r.ok).toBe(true);
    const e = await get(id);
    expect(e.status).toBe("booked");
    expect(e.priceFlag).toMatch(/₹1200 quoted vs ₹905/);

    const ask = await calling("chemist", [{ name: "Insulin Glargine" }]);
    parse(await door("report_callback", { errand_id: ask, callback_local_iso: `${localDate()}T23:59`, reason: "Owner comes at 6, call then" }));
    expect((await get(ask)).status).toBe("callback");
  });

  it("advance payment and medicine substitutes go back to the family; payment IDs are never kept", async () => {
    const pay = await calling("gas");
    const r = parse(await door("note_vendor_request", { errand_id: pay, request: "advance_payment", detail: "send 900 first to ramesh@okaxis" }));
    expect(r.say).toMatch(/Do NOT confirm/);
    const e = await get(pay);
    expect(e.status).toBe("needs_family");
    expect(JSON.stringify(e)).not.toMatch(/okaxis/);
    expect(parse(await door("confirm_order", { errand_id: pay, eta_text: "today" })).ok).toBe(false);

    const meds = await calling("chemist", [{ name: "Glycomet 500 SR" }]);
    parse(await door("report_unavailable", { errand_id: meds, reason: "Glycomet SR is out of stock", substitute_offered: "Glyciphage 500 SR" }));
    const m = await get(meds);
    expect(m.status).toBe("needs_family");
    expect(m.outcome?.substituteOffered).toBe("Glyciphage 500 SR");
    const ok = await errands.acceptSubstitute(await elder(), meds, "Ravi");
    expect(ok).toMatchObject({ status: "queued", approvedBy: "Ravi" });
    expect(ok.items[0]).toMatchObject({ name: "Glyciphage 500 SR" });
  });

  it("no answer: retry at +20 min, then +2 h, then hand it to the family", async () => {
    const id = await calling("grocery", [{ name: "Milk" }]);
    const e = await elder();
    await errands.recordNoAnswer(e, id, "no answer");
    let x = await get(id);
    expect(x.status).toBe("queued");
    expect(Date.parse(x.nextAttemptAt!) - Date.now()).toBeGreaterThan(19 * 60_000);
    await errands.dialErrand(DEMO.elderId, id);
    await errands.recordNoAnswer(e, id, "busy");
    x = await get(id);
    expect(Date.parse(x.nextAttemptAt!) - Date.now()).toBeGreaterThan(119 * 60_000);
    await errands.dialErrand(DEMO.elderId, id);
    await errands.recordNoAnswer(e, id, "no answer");
    x = await get(id);
    expect(x.status).toBe("failed");
    expect(x.outcome?.summary).toMatch(/didn't pick up after 3 tries/);
  });

  it("opt-out is honoured forever: the next errand is a manual card with a script", async () => {
    const id = await calling("gas");
    parse(await door("report_opt_out", { errand_id: id }));
    expect((await repo.getVendor(DEMO.familyId, "vnd_gas"))?.optedOut).toBe(true);
    const { errand } = await errands.createErrand(await elder(), { vendorId: "vnd_gas", intent: "order", requestedBy: "family:mem_ravi", byName: "Ravi" });
    expect(errand.status).toBe("needs_family");
    expect(errand.outcome?.summary).toMatch(/Here's what to say/);
  });
});

describe("shop hours and batching", () => {
  it("calls only when the shop is open (and never before 9 or after 8 for her)", async () => {
    process.env.ERRAND_ANYTIME = "false";
    const tz = "Asia/Kolkata";
    const today = localDate(tz);
    const tomorrow = addDays(today, 1);
    const dowToday = new Date(`${today}T00:00:00Z`).getUTCDay();
    const v = { hours: { open: "10:00", close: "11:00", closedDays: [dowToday] } } as never;
    expect(errands.isOpenAt(v, tz, localToUtc(`${tomorrow}T10:30:00`, tz))).toBe(true);
    expect(errands.isOpenAt(v, tz, localToUtc(`${tomorrow}T10:50:00`, tz))).toBe(false); // 15 minutes before closing
    expect(errands.isOpenAt(v, tz, localToUtc(`${today}T10:30:00`, tz))).toBe(false); // closed today
    expect(errands.nextOpening(v, tz, localToUtc(`${today}T10:30:00`, tz)).toISOString()).toBe(localToUtc(`${tomorrow}T10:15:00`, tz).toISOString());
    expect(errands.hoursOf({ hours: { open: "06:00", close: "23:00", closedDays: [] } } as never)).toMatchObject({ open: "09:00", close: "20:00" });
  });

  it("a family tap on the same shop approves the order Claude left waiting", async () => {
    const { errand_id } = parse(await family("run_errand", { kind: "gas" }));
    const r = await errands.createErrand(await elder(), { kind: "gas", intent: "order", requestedBy: "family:mem_priya", byName: "Priya" });
    expect(r.merged).toBe(true);
    expect(r.errand.errandId).toBe(errand_id);
    expect((await get(errand_id)).approvedBy).toBe("Priya");
  });

  it("new items join the order still waiting to be called", async () => {
    const e = await elder();
    const a = await errands.createErrand(e, { kind: "grocery", intent: "order", items: [{ name: "Atta 5 kg" }], requestedBy: "elder" });
    const b = await errands.createErrand(e, { kind: "grocery", intent: "order", items: [{ name: "Toor dal 1 kg" }], requestedBy: "elder" });
    expect(b.merged).toBe(true);
    expect(b.errand.errandId).toBe(a.errand.errandId);
    expect(b.errand.items.map((i) => i.name)).toEqual(["Atta 5 kg", "Toor dal 1 kg"]);
  });
});

describe("delivery, in her own words", () => {
  it("she confirms the cylinder came → need done, refill interval learned", async () => {
    const id = await calling("gas");
    await door("confirm_order", { errand_id: id, eta_text: "today by 1 PM", eta_local_iso: `${localDate()}T09:00` });
    await errands.markErrandsTold(await elder(), new Date(Date.now() + 1000).toISOString());
    const v = await buildContext(await elder(), "daily", "c2");
    expect(v.errands_note).toMatch(new RegExp(`did the gas cylinder from Chamundi Gas Agency \\(Indane\\) come\\?.*errand_id=${id}`));
    const r = parse(await agent("confirm_errand_delivered", { errand_id: id, arrived: true }));
    expect(r.ok).toBe(true);
    expect((await get(id)).status).toBe("delivered");
    expect((await elder()).gas?.lastRefill).toBe(localDate());
    const need = (await repo.listNeeds(DEMO.elderId)).find((n) => n.category === "gas")!;
    expect(need).toMatchObject({ status: "done", elderToldStatus: "done" });
  });

  it("not arrived after the ETA → a pre-approved 'where is it?' call; a different medicine alerts the family", async () => {
    const id = await calling("chemist", [{ name: "Metformin 500 mg" }]);
    await door("confirm_order", { errand_id: id, eta_text: "yesterday by 6 PM", eta_local_iso: `${addDays(localDate(), -1)}T18:00` });
    const late = await errands.markDelivered(await elder(), id, "elder", false, "not yet");
    expect(late.followUp).toMatchObject({ intent: "ask", approvedBy: "follow-up", requestedBy: "system" });
    expect(late.followUp?.question).toMatch(/hasn't arrived/);

    const wrong = await errands.markDelivered(await elder(), id, "elder", false, "the strip says something different, Glyciphage");
    expect(wrong.alerted).toBe(true);
    expect((await repo.listAlerts(DEMO.familyId)).some((a) => a.type === "errand" && /looks wrong/.test(a.title))).toBe(true);
  });
});

describe("Telegram", () => {
  it("one tap approves, from any sibling's copy; /errand offers her saved shops", async () => {
    const ravi = (await repo.listMembers(DEMO.familyId)).find((m) => m.memberId === "mem_ravi")!;
    await repo.putMember({ ...ravi, telegramChatId: "777" });
    const { errand_id } = parse(await family("ask_vendor", { kind: "chemist", question: "Do you have Insulin Glargine in stock?" }));
    expect((await get(errand_id)).status).toBe("queued"); // Shree Medicals: standing OK + served before
    const { errand_id: gas } = parse(await family("run_errand", { kind: "gas" }));
    await handleUpdate({ callback_query: { id: "cb1", data: `ea:${gas}`, message: { message_id: 5, chat: { id: 777 } } } });
    expect(await get(gas)).toMatchObject({ approvedBy: "Ravi" });
    expect(["queued", "calling", "booked"]).toContain((await get(gas)).status);
    await handleUpdate({ message: { message_id: 6, chat: { id: 777 }, text: "/errand" } });
  });

  it("the needs list gets a 'KaiseHo, call the shop' button that creates an approved errand", async () => {
    const ravi = (await repo.listMembers(DEMO.familyId)).find((m) => m.memberId === "mem_ravi")!;
    await repo.putMember({ ...ravi, telegramChatId: "778" });
    await handleUpdate({ callback_query: { id: "cb2", data: "ek:need_atta", message: { message_id: 7, chat: { id: 778 } } } });
    const e = (await repo.listErrands(DEMO.elderId)).find((x) => x.vendorId === "vnd_kirana")!;
    expect(e).toMatchObject({ approvedBy: "Ravi", needIds: ["need_atta"] });
    expect(e.items[0].name).toBe("Atta and toor dal");
  });
});
