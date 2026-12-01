import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runTool } from "../src/control/tiers";
import { placeOutboundCall } from "../src/engine/calls";
import { ERRAND_DOOR_TOOLS } from "../src/mcp/errandServer";
import { CALL_STYLES, styleGuide, styleOverrides } from "../src/packs/kaiseho/callStyle";
import { buildContext } from "../src/packs/kaiseho/context";
import * as errands from "../src/packs/kaiseho/errands";
import * as line from "../src/packs/kaiseho/familyLine";
import { initiationData } from "../src/packs/kaiseho/inbound";
import { initJobs } from "../src/packs/kaiseho/jobs";
import { DEMO, seedDemo } from "../src/packs/kaiseho/seed";
import { AGENT_TOOLS } from "../src/packs/kaiseho/tools";
import { FAMILY_TOOLS } from "../src/packs/kaiseho/tools/familyTools";
import { getRepo } from "../src/repo";

/**
 * Smarter agents: Saathi's two call styles sound and behave differently; the shop agent checks it
 * reached the right shop before saying anything about her, follows the family's instructions,
 * remembers what it learns about each shop, and can hand a shop to the family or Amma to a shop.
 */
const repo = getRepo();
const elder = async () => (await repo.getElder(DEMO.elderId))!;
const parse = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const agent = (name: keyof typeof AGENT_TOOLS, args: Record<string, unknown>) => runTool(AGENT_TOOLS[name].spec as any, { elder_id: DEMO.elderId, call_id: "call_p15", ...args }, { actor: "agent" });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const family = (name: keyof typeof FAMILY_TOOLS, args: Record<string, unknown> = {}) => runTool(FAMILY_TOOLS[name].spec as any, { elder_id: DEMO.elderId, ...args }, { actor: "family:mem_ravi", familyId: DEMO.familyId });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const door = (name: keyof typeof ERRAND_DOOR_TOOLS, args: Record<string, unknown>) => runTool(ERRAND_DOOR_TOOLS[name].spec as any, { elder_id: DEMO.elderId, ...args }, { actor: "errand-agent" });
const get = async (id: string) => (await repo.getErrand(DEMO.elderId, id))!;
const vendorOf = async (kind: string) => (await errands.vendorsFor(await elder())).find((v) => v.kind === kind)!;

/** Builds the exact variables the errands agent would get for this errand. */
async function varsFor(errandId: string) {
  const e = await get(errandId);
  const el = await elder();
  const v = (await repo.getVendor(el.familyId, e.vendorId))!;
  return errands.buildDisclosure(e, el, v, undefined, undefined, { members: await repo.listMembers(el.familyId), firstTime: false });
}

beforeEach(async () => {
  process.env.ERRAND_ANYTIME = "true";
  errands.ERRAND_LIMITS.simDelayMs = 60_000;
  await initJobs();
  await seedDemo({ resetEvents: true });
});
afterEach(() => vi.unstubAllGlobals());

describe("the shop agent checks it reached the right shop first", () => {
  it("the opening line is the AI disclosure + 'Am I speaking with <shop>?', and nothing about her", async () => {
    const el = await elder();
    for (const v of await errands.vendorsFor(el)) {
      const first = errands.openingLine({} as never, el, v);
      const shop = v.name.replace(/\s*\(.*\)\s*$/, "");
      expect(first).toMatch(/AI/);
      expect(first).toContain(shop);
      // Nothing about her (a shop's own name may contain the city, e.g. "Mysuru Diagnostics").
      expect(first.replace(shop, "")).not.toMatch(/Lakshmi|Saraswathipuram|Mysuru|Metformin|cylinder/);
    }
    const { vars } = await varsFor((await errands.createErrand(el, { kind: "gas", intent: "order", requestedBy: "family:mem_ravi", byName: "Ravi" })).errand.errandId);
    expect(vars.first_line).toMatch(/^Namaskara! This is an AI assistant calling from KaiseHo\. Am I speaking with Chamundi Gas Agency\?$/);
    expect(vars.intro_line).toMatch(/Lakshmi Amma at 4th Cross, Saraswathipuram/);
  });

  it("speaks the shop's language from the first word (Hindi and Kannada shops)", async () => {
    const el = await elder();
    const gas = await vendorOf("gas");
    expect(errands.openingLine({} as never, el, { ...gas, language: "hi" })).toMatch(/^नमस्ते! .*AI .*क्या यह Chamundi Gas Agency है\?$/);
    expect(errands.openingLine({} as never, el, { ...gas, language: "kn" })).toMatch(/^Namaskara! .*AI .*Am I speaking with Chamundi Gas Agency\?$/);
    expect(errands.openingLine({} as never, el, { ...gas, language: "en" })).toMatch(/^Hello! /);
  });

  it("a shop's first errand is flagged first_time so the agent checks delivery area and asks a name", async () => {
    const el = await elder();
    const repair = await vendorOf("repair");
    const { errand } = await errands.createErrand(el, { vendorId: repair.vendorId, intent: "order", items: [{ name: "hall switchboard sparking" }], requestedBy: "family:mem_ravi", byName: "Ravi" });
    await errands.dialErrand(DEMO.elderId, errand.errandId);
    expect((await get(errand.errandId)).status).toBe("calling");
    const firstTime = !(await repo.listErrands(DEMO.elderId)).some((x) => x.vendorId === repair.vendorId && x.errandId !== errand.errandId && ["booked", "delivered", "answered"].includes(x.status));
    expect(firstTime).toBe(true);
  });
});

describe("the family's instructions and options", () => {
  it("up to 500 characters of instructions reach the shop agent, with private numbers removed", async () => {
    const long = "Please ask for the 5 kg cylinder, not the 14 kg one. Leave it with the watchman if she is resting. ".repeat(6);
    const r = parse(await family("run_errand", { kind: "gas", instructions: `${long.slice(0, 400)} My OTP is 482913.` }));
    const e = await get(r.errand_id);
    expect(e.instructions!.length).toBeLessThanOrEqual(500);
    expect(e.instructions).toMatch(/5 kg cylinder/);
    expect(e.instructions).not.toMatch(/482913/);
    const { vars, disclosed } = await varsFor(e.errandId);
    expect(vars.family_instructions).toBe(e.instructions);
    expect(disclosed.join(" ")).toMatch(/Family's note: Please ask for the 5 kg cylinder/);
  });

  it("price limit, earliest slot and 'connect the shop to me' become agent variables", async () => {
    const r = parse(await family("run_errand", { kind: "gas", max_price: 950, earliest_slot: true, connect_me_if_needed: true }));
    const { vars } = await varsFor(r.errand_id);
    expect(vars.price_limit).toBe("₹950");
    expect(vars.intent_goal).toMatch(/earliest slot/);
    expect(vars.handoff_name).toBe("Ravi (son)");
    expect(vars.handoff_phone).toMatch(/\d{6,}/);
    // Default: no transfer, no phone number given out.
    const plain = await errands.createErrand(await elder(), { kind: "chemist", intent: "order", items: [{ name: "Metformin 500 mg" }], requestedBy: "family:mem_ravi", byName: "Ravi" });
    const v2 = (await varsFor(plain.errand.errandId)).vars;
    expect(v2).toMatchObject({ handoff_name: "none", handoff_phone: "none", price_limit: "none", family_instructions: "none" });
    expect(v2.contact_text).toMatch(/Do not give out any phone number/);
  });

  it("sharing a number for delivery is an explicit family choice, and it's recorded on the errand", async () => {
    const el = await elder();
    const { errand } = await errands.createErrand(el, { kind: "gas", intent: "order", requestedBy: "family:mem_ravi", byName: "Ravi", options: { shareMemberId: "mem_priya", askName: true } });
    const { vars, disclosed } = await varsFor(errand.errandId);
    expect(vars.contact_text).toMatch(/give Priya's number \(daughter\)/);
    expect(vars.intent_goal).toMatch(/name of the person/);
    expect(disclosed.join(" ")).toMatch(/Priya's phone, for delivery/);
  });

  it("options pointing at someone who isn't in the family (or has no phone) are dropped", async () => {
    const { errand } = await errands.createErrand(await elder(), { kind: "gas", intent: "order", requestedBy: "family:mem_ravi", byName: "Ravi", options: { connectMemberId: "mem_stranger", shareMemberId: "mem_nobody" } });
    expect(errand.options).toBeUndefined();
  });

  it("the dashboard route accepts instructions and options", async () => {
    const { api } = await import("../src/routes/api");
    const res = await api.request(`/elders/${DEMO.elderId}/errands`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "grocery", intent: "order", items: [{ name: "Atta 5 kg" }], instructions: "Aashirvaad atta only, no other brand", options: { earliest: true, maxPrice: 400 } }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { errand: { instructions: string; options: { earliest: boolean; maxPrice: number } } };
    expect(body.errand.instructions).toMatch(/Aashirvaad/);
    expect(body.errand.options).toMatchObject({ earliest: true, maxPrice: 400 });
  });

  it("Amma's own words for the shop travel with her request", async () => {
    const r = parse(await agent("request_errand", { kind: "repair", what: "hall switchboard sparking", instructions: "come after 4 PM, ring the bell twice", elder_consented: true }));
    expect(r.ok).toBe(true);
    const e = (await repo.listErrands(DEMO.elderId)).find((x) => x.kind === "repair")!;
    expect(e.instructions).toBe("She said: come after 4 PM, ring the bell twice");
  });
});

describe("the shop memory", () => {
  it("what the agent learns on a call is on the next call's shop_notes", async () => {
    const el = await elder();
    const { errand } = await errands.createErrand(el, { kind: "gas", intent: "order", requestedBy: "family:mem_ravi", byName: "Ravi" });
    await errands.dialErrand(DEMO.elderId, errand.errandId);
    expect(parse(await door("note_shop_fact", { errand_id: errand.errandId, contact_name: "Ramesh", fact: "Deliveries only after 11 AM", ivr: "press 2 for refill booking" })).ok).toBe(true);
    // Same fact twice is kept once.
    await door("note_shop_fact", { errand_id: errand.errandId, fact: "deliveries only after 11 am" });
    const v = (await repo.getVendor(el.familyId, errand.vendorId))!;
    expect(v.learned).toMatchObject({ contactName: "Ramesh", facts: [{ text: "Deliveries only after 11 AM" }] });
    expect(v.ivr).toBe("press 2 for refill booking");
    const notes = errands.shopNotes(v);
    expect(notes).toMatch(/Ask for Ramesh at the counter/); // the family's own note
    expect(notes).toMatch(/usually answers: Ramesh/);
    expect(notes).toMatch(/Deliveries only after 11 AM/);
    const { errand: next } = await errands.createErrand(el, { kind: "gas", intent: "order", requestedBy: "family:mem_ravi", byName: "Ravi" });
    expect((await varsFor(next.errandId)).vars).toMatchObject({ ivr_hint: "press 2 for refill booking" });
  });

  it("can only write while that errand is being called, and never keeps private numbers", async () => {
    const { errand } = await errands.createErrand(await elder(), { kind: "gas", intent: "order", requestedBy: "family:mem_ravi", byName: "Ravi" });
    const blocked = await door("note_shop_fact", { errand_id: errand.errandId, fact: "Open till 7" });
    expect(blocked.isError).toBe(true);
    await errands.dialErrand(DEMO.elderId, errand.errandId);
    await door("note_shop_fact", { errand_id: errand.errandId, fact: "UPI to pay is shop@okaxis, account 123456789012" });
    const v = (await repo.getVendor(DEMO.familyId, errand.vendorId))!;
    expect(JSON.stringify(v.learned)).not.toMatch(/okaxis|123456789012/);
  });

  it("the family can clear what was learned", async () => {
    const { api } = await import("../src/routes/api");
    const gas = await vendorOf("gas");
    await repo.putVendor({ ...gas, learned: { contactName: "Ramesh", facts: [{ text: "x", at: new Date().toISOString() }] } });
    const res = await api.request(`/elders/${DEMO.elderId}/vendors/${gas.vendorId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ forgetLearned: true, ivr: "press 1" }) });
    expect(res.status).toBe(200);
    const v = (await repo.getVendor(DEMO.familyId, gas.vendorId))!;
    expect(v.learned).toBeUndefined();
    expect(v.ivr).toBe("press 1");
  });
});

describe("Saathi's two call styles", () => {
  it("clear and warm are different guides, and both stay polite in every language", () => {
    const clear = styleGuide({ voiceStyle: "clear", preferredName: "Amma" });
    const warm = styleGuide({ voiceStyle: "warm", preferredName: "Amma" });
    expect(clear).toMatch(/^CLEAR & QUICK \(about 2 minutes\)/);
    expect(warm).toMatch(/^WARM & UNHURRIED \(about 5 minutes\)/);
    expect(clear).toMatch(/No fillers/);
    expect(warm).toMatch(/natural pause/);
    for (const g of [clear, warm]) {
      expect(g).toMatch(/aap/);
      expect(g).toMatch(/neevu/);
      expect(g).toMatch(/every medicine|each medicine/);
    }
    expect(styleGuide({ voiceStyle: "clear", preferredName: "Amma" }, "reminder")).toMatch(/under a minute/);
  });

  it("each style changes how the call sounds: speed, steadiness and the time cap", () => {
    expect(styleOverrides({ voiceStyle: "clear" })).toEqual({ tts: { speed: 1.06, stability: 0.6 }, conversation: { max_duration_seconds: 240 } });
    expect(styleOverrides({ voiceStyle: "warm" })).toEqual({ tts: { speed: 0.9, stability: 0.42 }, conversation: { max_duration_seconds: 540 } });
    // Quick tests keep the agent's own short cap.
    expect(styleOverrides({ voiceStyle: "warm" }, "quicktest")).toEqual({ tts: { speed: 0.9, stability: 0.42 } });
    expect(CALL_STYLES.warm.speed).toBeLessThan(CALL_STYLES.clear.speed);
  });

  it("the prompt gets the guide and the call length", async () => {
    const e = await elder();
    expect(await buildContext({ ...e, voiceStyle: "warm" }, "daily", "c")).toMatchObject({ call_length: "about 5 minutes" });
    expect((await buildContext({ ...e, voiceStyle: "clear" }, "daily", "c")).voice_style).toMatch(/Brisk|brisk/);
  });

  it("the outbound call carries the overrides, and still goes through if the agent refuses them", async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
      const b = JSON.parse(init.body);
      bodies.push(b);
      if (b.conversation_initiation_client_data.conversation_config_override) return new Response(JSON.stringify({ detail: "Override for field 'tts.speed' is not allowed by agent config" }), { status: 400 });
      return new Response(JSON.stringify({ success: true, conversation_id: "conv_1", callSid: "CA1" }), { status: 200 });
    }));
    const r = await placeOutboundCall({ agentId: "agent_x", toNumber: "+919999999999", dynamicVariables: { a: "b" }, overrides: styleOverrides({ voiceStyle: "warm" }) });
    expect(r).toEqual({ conversationId: "conv_1", callSid: "CA1" });
    expect(bodies).toHaveLength(2);
    expect((bodies[0].conversation_initiation_client_data as { conversation_config_override: unknown }).conversation_config_override).toEqual(styleOverrides({ voiceStyle: "warm" }));
    expect((bodies[1].conversation_initiation_client_data as Record<string, unknown>).conversation_config_override).toBeUndefined();
  });

  it("when she rings KaiseHo herself she gets her style too", async () => {
    const e = await elder();
    await repo.putElder({ ...e, voiceStyle: "warm" });
    const r = await initiationData({ caller_id: e.phone, conversation_id: "conv_in" }) as { conversation_config_override?: unknown };
    expect(r.conversation_config_override).toEqual(styleOverrides({ voiceStyle: "warm" }, "inbound"));
  });
});

describe("Amma can talk to her shop herself", () => {
  it("connect_shop moves her live call to the saved shop; KaiseHo dials the repo number, never a given one", async () => {
    const e = await elder();
    await repo.putCall({ elderId: e.elderId, callId: "call_p15", reason: "daily", status: "in_progress", attempt: 1, startedAt: new Date().toISOString(), familyMessagesSent: 0, mode: "live", callSid: "SIMshopcall" });
    const r = parse(await agent("connect_shop", { kind: "repair", reason: "wants to ask the electrician when he is coming", elder_consented: true }));
    expect(r).toMatchObject({ ok: true, shop: "Raju Electricals" });
    expect(r.say).toMatch(/Connecting you to Raju Electricals now/);
    const b = (await repo.listBridges(e.elderId)).find((x) => x.kind === "shop")!;
    expect(b.legs.map((l) => l.role)).toEqual(["elder", "vendor"]);
    expect(b.legs[1]).toMatchObject({ who: "Raju Electricals", vendorId: (await vendorOf("repair")).vendorId });
    expect("phone" in AGENT_TOOLS.connect_shop.shape).toBe(false);
  });

  it("needs her yes and a call in progress", async () => {
    expect((await agent("connect_shop", { kind: "gas", reason: "talk", elder_consented: false })).isError).toBe(true);
    await expect(line.connectShop(await elder(), (await vendorOf("gas")).vendorId, "test")).rejects.toThrow(/isn't on a call/);
  });

  it("a shop that opted out of AI calls is never rung", async () => {
    const e = await elder();
    const gas = await vendorOf("gas");
    await repo.putVendor({ ...gas, optedOut: true });
    await repo.putCall({ elderId: e.elderId, callId: "call_p15", reason: "daily", status: "in_progress", attempt: 1, startedAt: new Date().toISOString(), familyMessagesSent: 0, mode: "live", callSid: "SIMx" });
    await expect(line.connectShop(e, gas.vendorId, "test")).rejects.toThrow(/asked not to get calls/);
  });
});
