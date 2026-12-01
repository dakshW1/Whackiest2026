import type { Alert, Bridge, BridgeKind, BridgeLeg, Elder, LegStatus, Member } from "@kaiseho/shared";
import { ToolRejected } from "../../control/tiers";
import { env } from "../../env";
import { emit } from "../../engine/events";
import { newId, nowIso } from "../../engine/ids";
import { editTelegram, escapeHtml as esc, sendTelegramMsg, type InlineButton } from "../../engine/notify/telegram";
import { scheduleAt } from "../../engine/scheduler";
import { conferenceTwiml, createCall, gatherTwiml, hangup, line, maskPhone, redirectCall, twilioReady, twimlSay } from "../../engine/twilio";
import { getRepo } from "../../repo";
import { ackAlert } from "./alerts";
import { card, rows, statusDot } from "./tgui";

/**
 * Setu, the family line. Real phone calls between Amma and her family, run by KaiseHo:
 *  connect    Ravi taps "Connect me with Amma": his phone rings first, then hers, and they're joined.
 *  join_live  Ravi joins the call KaiseHo is having with Amma right now (her AI call becomes a family call).
 *  emergency  Everyone's phone rings at once with a 15-second briefing: press 1 = "I'm going",
 *             press 2 = "connect me to her now". The first 1 wins; the others are told.
 *  parivaar   Sunday family call: Amma + all the children, a 20-second update, then KaiseHo leaves.
 *  kahani     Dadi ki Kahani: Amma + the grandchild, one story question, KaiseHo stays quiet.
 * Twilio conferences, not the LLM: deterministic, cheap, and it works on any phone.
 * Without Twilio (or in tests) every leg is "simulated" and the flow advances on its own for the demo.
 */
export const LINE = { simDelayMs: 2200 };

const hook = (path: string, q: Record<string, string>) => `${env.PUBLIC_BASE_URL}/twilio/${path}?${new URLSearchParams(q).toString()}`;
const hm = (tz: string, d = new Date()) => new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(d);

export const KIND_TITLE: Record<BridgeKind, string> = {
  connect: "Family line", join_live: "Joining Amma's call", emergency: "Emergency ring-all", parivaar: "Sunday family call", kahani: "Dadi ki Kahani", shop: "Talking to her shop",
};

// ---------------------------------------------------------------- legs

function legFor(who: { name: string; relation: string; memberId?: string; phone?: string }, role: BridgeLeg["role"]): BridgeLeg {
  return { legId: newId("leg"), who: who.name, relation: who.relation, role, memberId: who.memberId, phoneMasked: maskPhone(who.phone), status: "queued", updatedAt: nowIso() };
}
const elderWho = (e: Elder) => ({ name: e.preferredName, relation: "elder", phone: e.phone });
const digits = (p?: string) => (p ?? "").replace(/\D/g, "").slice(-10);
/** Family members who can actually be rung alongside her: a phone, not her own number, no duplicates. */
function ringable(elder: Elder, people: Member[]): Member[] {
  const seen = new Set<string>([digits(elder.phone)]);
  return people.filter((m) => {
    const d = digits(m.phone);
    if (!d || seen.has(d)) return false;
    seen.add(d);
    return true;
  });
}
const memberWho = (m: Member) => ({ name: m.name, relation: m.relation, memberId: m.memberId, phone: m.phone });

async function phoneOf(b: Bridge, leg: BridgeLeg): Promise<string | undefined> {
  const repo = getRepo();
  if (leg.role === "elder") return (await repo.getElder(b.elderId))?.phone;
  // A shop leg dials the saved vendor number from the repo: no tool ever passes a phone number in.
  if (leg.role === "vendor") return leg.vendorId ? (await repo.getVendor(b.familyId, leg.vendorId))?.phone : undefined;
  return (await repo.listMembers(b.familyId)).find((m) => m.memberId === leg.memberId)?.phone;
}

async function save(b: Bridge, label?: string): Promise<Bridge> {
  b.updatedAt = nowIso();
  const live = b.legs.filter((l) => l.status === "joined" || l.status === "pressed2").length;
  if (b.status === "ringing" && (b.kind === "emergency" ? b.legs.some((l) => l.status === "pressed1" || l.status === "joined") : live >= 2)) b.status = "live";
  await getRepo().putBridge(b);
  emit("bridge.updated", b.familyId, { bridge: b, label: label ?? `${KIND_TITLE[b.kind]}: ${b.legs.map((l) => `${l.who} ${l.status}`).join(", ")}` }, b.elderId);
  await refreshCards(b);
  return b;
}

async function setLeg(b: Bridge, legId: string, status: LegStatus, extra: Partial<BridgeLeg> = {}): Promise<BridgeLeg | undefined> {
  const leg = b.legs.find((l) => l.legId === legId);
  if (!leg) return undefined;
  // Never step backwards (Twilio can deliver "ringing" after "answered").
  const ORDER: LegStatus[] = ["queued", "ringing", "answered", "joined", "pressed1", "pressed2"];
  const terminal: LegStatus[] = ["declined", "no_answer", "busy", "failed", "left", "completed", "cancelled"];
  if (terminal.includes(leg.status) && !terminal.includes(status)) return leg;
  if (ORDER.includes(status) && ORDER.includes(leg.status) && ORDER.indexOf(status) < ORDER.indexOf(leg.status)) return leg;
  Object.assign(leg, extra, { status, updatedAt: nowIso() });
  return leg;
}

/** Dial one leg with its TwiML; simulated legs advance on a timer so the dashboard shows the flow. */
async function dial(b: Bridge, leg: BridgeLeg, twiml: string): Promise<void> {
  const to = await phoneOf(b, leg);
  const r = await createCall({ to, twiml, statusCallback: hook("status", { b: b.bridgeId, l: leg.legId }), timeoutSec: 30 });
  leg.callSid = r.sid;
  if (r.status === "failed") { leg.status = "failed"; leg.intro = r.error; }
  else { leg.status = "ringing"; if (r.status === "simulated") b.mode = b.mode === "live" && twilioReady() ? "live" : "simulated"; }
  leg.updatedAt = nowIso();
  if (r.status === "simulated" && !process.env.VITEST) {
    scheduleAt(`sim-${leg.legId}`, new Date(Date.now() + LINE.simDelayMs), () => simulateAnswer(b.bridgeId, leg.legId));
  }
}

async function simulateAnswer(bridgeId: string, legId: string): Promise<void> {
  const b = await getRepo().getBridge(bridgeId);
  if (!b || b.status === "ended") return;
  const leg = b.legs.find((l) => l.legId === legId);
  if (!leg || leg.status !== "ringing") return;
  if (b.kind === "emergency" && leg.role !== "elder") {
    // Demo: the first family member "presses 1" a moment later.
    if (!b.claimedBy && leg.role === "family" && b.mode === "simulated") await onGather(bridgeId, legId, "1");
    else { await setLeg(b, legId, "answered"); await save(b); }
    return;
  }
  await onConferenceEvent(bridgeId, { StatusCallbackEvent: "participant-join", CallSid: leg.callSid ?? "" });
}

// ---------------------------------------------------------------- starting bridges

async function newBridge(elder: Elder, kind: BridgeKind, by: string, reason: string, legs: BridgeLeg[], extra: Partial<Bridge> = {}): Promise<Bridge> {
  const bridgeId = newId("brg");
  const b: Bridge = {
    familyId: elder.familyId, elderId: elder.elderId, bridgeId, kind, conference: `kaiseho-${bridgeId}`, status: "ringing",
    mode: twilioReady() ? "live" : "simulated", legs, reason: reason.slice(0, 200), createdBy: by, createdAt: nowIso(), updatedAt: nowIso(), ...extra,
  };
  await getRepo().putBridge(b);
  return b;
}

/** A real call in progress blocks a new one; a leftover simulated one (demo) is simply ended. */
async function activeBridge(elder: Elder): Promise<Bridge | undefined> {
  for (const b of (await getRepo().listBridges(elder.elderId)).filter((x) => x.status === "ringing" || x.status === "live")) {
    if (b.mode === "simulated") await endBridge(b.bridgeId, "a new call");
    else return b;
  }
  return undefined;
}

/** "Connect me with Amma": the family member's phone rings first; Amma is dialled once they pick up. */
export async function connectFamily(elder: Elder, memberId: string, by: string, reason = "wants to talk"): Promise<Bridge> {
  const repo = getRepo();
  const m = (await repo.listMembers(elder.familyId)).find((x) => x.memberId === memberId);
  if (!m) throw new ToolRejected("unknown family member", "use list_elders / get_family_line for names");
  if (!m.phone) throw new ToolRejected(`no phone saved for ${m.name}`, "add it on the Family page");
  if (digits(m.phone) === digits(elder.phone)) throw new ToolRejected(`${m.name}'s number is the same as ${elder.preferredName}'s`, "save their own phone on the Family page");
  const busy = await activeBridge(elder);
  if (busy) throw new ToolRejected(`a ${KIND_TITLE[busy.kind].toLowerCase()} is already running`, "end it first, or wait a minute");
  const fam = legFor(memberWho(m), "family");
  const amma = legFor(elderWho(elder), "elder");
  const b = await newBridge(elder, "connect", by, reason, [fam, amma]);
  await dial(b, fam, conferenceTwiml({ name: b.conference, intro: await line(`Hello ${m.name}. KaiseHo here. Connecting you to ${elder.preferredName} now. Please stay on the line.`), endOnExit: true, statusCallback: hook("conf", { b: b.bridgeId }) }));
  return save(b, `🤝 ${m.name} asked to talk to ${elder.preferredName}: ringing ${m.name}`);
}

/**
 * Ravi joins the call KaiseHo is on with Amma right now: her call is moved into a conference
 * (the AI steps out) and Ravi's phone rings with a 10-second briefing.
 */
export async function joinLiveCall(elder: Elder, memberId: string, by: string, reason = "joining her call", delayMs = 0): Promise<Bridge> {
  const repo = getRepo();
  const m = (await repo.listMembers(elder.familyId)).find((x) => x.memberId === memberId);
  if (!m?.phone) throw new ToolRejected("no phone saved for that family member");
  const call = (await repo.listCalls(elder.elderId)).find((c) => (c.status === "in_progress" || c.status === "ringing") && c.callSid);
  if (!call) throw new ToolRejected(`KaiseHo isn't on a call with ${elder.preferredName} right now`, "use connect_me_to_elder instead");
  const amma = legFor(elderWho(elder), "elder");
  const fam = legFor(memberWho(m), "family");
  const b = await newBridge(elder, "join_live", by, reason, [amma, fam]);
  amma.callSid = call.callSid; amma.status = "answered";
  call.joinedBy = m.name;
  await repo.putCall(call);
  const move = async () => {
    const fresh = (await repo.getBridge(b.bridgeId))!;
    const ok = await redirectCall(call.callSid!, conferenceTwiml({ name: fresh.conference, intro: await line(`${elder.preferredName}, ${m.name} is joining your call now.`), endOnExit: true, statusCallback: hook("conf", { b: fresh.bridgeId }) }));
    const leg = fresh.legs.find((l) => l.role === "elder")!;
    if (!ok) leg.status = "failed";
    if (fresh.mode === "simulated" || call.callSid!.startsWith("SIM")) leg.status = "joined";
    const famLeg = fresh.legs.find((l) => l.role === "family")!;
    await dial(fresh, famLeg, conferenceTwiml({ name: fresh.conference, intro: await line(`${m.name}, KaiseHo here. ${reason[0].toUpperCase()}${reason.slice(1)}. You're joining ${elder.preferredName}'s call now.`), endOnExit: false, statusCallback: hook("conf", { b: fresh.bridgeId }) }));
    await save(fresh, `📞 ${m.name} is joining ${elder.preferredName}'s live call`);
  };
  if (delayMs > 0) scheduleAt(`join-${b.bridgeId}`, new Date(Date.now() + delayMs), move); else await move();
  return save(b, `📞 ${m.name} is joining ${elder.preferredName}'s live call`);
}

/**
 * "Dukaan wale se baat karao": during her call with Saathi, Amma asks to talk to one of her SAVED shops
 * herself. Her live call moves into a conference and the shop is rung with a one-line intro
 * ("KaiseHo connecting you to your customer Lakshmi Amma"). Saathi steps out. Only saved shops, only
 * while she is on the call, and the shop has to pick up to hear anything about her.
 */
export async function connectShop(elder: Elder, vendorId: string, by: string, reason = "she wants to talk to the shop", delayMs = 0): Promise<Bridge> {
  const repo = getRepo();
  const v = await repo.getVendor(elder.familyId, vendorId);
  if (!v || !v.elderIds.includes(elder.elderId)) throw new ToolRejected("that shop isn't saved for her", "KaiseHo only connects her to shops the family saved");
  if (v.optedOut) throw new ToolRejected(`${v.name} asked not to get calls from KaiseHo`, "tell her the family will call them");
  const call = (await repo.listCalls(elder.elderId)).find((c) => (c.status === "in_progress" || c.status === "ringing") && c.callSid);
  if (!call) throw new ToolRejected(`KaiseHo isn't on a call with ${elder.preferredName} right now`);
  const shopName = v.name.replace(/\s*\(.*\)\s*$/, "");
  const amma = legFor(elderWho(elder), "elder");
  const shop: BridgeLeg = { ...legFor({ name: shopName, relation: "shop", phone: v.phone }, "vendor"), vendorId: v.vendorId };
  const b = await newBridge(elder, "shop", by, reason, [amma, shop]);
  amma.callSid = call.callSid; amma.status = "answered";
  const customer = `${elder.name}${elder.gender === "female" ? " Amma" : elder.gender === "male" ? " ji" : ""}`;
  const move = async () => {
    const fresh = (await repo.getBridge(b.bridgeId))!;
    const ok = await redirectCall(call.callSid!, conferenceTwiml({ name: fresh.conference, intro: await line(`${elder.preferredName}, connecting you to ${shopName}. Please hold.`), endOnExit: true, statusCallback: hook("conf", { b: fresh.bridgeId }) }));
    const leg = fresh.legs.find((l) => l.role === "elder")!;
    if (!ok) leg.status = "failed";
    if (fresh.mode === "simulated" || call.callSid!.startsWith("SIM")) leg.status = "joined";
    const shopLeg = fresh.legs.find((l) => l.role === "vendor")!;
    await dial(fresh, shopLeg, conferenceTwiml({ name: fresh.conference, intro: await line(`Hello, this is KaiseHo, an AI assistant. Your customer ${customer} would like to speak with you. Connecting you now.`), endOnExit: false, statusCallback: hook("conf", { b: fresh.bridgeId }) }));
    await save(fresh, `🏪 ${elder.preferredName} is being connected to ${shopName}`);
  };
  if (delayMs > 0) scheduleAt(`shop-${b.bridgeId}`, new Date(Date.now() + delayMs), move); else await move();
  return save(b, `🏪 Connecting ${elder.preferredName} to ${shopName}`);
}

/** Sunday family call or Dadi ki Kahani: everyone rings at once, each hears a short personal intro. */
export async function startGroupCall(elder: Elder, kind: "parivaar" | "kahani", by: string, opts: { question?: string; record?: boolean; intro?: string } = {}): Promise<Bridge> {
  const repo = getRepo();
  if (await activeBridge(elder)) throw new ToolRejected("another family call is already running");
  const members = await repo.listMembers(elder.familyId);
  const people = ringable(elder, kind === "kahani"
    ? members.filter((m) => m.role === "grandchild")
    : members.filter((m) => m.role === "primary" || m.role === "secondary"));
  if (!people.length) throw new ToolRejected(kind === "kahani" ? "no grandchild with their own phone saved (it can't be her number)" : "no family phones saved", "add them on the Family page");
  const n = elder.preferredName;
  let question = opts.question;
  if (kind === "kahani" && !question) {
    const ask = (await repo.listStoryAsks(elder.elderId)).find((a) => a.status === "waiting");
    question = ask?.question ?? "How did you celebrate Diwali when you were a little girl?";
  }
  const amma = legFor(elderWho(elder), "elder");
  const legs = [amma, ...people.map((m) => legFor(memberWho(m), kind === "kahani" ? "grandchild" : "family"))];
  const names = people.map((p) => p.name);
  const b = await newBridge(elder, kind, by, kind === "kahani" ? `Story: ${question}` : "Sunday family call", legs, { storyQuestion: question });
  const conf = (endOnExit: boolean, intro: string) => conferenceTwiml({ name: b.conference, intro, endOnExit, statusCallback: hook("conf", { b: b.bridgeId }), record: kind === "kahani" && opts.record, recordingCallback: hook("rec", { b: b.bridgeId }) });
  const recLine = kind === "kahani" && opts.record ? " This story call is recorded for the family story book." : "";
  const ammaIntro = kind === "kahani"
    ? `${n}, it's story time! ${names.join(" and ")} is on the line and wants to hear: ${question}${recLine}`
    : `${n}, it's your family call. ${names.join(" and ")} ${names.length > 1 ? "are" : "is"} joining you now.`;
  await dial(b, amma, conf(true, await line(ammaIntro)));
  for (const leg of legs.slice(1)) {
    const who = people.find((p) => p.memberId === leg.memberId)!;
    const intro = kind === "kahani"
      ? `Hi ${who.name}! It's Dadi ki Kahani time. Ask Dadi: ${question}${recLine}`
      : `Hi ${who.name}, it's the Sunday family call with ${n}. ${opts.intro ?? ""} Connecting you now.`;
    await dial(b, leg, conf(false, await line(intro.replace(/\s{2,}/g, " "))));
  }
  return save(b, kind === "kahani" ? `📖 Dadi ki Kahani: ${n} + ${names.join(", ")}` : `👨‍👩‍👧 Family call: ${n} + ${names.join(", ")}`);
}

/**
 * Emergency ring-all: every child and the neighbour, at once, each with a spoken briefing and
 * "press 1 if you're going, press 2 to talk to her now". First 1 wins, others are hung up and told.
 */
export async function emergencyRingAll(elder: Elder, alert: Alert, summary: string): Promise<Bridge> {
  const repo = getRepo();
  // Children first, then the neighbour; never her own number, never the same phone twice.
  const members = ringable(elder, (await repo.listMembers(elder.familyId)).filter((m) => m.role === "primary" || m.role === "secondary" || m.role === "neighbour")
    .sort((a, b) => ["primary", "secondary", "neighbour"].indexOf(a.role) - ["primary", "secondary", "neighbour"].indexOf(b.role)));
  const legs = members.map((m) => legFor(memberWho(m), m.role === "neighbour" ? "neighbour" : "family"));
  // Her hospital's emergency desk, with what they need to send help (never if it's her own number).
  const hosp = elder.hospital && digits(elder.hospital.phone) !== digits(elder.phone) && !members.some((m) => digits(m.phone) === digits(elder.hospital!.phone)) ? elder.hospital : undefined;
  const hospLeg = hosp ? legFor({ name: hosp.name, relation: "hospital", phone: hosp.phone }, "hospital") : undefined;
  if (hospLeg) legs.push(hospLeg);
  const b = await newBridge(elder, "emergency", "system", summary, legs, { alertId: alert.alertId });
  // 1. Every briefing in parallel (voice clips take a moment), 2. every phone dialled at once,
  // 3. merged into the latest state: a leg cancelled meanwhile (someone pressed 1) is hung up, not revived.
  const meds = (await repo.listMedications(elder.elderId)).filter((m) => m.active).map((m) => `${m.name} ${m.dose}`).join(", ");
  const kid = members.find((m) => m.role === "primary");
  const twimls = await Promise.all(legs.map(async (leg) => {
    const text = leg.role === "hospital"
      ? `Emergency call from KaiseHo, an AI check-in service. Patient ${elder.name}, age ${elder.age ?? "unknown"}, at ${elder.address ?? elder.city}. ${summary} Conditions: ${elder.conditions.join(", ") || "none known"}. Medicines: ${meds || "none listed"}. Allergies: ${elder.allergies?.join(", ") || "none known"}. Blood group ${elder.bloodGroup ?? "unknown"}.${kid ? ` Her son ${kid.name} is being called now.` : ""} Press 1 to confirm you are responding.`
      : `Urgent call from KaiseHo for ${elder.preferredName}. ${summary}${leg.role === "neighbour" && elder.address ? ` She lives at ${elder.address}.` : ""} Press 1 if you can go to her now. Press 2 to talk to her right now.`;
    return gatherTwiml({ prompt: await line(text), action: hook("gather", { b: b.bridgeId, l: leg.legId }) });
  }));
  const results = await Promise.all(legs.map(async (leg, i) => ({ leg, r: await createCall({ to: await phoneOf(b, leg), twiml: twimls[i], statusCallback: hook("status", { b: b.bridgeId, l: leg.legId }), timeoutSec: 30 }) })));
  const fresh = (await repo.getBridge(b.bridgeId)) ?? b;
  for (const { leg, r } of results) {
    const fl = fresh.legs.find((l) => l.legId === leg.legId);
    if (!fl) continue;
    if (fl.status !== "queued") { if (fl.status === "cancelled") await hangup(r.sid); continue; }
    fl.callSid = r.sid; fl.status = r.status === "failed" ? "failed" : "ringing"; fl.updatedAt = nowIso();
    if (r.status === "failed") fl.intro = r.error;
    if (r.status === "simulated" && !process.env.VITEST) scheduleAt(`sim-${fl.legId}`, new Date(Date.now() + LINE.simDelayMs), () => simulateAnswer(fresh.bridgeId, fl.legId));
  }
  return save(fresh, `🚨 Ringing ${legs.map((l) => l.who).join(", ")} at once`);
}

// ---------------------------------------------------------------- Twilio events

const STATUS_MAP: Record<string, LegStatus> = {
  initiated: "queued", queued: "queued", ringing: "ringing", "in-progress": "answered", answered: "answered",
  completed: "completed", busy: "busy", "no-answer": "no_answer", failed: "failed", canceled: "cancelled",
};

/** Call progress for one leg (Twilio StatusCallback). */
export async function onCallStatus(bridgeId: string, legId: string, p: Record<string, string>): Promise<void> {
  const b = await getRepo().getBridge(bridgeId);
  if (!b) return;
  const st = STATUS_MAP[p.CallStatus ?? ""] ?? undefined;
  if (!st) return;
  const leg = b.legs.find((l) => l.legId === legId);
  if (!leg) return;
  if (st === "completed" && (leg.status === "joined" || leg.status === "pressed2")) await setLeg(b, legId, "left");
  else if (st === "completed" && leg.status === "pressed1") { /* keep pressed1 */ }
  else await setLeg(b, legId, st);
  await maybeEnd(b);
  await save(b);
}

/** Conference events: someone joined or left; connect waits for the family member before dialling Amma. */
export async function onConferenceEvent(bridgeId: string, p: Record<string, string>): Promise<void> {
  const b = await getRepo().getBridge(bridgeId);
  if (!b) return;
  const ev = p.StatusCallbackEvent ?? "";
  const leg = b.legs.find((l) => l.callSid && l.callSid === p.CallSid);
  if (ev === "participant-join" && leg) {
    await setLeg(b, leg.legId, "joined");
    if (b.kind === "connect" && leg.role === "family") {
      const amma = b.legs.find((l) => l.role === "elder")!;
      if (amma.status === "queued") {
        const who = leg.who;
        await dial(b, amma, conferenceTwiml({ name: b.conference, intro: await line(`${b.legs.find((l) => l.role === "elder")!.who}, ${who} wants to talk to you. Connecting you now.`), endOnExit: true, statusCallback: hook("conf", { b: b.bridgeId }) }));
      }
    }
  } else if (ev === "participant-leave" && leg) {
    await setLeg(b, leg.legId, "left");
  } else if (ev === "conference-end") {
    b.status = "ended"; b.endedAt = nowIso();
    for (const l of b.legs) if (l.status === "joined") l.status = "left";
  }
  await maybeEnd(b);
  await save(b);
}

/** Emergency key press: 1 = I'm going (first wins), 2 = put me through to her now. Returns TwiML. */
export async function onGather(bridgeId: string, legId: string, digit: string): Promise<string> {
  const repo = getRepo();
  const b = await repo.getBridge(bridgeId);
  if (!b) return twimlSay("<Hangup/>");
  const leg = b.legs.find((l) => l.legId === legId);
  const elder = await repo.getElder(b.elderId);
  if (!leg || !elder) return twimlSay("<Hangup/>");
  if (leg.role === "hospital" && digit === "1") {
    await setLeg(b, legId, "pressed1", { digit });
    await save(b, `🏥 ${leg.who} confirmed they're responding`);
    const { createAlert } = await import("./alerts");
    await createAlert({ elder, severity: "urgent", type: "bridge", title: `${leg.who} is responding`, body: `The hospital's emergency desk confirmed on the phone that they're responding for ${elder.preferredName} (${elder.address ?? elder.city}).`, data: { bridgeId: b.bridgeId } });
    return twimlSay(await line(`Thank you. Her family has been told the hospital is responding. The address again: ${elder.address ?? elder.city}. Goodbye.`));
  }
  if (digit === "1") {
    if (b.claimedBy && b.claimedBy !== leg.who) {
      await setLeg(b, legId, "answered", { digit });
      await save(b);
      return twimlSay(await line(`${b.claimedBy} is already on the way to ${elder.preferredName}. Thank you. Please call her if you can.`));
    }
    b.claimedBy = leg.who;
    await setLeg(b, legId, "pressed1", { digit });
    if (b.alertId) await ackAlert(b.alertId, leg.who);
    // Everyone else can stop ringing: they get a Telegram note instead.
    // Other family stop ringing; the hospital desk never does (a child on the way doesn't replace help).
    for (const other of b.legs) if (other.legId !== legId && other.role !== "hospital" && (other.status === "ringing" || other.status === "queued" || other.status === "answered")) {
      await hangup(other.callSid);
      await setLeg(b, other.legId, "cancelled");
    }
    b.status = "live";
    await save(b, `🏃 ${leg.who} pressed 1: going to ${elder.preferredName} now`);
    return twimlSay(await line(`Thank you ${leg.who}. Everyone has been told you are going.${elder.address ? ` Her address is ${elder.address}.` : ""} If she needs an ambulance, call 1 0 8. Goodbye.`));
  }
  if (digit === "2") {
    await setLeg(b, legId, "pressed2", { digit });
    // Put Amma into the same conference: move her live KaiseHo call if there is one, else ring her.
    const amma = b.legs.find((l) => l.role === "elder") ?? legFor(elderWho(elder), "elder");
    if (!b.legs.includes(amma)) b.legs.push(amma);
    const liveCall = (await repo.listCalls(elder.elderId)).find((c) => (c.status === "in_progress" || c.status === "ringing") && c.callSid);
    const intro = await line(`${elder.preferredName}, ${leg.who} is on the line now.`);
    if (liveCall?.callSid) {
      amma.callSid = liveCall.callSid;
      const ok = await redirectCall(liveCall.callSid, conferenceTwiml({ name: b.conference, intro, endOnExit: true, statusCallback: hook("conf", { b: b.bridgeId }) }));
      amma.status = ok ? "answered" : "failed";
    } else if (amma.status === "queued") {
      await dial(b, amma, conferenceTwiml({ name: b.conference, intro, endOnExit: true, statusCallback: hook("conf", { b: b.bridgeId }) }));
    }
    await save(b, `📞 ${leg.who} pressed 2: connecting to ${elder.preferredName}`);
    return conferenceTwiml({ name: b.conference, intro: await line(`Connecting you to ${elder.preferredName} now.`), endOnExit: false, statusCallback: hook("conf", { b: b.bridgeId }) });
  }
  return twimlSay(await line("Sorry, I didn't get that. Goodbye."));
}

async function maybeEnd(b: Bridge): Promise<void> {
  if (b.status === "ended") return;
  const done: LegStatus[] = ["declined", "no_answer", "busy", "failed", "left", "completed", "cancelled", "pressed1"];
  if (b.legs.every((l) => done.includes(l.status))) {
    b.status = b.legs.some((l) => l.status === "left" || l.status === "pressed1") ? "ended" : "failed";
    b.endedAt = nowIso();
  }
}

export async function endBridge(bridgeId: string, by: string): Promise<Bridge | undefined> {
  const b = await getRepo().getBridge(bridgeId);
  if (!b || b.status === "ended") return b;
  for (const l of b.legs) if (!["left", "completed", "failed", "cancelled", "pressed1"].includes(l.status)) { await hangup(l.callSid); l.status = l.status === "joined" ? "left" : "cancelled"; }
  b.status = "ended"; b.endedAt = nowIso();
  return save(b, `⏹ ${KIND_TITLE[b.kind]} ended by ${by}`);
}

// ---------------------------------------------------------------- Telegram live card

const LEG_TEXT: Record<LegStatus, string> = {
  queued: "waiting", ringing: "ringing…", answered: "picked up", joined: "on the call", pressed1: "going to her 🏃", pressed2: "talking to her",
  declined: "declined", no_answer: "no answer", busy: "busy", failed: "couldn't connect", left: "hung up", completed: "done", cancelled: "stopped",
};
const ROLE_ICON: Record<BridgeLeg["role"], string> = { elder: "👵", family: "👤", neighbour: "🏘️", grandchild: "🧒", hospital: "🏥", vendor: "🏪" };

export function bridgeCard(b: Bridge, elder: Elder): { html: string; buttons: InlineButton[][] } {
  const icon = { connect: "🤝", join_live: "📞", emergency: "🚨", parivaar: "👨‍👩‍👧", kahani: "📖", shop: "🏪" }[b.kind];
  const head = b.kind === "emergency" ? (b.claimedBy ? `${b.claimedBy} is going to ${elder.preferredName}` : `Calling everyone for ${elder.preferredName}`)
    : b.kind === "kahani" ? `Story time: ${elder.preferredName} + ${b.legs.filter((l) => l.role === "grandchild").map((l) => l.who).join(", ")}`
    : b.kind === "parivaar" ? `Family call with ${elder.preferredName}`
    : `${b.legs.find((l) => l.role !== "elder")?.who ?? "Family"} ↔ ${elder.preferredName}`;
  const state = b.status === "live" ? "🟢 live" : b.status === "ringing" ? "🟡 ringing" : b.status === "ended" ? "⚪ ended" : "🔴 couldn't connect";
  const html = card({
    icon, title: head, sub: `${KIND_TITLE[b.kind]} · ${state} · ${hm(elder.tz, new Date(b.createdAt))}${b.mode === "simulated" ? " · simulated" : ""}`,
    body: rows(b.legs.map((l) => [`${ROLE_ICON[l.role]} ${l.who}`, `${statusDot(l.status)} ${LEG_TEXT[l.status]}`])),
    quote: b.kind === "emergency" ? b.reason : b.kind === "kahani" ? b.storyQuestion : undefined,
    note: b.kind === "emergency" && !b.claimedBy ? "Press 1 on the call if you're going. Or tap below." : undefined,
  });
  const buttons: InlineButton[][] = [];
  if (b.kind === "emergency" && !b.claimedBy && b.status !== "ended") buttons.push([{ text: "🏃 I'm going", callback_data: `lg:${b.bridgeId}` }, { text: `📞 Connect me to ${elder.preferredName}`, callback_data: `lc:${elder.elderId}` }]);
  if (b.status === "ringing" || b.status === "live") buttons.push([{ text: "⏹ End call", callback_data: `le:${b.bridgeId}` }]);
  return { html, buttons };
}

const cardCopies = new Map<string, { chatId: string; messageId: number }[]>();

export async function postBridgeCard(b: Bridge): Promise<void> {
  const repo = getRepo();
  const elder = await repo.getElder(b.elderId);
  if (!elder) return;
  const c = bridgeCard(b, elder);
  const members = (await repo.listMembers(b.familyId)).filter((m) => m.role === "primary" || m.role === "secondary");
  const seen = new Set<string>();
  for (const m of members) {
    const chatId = m.telegramChatId ?? (m.role === "primary" ? env.TELEGRAM_DEMO_CHAT_ID : undefined);
    if (!chatId || seen.has(chatId)) continue;
    seen.add(chatId);
    const id = await sendTelegramMsg(chatId, c.html, c.buttons);
    if (id) cardCopies.set(b.bridgeId, [...(cardCopies.get(b.bridgeId) ?? []), { chatId, messageId: id }]);
  }
}

async function refreshCards(b: Bridge): Promise<void> {
  const copies = cardCopies.get(b.bridgeId);
  if (!copies?.length) return;
  const elder = await getRepo().getElder(b.elderId);
  if (!elder) return;
  const c = bridgeCard(b, elder);
  for (const x of copies) await editTelegram(x.chatId, x.messageId, c.html, c.buttons);
}

/** Telegram "I'm going" (same as pressing 1, for whoever is reading Telegram instead). */
export async function claimFromTelegram(bridgeId: string, who: string): Promise<Bridge | undefined> {
  const b = await getRepo().getBridge(bridgeId);
  if (!b || b.claimedBy) return b;
  b.claimedBy = who;
  if (b.alertId) await ackAlert(b.alertId, who);
  for (const l of b.legs) if (l.role !== "hospital" && (l.status === "ringing" || l.status === "queued")) { await hangup(l.callSid); l.status = "cancelled"; }
  b.status = "live";
  return save(b, `🏃 ${who} (on Telegram) is going to her`);
}

/**
 * Ravi pressed 1 on "a message from Amma" call: his call joins a conference and Amma is rung the
 * moment he's in (same flow as "Connect me", but starting from a call he's already on).
 */
export async function relayConnect(elderId: string, memberId: string, callSid: string): Promise<string> {
  const repo = getRepo();
  const elder = await repo.getElder(elderId);
  const m = elder ? (await repo.listMembers(elder.familyId)).find((x) => x.memberId === memberId) : undefined;
  if (!elder || !m) return twimlSay("<Hangup/>");
  const fam = { ...legFor(memberWho(m), "family"), callSid, status: "answered" as LegStatus };
  const amma = legFor(elderWho(elder), "elder");
  const b = await newBridge(elder, "connect", `relay:${m.memberId}`, `${m.name} pressed 1 after ${elder.preferredName}'s message`, [fam, amma]);
  await save(b, `🤝 ${m.name} pressed 1: connecting to ${elder.preferredName}`);
  await postBridgeCard(b);
  return conferenceTwiml({ name: b.conference, intro: await line(`Connecting you to ${elder.preferredName} now.`), endOnExit: true, statusCallback: hook("conf", { b: b.bridgeId }) });
}

export async function lineSummary(elder: Elder) {
  const repo = getRepo();
  const bridges = (await repo.listBridges(elder.elderId)).slice(0, 15);
  const calls = await repo.listCalls(elder.elderId);
  const inbound = calls.filter((c) => c.reason === "inbound").slice(0, 10).map((c) => ({ callId: c.callId, at: c.startedAt, kind: c.inbound?.kind ?? "elder", who: c.inbound?.who ?? elder.preferredName, seconds: c.inbound?.seconds ?? c.durationSec, summary: (c.inbound?.note ?? c.summary?.family_en)?.split(". ")[0] }));
  const liveCall = calls.find((c) => (c.status === "in_progress" || c.status === "ringing") && c.callSid && c.reason !== "inbound") ?? calls.find((c) => c.status === "in_progress" && c.callSid);
  const members = (await repo.listMembers(elder.familyId)).map((m) => ({ memberId: m.memberId, name: m.name, relation: m.relation, role: m.role, phone: maskPhone(m.phone), hasPhone: Boolean(m.phone) }));
  return { bridges, inbound, liveCall: liveCall ? { callId: liveCall.callId, startedAt: liveCall.startedAt, mode: liveCall.mode, agents: liveCall.agents ?? [] } : null, members, twilio: twilioReady() };
}

export async function startedWithCard(p: Promise<Bridge>): Promise<Bridge> {
  const b = await p;
  await postBridgeCard(b);
  return b;
}
