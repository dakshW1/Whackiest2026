import { beforeEach, describe, expect, it } from "vitest";
import type { Call, Turn } from "@kaiseho/shared";
import { runTool } from "../src/control/tiers";
import { localDate } from "../src/engine/ids";
import { catchMissedRequests, extractRules } from "../src/packs/kaiseho/actionCatcher";
import { createAlert } from "../src/packs/kaiseho/alerts";
import * as errands from "../src/packs/kaiseho/errands";
import * as line from "../src/packs/kaiseho/familyLine";
import { initJobs } from "../src/packs/kaiseho/jobs";
import { deliverDueRelays, parseWhen, scheduleRelay } from "../src/packs/kaiseho/relays";
import { DEMO, seedDemo } from "../src/packs/kaiseho/seed";
import { AGENT_TOOLS } from "../src/packs/kaiseho/tools";
import { getRepo } from "../src/repo";

/** The real call that went wrong (1 Dec): Amma asked for an electrician and a message to Ravi; the agent only said "noted". */
const repo = getRepo();
const elder = async () => (await repo.getElder(DEMO.elderId))!;
const parse = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const agent = (name: keyof typeof AGENT_TOOLS, args: Record<string, unknown>) => runTool(AGENT_TOOLS[name].spec as any, { elder_id: DEMO.elderId, call_id: "call_p14", ...args }, { actor: "agent" });
const hmLocal = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

const REAL_CALL: [Turn["role"], string][] = [
  ["agent", "अब बताइए, घर पर कुछ तो नहीं चाहिए? जैसे राशन, दवाई, गैस सिलेंडर, या कोई चीज़ टूट गई हो तो?"],
  ["elder", "घर का एक electrical board थोड़ा fault कर रहा था। उसको थोड़ा ठीक कराना है, hall वाला।"],
  ["agent", "ठीक है अम्मा, हॉल का इलेक्ट्रिकल बोर्ड ठीक कराना है। क्या मैं दुकान वाले को फोन करके बुला लूँ?"],
  ["elder", "हाँ, मेरे call करने के बाद उसे call करके बुला लेना।"],
  ["agent", "ठीक है अम्मा, मैंने नोट कर लिया है..."],
  ["elder", "उसको तुम 03:15 पर call कर लेना।"],
  ["agent", "ठीक है अम्मा, मैंने नोट कर लिया है कि आपको इलेक्ट्रिशियन की ज़रूरत है।"],
  ["elder", "आप रवि से खुद बात करना 3:15 पे और उससे बोल देना कि 05:00 बजे से पहले ना आए। उसके बाद आए तो आप उसे बोलना कि आपको दरवाज़ा खोलना है।"],
  ["agent", "ठीक है अम्मा, मैं यह संदेश रवि को ज़रूर पहुँचा दूँगी।"],
  ["elder", "नहीं, और कुछ नहीं। सब ठीक है। बस इस call के बाद electrician को याद से call कर देना आप।"],
];
const turnsOf = (callId: string): Turn[] => REAL_CALL.map(([role, text], idx) => ({ callId, elderId: DEMO.elderId, idx, role, text, purgeAt: new Date(Date.now() + 86400_000).toISOString() }));
const callOf = (callId: string): Call => ({ elderId: DEMO.elderId, callId, reason: "message", status: "completed", attempt: 1, startedAt: new Date(Date.now() - 300_000).toISOString(), familyMessagesSent: 0, mode: "live" });

beforeEach(async () => {
  process.env.ERRAND_ANYTIME = "true";
  errands.ERRAND_LIMITS.simDelayMs = 60_000;
  await initJobs();
  await seedDemo({ resetEvents: true });
});

describe("the safety net catches what the agent only said 'noted' to", () => {
  it("reads the real Hindi call: electrician + 'tell Ravi at 3:15' (keyword fallback, no AI needed)", () => {
    const r = extractRules(turnsOf("c"), { primary: "Ravi", secondary: "Priya" });
    expect(r.find((x) => x.type === "errand")).toMatchObject({ kind: "repair", when: "03:15" });
    expect(r.find((x) => x.type === "message")).toMatchObject({ to: "primary", when: "3:15", byCall: true });
  });

  it("after the call: an electrician errand waits for Ravi's OK (call at 3:15), and Ravi gets her message at 3:15 by phone + Telegram", async () => {
    const e = await elder();
    const call = callOf("call_missed");
    await repo.putCall(call);
    const caught = await catchMissedRequests(e, call, turnsOf(call.callId));
    expect(caught).toHaveLength(2);
    const errand = (await repo.listErrands(e.elderId)).find((x) => x.kind === "repair")!;
    expect(errand).toMatchObject({ vendorName: "Raju Electricals", status: "awaiting_approval", requestedBy: "elder" });
    const relay = (await repo.listMessages(e.elderId)).find((m) => m.direction === "from_elder" && m.deliverAt)!;
    expect(relay.toNames).toEqual(["Ravi"]);
    expect(relay.via).toBe("both");
    const past = new Date() > parseWhen("15:15", e, new Date(`${localDate(e.tz)}T00:00:00Z`)); // it's already after 3:15 PM today
    if (!past) { expect(hmLocal(errand.callAfter!)).toBe("15:15"); expect(hmLocal(relay.deliverAt!)).toBe("15:15"); }
    expect((await repo.listAlerts(DEMO.familyId)).some((a) => /asked for, now set up/.test(a.title))).toBe(true);
  });

  it("never duplicates: if the agent did call request_errand and message_family, nothing extra is created", async () => {
    const e = await elder();
    const call = callOf("call_p14");
    await repo.putCall(call);
    parse(await agent("request_errand", { kind: "repair", what: "hall switchboard faulty", call_at: "15:15", elder_consented: true }));
    parse(await agent("message_family", { who: "primary", message: "Don't come before 5 PM", when: "15:15", how: "call", elder_consented: true }));
    const before = (await repo.listErrands(e.elderId)).length;
    const caught = await catchMissedRequests(e, call, turnsOf(call.callId));
    expect(caught).toHaveLength(0);
    expect((await repo.listErrands(e.elderId)).length).toBe(before);
  });
});

describe("the tools she needed", () => {
  it("request_errand: what's wrong + a time; Ravi approves; KaiseHo calls the electrician at that time", async () => {
    const r = parse(await agent("request_errand", { kind: "repair", what: "hall electrical switchboard faulty, needs an electrician today", call_at: "23:58", elder_consented: true }));
    expect(r).toMatchObject({ ok: true, shop: "Raju Electricals", status: "awaiting_approval" });
    expect(r.say).toMatch(/Ravi has been sent a message to approve/);
    const e0 = (await repo.listErrands(DEMO.elderId)).find((x) => x.kind === "repair")!;
    expect(e0.items[0].name).toMatch(/switchboard/);
    expect(hmLocal(e0.callAfter!)).toBe("23:58");
    const e1 = await errands.approveErrand(await elder(), e0.errandId, "Ravi");
    expect(e1.status).toBe("queued");
    // Never before the time she asked (later only if the shop is closed then).
    expect(Date.parse((await repo.getErrand(DEMO.elderId, e0.errandId))!.nextAttemptAt!)).toBeGreaterThanOrEqual(Date.parse(e0.callAfter!) - 1000);
  });

  it("message_family 'now' by phone: Ravi is called right away (and gets a Telegram card); 'later' waits for its time", async () => {
    const now = parse(await agent("message_family", { who: "primary", message: "Please don't come before 5 PM", when: "now", how: "both", elder_consented: true }));
    expect(now).toMatchObject({ ok: true, to: "Ravi" });
    const sent = (await repo.listMessages(DEMO.elderId)).find((m) => m.direction === "from_elder" && m.text.includes("before 5 PM"))!;
    expect(sent.delivered).toBe(true);
    expect(sent.relayStatus).toMatch(/Ravi: call simulated/);
    const later = await scheduleRelay(await elder(), { who: "primary", text: "Bring curd", when: "23:59", how: "telegram" });
    expect((await repo.getMessage(DEMO.elderId, later.message.messageId))!.delivered).toBe(false);
    expect(await deliverDueRelays(new Date(Date.now() + 2 * 86400_000))).toBeGreaterThanOrEqual(1);
    expect((await repo.getMessage(DEMO.elderId, later.message.messageId))!.delivered).toBe(true);
    expect(parse(await agent("message_family", { who: "primary", message: "x y", elder_consented: false }))).toMatchObject({ ok: false });
  });

  it("Ravi presses 1 on 'a message from Amma': he's put through to her", async () => {
    const twiml = await line.relayConnect(DEMO.elderId, "mem_ravi", "SIMravi");
    expect(twiml).toMatch(/<Conference/);
    const b = (await repo.listBridges(DEMO.elderId))[0];
    expect(b.legs.map((l) => [l.who, l.status])).toEqual([["Ravi", "answered"], ["Amma", "queued"]]);
    await line.onConferenceEvent(b.bridgeId, { StatusCallbackEvent: "participant-join", CallSid: "SIMravi" });
    expect((await repo.getBridge(b.bridgeId))!.legs[1].status).toBe("ringing");
  });

  it("'3:15' said in the morning means 3:15 PM; a time already gone is sent now", () => {
    const e = { tz: "Asia/Kolkata" } as never;
    const morning = new Date("2026-12-01T04:00:00Z"); // 09:30 IST
    expect(hmLocal(parseWhen("3:15", e, morning).toISOString())).toBe("15:15");
    expect(hmLocal(parseWhen("15:15", e, morning).toISOString())).toBe("15:15");
    const evening = new Date("2026-12-01T14:00:00Z"); // 19:30 IST
    expect(parseWhen("15:15", e, evening).getTime() - evening.getTime()).toBe(60_000);
  });
});

describe("emergency: the hospital desk is rung too, with her details", () => {
  it("ring-all includes the hospital; its '1' means 'responding' and doesn't stop the family calls", async () => {
    const e = await elder();
    const alert = await createAlert({ elder: e, severity: "emergency", type: "emergency", title: "EMERGENCY", body: "chest pain" });
    const b = await line.emergencyRingAll(e, alert, "Amma reported chest pain.");
    const hosp = b.legs.find((l) => l.role === "hospital")!;
    expect(hosp.who).toMatch(/Apollo BGS/);
    expect(b.legs.map((l) => l.who)).toEqual(expect.arrayContaining(["Ravi", "Priya"]));
    expect(await line.onGather(b.bridgeId, hosp.legId, "1")).toMatch(/hospital is responding/);
    const after = (await repo.getBridge(b.bridgeId))!;
    expect(after.claimedBy).toBeUndefined();
    expect(after.legs.find((l) => l.who === "Ravi")!.status).toBe("ringing");
    expect((await repo.listAlerts(DEMO.familyId)).some((a) => /is responding/.test(a.title))).toBe(true);
  });
});
