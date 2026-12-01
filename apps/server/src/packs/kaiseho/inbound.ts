import type { Call, Elder } from "@kaiseho/shared";
import { emit } from "../../engine/events";
import { localDate, nowIso } from "../../engine/ids";
import { makeCallId } from "../../engine/calls";
import { getRepo } from "../../repo";
import { buildContext } from "./context";
import { styleOverrides } from "./callStyle";
import { DEMO } from "./seed";

/**
 * Inbound calls to the KaiseHo number (ElevenLabs asks us who's calling before the agent speaks).
 *  Amma calls          → her helpline: "book the gas", "tell Ravi to call", or just "main theek hoon".
 *                        A call from her (even a missed call) counts as today's check-in.
 *  A child calls       → status of Amma in 20 seconds, and "connect me to her".
 *  One of her shops    → the shop calling back about an order: the update is recorded on the errand.
 *  Anyone else         → polite, takes a message for the family, shares nothing.
 * The response must carry every dynamic variable the agent defines, so we always start from
 * the full daily-call context and override.
 */
const digits = (p?: string) => (p ?? "").replace(/[^\d]/g, "").slice(-10);

type Who =
  | { kind: "elder"; elder: Elder }
  | { kind: "family"; elder: Elder; name: string; relation: string; memberId: string }
  | { kind: "vendor"; elder: Elder; vendorId: string; vendorName: string }
  | { kind: "unknown"; elder: Elder };

export async function identifyCaller(callerId?: string): Promise<Who | null> {
  const repo = getRepo();
  const d = digits(callerId);
  const elders = await repo.listAllElders();
  if (d) {
    const e = elders.find((x) => digits(x.phone) === d);
    if (e) return { kind: "elder", elder: e };
    for (const e2 of elders) {
      const m = (await repo.listMembers(e2.familyId)).find((x) => digits(x.phone) === d && x.role !== "neighbour" && x.role !== "grandchild");
      if (m) return { kind: "family", elder: e2, name: m.name, relation: m.relation, memberId: m.memberId };
    }
    for (const e3 of elders) {
      const v = (await repo.listVendors(e3.familyId)).find((x) => digits(x.phone) === d && x.elderIds.includes(e3.elderId));
      if (v) return { kind: "vendor", elder: e3, vendorId: v.vendorId, vendorName: v.name };
    }
  }
  const fallback = elders.find((e) => e.elderId === DEMO.elderId) ?? elders[0];
  return fallback ? { kind: "unknown", elder: fallback } : null;
}

export async function initiationData(body: { caller_id?: string; called_number?: string; call_sid?: string; conversation_id?: string; agent_id?: string }) {
  const who = await identifyCaller(body.caller_id);
  if (!who) return { type: "conversation_initiation_client_data", dynamic_variables: {} };
  const repo = getRepo();
  const elder = who.elder;
  const callId = makeCallId(elder.tz);
  const reason = who.kind === "elder" ? "inbound" : `inbound_${who.kind}`;
  const vars = await buildContext(elder, reason, callId);
  const call: Call = {
    elderId: elder.elderId, callId, reason: "inbound", status: "in_progress", attempt: 1, startedAt: nowIso(), familyMessagesSent: 0,
    mode: "live", conversationId: body.conversation_id, callSid: body.call_sid,
    inbound: { kind: who.kind, who: who.kind === "elder" ? elder.preferredName : who.kind === "family" ? who.name : who.kind === "vendor" ? who.vendorName : "unknown caller" },
  };
  await repo.putCall(call);

  if (who.kind === "elder") {
    vars.call_reason = "inbound";
    emit("checkin.logged", elder.familyId, { callId, label: `📲 ${elder.preferredName} called KaiseHo (counts as today's check-in)` }, elder.elderId);
  } else if (who.kind === "family") {
    vars.call_reason = "inbound_family";
    vars.caller_name = who.name;
    vars.family_status = await familyStatus(elder);
    vars.greeting = `Hello ${who.name}, this is KaiseHo. Do you want an update on ${elder.preferredName}, or shall I connect you to her?`;
  } else if (who.kind === "vendor") {
    vars.call_reason = "inbound_vendor";
    vars.caller_name = who.vendorName;
    vars.greeting = `Hello, this is KaiseHo, the AI assistant calling for ${elder.name}. Thank you for calling back.`;
    const e = (await repo.listErrands(elder.elderId)).find((x) => x.vendorId === who.vendorId && ["callback", "calling", "queued", "booked", "answered"].includes(x.status));
    vars.vendor_note = e
      ? `${who.vendorName} is calling back about errand_id=${e.errandId}: ${e.intent === "ask" ? `the question "${e.question}"` : e.items.map((i) => `${i.qty ? `${i.qty} ` : ""}${i.name}`).join(", ")} for ${elder.name}. Get the update and call vendor_callback_update.`
      : `${who.vendorName} is calling. Ask how you can help and take a short message for the family (vendor_callback_update with errand_id "none").`;
  } else {
    vars.call_reason = "inbound_unknown";
    vars.caller_name = "unknown caller";
    vars.greeting = "Hello, you've reached KaiseHo, an AI assistant for a family. How can I help?";
  }
  emit("call.ringing", elder.familyId, { callId, reason: vars.call_reason, mode: "live", inbound: true, from: call.inbound?.who }, elder.elderId);
  // When SHE rings, she gets her own call style (voice speed, time cap); everyone else the agent default.
  if (who.kind === "elder") return { type: "conversation_initiation_client_data", dynamic_variables: vars, conversation_config_override: styleOverrides(elder, "inbound") };
  return { type: "conversation_initiation_client_data", dynamic_variables: vars };
}

/** 20-second spoken status for a child who rings the KaiseHo number. */
export async function familyStatus(elder: Elder): Promise<string> {
  const repo = getRepo();
  const today = localDate(elder.tz);
  const calls = await repo.listCalls(elder.elderId);
  const last = calls.find((c) => c.status === "completed" && c.summary);
  const ci = (await repo.listCheckIns(elder.elderId, today))[0];
  const open = (await repo.listAlerts(elder.familyId)).filter((a) => a.elderId === elder.elderId && a.status === "open" && (a.severity === "urgent" || a.severity === "emergency"));
  const needs = (await repo.listNeeds(elder.elderId)).filter((x) => x.status === "open").map((x) => x.item);
  const bits = [
    last?.summary ? `Last check-in: ${last.summary.family_en.split(/(?<=\.)\s/).slice(0, 2).join(" ")}` : "No check-in yet today.",
    ci?.mood ? `Mood today ${ci.mood} out of 5.` : "",
    open.length ? `Open alert: ${open[0].title}.` : "No urgent alerts.",
    needs.length ? `Her list: ${needs.slice(0, 3).join(", ")}.` : "",
  ];
  return bits.filter(Boolean).join(" ").slice(0, 600);
}

/** Post-call for an inbound conversation: length (a missed call counts), and a check-in for her. */
export async function closeInbound(call: Call, seconds?: number): Promise<void> {
  call.inbound = { ...(call.inbound ?? { kind: "elder" }), seconds };
  await getRepo().putCall(call);
}
