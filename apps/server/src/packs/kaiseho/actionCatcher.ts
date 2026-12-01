import { z } from "zod";
import type { Call, Elder, Turn, VendorKind } from "@kaiseho/shared";
import { llmJson } from "../../engine/llm";
import { emit } from "../../engine/events";
import { getRepo } from "../../repo";

/**
 * The safety net: after every call with her, read what she asked for and make sure each request
 * was actually acted on. A voice model can say "noted, I'll tell the family" and call no tool;
 * this catches it. Errands become approval cards for her son, messages are scheduled (by Telegram
 * or a phone call at the time she said), list items are added. Nothing she asks for is lost.
 */
export interface CaughtRequest {
  type: "errand" | "message" | "need";
  kind?: VendorKind;
  what: string;
  when?: string; // "15:15" or words
  to?: "primary" | "secondary" | "all";
  byCall?: boolean;
}

const LlmOut = z.object({
  requests: z.array(z.object({
    type: z.enum(["errand", "message", "need"]),
    kind: z.enum(["gas", "chemist", "grocery", "repair", "lab", "driver", "other"]).optional(),
    what: z.string().min(2).max(200),
    when: z.string().max(20).optional(),
    to: z.enum(["primary", "secondary", "all"]).optional(),
    by_call: z.boolean().optional(),
  })).max(6),
});

const SYSTEM = (elder: Elder, primary: string, secondary: string) => `You check a phone call between KaiseHo (an AI helper) and ${elder.preferredName}, an elderly woman, in Hindi/English/any Indian language.
List ONLY concrete things she ASKED to be done (and didn't cancel):
- "errand": someone to come or something to be booked/ordered from a shop: electrician/plumber/carpenter/AC/fridge repair (kind "repair"), gas cylinder ("gas"), medicines ("chemist"), groceries delivered ("grocery"), lab test at home ("lab"). what = the job in English, e.g. "hall electrical switchboard faulty, send an electrician today". when = the time she asked for the call/visit as HH:MM 24h (3:15 said in the daytime = 15:15), or omit.
- "message": something she asked KaiseHo to tell/ask/call her son ${primary} ("primary") or daughter ${secondary} ("secondary"). what = the message in English, as she'd say it to them. when = HH:MM if she gave a time. by_call = true if she said to call/talk to them.
- "need": a household item running out that the family should get (atta, oil, soap...).
Do not invent requests. Ignore things the AI offered that she declined. Translate to English.`;

const TIME = /(\d{1,2})\s*[:.]\s*(\d{2})|(\d{1,2})\s*(?:बजे|baje|pm|am)/i;
const REPAIR = /(electric|electrician|bijli|बिजली|इलेक्ट्रिक|board|बोर्ड|switch|स्विच|पंखा|fan\b|light|लाइट|wiring|plumb|प्लंबर|नल|tap\b|leak|लीक|carpenter|बढ़ई|mistri|मिस्त्री|\bac\b|fridge|फ्रिज|geyser|गीज़र|tv\b|टीवी)/i;
const FIX = /(ठीक|theek|repair|fix|kharab|खराब|fault|बुला|bula|मंगा|manga|call)/i;
const GAS = /(gas|गैस|सिलेंडर|cylinder)/i;
const MED = /(दवा|दवाई|dawai|dawa|medicine|tablet|गोली|strip)/i;
const OUT = /(खत्म|khatam|ख़त्म|chahiye|चाहिए|मंगा|manga|book|बुक|order|ऑर्डर|bhej|भेज)/i;
const SAY = /(बोल|bol|बता|bata|kehna|कहना|बात|baat|tell|call|message|संदेश|फोन|phone)/i;
const CALLWORD = /(बात कर|baat kar|call|फोन|phone|कॉल)/i;

/** Keyword fallback when the LLM is unavailable (quota, offline). */
export function extractRules(turns: Turn[], names: { primary: string; secondary?: string }): CaughtRequest[] {
  const her = turns.filter((t) => t.role === "elder").map((t) => t.text);
  const out: CaughtRequest[] = [];
  const timeNear = (i: number) => { for (let j = i; j < Math.min(her.length, i + 3); j++) { const m = her[j].match(TIME); if (m) return m[1] ? `${m[1]}:${m[2]}` : `${m[3]}:00`; } return undefined; };
  her.forEach((t, i) => {
    if (REPAIR.test(t) && FIX.test(t) && !out.some((r) => r.type === "errand" && r.kind === "repair")) out.push({ type: "errand", kind: "repair", what: t.slice(0, 160), when: timeNear(i) });
    else if (GAS.test(t) && OUT.test(t) && !out.some((r) => r.kind === "gas")) out.push({ type: "errand", kind: "gas", what: "gas cylinder refill", when: timeNear(i) });
    else if (MED.test(t) && OUT.test(t) && !out.some((r) => r.kind === "chemist")) out.push({ type: "errand", kind: "chemist", what: t.slice(0, 160) });
    const toPrimary = new RegExp(`(${names.primary}|रवि)`, "i").test(t);
    const toSecondary = names.secondary ? new RegExp(`(${names.secondary}|प्रिया)`, "i").test(t) : false;
    if ((toPrimary || toSecondary) && SAY.test(t) && !/मत|mat\b|nahi|नहीं/.test(t.slice(0, 12))) {
      out.push({ type: "message", to: toPrimary && toSecondary ? "all" : toPrimary ? "primary" : "secondary", what: t.slice(0, 280), when: timeNear(i), byCall: CALLWORD.test(t) });
    }
  });
  return out;
}

export async function extractRequests(elder: Elder, turns: Turn[]): Promise<{ requests: CaughtRequest[]; source: "llm" | "rules" }> {
  const members = await getRepo().listMembers(elder.familyId);
  const primary = members.find((m) => m.role === "primary")?.name ?? "the son";
  const secondary = members.find((m) => m.role === "secondary")?.name ?? "the daughter";
  if (!turns.some((t) => t.role === "elder")) return { requests: [], source: "rules" };
  const transcript = turns.map((t) => `${t.role === "elder" ? "HER" : "AI"}: ${t.text}`).join("\n").slice(-6000);
  const llm = await llmJson({ system: SYSTEM(elder, primary, secondary), user: transcript, schema: LlmOut, timeoutMs: 15000 });
  if (llm) return { requests: llm.requests.map((r) => ({ type: r.type, kind: r.kind, what: r.what, when: r.when, to: r.to, byCall: r.by_call })), source: "llm" };
  return { requests: extractRules(turns, { primary, secondary }), source: "rules" };
}

/** Creates whatever she asked for that no tool handled during the call. Returns one line per action. */
export async function catchMissedRequests(elder: Elder, call: Call, turns: Turn[]): Promise<string[]> {
  const repo = getRepo();
  const used = new Set((await repo.listAudit(elder.elderId)).filter((a) => a.callId === call.callId && a.ok).map((a) => a.tool));
  const { requests, source } = await extractRequests(elder, turns);
  const done: string[] = [];
  const since = Date.parse(call.startedAt ?? new Date(Date.now() - 3600_000).toISOString()) - 60_000;
  for (const r of requests) {
    try {
      if (r.type === "errand" && !used.has("request_errand")) {
        const kind = r.kind ?? "other";
        const recent = (await repo.listErrands(elder.elderId)).some((e) => e.kind === kind && Date.parse(e.createdAt) >= since);
        if (recent) continue;
        const { createErrand } = await import("./errands");
        const { parseWhen } = await import("./relays");
        const at = r.when ? parseWhen(r.when, elder) : undefined;
        const { errand } = await createErrand(elder, { kind, intent: "order", items: [{ name: r.what.slice(0, 60) }], preferredWindow: at ? `call at ${new Intl.DateTimeFormat("en-IN", { timeZone: elder.tz, hour: "numeric", minute: "2-digit" }).format(at)}` : "today", callAfter: at?.toISOString(), requestedBy: "elder" });
        done.push(`🤖 ${r.what.slice(0, 70)} → ${errand.vendorName}, ${errand.status === "awaiting_approval" ? "waiting for your OK" : errand.status}${at ? ` (call at ${new Intl.DateTimeFormat("en-IN", { timeZone: elder.tz, hour: "numeric", minute: "2-digit" }).format(at)})` : ""}`);
      } else if (r.type === "message" && !used.has("message_family") && !used.has("send_family_message")) {
        const { scheduleRelay } = await import("./relays");
        const rr = await scheduleRelay(elder, { who: r.to ?? "primary", text: r.what, when: r.when, how: r.byCall ? "both" : "telegram", callId: call.callId });
        done.push(`💬 For ${rr.to.map((m) => m.name).join(", ")} at ${new Intl.DateTimeFormat("en-IN", { timeZone: elder.tz, hour: "numeric", minute: "2-digit" }).format(rr.at)}${r.byCall ? " (phone call)" : ""}: “${r.what.slice(0, 70)}”`);
      } else if (r.type === "need" && !used.has("add_need")) {
        const { addNeeds } = await import("./needs");
        await addNeeds(elder, [{ item: r.what.slice(0, 40) }], "voice");
        done.push(`🛒 Added to her list: ${r.what.slice(0, 40)}`);
      }
    } catch (err) {
      done.push(`⚠️ Couldn't set up: ${r.what.slice(0, 60)} (${(err as Error).message.slice(0, 60)})`);
    }
  }
  if (done.length) {
    const { createAlert } = await import("./alerts");
    await createAlert({
      elder, severity: "info", type: "automation",
      title: `${done.length} thing${done.length === 1 ? "" : "s"} ${elder.preferredName} asked for, now set up`,
      body: done.join("\n"),
      data: { callId: call.callId, source },
      telegramLines: ["Caught from the call transcript and set up automatically."],
    });
    emit("tool.called", elder.familyId, { tool: "safety_net", label: `🧲 After the call: ${done.length} request${done.length === 1 ? "" : "s"} set up` }, elder.elderId);
  }
  return done;
}
