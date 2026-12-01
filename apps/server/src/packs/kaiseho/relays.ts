import type { Elder, Member, Message } from "@kaiseho/shared";
import { ToolRejected } from "../../control/tiers";
import { redactPII } from "../../control/redact";
import { env } from "../../env";
import { emit } from "../../engine/events";
import { localDate, newId, nowIso } from "../../engine/ids";
import { sendTelegramMsg } from "../../engine/notify/telegram";
import { createCall, gatherTwiml, line } from "../../engine/twilio";
import { getRepo } from "../../repo";
import { localToUtc } from "./reminders";
import { card } from "./tgui";

/**
 * "Ravi se 3:15 pe baat karna, bolna 5 baje se pehle na aaye." Messages she asks KaiseHo to pass on,
 * now or at a time she chose, by Telegram, by a phone call to her child, or both. On the phone call,
 * her child can press 1 to be put straight through to her. Stored as messages (from_elder) with a
 * deliverAt, delivered by the automations ticker every minute, so nothing is lost on a restart.
 */
export type RelayHow = "telegram" | "call" | "both";

/** "15:15", "3:15 pm", "3:15" (afternoon if it's past), "now", "after this call" → a UTC Date. */
export function parseWhen(when: string | undefined, elder: Elder, now = new Date()): Date {
  const t = (when ?? "").trim().toLowerCase();
  if (!t || /^(now|abhi|turant|after this call|call ke baad|asap)$/.test(t)) return new Date(now.getTime() + 60_000);
  const m = t.match(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|baje)?/);
  if (!m) return new Date(now.getTime() + 60_000);
  let h = Number(m[1]); const min = Number(m[2] ?? 0);
  if (m[3] === "pm" && h < 12) h += 12;
  if (m[3] === "am" && h === 12) h = 0;
  const today = localDate(elder.tz, now);
  const hhmm = (hh: number) => `${String(hh).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  let at = localToUtc(`${today}T${hhmm(h)}:00`, elder.tz);
  // "3:15" said in the morning means 3:15 PM (people don't book electricians at 3 AM).
  if (!m[3] && h >= 1 && h <= 8 && at < now) at = localToUtc(`${today}T${hhmm(h + 12)}:00`, elder.tz);
  if (at < now) at = new Date(now.getTime() + 60_000); // a time that's already gone: send now
  return at;
}

const hmLocal = (tz: string, d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(d);

export async function scheduleRelay(elder: Elder, input: { who: "primary" | "secondary" | "all"; text: string; when?: string; how?: RelayHow; callId?: string }): Promise<{ message: Message; at: Date; to: Member[] }> {
  const repo = getRepo();
  const members = (await repo.listMembers(elder.familyId)).filter((m) => m.role === "primary" || m.role === "secondary");
  const to = input.who === "all" ? members : members.filter((m) => m.role === input.who);
  if (!to.length) throw new ToolRejected("no family member to send it to", "tell her you'll make sure the family hears it");
  const text = redactPII(input.text).slice(0, 400);
  if (text.length < 2) throw new ToolRejected("empty message");
  const at = parseWhen(input.when, elder);
  const message: Message = {
    elderId: elder.elderId, messageId: newId("msg"), direction: "from_elder", fromName: elder.preferredName, text,
    deliverAt: at.toISOString(), via: input.how ?? "telegram", toNames: to.map((m) => m.name), delivered: false, createdAt: nowIso(),
  };
  await repo.putMessage(message);
  emit("message.queued", elder.familyId, { message, label: `💬 ${elder.preferredName} → ${message.toNames!.join(", ")} at ${hmLocal(elder.tz, at)}${message.via !== "telegram" ? " (phone call)" : ""}: “${text.slice(0, 60)}”` }, elder.elderId);
  if (at.getTime() - Date.now() <= 90_000) await deliverRelay(elder, message);
  return { message, at, to };
}

/** Telegram card to each recipient, plus a phone call if she asked for one (press 1 = talk to her now). */
export async function deliverRelay(elder: Elder, m: Message): Promise<Message> {
  const repo = getRepo();
  const fresh = (await repo.getMessage(elder.elderId, m.messageId)) ?? m;
  if (fresh.delivered) return fresh;
  const members = (await repo.listMembers(elder.familyId)).filter((x) => (fresh.toNames ?? []).includes(x.name));
  const status: string[] = [];
  for (const mem of members) {
    if (fresh.via !== "call") {
      const chat = mem.telegramChatId ?? (mem.role === "primary" ? env.TELEGRAM_DEMO_CHAT_ID : undefined);
      const id = chat ? await sendTelegramMsg(chat, card({ icon: "💬", title: `${elder.preferredName} asked me to tell you`, sub: `${hmLocal(elder.tz, new Date())} · from her call`, quote: fresh.text, note: "Tap to call her, or reply and she'll hear it in her next call." }),
        [[{ text: `🤝 Talk to ${elder.preferredName} now`, callback_data: `lk:${elder.elderId}` }, { text: "💬 Reply", callback_data: `rp:${elder.elderId}` }]]) : null;
      status.push(`${mem.name}: telegram ${id !== null ? "sent" : "not linked"}`);
    }
    if (fresh.via !== "telegram" && mem.phone) {
      const prompt = await line(`Hello ${mem.name}, this is KaiseHo with a message from ${elder.preferredName}. She said: ${fresh.text}. Press 1 to talk to her now.`);
      const r = await createCall({ to: mem.phone, twiml: gatherTwiml({ prompt, action: `${env.PUBLIC_BASE_URL}/twilio/relay?${new URLSearchParams({ e: elder.elderId, m: mem.memberId })}` }) });
      status.push(`${mem.name}: call ${r.status}`);
    }
  }
  const done: Message = { ...fresh, delivered: true, deliveredAt: nowIso(), relayStatus: status.join(" · ") };
  await repo.putMessage(done);
  emit("message.queued", elder.familyId, { message: done, label: `✅ Delivered ${elder.preferredName}'s message to ${(done.toNames ?? []).join(", ")} (${done.relayStatus})` }, elder.elderId);
  return done;
}

/** Ticker: anything due and not yet delivered. */
export async function deliverDueRelays(now = new Date()): Promise<number> {
  const repo = getRepo();
  let n = 0;
  for (const elder of await repo.listAllElders()) {
    for (const m of await repo.listMessages(elder.elderId)) {
      if (m.direction === "from_elder" && !m.delivered && m.deliverAt && Date.parse(m.deliverAt) <= now.getTime()) { await deliverRelay(elder, m); n++; }
    }
  }
  return n;
}

export async function pendingRelays(elder: Elder) {
  return (await getRepo().listMessages(elder.elderId)).filter((m) => m.direction === "from_elder" && m.deliverAt && !m.delivered);
}
