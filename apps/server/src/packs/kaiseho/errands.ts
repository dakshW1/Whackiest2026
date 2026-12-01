import type { Elder, Errand, ErrandItem, ErrandOptions, ErrandStatus, Lang, Member, NeedCategory, Vendor, VendorKind, VendorRequest } from "@kaiseho/shared";
import { writeAudit } from "../../control/audit";
import { redactPII } from "../../control/redact";
import { ToolRejected } from "../../control/tiers";
import { elevenLabsReady, isPlaceholderPhone, placeOutboundCall } from "../../engine/calls";
import { emit } from "../../engine/events";
import { addDays, localDate, newId, nowIso } from "../../engine/ids";
import { automationEvent, errandCalendarButton } from "./automations";
import { editTelegram, escapeHtml as esc, type InlineButton } from "../../engine/notify/telegram";
import { cancel, every, scheduleAt } from "../../engine/scheduler";
import { env } from "../../env";
import { getRepo } from "../../repo";
import { alertHtml, createAlert, formatTelegram } from "./alerts";
import { addNeeds, claimNeed, completeNeed } from "./needs";
import { localToUtc } from "./reminders";

/**
 * Errands, "Ho Jayega" (docs/errands.md): KaiseHo phones one of her SAVED shops (gas agency,
 * chemist, kirana, repairs) to book something or ask a question, after a HUMAN family tap.
 *
 * Hard rules live here, not in a prompt:
 *  - it can only dial vendor.phone from the repo; no tool or route ever takes a phone number;
 *  - errands asked by Amma, Claude or the system wait for a human tap (Telegram / dashboard);
 *    a family member creating one themselves IS the approval; standing approvals never cover
 *    a shop's first errand;
 *  - the shop hears only an allow-list of facts (buildDisclosure), saved on the errand;
 *  - no money, ever: no payment details in or out; advance payment or a medicine substitute
 *    goes back to the family to decide.
 */

export const KIND_LABEL: Record<VendorKind, string> = { gas: "Gas agency", chemist: "Chemist", grocery: "Grocery store", repair: "Repairs", lab: "Lab", driver: "Driver", other: "Shop" };
export const KIND_ICON: Record<VendorKind, string> = { gas: "🔥", chemist: "💊", grocery: "🧺", repair: "🔧", lab: "🧪", driver: "🛺", other: "🏪" };
const KIND_NEED: Partial<Record<VendorKind, NeedCategory>> = { gas: "gas", chemist: "medicine", grocery: "groceries", repair: "repair" };
export const ERRAND_LIMITS = { perElderPerDay: 6, perVendorPerDay: 3, maxAttempts: 3, maxCallbacks: 2, approvalHours: 12, callTimeoutMin: 10, simDelayMs: 6000 };
const OPEN_DEFAULT = { open: "09:00", close: "20:00" };
const ACTIVE: ErrandStatus[] = ["awaiting_approval", "queued", "calling", "callback"];
export const isActive = (e: Errand) => ACTIVE.includes(e.status);
/** Anything a shop says: PII redaction plus UPI / payment IDs, which KaiseHo never keeps. */
const clean = (t: string) => redactPII(t).replace(/[\w.-]{2,}@[a-z][a-z0-9]+/gi, "[payment ID removed]");

const short = (v: { name: string } | { vendorName: string }) => ("name" in v ? v.name : v.vendorName).replace(/\s*\(.*\)\s*$/, "");
export const maskPhone = (p: string) => p.replace(/\d(?=\d{4})/g, "•");
export const maskRef = (r?: string) => (r ? `••${r.replace(/\W/g, "").slice(-2)}` : undefined);
const hm = (tz: string, d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
const dow = (tz: string, d: Date) => new Date(`${localDate(tz, d)}T00:00:00Z`).getUTCDay();
const plusMin = (hhmm: string, m: number) => { const [h, mm] = hhmm.split(":").map(Number); const t = h * 60 + mm + m; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };

/** "Thursday, 4 Dec, 10:00 am" for a local ISO slot. */
export function spokenLocal(localIso: string, tz: string): string {
  const d = localToUtc(`${localIso.slice(0, 16)}:00`, tz);
  return new Intl.DateTimeFormat("en-IN", { timeZone: tz, weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(d);
}

export function itemsText(e: Pick<Errand, "items" | "intent" | "question">): string {
  if (e.intent === "ask") return e.question ?? "a question";
  return e.items.map((i) => `${i.qty ? `${i.qty} × ` : ""}${i.name}${i.note ? ` (${i.note})` : ""}`).join(", ");
}

// ---------------------------------------------------------------- vendors

export function vendorForFamily(v: Vendor) {
  const { phone, customerRef, ...rest } = v;
  return { ...rest, phone: maskPhone(phone), customerRef: maskRef(customerRef) };
}

export async function vendorsFor(elder: Elder): Promise<Vendor[]> {
  return (await getRepo().listVendors(elder.familyId)).filter((v) => v.elderIds.includes(elder.elderId));
}

const PHONE_RE = /^\+?\d[\d\s-]{8,15}$/;
export async function addVendor(elder: Elder, input: { name: string; kind: VendorKind; phone: string; language?: Lang; hours?: Vendor["hours"]; customerRef?: string; notes?: string }, by: string): Promise<Vendor> {
  if (!PHONE_RE.test(input.phone)) throw new ToolRejected("that phone number doesn't look right", "use the shop's number with country code, e.g. +91 98450 12345");
  const ref = input.customerRef?.trim();
  // A shop reference (LPG consumer no.) is fine; anything shaped like Aadhaar or a card number is not.
  if (ref && (/^\d{12}$/.test(ref.replace(/\s/g, "")) || /^\d{13,19}$/.test(ref.replace(/[\s-]/g, "")))) {
    throw new ToolRejected("that looks like an ID or card number, which KaiseHo never stores", "only save the shop's own customer number (e.g. the LPG consumer number)");
  }
  const v: Vendor = {
    familyId: elder.familyId, vendorId: newId("vnd"), elderIds: [elder.elderId], name: input.name.trim().slice(0, 60), kind: input.kind,
    phone: input.phone.replace(/[\s-]/g, ""), language: input.language ?? elder.primaryLanguage, hours: input.hours, customerRef: ref?.slice(0, 24) || undefined,
    notes: input.notes ? redactPII(input.notes).slice(0, 300) : undefined, addedBy: by, createdAt: nowIso(), updatedAt: nowIso(),
  };
  await getRepo().putVendor(v);
  await writeAudit({ elderId: elder.elderId, actor: by, tool: "errand.add_vendor", tier: "T2", args: { name: v.name, kind: v.kind }, resultSummary: `🏪 Saved shop: ${v.name}`, ok: true });
  emit("errand.updated", elder.familyId, { label: `🏪 Saved a shop for ${elder.preferredName}: ${v.name}` }, elder.elderId);
  return v;
}

export async function updateVendor(elder: Elder, vendorId: string, patch: Partial<Pick<Vendor, "standing" | "hours" | "optedOut" | "notes" | "language" | "name" | "ivr" | "learned">>): Promise<Vendor> {
  const repo = getRepo();
  const v = await repo.getVendor(elder.familyId, vendorId);
  if (!v || !v.elderIds.includes(elder.elderId)) throw Object.assign(new ToolRejected("unknown shop"), { status: 404 });
  Object.assign(v, patch, { updatedAt: nowIso() });
  await repo.putVendor(v);
  return v;
}

async function findVendor(elder: Elder, input: { vendorId?: string; kind?: VendorKind }): Promise<Vendor> {
  const vendors = await vendorsFor(elder);
  const v = input.vendorId ? vendors.find((x) => x.vendorId === input.vendorId) : vendors.find((x) => x.kind === input.kind && !x.optedOut) ?? vendors.find((x) => x.kind === input.kind);
  if (!v) {
    throw new ToolRejected(
      input.vendorId ? "that shop isn't saved for her" : `no saved ${KIND_LABEL[input.kind ?? "other"].toLowerCase()} for ${elder.preferredName}`,
      "KaiseHo only calls shops the family saved. Add it first (list_vendors / add_vendor, or the Errands page).",
    );
  }
  return v;
}

// ---------------------------------------------------------------- hours

/** Rehearsals at midnight / tests: ERRAND_ANYTIME=true ignores shop hours (never on in production). */
const anytime = () => process.env.ERRAND_ANYTIME === "true";

export function hoursOf(v: Vendor) {
  if (anytime()) return { open: "00:00", close: "23:59", closedDays: [] as number[] };
  const open = (v.hours?.open ?? OPEN_DEFAULT.open) > OPEN_DEFAULT.open ? v.hours!.open : OPEN_DEFAULT.open;
  const close = (v.hours?.close ?? OPEN_DEFAULT.close) < OPEN_DEFAULT.close ? v.hours!.close : OPEN_DEFAULT.close;
  return { open, close, closedDays: v.hours?.closedDays ?? [] };
}

/** Within the shop's hours (and 09:00–20:00 for her), with 15 minutes to spare before closing. */
export function isOpenAt(v: Vendor, tz: string, at = new Date()): boolean {
  const h = hoursOf(v);
  const t = hm(tz, at);
  return !h.closedDays.includes(dow(tz, at)) && t >= h.open && t < plusMin(h.close, -15);
}

/** The next time the shop is open: now if it is, else 15 minutes after the next opening. */
export function nextOpening(v: Vendor, tz: string, from = new Date()): Date {
  if (isOpenAt(v, tz, from)) return from;
  const h = hoursOf(v);
  for (let i = 0; i < 9; i++) {
    const date = addDays(localDate(tz, from), i);
    const d = localToUtc(`${date}T${plusMin(h.open, 15)}:00`, tz);
    if (h.closedDays.includes(dow(tz, d))) continue;
    if (d.getTime() > from.getTime()) return d;
  }
  return new Date(from.getTime() + 86400_000);
}

// ---------------------------------------------------------------- disclosure (allow-list)

const PAYMENT_TEXT = { cash_on_delivery: "Cash on delivery; the family pays.", family_pays_vendor: "The family will pay the shop directly." } as const;
const shopName = (elder: Elder) => `${elder.name}${elder.gender === "female" ? " Amma" : elder.gender === "male" ? " ji" : ""}`;
const addressShort = (elder: Elder) => (elder.address && !elder.address.startsWith("(") ? elder.address : elder.city);

function intentGoal(e: Errand): string {
  const what = itemsText(e);
  if (e.intent === "ask") return `Ask this and get a clear answer: "${what}". Do not order anything.`;
  switch (e.kind) {
    case "gas": return "Book a gas cylinder refill for home delivery. Get the delivery day and time window, the price, and the booking number if they give one.";
    case "chemist": return `Order these medicines for home delivery: ${what}. They must have the exact names and strengths. Get the delivery time and the total price.`;
    case "grocery": return `Order these for home delivery: ${what}. Get the delivery time and the total.`;
    case "repair": return `Book a visit to fix: ${what}. Get the day and time they'll come and their visiting charge.`;
    case "lab": return `Book a home sample collection for: ${what}. Get the date, time and price, and whether she must be fasting.`;
    case "driver": return `Ask if they can take her: ${what}. Agree the pick-up time and the fare.`;
    default: return `Arrange: ${what}. Get when and how much.`;
  }
}

/**
 * The first thing the shop hears: who is calling (an AI, from KaiseHo) and a check that this IS the
 * shop. Her name, address and the order come only after they confirm (see the errands prompt), so a
 * wrong number never hears anything about her.
 */
export function openingLine(_e: Errand, _elder: Elder, v: Vendor): string {
  const shop = short(v);
  if (v.language === "hi") return `नमस्ते! मैं KaiseHo की तरफ़ से एक AI सहायक बोल रहा हूँ। क्या यह ${shop} है?`;
  // Kannada shops: a Kannada greeting, then clear English (the agent switches the moment they reply in Kannada).
  if (v.language === "kn") return `Namaskara! This is an AI assistant calling from KaiseHo. Am I speaking with ${shop}?`;
  return `Hello! This is an AI assistant calling from KaiseHo. Am I speaking with ${shop}?`;
}

/** What she's calling about, said right after the shop confirms who they are. */
function introLine(e: Errand, elder: Elder, v: Vendor): string {
  const who = shopName(elder);
  const ask = e.intent === "ask" ? "I'd like to ask you something, please." : e.kind === "gas" ? "I'd like to book a gas cylinder refill, please." : e.kind === "repair" ? "I'd like to book a repair visit, please." : "I'd like to place an order for home delivery, please.";
  if (v.language === "hi") {
    const askHi = e.intent === "ask" ? "एक बात पूछनी थी।" : e.kind === "gas" ? "एक गैस सिलेंडर बुक करना है।" : e.kind === "repair" ? "घर पर एक रिपेयर का काम है।" : "घर पर कुछ सामान मंगवाना है।";
    return `मैं ${who} जी की तरफ़ से बात कर रहा हूँ, ${addressShort(elder)} से। ${askHi}`;
  }
  return `I'm calling for ${who} at ${addressShort(elder)}. ${ask}`;
}

/** Everything the shop agent knows about this shop: the family's note plus what it learned on earlier calls. */
export function shopNotes(v: Vendor): string {
  const bits: string[] = [];
  if (v.notes) bits.push(v.notes);
  if (v.learned?.contactName) bits.push(`The person who usually answers: ${v.learned.contactName}`);
  for (const f of (v.learned?.facts ?? []).slice(-5)) bits.push(f.text);
  return bits.length ? bits.join(" · ") : "none";
}

const memberName = (members: Member[], id?: string) => members.find((m) => m.memberId === id);

export function buildDisclosure(e: Errand, elder: Elder, v: Vendor, lastPrice?: number, today = localDate(elder.tz), ctx: { members?: Member[]; firstTime?: boolean } = {}): { vars: Record<string, string>; disclosed: string[] } {
  const members = ctx.members ?? [];
  const o: ErrandOptions = e.options ?? {};
  const handoff = memberName(members, o.connectMemberId);
  const share = memberName(members, o.shareMemberId);
  const disclosed = [`Name: ${shopName(elder)}`, `Address: ${addressShort(elder)}`, e.intent === "ask" ? `Question: ${itemsText(e)}` : `Order: ${itemsText(e)}`];
  if (v.customerRef && e.kind === "gas") disclosed.push(`Consumer no. ${maskRef(v.customerRef)}`);
  if (e.intent === "order") disclosed.push(`Payment: ${e.payment === "cash_on_delivery" ? "cash on delivery" : "family pays the shop"}`);
  if (e.instructions) disclosed.push(`Family's note: ${e.instructions}`);
  if (share?.phone) disclosed.push(`${share.name}'s phone, for delivery (the family allowed it)`);
  const goalExtras = [o.earliest ? "Ask for the earliest slot they have." : "", o.askName ? "Ask the name of the person you're speaking to, politely, for next time." : ""].filter(Boolean).join(" ");
  return {
    disclosed,
    vars: {
      errand_id: e.errandId, elder_id: elder.elderId, elder_name: shopName(elder), address_short: addressShort(elder),
      vendor_name: v.name, shop_short: short(v), kind: KIND_LABEL[v.kind].toLowerCase(), intent: e.intent, intent_goal: [intentGoal(e), goalExtras].filter(Boolean).join(" "),
      items_text: e.intent === "order" ? itemsText(e) : "none", question: e.question ?? "none",
      preferred_window: e.preferredWindow ?? "whenever suits them, ideally within a day or two",
      customer_ref: v.customerRef && e.kind === "gas" ? v.customerRef : "none",
      payment_text: e.intent === "order" ? PAYMENT_TEXT[e.payment] : "none",
      contact_text: share?.phone
        ? `If they need a number to call before coming, give ${share.name}'s number (${share.relation}): ${share.phone}. Say it slowly, in pairs of digits, and repeat it once. Give no other number.`
        : "Do not give out any phone number. If they need one, say the family will call them back.",
      last_price_text: lastPrice ? `about ₹${lastPrice}` : "unknown",
      today_local: new Intl.DateTimeFormat("en-IN", { timeZone: elder.tz, weekday: "long", day: "numeric", month: "long" }).format(localToUtc(`${today}T12:00:00`, elder.tz)),
      today_iso: today,
      first_line: openingLine(e, elder, v),
      intro_line: introLine(e, elder, v),
      first_time: ctx.firstTime ? "yes" : "no",
      shop_notes: shopNotes(v),
      ivr_hint: v.ivr ?? "none",
      family_instructions: e.instructions ?? "none",
      price_limit: o.maxPrice ? `₹${o.maxPrice}` : "none",
      handoff_name: handoff?.phone ? `${handoff.name} (${handoff.relation})` : "none",
      handoff_phone: handoff?.phone ?? "none",
    },
  };
}

// ---------------------------------------------------------------- shop memory

/**
 * The errands agent writes down what it learns ("ask for Ramesh", "deliveries only after 11",
 * "press 2 for bookings") so the next call is smarter. Redacted, capped, de-duplicated.
 */
export async function noteShopFact(elder: Elder, errandId: string, input: { contactName?: string; fact?: string; ivr?: string }): Promise<Vendor> {
  const repo = getRepo();
  const e = await callingErrand(elder, errandId);
  const v = await repo.getVendor(elder.familyId, e.vendorId);
  if (!v) throw new ToolRejected("that shop isn't saved any more");
  const learned = v.learned ?? { facts: [] };
  const name = input.contactName ? clean(input.contactName).replace(/[^\p{L}\s.'-]/gu, "").trim().slice(0, 30) : "";
  if (name.length >= 2) learned.contactName = name;
  const fact = input.fact ? clean(input.fact).replace(/\s+/g, " ").trim().slice(0, 120) : "";
  if (fact.length >= 4 && !learned.facts.some((f) => f.text.toLowerCase() === fact.toLowerCase())) learned.facts = [...learned.facts, { text: fact, at: nowIso() }].slice(-8);
  if (input.ivr) v.ivr = clean(input.ivr).slice(0, 120);
  v.learned = learned;
  v.updatedAt = nowIso();
  await repo.putVendor(v);
  emit("errand.updated", elder.familyId, { errandId, label: `🧠 KaiseHo learned about ${short(v)}: ${[name && `ask for ${name}`, fact, input.ivr && "phone menu path"].filter(Boolean).join(" · ")}` }, elder.elderId);
  return v;
}

// ---------------------------------------------------------------- price watch

const itemsKey = (e: Errand) => e.items.map((i) => i.name.toLowerCase().trim()).sort().join("|");
async function pastPrices(elder: Elder, e: Errand): Promise<number[]> {
  return (await getRepo().listErrands(elder.elderId))
    .filter((x) => x.errandId !== e.errandId && x.outcome?.price && (x.status === "booked" || x.status === "delivered") && x.kind === e.kind && (e.kind === "gas" || itemsKey(x) === itemsKey(e)))
    .slice(0, 3).map((x) => x.outcome!.price!);
}
export function priceFlagFor(price: number | undefined, past: number[]): string | undefined {
  if (!price || !past.length) return undefined;
  const sorted = [...past].sort((a, b) => a - b);
  const usual = sorted[Math.floor(sorted.length / 2)];
  const pct = Math.round(((price - usual) / usual) * 100);
  return pct > 15 ? `₹${price} quoted vs ₹${usual} last time (+${pct}%)` : undefined;
}

// ---------------------------------------------------------------- cards (Telegram + dashboard alert)

const RESULT_LABEL: Partial<Record<ErrandStatus, string>> = { booked: "Booked", answered: "Answered", delivered: "Delivered", cancelled: "Cancelled", failed: "Couldn't reach them", unavailable: "Not available", needs_family: "Needs you" };

function whoAsked(e: Errand, elder: Elder): string {
  if (e.requestedBy === "elder") return `Asked by ${elder.preferredName} in her call`;
  if (e.requestedBy === "system") return "A follow-up KaiseHo set up";
  if (e.requestedBy.startsWith("claude:")) return `Asked via Claude`;
  return "Added by the family";
}

export async function cardParts(e: Errand, elder: Elder): Promise<{ title: string; body: string; lines: string[]; buttons: InlineButton[][] }> {
  const n = elder.preferredName;
  const icon = KIND_ICON[e.kind];
  const what = itemsText(e);
  const vendor = short(e);
  const id = e.errandId;
  const lines: string[] = [];
  let buttons: InlineButton[][] = [];
  let title = "", body = "";
  switch (e.status) {
    case "awaiting_approval": {
      title = `Errand for ${n}: needs a yes`;
      const past = await pastPrices(elder, e);
      body = `${icon} ${e.intent === "ask" ? `Ask ${e.vendorName}: “${what}”` : `${what} · ${e.vendorName}`}\n${whoAsked(e, elder)}${e.intent === "order" ? `\nPays: ${e.payment === "cash_on_delivery" ? "cash on delivery" : "the family pays the shop"}${past[0] ? ` (₹${past[0]} last time)` : ""}` : ""}`;
      lines.push(`KaiseHo will share: ${e.disclosed.join(" · ")}`, "It never pays anything and never shares payment details.");
      buttons = [[{ text: "✅ Go ahead", callback_data: `ea:${id}` }, { text: "✖ Not now", callback_data: `ex:${id}` }], [{ text: "☎️ I'll call them myself", callback_data: `em:${id}` }]];
      break;
    }
    case "queued":
      title = `Errand: ${e.intent === "ask" ? `asking ${vendor}` : what}`;
      body = `⏳ KaiseHo will call ${e.vendorName} ${e.nextAttemptAt && Date.parse(e.nextAttemptAt) - Date.now() > 90_000 ? `at ${new Intl.DateTimeFormat("en-IN", { timeZone: elder.tz, weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(e.nextAttemptAt))} (when they're open)` : "in a moment"}.${e.approvedBy ? `\nApproved by ${e.approvedBy.replace(/^standing:.*/, "a standing OK")}.` : ""}`;
      buttons = [[{ text: "✖ Cancel", callback_data: `ex:${id}` }]];
      break;
    case "calling":
      title = `Calling ${vendor}…`;
      body = `📞 KaiseHo is on the phone with ${e.vendorName}${e.callMode === "simulated" ? " (simulated call)" : ""}.\n${icon} ${what}`;
      break;
    case "callback":
      title = `${vendor} asked to call back`;
      body = `🔁 ${e.outcome?.summary ?? "They asked KaiseHo to call back later."}${e.nextAttemptAt ? `\nKaiseHo will call again ${new Intl.DateTimeFormat("en-IN", { timeZone: elder.tz, weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(e.nextAttemptAt))}.` : ""}`;
      buttons = [[{ text: "✖ Cancel", callback_data: `ex:${id}` }, { text: "☎️ I'll call them", callback_data: `em:${id}` }]];
      break;
    case "booked": {
      title = `Booked: ${e.kind === "gas" ? "gas cylinder" : what}`;
      const o = e.outcome ?? { summary: "" };
      body = [`✅ ${e.vendorName}${o.etaSpoken ? ` · ${o.etaSpoken}` : ""}`, [o.reference && `ref ${o.reference}`, o.price && `₹${o.price}${e.payment === "cash_on_delivery" ? " cash on delivery" : ""}`, e.approvedBy && `approved by ${e.approvedBy.replace(/^standing:.*/, "a standing OK")}`].filter(Boolean).join(" · "), `${n} hears it in her next call${e.kind === "gas" ? ", with a reminder to give the delivery code only at her door" : ""}.`].filter(Boolean).join("\n");
      if (e.priceFlag) lines.push(`💸 ${e.priceFlag}`);
      if (o.vendorRequests?.some((r) => r.kind === "prescription_needed")) lines.push("📄 They'll want to see the prescription at delivery.");
      buttons = [[{ text: "📦 It arrived", callback_data: `ed:${id}` }, { text: "📝 What was said", callback_data: `et:${id}` }]];
      { const cal = errandCalendarButton(elder, e); if (cal) buttons.push([cal]); }
      break;
    }
    case "answered":
      title = `${vendor} answered`;
      body = `💬 “${e.question}”\n➜ ${e.outcome?.answer ?? ""}`;
      buttons = [[{ text: "📝 What was said", callback_data: `et:${id}` }]];
      break;
    case "unavailable":
    case "needs_family":
    case "failed": {
      title = e.status === "failed" ? `Couldn't reach ${vendor}` : `${vendor}: ${e.status === "unavailable" ? "not available" : "needs your decision"}`;
      body = `⚠️ ${e.outcome?.summary ?? ""}`;
      if (e.outcome?.substituteOffered) lines.push(`They offered: ${e.outcome.substituteOffered}. KaiseHo did not accept it. Check with her doctor if unsure.`);
      const others = (await vendorsFor(elder)).filter((v) => v.kind === e.kind && v.vendorId !== e.vendorId && !v.optedOut).slice(0, 2);
      buttons = [
        ...(e.outcome?.substituteOffered ? [[{ text: "✅ OK the substitute", callback_data: `es:${id}` }]] : []),
        ...others.map((v) => [{ text: `🔁 Try ${short(v)}`.slice(0, 60), callback_data: `ev:${id}:${v.vendorId}` }]),
        [...(e.status === "failed" ? [{ text: "🔁 Try again", callback_data: `er:${id}` }] : []), { text: "☎️ I'll handle it", callback_data: `em:${id}` }],
      ];
      break;
    }
    case "delivered":
      title = `Delivered: ${e.kind === "gas" ? "gas cylinder" : what}`;
      body = `📦 From ${e.vendorName}${e.outcome?.price ? ` · ₹${e.outcome.price}` : ""}. ${e.deliveredConfirmedBy === "elder" ? `${n} confirmed it in her call.` : "Marked by the family."}`;
      break;
    case "cancelled":
      title = `Errand cancelled: ${e.intent === "ask" ? `ask ${vendor}` : what}`;
      body = `✖ ${e.outcome?.summary ?? "Cancelled."}`;
      break;
  }
  return { title, body, lines, buttons };
}

/** Edits every Telegram copy of every card for this errand, and keeps the dashboard alert in sync. */
export async function refreshErrandCards(e: Errand, elder: Elder): Promise<void> {
  const repo = getRepo();
  const parts = await cardParts(e, elder);
  for (const alertId of e.alertIds ?? []) {
    const a = await repo.getAlert(alertId);
    if (!a) continue;
    a.title = parts.title;
    a.body = parts.body;
    const terminal = !isActive(e) && e.status !== "needs_family" && e.status !== "unavailable" && e.status !== "failed";
    if (terminal && a.status === "open") { a.status = "acked"; a.ackedAt = nowIso(); a.ackedBy = a.ackedBy ?? "errand"; }
    await repo.putAlert(a);
    const html = formatTelegram(a, elder, parts.lines);
    alertHtml.set(a.alertId, html);
    for (const copy of a.telegram ?? []) await editTelegram(copy.chatId, copy.messageId, html, parts.buttons).catch(() => false);
  }
}

async function postCard(e: Errand, elder: Elder, severity: "info" | "watch" = "info"): Promise<void> {
  const parts = await cardParts(e, elder);
  const a = await createAlert({ elder, severity, type: "errand", title: parts.title, body: parts.body, telegramLines: parts.lines, buttons: parts.buttons, data: { errandId: e.errandId } });
  e.alertIds = [...(e.alertIds ?? []), a.alertId];
}

// ---------------------------------------------------------------- lifecycle

async function save(e: Errand, elder: Elder, label?: string): Promise<Errand> {
  e.updatedAt = nowIso();
  await getRepo().putErrand(e);
  emit("errand.updated", elder.familyId, { errand: e, label: label ?? `${KIND_ICON[e.kind]} ${short(e)}: ${RESULT_LABEL[e.status] ?? e.status.replace(/_/g, " ")}` }, elder.elderId);
  return e;
}

async function getOrThrow(elder: Elder, errandId: string): Promise<Errand> {
  const e = await getRepo().getErrand(elder.elderId, errandId);
  if (!e) throw Object.assign(new ToolRejected("unknown errand"), { status: 404 });
  return e;
}

function isHuman(requestedBy: string) { return requestedBy.startsWith("family:"); }

export interface CreateErrandInput {
  vendorId?: string;
  kind?: VendorKind;
  intent: "order" | "ask";
  items?: ErrandItem[];
  question?: string;
  needIds?: string[];
  preferredWindow?: string;
  payment?: Errand["payment"];
  /** "elder" | "family:<memberId>" (dashboard/Telegram: a human) | "claude:<memberId>" | "system" */
  requestedBy: string;
  /** Display name of the human creating it (their tap is the approval). */
  byName?: string;
  /** Follow-ups KaiseHo creates itself (e.g. "where is the delivery?") are pre-approved. */
  preApproved?: string;
  /** Automations on a demo server: never auto-dial, always wait for a family tap. */
  noDial?: boolean;
  /** UTC ISO: don't call the shop before this (she asked for a time). */
  callAfter?: string;
  /** The family's (or her) own words for the shop agent. */
  instructions?: string;
  options?: ErrandOptions;
}

/** Family instructions: her privacy rules still apply (no OTPs, account numbers, Aadhaar…). */
const cleanInstructions = (t?: string) => (t ? clean(t).replace(/\s+/g, " ").trim().slice(0, 500) || undefined : undefined);

async function cleanOptions(elder: Elder, o?: ErrandOptions): Promise<ErrandOptions | undefined> {
  if (!o) return undefined;
  const members = await getRepo().listMembers(elder.familyId);
  const withPhone = (id?: string) => (id && members.some((m) => m.memberId === id && m.phone) ? id : undefined);
  const out: ErrandOptions = {
    connectMemberId: withPhone(o.connectMemberId), shareMemberId: withPhone(o.shareMemberId),
    maxPrice: o.maxPrice && o.maxPrice > 0 ? Math.min(200000, Math.round(o.maxPrice)) : undefined,
    earliest: o.earliest || undefined, askName: o.askName || undefined,
  };
  return Object.values(out).some((x) => x !== undefined) ? out : undefined;
}

export async function createErrand(elder: Elder, input: CreateErrandInput): Promise<{ errand: Errand; merged: boolean }> {
  const repo = getRepo();
  const v = await findVendor(elder, input);
  const items: ErrandItem[] = (input.items ?? []).slice(0, 8).map((i) => ({ name: redactPII(i.name).trim().slice(0, 60), qty: i.qty ? redactPII(i.qty).slice(0, 20) : undefined, note: i.note ? redactPII(i.note).slice(0, 60) : undefined })).filter((i) => i.name.length >= 2);
  if (input.intent === "order" && !items.length) {
    if (v.kind === "gas") items.push({ name: "Gas cylinder refill", qty: "1" });
    else throw new ToolRejected("what should KaiseHo order?", "list at least one item");
  }
  const question = input.question ? redactPII(input.question).trim().slice(0, 140) : undefined;
  if (input.intent === "ask" && (!question || question.length < 5)) throw new ToolRejected("what should KaiseHo ask?", "give the question in one sentence");

  // Batching: one active order per shop; new items join the one still waiting to be called.
  const mine = await repo.listErrands(elder.elderId);
  const waiting = mine.find((x) => x.vendorId === v.vendorId && x.intent === "order" && input.intent === "order" && (x.status === "awaiting_approval" || x.status === "queued"));
  if (waiting) {
    for (const i of items) if (!waiting.items.some((w) => w.name.toLowerCase() === i.name.toLowerCase())) waiting.items.push(i);
    waiting.needIds = [...new Set([...(waiting.needIds ?? []), ...(input.needIds ?? [])])];
    waiting.disclosed = buildDisclosure(waiting, elder, v).disclosed;
    await save(waiting, elder, `${KIND_ICON[v.kind]} Added to the ${short(v)} order: ${items.map((i) => i.name).join(", ")}`);
    const extra = cleanInstructions(input.instructions);
    if (extra) waiting.instructions = cleanInstructions([waiting.instructions, extra].filter(Boolean).join(" · "));
    const opts = await cleanOptions(elder, input.options);
    if (opts) waiting.options = { ...waiting.options, ...opts };
    // A family member asking for the same shop IS a yes for the order already waiting on one.
    if (waiting.status === "awaiting_approval" && isHuman(input.requestedBy)) return { errand: await approveErrand(elder, waiting.errandId, input.byName ?? input.requestedBy, input.requestedBy), merged: true };
    await refreshErrandCards(waiting, elder);
    return { errand: waiting, merged: true };
  }

  const e: Errand = {
    elderId: elder.elderId, familyId: elder.familyId, errandId: newId("err"), vendorId: v.vendorId, vendorName: v.name, kind: v.kind, intent: input.intent,
    items: input.intent === "order" ? items : [], question: input.intent === "ask" ? question : undefined, preferredWindow: input.preferredWindow ? redactPII(input.preferredWindow).slice(0, 60) : undefined,
    payment: input.payment ?? "cash_on_delivery", requestedBy: input.requestedBy, status: "awaiting_approval", attempts: [], disclosed: [], createdAt: nowIso(), updatedAt: nowIso(),
    callAfter: input.callAfter,
    instructions: cleanInstructions(input.instructions),
    options: await cleanOptions(elder, input.options),
  };

  // Link it to her household list (or add it there, so every sibling sees it).
  if (e.intent === "order") {
    const cat = KIND_NEED[v.kind];
    const open = (await repo.listNeeds(elder.elderId)).filter((n) => n.status === "open");
    let linked = input.needIds?.length ? open.filter((n) => input.needIds!.includes(n.needId)) : cat ? open.filter((n) => n.category === cat) : [];
    if (!linked.length && cat) {
      await addNeeds(elder, [{ item: v.kind === "gas" ? "Gas cylinder" : items.map((i) => i.name).join(", ").slice(0, 60), category: cat }], "family");
      linked = (await repo.listNeeds(elder.elderId)).filter((n) => n.status === "open" && n.category === cat).slice(0, 1);
    }
    e.needIds = linked.map((n) => n.needId);
  }
  e.disclosed = buildDisclosure(e, elder, v).disclosed;

  // Who approves: a family member creating it IS the approval; a standing OK covers routine
  // errands to a shop that has served her before; everything else waits for a human tap.
  const servedBefore = mine.some((x) => x.vendorId === v.vendorId && (x.status === "booked" || x.status === "delivered" || x.status === "answered"));
  const monthStart = `${localDate(elder.tz).slice(0, 7)}-01`;
  const standingUsed = mine.filter((x) => x.vendorId === v.vendorId && x.approvedBy?.startsWith("standing:") && localDate(elder.tz, new Date(x.createdAt)) >= monthStart).length;
  if (v.optedOut) {
    e.status = "needs_family";
    e.outcome = { summary: `${v.name} asked not to get AI calls, so this one needs a person. Here's what to say: “I'm calling for ${shopName(elder)}, ${addressShort(elder)}. ${e.intent === "ask" ? question : `Please send ${itemsText(e)}`}, cash on delivery.”` };
  } else if (input.preApproved) {
    e.status = "queued"; e.approvedBy = input.preApproved;
  } else if (isHuman(input.requestedBy)) {
    e.status = "queued"; e.approvedBy = input.byName ?? input.requestedBy;
  } else if (!input.noDial && v.standing?.autoApprove && servedBefore && standingUsed < v.standing.maxPerMonth) {
    e.status = "queued"; e.approvedBy = `standing:${v.vendorId}`;
  }

  await save(e, elder, `${KIND_ICON[v.kind]} Errand ${e.status === "awaiting_approval" ? "waiting for a family OK" : "created"}: ${e.intent === "ask" ? `ask ${short(v)}` : `${itemsText(e)} from ${short(v)}`}`);
  await writeAudit({ elderId: elder.elderId, actor: input.requestedBy, tool: "errand.create", tier: "T2", args: { vendor: v.name, intent: e.intent, items: itemsText(e) }, resultSummary: `${e.errandId}: ${e.status}${e.approvedBy ? ` (approved by ${e.approvedBy})` : ""}`, ok: true });
  await postCard(e, elder, e.status === "needs_family" ? "watch" : "info");
  await getRepo().putErrand(e);
  if (e.status === "queued") await queue(e, elder);
  return { errand: e, merged: false };
}

export async function approveErrand(elder: Elder, errandId: string, byName: string, actor = `family:${byName}`): Promise<Errand> {
  const e = await getOrThrow(elder, errandId);
  if (e.status !== "awaiting_approval") return e;
  e.status = "queued";
  e.approvedBy = byName;
  await save(e, elder, `✅ ${byName} approved: ${e.intent === "ask" ? `ask ${short(e)}` : `${itemsText(e)} from ${short(e)}`}`);
  await writeAudit({ elderId: elder.elderId, actor, tool: "errand.approve", tier: "T2", args: { errandId }, resultSummary: `approved by ${byName}`, ok: true });
  await queue(e, elder);
  return e;
}

export async function cancelErrand(elder: Elder, errandId: string, byName: string, reason?: string): Promise<Errand> {
  const e = await getOrThrow(elder, errandId);
  if (e.status === "calling") throw new ToolRejected("KaiseHo is on the phone with the shop right now", "try again in a minute");
  if (!isActive(e) && e.status !== "needs_family" && e.status !== "unavailable" && e.status !== "failed") return e;
  cancel(`errand-${e.errandId}`);
  e.status = "cancelled";
  e.nextAttemptAt = undefined;
  e.outcome = { ...(e.outcome ?? {}), summary: reason ?? `Cancelled by ${byName}.` };
  await save(e, elder);
  await refreshErrandCards(e, elder);
  return e;
}

/** "☎️ I'll call them myself": the family takes over; returns the shop's number for them. */
export async function takeOver(elder: Elder, errandId: string, byName: string): Promise<{ errand: Errand; phone: string; script: string }> {
  const cur = await getOrThrow(elder, errandId);
  const e = await cancelErrand(elder, errandId, byName, `${byName} is calling ${short(cur)} themselves.`);
  const v = await getRepo().getVendor(elder.familyId, e.vendorId);
  return { errand: e, phone: v?.phone ?? "", script: `“I'm calling for ${shopName(elder)}, ${addressShort(elder)}. ${e.intent === "ask" ? e.question : `Please send ${itemsText(e)}, cash on delivery`}.”` };
}

async function dialsToday(elder: Elder, vendorId?: string): Promise<number> {
  const today = localDate(elder.tz);
  return (await getRepo().listErrands(elder.elderId))
    .filter((x) => !vendorId || x.vendorId === vendorId)
    .flatMap((x) => x.attempts).filter((a) => localDate(elder.tz, new Date(a.at)) === today).length;
}

/** Schedule the call: now if the shop is open and daily limits allow, else at the next opening. */
async function queue(e: Errand, elder: Elder, at?: Date): Promise<void> {
  const repo = getRepo();
  const v = await repo.getVendor(elder.familyId, e.vendorId);
  if (!v) return;
  // Her own time wins ("call him at 3:15"), unless it has already passed.
  const asked = e.callAfter && Date.parse(e.callAfter) > Date.now() ? new Date(e.callAfter) : undefined;
  let when = at && asked ? (at > asked ? at : asked) : at ?? asked ?? new Date();
  if ((await dialsToday(elder)) >= ERRAND_LIMITS.perElderPerDay || (await dialsToday(elder, v.vendorId)) >= ERRAND_LIMITS.perVendorPerDay) {
    when = nextOpening(v, elder.tz, localToUtc(`${addDays(localDate(elder.tz), 1)}T00:00:00`, elder.tz));
  }
  when = nextOpening(v, elder.tz, when);
  const soon = when.getTime() - Date.now() < 60_000;
  e.nextAttemptAt = when.toISOString();
  await repo.putErrand(e);
  await refreshErrandCards(e, elder);
  scheduleAt(`errand-${e.errandId}`, soon ? new Date(Date.now() + 1200) : when, async () => { await dialErrand(elder.elderId, e.errandId); });
}

/** Places the call (live via the errands agent, or a labelled simulation). */
export async function dialErrand(elderId: string, errandId: string, opts: { simulated?: boolean } = {}): Promise<Errand | undefined> {
  const repo = getRepo();
  const elder = await repo.getElder(elderId);
  const e = elder ? await repo.getErrand(elderId, errandId) : undefined;
  if (!elder || !e || (e.status !== "queued" && e.status !== "callback")) return e;
  const v = await repo.getVendor(elder.familyId, e.vendorId);
  if (!v) { await finish(e, elder, "failed", { summary: "The shop was removed from her list." }); return e; }
  if (!isOpenAt(v, elder.tz)) { await queue(e, elder); return e; }

  const past = await pastPrices(elder, e);
  const members = await repo.listMembers(elder.familyId);
  const firstTime = !(await repo.listErrands(elder.elderId)).some((x) => x.vendorId === v.vendorId && x.errandId !== e.errandId && (x.status === "booked" || x.status === "delivered" || x.status === "answered"));
  const { vars, disclosed } = buildDisclosure(e, elder, v, past[0], undefined, { members, firstTime });
  const live = Boolean(elevenLabsReady(env.ELEVENLABS_ERRAND_AGENT_ID) && !isPlaceholderPhone(v.phone) && !opts.simulated);
  e.status = "calling";
  e.callMode = live ? "live" : "simulated";
  e.disclosed = disclosed;
  e.nextAttemptAt = undefined;
  e.attempts.push({ at: nowIso(), result: "dialling" });
  await save(e, elder, `📞 KaiseHo is calling ${v.name}${live ? "" : " (simulated)"}`);
  await writeAudit({ elderId, actor: "errand-agent", tool: "errand.dial", tier: "T2", args: { vendor: v.name, shared: disclosed }, resultSummary: `${live ? "live" : "simulated"} call to ${v.name}`, ok: true });
  await refreshErrandCards(e, elder);

  // Safety net: if no outcome arrives (dropped call, no webhook), resolve it.
  scheduleAt(`errand-timeout-${e.errandId}`, new Date(Date.now() + ERRAND_LIMITS.callTimeoutMin * 60_000), () => resolveSilentCall(elderId, errandId, "The call ended without a clear answer."));

  if (live) {
    try {
      const r = await placeOutboundCall({ agentId: env.ELEVENLABS_ERRAND_AGENT_ID!, toNumber: v.phone, dynamicVariables: vars });
      const cur = (await repo.getErrand(elderId, errandId)) ?? e;
      const last = cur.attempts.at(-1);
      if (last && r.conversationId) last.conversationId = r.conversationId;
      await repo.putErrand(cur);
    } catch (err) {
      await recordNoAnswer(elder, errandId, `the call didn't go through (${(err as Error).message.slice(0, 60)})`);
    }
  } else {
    scheduleAt(`errand-sim-${e.errandId}`, new Date(Date.now() + ERRAND_LIMITS.simDelayMs), () => simulateShop(elderId, errandId));
  }
  return e;
}

/** The labelled simulation: a polite shopkeeper who has it in stock. */
export async function simulateShop(elderId: string, errandId: string): Promise<void> {
  const repo = getRepo();
  const elder = await repo.getElder(elderId);
  const e = elder ? await repo.getErrand(elderId, errandId) : undefined;
  if (!elder || !e || e.status !== "calling") return;
  const today = localDate(elder.tz);
  const nextWorkday = (n: number) => { let d = addDays(today, n); if (new Date(`${d}T00:00:00Z`).getUTCDay() === 0) d = addDays(d, 1); return d; };
  if (e.intent === "ask") {
    await recordAnswered(elder, errandId, e.kind === "chemist" ? "Yes, it's in stock. They can deliver by 6 PM today, cash on delivery. (simulated call)" : "Yes. They said they can help, just call before coming. (simulated call)");
    return;
  }
  const past = await pastPrices(elder, e);
  const plan: Record<VendorKind, { day: string; time: string; text: string; price?: number }> = {
    gas: { day: nextWorkday(2), time: "10:00", text: "10 AM–1 PM", price: past[0] ?? 905 },
    chemist: { day: hm(elder.tz, new Date()) < "16:00" ? today : addDays(today, 1), time: "18:00", text: "by 6 PM", price: past[0] },
    grocery: { day: today, time: "17:00", text: "this evening, by 5 PM" },
    repair: { day: nextWorkday(1), time: "11:00", text: "around 11 AM (visiting charge ₹200)", price: 200 },
    lab: { day: nextWorkday(1), time: "07:00", text: "7 AM home collection" },
    driver: { day: nextWorkday(1), time: "10:00", text: "10 AM pick-up" },
    other: { day: nextWorkday(1), time: "11:00", text: "tomorrow" },
  };
  const p = plan[e.kind];
  await recordBooked(elder, errandId, { etaLocalIso: `${p.day}T${p.time}`, etaText: p.text, price: p.price, reference: e.kind === "gas" ? String(4000 + Math.floor(Math.random() * 999)) : undefined, notes: "simulated call" });
}

async function finish(e: Errand, elder: Elder, status: ErrandStatus, outcome: Partial<NonNullable<Errand["outcome"]>> & { summary: string }, opts: { newCard?: boolean } = {}): Promise<Errand> {
  cancel(`errand-timeout-${e.errandId}`);
  cancel(`errand-sim-${e.errandId}`);
  e.status = status;
  e.outcome = { ...(e.outcome ?? {}), ...outcome };
  const last = e.attempts.at(-1);
  if (last && last.result === "dialling") last.result = status;
  await save(e, elder);
  await refreshErrandCards(e, elder);
  if (opts.newCard) { await postCard(e, elder, "watch"); await getRepo().putErrand(e); }
  return e;
}

/** Only the errand being called right now can be resolved by the errands agent. */
export async function callingErrand(elder: Elder, errandId: string): Promise<Errand> {
  const e = await getRepo().getErrand(elder.elderId, errandId);
  if (!e || e.status !== "calling") throw new ToolRejected("this errand is not being called right now");
  return e;
}

export async function recordBooked(elder: Elder, errandId: string, o: { etaLocalIso?: string; etaText: string; price?: number; reference?: string; notes?: string }): Promise<Errand> {
  const e = await callingErrand(elder, errandId);
  const eta = o.etaLocalIso && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(o.etaLocalIso) ? o.etaLocalIso.slice(0, 16) : undefined;
  const etaSpoken = eta ? `${spokenLocal(eta, elder.tz).split(",").slice(0, 2).join(",")}, ${o.etaText}` : o.etaText;
  e.priceFlag = priceFlagFor(o.price, await pastPrices(elder, e));
  await finish(e, elder, "booked", {
    summary: `Booked with ${e.vendorName}: ${etaSpoken}${o.price ? `, ₹${o.price}` : ""}.`,
    etaLocalIso: eta, etaSpoken: clean(etaSpoken).slice(0, 80), price: o.price, reference: o.reference ? clean(o.reference).slice(0, 20) : undefined,
  });
  if (e.kind === "lab") await (await import("./careplus")).onLabErrand(elder, e).catch(() => {});
  if (eta) await automationEvent(elder, "errand.booked", { shop: e.vendorName, kind: e.kind, eta, etaText: o.etaText }, { note: `Added "${e.kind === "gas" ? "Gas cylinder" : "Delivery"} from ${e.vendorName}" (${etaSpoken}) to the family calendar` }).catch(() => []);
  // Her list: the shop is arranging it (she hears the details from errands_note, not twice).
  const repo = getRepo();
  for (const id of e.needIds ?? []) {
    const n = await repo.getNeed(elder.elderId, id);
    if (n?.status === "open") { await claimNeed(elder, id, short(e)); await repo.putNeed({ ...(await repo.getNeed(elder.elderId, id))!, elderToldStatus: "claimed" }); }
  }
  return e;
}

export async function recordAnswered(elder: Elder, errandId: string, answer: string): Promise<Errand> {
  const e = await callingErrand(elder, errandId);
  return finish(e, elder, "answered", { summary: `${short(e)} answered.`, answer: clean(answer).slice(0, 240) });
}

export async function recordCallback(elder: Elder, errandId: string, callbackLocalIso: string | undefined, reason: string): Promise<Errand> {
  const e = await callingErrand(elder, errandId);
  const callbacks = e.attempts.filter((a) => a.result === "callback").length;
  if (callbacks >= ERRAND_LIMITS.maxCallbacks) return finish(e, elder, "needs_family", { summary: `${e.vendorName} keeps asking to call back (${clean(reason).slice(0, 80)}). Maybe a quick call from you works better.` }, { newCard: true });
  let when = new Date(Date.now() + 2 * 3600_000);
  if (callbackLocalIso && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(callbackLocalIso)) {
    const t = localToUtc(`${callbackLocalIso.slice(0, 16)}:00`, elder.tz);
    if (t.getTime() > Date.now() + 5 * 60_000 && t.getTime() < Date.now() + 7 * 86400_000) when = t;
  }
  await finish(e, elder, "callback", { summary: `${e.vendorName}: ${clean(reason).slice(0, 120)}` });
  await queue(e, elder, when);
  return e;
}

export async function recordUnavailable(elder: Elder, errandId: string, reason: string, substitute?: string): Promise<Errand> {
  const e = await callingErrand(elder, errandId);
  return substitute
    ? finish(e, elder, "needs_family", { summary: `${e.vendorName}: ${clean(reason).slice(0, 120)}`, substituteOffered: clean(substitute).slice(0, 80) }, { newCard: true })
    : finish(e, elder, "unavailable", { summary: `${e.vendorName}: ${clean(reason).slice(0, 140)}` }, { newCard: true });
}

export async function recordVendorRequest(elder: Elder, errandId: string, kind: VendorRequest, detail?: string): Promise<Errand> {
  const e = await callingErrand(elder, errandId);
  e.outcome = { ...(e.outcome ?? { summary: "" }), vendorRequests: [...(e.outcome?.vendorRequests ?? []), { kind, detail: detail ? clean(detail).slice(0, 120) : undefined }] };
  if (kind === "advance_payment") {
    return finish(e, elder, "needs_family", { summary: `${e.vendorName} wants payment in advance. KaiseHo never pays or shares payment details, so it didn't confirm. Pay them directly only if you're comfortable.` }, { newCard: true });
  }
  await save(e, elder, `📝 ${short(e)} said: ${kind.replace(/_/g, " ")}`);
  return e;
}

export async function recordWrongNumber(elder: Elder, errandId: string): Promise<Errand> {
  const e = await callingErrand(elder, errandId);
  return finish(e, elder, "failed", { summary: `Wrong number for ${e.vendorName}. Please check the shop's number on the Errands page.` }, { newCard: true });
}

export async function recordOptOut(elder: Elder, errandId: string): Promise<Errand> {
  const e = await callingErrand(elder, errandId);
  await updateVendor(elder, e.vendorId, { optedOut: true });
  return finish(e, elder, "needs_family", { summary: `${e.vendorName} prefers not to get AI calls. KaiseHo won't call them again. Here's what to say: “I'm calling for ${shopName(elder)}, ${addressShort(elder)}. ${e.intent === "ask" ? e.question : `Please send ${itemsText(e)}`}.”` }, { newCard: true });
}

/** No answer / busy / voicemail: try again at +20 min, then +2 h (within shop hours), then hand over. */
export async function recordNoAnswer(elder: Elder, errandId: string, reason = "no answer"): Promise<Errand | undefined> {
  const e = await getRepo().getErrand(elder.elderId, errandId);
  if (!e || (e.status !== "calling" && e.status !== "queued")) return e;
  const tries = e.attempts.length;
  if (tries >= ERRAND_LIMITS.maxAttempts) return finish(e, elder, "failed", { summary: `${e.vendorName} didn't pick up after ${tries} tries (${reason}).` }, { newCard: true });
  await finish(e, elder, "queued", { summary: `${e.vendorName}: ${reason}. Trying again soon.` });
  const last = e.attempts.at(-1);
  if (last) last.result = "no_answer";
  await queue(e, elder, new Date(Date.now() + (tries <= 1 ? 20 : 120) * 60_000));
  return e;
}

/** The call ended (or timed out) and the agent never reported an outcome. */
export async function resolveSilentCall(elderId: string, errandId: string, summary: string, reachedHuman = true): Promise<void> {
  const repo = getRepo();
  const elder = await repo.getElder(elderId);
  const e = elder ? await repo.getErrand(elderId, errandId) : undefined;
  if (!elder || !e || e.status !== "calling") return;
  if (!reachedHuman) { await recordNoAnswer(elder, errandId, "no one answered"); return; }
  await finish(e, elder, "needs_family", { summary: clean(summary).slice(0, 200) }, { newCard: true });
}

/** Delivered: confirmed by her in a call, or by the family. Not arrived after the ETA → a pre-approved "where is it?" call. */
export async function markDelivered(elder: Elder, errandId: string, by: "elder" | "family", arrived = true, note?: string, byName = by === "elder" ? elder.preferredName : "the family"): Promise<{ errand: Errand; followUp?: Errand; alerted?: boolean }> {
  const repo = getRepo();
  const e = await getOrThrow(elder, errandId);
  if (e.status === "delivered") return { errand: e };
  if (e.status !== "booked") throw new ToolRejected("that errand isn't booked", "nothing to confirm yet");
  if (arrived) {
    e.status = "delivered";
    e.deliveredConfirmedBy = by;
    await save(e, elder, `📦 ${byName} confirmed: ${e.kind === "gas" ? "gas cylinder" : itemsText(e)} arrived`);
    for (const id of e.needIds ?? []) {
      const n = await repo.getNeed(elder.elderId, id);
      if (n && n.status !== "done") { await completeNeed(elder, id, short(e)); if (by === "elder") await repo.putNeed({ ...(await repo.getNeed(elder.elderId, id))!, elderToldStatus: "done" }); }
    }
    await refreshErrandCards(e, elder);
    if (e.kind === "lab") await (await import("./careplus")).onLabErrand(elder, e).catch(() => {});
    return { errand: e };
  }
  const said = note ? redactPII(note).slice(0, 160) : "";
  // A different medicine at home is a safety issue, not a delivery delay.
  if (/wrong|different|not (the )?same|galat|alag|doosr|dusr|bere/i.test(said)) {
    await createAlert({ elder, severity: "watch", type: "errand", title: `${elder.preferredName} says the delivery from ${short(e)} looks wrong`, body: `“${said}”. Please check what arrived before she takes it.`, data: { errandId } });
    return { errand: e, alerted: true };
  }
  const etaPassed = !e.outcome?.etaLocalIso || e.outcome.etaLocalIso.slice(0, 10) < localDate(elder.tz) || (e.outcome.etaLocalIso.slice(0, 10) === localDate(elder.tz) && hm(elder.tz, new Date()) > e.outcome.etaLocalIso.slice(11, 16));
  if (!etaPassed) return { errand: e };
  const { errand: followUp } = await createErrand(elder, {
    vendorId: e.vendorId, intent: "ask", requestedBy: "system", preApproved: "follow-up",
    question: `Checking on ${shopName(elder)}'s ${e.kind === "gas" ? "gas cylinder" : "order"}${e.outcome?.reference ? ` (booking ${e.outcome.reference})` : ""} booked ${e.outcome?.etaSpoken ? `for ${e.outcome.etaSpoken}` : "earlier"}: it hasn't arrived. When will it come?`,
  });
  return { errand: e, followUp };
}

export async function acceptSubstitute(elder: Elder, errandId: string, byName: string): Promise<Errand> {
  const e = await getOrThrow(elder, errandId);
  const sub = e.outcome?.substituteOffered;
  if (e.status !== "needs_family" || !sub) throw new ToolRejected("there's no substitute to approve");
  e.items = [{ name: sub, note: `family approved this substitute (${byName})` }];
  e.status = "queued";
  e.approvedBy = byName;
  e.outcome = { summary: `${byName} approved the substitute: ${sub}.` };
  await save(e, elder);
  await queue(e, elder);
  return e;
}

export async function tryOtherVendor(elder: Elder, errandId: string, vendorId: string, byName: string): Promise<Errand> {
  const e = await getOrThrow(elder, errandId);
  const { errand } = await createErrand(elder, { vendorId, intent: e.intent, items: e.items, question: e.question, needIds: e.needIds, preferredWindow: e.preferredWindow, payment: e.payment, requestedBy: `family:${byName}`, byName });
  if (isActive(e) || e.status === "needs_family" || e.status === "unavailable" || e.status === "failed") {
    e.status = "cancelled"; e.outcome = { ...(e.outcome ?? { summary: "" }), summary: `${byName} moved this to ${errand.vendorName}.` };
    await save(e, elder); await refreshErrandCards(e, elder);
  }
  return errand;
}

export async function retryErrand(elder: Elder, errandId: string, byName: string): Promise<Errand> {
  const e = await getOrThrow(elder, errandId);
  if (e.status !== "failed" && e.status !== "needs_family" && e.status !== "unavailable") return e;
  e.status = "queued"; e.approvedBy = byName; e.attempts = []; e.outcome = { summary: `${byName} asked KaiseHo to try again.` };
  await save(e, elder);
  await queue(e, elder);
  return e;
}

/** Each call attempt keeps its redacted turns (24 h) under its own id, for "What was said". */
export const attemptCallId = (errandId: string, i: number) => `${errandId}_a${i}`;
export async function errandTranscript(elder: Elder, errandId: string): Promise<{ summary: string; disclosed: string[]; turns: { who: "KaiseHo" | "Shop"; text: string }[] }> {
  const e = await getOrThrow(elder, errandId);
  const repo = getRepo();
  let turns: { who: "KaiseHo" | "Shop"; text: string }[] = [];
  for (let i = e.attempts.length - 1; i >= 0 && !turns.length; i--) {
    turns = (await repo.listTurns(attemptCallId(e.errandId, i))).map((t) => ({ who: t.role === "agent" ? "KaiseHo" as const : "Shop" as const, text: t.text }));
  }
  return { summary: e.outcome?.summary ?? "", disclosed: e.disclosed, turns };
}

// ---------------------------------------------------------------- the daily call

/** Dynamic variable for her daily call: deliveries to tell her about, ask about, and who is expected at her door. */
export async function errandsNote(elder: Elder, today = localDate(elder.tz)): Promise<string> {
  const errands = await getRepo().listErrands(elder.elderId);
  const parts: string[] = [];
  const booked = errands.filter((e) => e.status === "booked");
  for (const e of booked.filter((x) => !x.elderTold)) {
    parts.push(`Tell her: ${e.vendorName} will ${e.kind === "repair" ? "come to fix" : e.kind === "lab" ? "come for" : "bring"} the ${e.kind === "gas" ? "gas cylinder" : itemsText(e)} ${e.outcome?.etaSpoken ? `(${e.outcome.etaSpoken})` : "soon"}.${e.kind === "gas" ? " The delivery person will ask for a code from her SMS: she should give it only to that person at her door, never on a phone call." : ""}`);
  }
  for (const e of booked.filter((x) => x.elderTold && (!x.outcome?.etaLocalIso || x.outcome.etaLocalIso.slice(0, 10) <= today))) {
    parts.push(`Ask her: did the ${e.kind === "gas" ? "gas cylinder" : itemsText(e)} from ${e.vendorName} come? Then call confirm_errand_delivered with errand_id=${e.errandId} (arrived true/false, note = what she said).${e.kind === "chemist" ? " Ask her to read the name on the strip; if it's not the medicine she takes, arrived=false and say what it says." : ""}`);
  }
  const visits = booked.filter((e) => e.outcome?.etaLocalIso && e.outcome.etaLocalIso.slice(0, 10) >= today);
  if (visits.length) {
    parts.push(`Expected at her door: ${visits.map((e) => `${e.vendorName} (${e.outcome!.etaSpoken})`).join("; ")}. If she mentions anyone else at the door claiming to be from a gas company, bank, KYC or "inspection", nobody was booked: call check_scam.`);
  }
  return parts.join(" ") || "none";
}

/** After a completed daily call: what errands_note told her is now told. */
export async function markErrandsTold(elder: Elder, before: string): Promise<void> {
  const repo = getRepo();
  for (const e of await repo.listErrands(elder.elderId)) {
    if (!e.elderTold && e.status === "booked" && e.updatedAt <= before) await repo.putErrand({ ...e, elderTold: true });
  }
}

// ---------------------------------------------------------------- summaries + upkeep

export async function errandsSummary(elder: Elder) {
  const errands = await getRepo().listErrands(elder.elderId);
  const monthStart = `${localDate(elder.tz).slice(0, 7)}-01`;
  const month = errands.filter((e) => localDate(elder.tz, new Date(e.createdAt)) >= monthStart);
  const vendors = await vendorsFor(elder);
  return {
    errands: errands.slice(0, 40),
    vendors: vendors.map((v) => {
      const mine = errands.filter((e) => e.vendorId === v.vendorId);
      const prices = mine.filter((e) => e.outcome?.price).slice(0, 6).map((e) => ({ at: e.createdAt.slice(0, 10), price: e.outcome!.price! })).reverse();
      return { ...vendorForFamily(v), openNow: isOpenAt(v, elder.tz), lastErrand: mine[0] ? { status: mine[0].status, at: mine[0].createdAt } : null, prices };
    }),
    stats: {
      month: month.length,
      done: month.filter((e) => e.status === "booked" || e.status === "delivered" || e.status === "answered").length,
      waiting: month.filter((e) => isActive(e)).length,
      needsYou: month.filter((e) => e.status === "needs_family" || e.status === "failed" || e.status === "unavailable" || e.status === "awaiting_approval").length,
      calls: month.reduce((s, e) => s + e.attempts.length, 0),
    },
  };
}

/** Every minute: expire stale approvals, re-dial overdue errands (after a restart), resolve stuck calls. */
export async function sweepErrands(now = new Date()): Promise<void> {
  const repo = getRepo();
  for (const elder of await repo.listAllElders()) {
    for (const e of await repo.listErrands(elder.elderId)) {
      if (e.status === "awaiting_approval" && now.getTime() - Date.parse(e.createdAt) > ERRAND_LIMITS.approvalHours * 3600_000) {
        e.status = "cancelled"; e.outcome = { summary: `No one approved it within ${ERRAND_LIMITS.approvalHours} hours.` };
        await save(e, elder); await refreshErrandCards(e, elder);
      } else if ((e.status === "queued" || e.status === "callback") && e.nextAttemptAt && Date.parse(e.nextAttemptAt) < now.getTime() - 30_000) {
        await dialErrand(elder.elderId, e.errandId);
      } else if (e.status === "calling" && now.getTime() - Date.parse(e.attempts.at(-1)?.at ?? e.updatedAt) > (ERRAND_LIMITS.callTimeoutMin + 1) * 60_000) {
        await resolveSilentCall(elder.elderId, e.errandId, "The call ended without a clear answer.");
      }
    }
  }
}
export function startErrandSweeper(): void {
  every("errand-sweep", 60_000, () => sweepErrands());
}
