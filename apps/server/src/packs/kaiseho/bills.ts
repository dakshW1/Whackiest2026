import { z } from "zod";
import type { Bill, BillCategory, BillDocType, Elder } from "@kaiseho/shared";
import { ToolRejected } from "../../control/tiers";
import { redactPII } from "../../control/redact";
import { emit } from "../../engine/events";
import { addDays, localDate, newId, nowIso } from "../../engine/ids";
import { llmJson, llmVisionJson, type ImageInput } from "../../engine/llm";
import { getRepo } from "../../repo";
import { createAlert } from "./alerts";
import { scoreScamRules } from "./scam/rules";
import { adviceFor } from "./scam/advice";

/**
 * Bills and pension (Automations: bills_pension). The family forwards whatever lands on their
 * phone for her (a BESCOM SMS, an Indane "delivered" message, a pension credit, a photo of the
 * water bill) to the bot, the dashboard or Claude. KaiseHo reads it and does the useful thing:
 *  bill     → a due-date card with "✅ Paid"; a reminder 2 days before; overdue nudge
 *  pension  → logged as received (family only)
 *  delivery → closes the matching errand ("cylinder delivered")
 *  scam     → flagged; she is warned about that exact trick in her next call
 * Never stores account numbers: references are masked to the last 4 digits.
 */

export interface BillReading {
  docType: BillDocType;
  category: BillCategory;
  provider: string;
  amount?: number;
  dueDate?: string;
  refLast4?: string;
  summary: string;
  scamSignals: string[];
  scamPattern?: string;
  source: "llm" | "rules";
}

const LlmBill = z.object({
  docType: z.enum(["bill", "pension", "delivery", "scam", "other"]),
  category: z.enum(["electricity", "water", "gas", "phone", "internet", "tax", "insurance", "rent", "pension", "medicine", "other"]),
  provider: z.string().max(60),
  amount: z.number().nonnegative().max(10_000_000).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  refLast4: z.string().regex(/^\d{2,4}$/).optional(),
  summary: z.string().max(200),
  scamSignals: z.array(z.string().max(60)).max(6).default([]),
});

const SYSTEM = (today: string) => `You read Indian household messages that a family forwards on behalf of an elderly parent: utility bills (BESCOM, CESC, MSEDCL, Tata Power, BWSSB water, Indane/HP/Bharat gas, Jio, Airtel, BSNL, property tax, LIC/insurance premiums), pension credit SMS from banks, delivery notices, and scam messages.
Today is ${today}. Classify docType:
- "bill": something to pay, with an amount and usually a due date.
- "pension": a pension/salary credit into her account.
- "delivery": something was delivered or is out for delivery (gas cylinder, medicines, a parcel).
- "scam": asks to click a link, call an unknown number, share OTP/KYC/PIN, or threatens disconnection/blocking TODAY; fake "electricity will be cut tonight", "KYC expired", "parcel held", "lottery". Real utility SMS never ask for OTP or say "tonight".
- "other": anything else.
Extract provider (short, e.g. "BESCOM", "Indane", "SBI pension"), amount in rupees as a number, dueDate as YYYY-MM-DD (infer the year from today), refLast4 = ONLY the last 4 digits of any account/consumer number (never the full number). summary: one plain sentence for the family. scamSignals: short phrases that look like a scam (empty if none).`;

// ---------------------------------------------------------------- rules fallback

const PROVIDERS: [RegExp, string, BillCategory][] = [
  [/\bbescom\b/i, "BESCOM", "electricity"], [/\bcesc\b/i, "CESC", "electricity"], [/\b(msedcl|mahadiscom)\b/i, "MSEDCL", "electricity"], [/\btata power\b/i, "Tata Power", "electricity"], [/\b(electricity|bijli|power bill|kwh)\b/i, "Electricity board", "electricity"],
  [/\bbwssb\b/i, "BWSSB", "water"], [/\bwater (bill|charges)\b/i, "Water board", "water"],
  [/\bindane\b/i, "Indane", "gas"], [/\b(hp gas|hpcl)\b/i, "HP Gas", "gas"], [/\bbharat ?gas\b/i, "Bharat Gas", "gas"], [/\b(lpg|cylinder)\b/i, "Gas agency", "gas"],
  [/\bjio\b/i, "Jio", "phone"], [/\bairtel\b/i, "Airtel", "phone"], [/\bbsnl\b/i, "BSNL", "phone"], [/\bvi\b|\bvodafone\b/i, "Vi", "phone"], [/\b(broadband|fiber|fibre|wifi)\b/i, "Broadband", "internet"],
  [/\b(property tax|bbmp)\b/i, "Property tax", "tax"], [/\b(lic|premium|insurance)\b/i, "Insurance", "insurance"], [/\brent\b/i, "Rent", "rent"],
  [/\b(pharmacy|medic(al|ine)s?|chemist|apollo|medplus)\b/i, "Chemist", "medicine"],
];
const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function ruleDate(text: string, today: string): string | undefined {
  const t = text.toLowerCase();
  const iso = t.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  if (iso) return iso[0];
  const near = t.match(/(?:due|pay by|last date|before|on or before)[^0-9a-z]{0,12}([0-9]{1,2}[-/ .](?:[0-9]{1,2}|[a-z]{3,9})[-/ .]?(?:[0-9]{2,4})?)/);
  const s = near?.[1] ?? t.match(/\b([0-9]{1,2}[-/ ](?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-/ ]?(?:[0-9]{2,4})?)\b/)?.[1];
  if (!s) return undefined;
  const parts = s.split(/[-/ .]+/).filter(Boolean);
  const day = Number(parts[0]);
  const month = /^\d+$/.test(parts[1] ?? "") ? Number(parts[1]) : MON.indexOf((parts[1] ?? "").slice(0, 3)) + 1;
  let year = parts[2] ? Number(parts[2].length === 2 ? `20${parts[2]}` : parts[2]) : Number(today.slice(0, 4));
  if (!day || !month || day > 31 || month > 12) return undefined;
  let d = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  if (!parts[2] && d < addDays(today, -60)) { year += 1; d = `${year}-${d.slice(5)}`; }
  return d;
}

export function readBillRules(raw: string, today: string): BillReading {
  const text = raw.replace(/\s+/g, " ").trim();
  const amountM = text.match(/(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i) ?? text.match(/([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:rupees|\/-)/i);
  const amount = amountM ? Number(amountM[1].replace(/,/g, "")) : undefined;
  const prov = PROVIDERS.find(([re]) => re.test(text));
  const ref = text.match(/(?:a\/c|acct|account|consumer|ca|customer|rr|id)[^0-9]{0,12}[x*•]*([0-9]{4,})/i)?.[1];
  const scam = scoreScamRules(text);
  const linky = /(https?:\/\/|bit\.ly|wa\.me|\.apk\b|click (the )?link)/i.test(text);
  const urgent = /\b(tonight|today itself|within 2 ?h|immediately|blocked|suspended|disconnect(ed|ion)? (tonight|today))\b/i.test(text);
  const askSecret = /\b(otp|kyc|pin|aadhaar|pan)\b/i.test(text) && /\b(share|update|verify|send|call)\b/i.test(text);
  const signals = [linky && "link to click", urgent && "threatens action today", askSecret && "asks for OTP/KYC", ...scam.matched.slice(0, 2)].filter(Boolean) as string[];
  const isScam = scam.verdict === "likely_scam" || (linky && (urgent || askSecret)) || (urgent && askSecret);
  const pension = /\bpension\b/i.test(text) && /\b(credit(ed)?|deposited|received)\b/i.test(text);
  const delivered = /\b(delivered|out for delivery|delivery (done|completed)|has been delivered)\b/i.test(text);
  const docType: BillDocType = isScam ? "scam" : pension ? "pension" : delivered ? "delivery" : amount !== undefined && /\b(bill|due|pay|amount|outstanding|premium|recharge)\b/i.test(text) ? "bill" : "other";
  const provider = pension ? (text.match(/\b(sbi|canara|hdfc|icici|axis|bank of baroda|pnb|union bank|indian bank|post office)\b/i)?.[0]?.toUpperCase() ?? "Bank") + " pension" : prov?.[1] ?? (docType === "scam" ? "Unknown sender" : "Unknown");
  const category: BillCategory = pension ? "pension" : prov?.[2] ?? "other";
  const dueDate = docType === "bill" ? ruleDate(text, today) : undefined;
  const summary = docType === "bill" ? `${provider} bill${amount !== undefined ? ` of ₹${amount.toLocaleString("en-IN")}` : ""}${dueDate ? `, due ${dueDate}` : ""}.`
    : docType === "pension" ? `Pension${amount !== undefined ? ` of ₹${amount.toLocaleString("en-IN")}` : ""} credited.`
    : docType === "delivery" ? `${provider === "Unknown" ? "A delivery" : `${provider} delivery`} reported delivered.`
    : docType === "scam" ? `Looks like a scam: ${signals.slice(0, 2).join(", ") || "suspicious message"}.`
    : "A message with nothing to act on.";
  return { docType, category, provider, amount, dueDate, refLast4: ref?.slice(-4), summary, scamSignals: signals, scamPattern: scam.pattern, source: "rules" };
}

/** LLM first (handles any format and language), rules as the floor; the rules' scam check always counts. */
export async function readBillText(text: string, today: string): Promise<BillReading> {
  const clean = text.slice(0, 1500);
  const rules = readBillRules(clean, today);
  const llm = await llmJson({ system: SYSTEM(today), user: `Message:\n"""${redactPII(clean)}"""`, schema: LlmBill, timeoutMs: 8000 });
  if (!llm) return rules;
  const r: BillReading = { ...llm, scamSignals: llm.scamSignals ?? [], provider: llm.provider || rules.provider, amount: llm.amount ?? rules.amount, dueDate: llm.dueDate ?? rules.dueDate, refLast4: llm.refLast4 ?? rules.refLast4, scamPattern: rules.scamPattern, source: "llm" };
  if (rules.docType === "scam" && r.docType !== "scam") { r.docType = "scam"; r.scamSignals = [...new Set([...r.scamSignals, ...rules.scamSignals])]; }
  return r;
}

export async function readBillImage(image: ImageInput, today: string): Promise<BillReading | null> {
  const r = await llmVisionJson({ system: SYSTEM(today), user: "This is a photo of a bill, receipt, passbook entry or message. Read it.", image, schema: LlmBill, timeoutMs: 20000 });
  return r ? { ...r, scamSignals: r.scamSignals ?? [], source: "llm" } : null;
}

// ---------------------------------------------------------------- acting on it

const RUPEES = (n?: number) => (n === undefined ? "" : `₹${n.toLocaleString("en-IN")}`);
const dayLabel = (d: string, today: string) => {
  if (d === today) return "today";
  if (d === addDays(today, 1)) return "tomorrow";
  return new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
};

export function billButtons(b: Bill): { text: string; callback_data: string }[][] {
  if (b.docType !== "bill" || b.status !== "due") return [[{ text: "✓ Got it", callback_data: `bx:${b.billId}` }]];
  return [[{ text: "✅ Paid", callback_data: `bp:${b.billId}` }, { text: b.payer === "elder" ? "👨‍👩‍👧 We'll pay it" : "👵 She pays it herself", callback_data: `be:${b.billId}` }]];
}

export interface IngestResult { bill: Bill; duplicate: boolean; actions: string[]; reply: string }

export async function ingestBill(elder: Elder, reading: BillReading, opts: { source: Bill["source"]; addedBy: string; byName: string; payer?: Bill["payer"]; test?: boolean }): Promise<IngestResult> {
  const repo = getRepo();
  const today = localDate(elder.tz);
  const n = elder.preferredName;
  const actions: string[] = [];

  // The same bill forwarded twice (two siblings): one card.
  if (reading.docType === "bill") {
    const dup = (await repo.listBills(elder.elderId)).find((b) => b.docType === "bill" && b.provider.toLowerCase() === reading.provider.toLowerCase() && b.amount === reading.amount && (b.dueDate ?? "") === (reading.dueDate ?? "") && b.createdAt >= `${addDays(today, -40)}`);
    if (dup) return { bill: dup, duplicate: true, actions: [], reply: `Already tracking this one: ${dup.provider} ${RUPEES(dup.amount)}${dup.dueDate ? ` due ${dayLabel(dup.dueDate, today)}` : ""} (${dup.status}).` };
  }

  const bill: Bill = {
    elderId: elder.elderId, familyId: elder.familyId, billId: newId("bill"), docType: reading.docType, category: reading.category,
    provider: redactPII(reading.provider).slice(0, 40) || "Unknown", amount: reading.amount, dueDate: reading.dueDate,
    status: reading.docType === "bill" ? "due" : reading.docType === "pension" ? "received" : reading.docType === "scam" ? "flagged" : "info",
    payer: opts.payer ?? "family", summary: redactPII(reading.summary).slice(0, 200), refMasked: reading.refLast4 ? `••${reading.refLast4.slice(-4)}` : undefined,
    scamPattern: reading.docType === "scam" ? (reading.scamPattern && reading.scamPattern !== "none" ? reading.scamPattern : scoreScamRules(`${reading.summary} ${reading.scamSignals.join(" ")}`).pattern) : undefined,
    remindedOn: [], source: opts.source, addedBy: opts.addedBy, createdAt: nowIso(), updatedAt: nowIso(),
  };

  if (bill.docType === "bill") {
    const late = bill.dueDate && bill.dueDate < today;
    await createAlert({
      elder, severity: late ? "watch" : "info", type: "bill",
      title: `${bill.provider} ${RUPEES(bill.amount)}${bill.dueDate ? `, due ${dayLabel(bill.dueDate, today)}` : ""}`,
      body: `${bill.summary} ${late ? "The due date has passed: pay soon to avoid a late fee or disconnection." : `KaiseHo will remind you ${bill.dueDate ? "2 days before it's due" : "in a few days"}.`}${bill.refMasked ? ` Ref ${bill.refMasked}.` : ""}`,
      data: { billId: bill.billId }, buttons: billButtons(bill),
    });
    actions.push(bill.dueDate ? `reminder set for ${dayLabel(addDays(bill.dueDate, -2) < today ? today : addDays(bill.dueDate, -2), today)}` : "tracked");
  } else if (bill.docType === "pension") {
    await createAlert({ elder, severity: "info", type: "pension", title: `🏦 Pension credited ${RUPEES(bill.amount)}`, body: `${bill.summary} Logged for the family only; ${n} isn't asked about money.`, data: { billId: bill.billId } });
    actions.push("logged as received");
  } else if (bill.docType === "delivery") {
    const errands = await import("./errands");
    const want = bill.category === "gas" ? ["gas"] : bill.category === "medicine" ? ["chemist"] : ["gas", "chemist", "grocery", "other"];
    const e = (await repo.listErrands(elder.elderId)).find((x) => x.status === "booked" && want.includes(x.kind));
    if (e) {
      await errands.markDelivered(elder, e.errandId, "family", true, `delivery message forwarded by ${opts.byName}`, opts.byName);
      bill.errandId = e.errandId;
      actions.push(`closed the errand with ${e.vendorName}`);
    } else actions.push("no open errand to close");
  } else if (bill.docType === "scam") {
    const advice = adviceFor((bill.scamPattern ?? "none") as Parameters<typeof adviceFor>[0], "en");
    await repo.putMessage({ elderId: elder.elderId, messageId: newId("msg"), direction: "to_elder", fromName: "KaiseHo", kind: "text", delivered: false, createdAt: nowIso(),
      text: `A warning, gently: a fake message is going around (${bill.summary.replace(/^Looks like a scam:\s*/i, "").slice(0, 80)}). If you get one, don't click, don't call back and never share an OTP. ${advice}`.slice(0, 300) });
    await createAlert({ elder, severity: "watch", type: "scam", title: `Scam message flagged: ${bill.provider}`, body: `${bill.summary} KaiseHo will warn ${n} about this exact trick in her next call.`, data: { billId: bill.billId, signals: reading.scamSignals } });
    actions.push(`${n} will be warned in her next call`);
  }

  await repo.putBill(bill);
  emit("bill.updated", elder.familyId, { bill, label: `🧾 ${bill.docType === "scam" ? "Scam flagged" : bill.docType === "pension" ? "Pension logged" : bill.docType === "delivery" ? "Delivery noted" : bill.docType === "bill" ? "Bill tracked" : "Noted"}: ${bill.provider} ${RUPEES(bill.amount)}`.trim() }, elder.elderId);
  const { automationEvent } = await import("./automations");
  await automationEvent(elder, "bill.added", { docType: bill.docType, category: bill.category, provider: bill.provider, amount: bill.amount, dueDate: bill.dueDate, status: bill.status }, { test: opts.test, note: `${bill.docType === "bill" ? "Bill" : bill.docType === "scam" ? "Scam" : bill.docType === "pension" ? "Pension" : bill.docType === "delivery" ? "Delivery" : "Message"} read: ${bill.provider} ${RUPEES(bill.amount)}`.trim() });

  const head = { bill: "🧾 Bill tracked", pension: "🏦 Pension logged", delivery: "📦 Delivery noted", scam: "🛡️ Scam flagged", other: "📄 Read it" }[bill.docType];
  return { bill, duplicate: false, actions, reply: `${head}: ${bill.summary}${actions.length ? ` (${actions.join("; ")})` : ""}` };
}

export async function updateBill(elder: Elder, billId: string, action: "paid" | "elder_pays" | "family_pays" | "dismiss", byName: string): Promise<Bill> {
  const repo = getRepo();
  const b = await repo.getBill(elder.elderId, billId);
  if (!b) throw new ToolRejected("unknown bill", "use get_bills for the id");
  if (action === "paid") { b.status = "paid"; b.paidBy = byName; b.paidAt = nowIso(); }
  else if (action === "elder_pays") b.payer = "elder";
  else if (action === "family_pays") b.payer = "family";
  else if (action === "dismiss") b.status = b.docType === "bill" ? "paid" : "info";
  b.updatedAt = nowIso();
  await repo.putBill(b);
  emit("bill.updated", elder.familyId, { bill: b, label: `🧾 ${b.provider}: ${action === "paid" ? `paid by ${byName}` : action === "elder_pays" ? `${elder.preferredName} pays it (she'll be reminded)` : action === "family_pays" ? "family pays it" : "dismissed"}` }, elder.elderId);
  return b;
}

/** Due-date sweep (runs on the automations ticker): 2 days before → reminder; past due → one nudge. */
export async function sweepBills(elder: Elder, remindDaysBefore = 2): Promise<string[]> {
  const repo = getRepo();
  const today = localDate(elder.tz);
  const done: string[] = [];
  for (const b of await repo.listBills(elder.elderId)) {
    if (b.docType !== "bill" || b.status !== "due" || !b.dueDate) continue;
    const reminded = b.remindedOn ?? [];
    if (b.dueDate < today && !reminded.includes("overdue")) {
      await createAlert({ elder, severity: "watch", type: "bill", title: `Overdue: ${b.provider} ${RUPEES(b.amount)}`, body: `It was due ${dayLabel(b.dueDate, today)}. If it's already paid, tap ✅ so KaiseHo stops reminding.`, data: { billId: b.billId }, buttons: billButtons(b) });
      b.remindedOn = [...reminded, "overdue"]; done.push(`overdue ${b.provider}`);
    } else if (b.dueDate >= today && b.dueDate <= addDays(today, remindDaysBefore) && !reminded.includes("before")) {
      if (b.payer === "family") {
        await createAlert({ elder, severity: "info", type: "bill", title: `Due ${dayLabel(b.dueDate, today)}: ${b.provider} ${RUPEES(b.amount)}`, body: `${b.summary} Tap ✅ once it's paid.`, data: { billId: b.billId }, buttons: billButtons(b) });
      }
      b.remindedOn = [...reminded, "before"]; done.push(`reminded ${b.provider}`);
    } else continue;
    b.updatedAt = nowIso();
    await repo.putBill(b);
  }
  return done;
}

/** For her call: only bills she pays herself, due within 3 days, that she hasn't been told about. */
export async function billsNote(elder: Elder): Promise<string> {
  const today = localDate(elder.tz);
  const mine = (await getRepo().listBills(elder.elderId)).filter((b) => b.docType === "bill" && b.status === "due" && b.payer === "elder" && b.dueDate && b.dueDate >= today && b.dueDate <= addDays(today, 3) && !b.elderTold);
  if (!mine.length) return "none";
  return `Remind her gently (she pays these herself): ${mine.map((b) => `${b.provider} bill ${RUPEES(b.amount)} due ${dayLabel(b.dueDate!, today)}`).join("; ")}. Pay only at the counter or official app; never through a link or a caller.`;
}

export async function markBillsTold(elder: Elder): Promise<void> {
  const repo = getRepo();
  const today = localDate(elder.tz);
  for (const b of await repo.listBills(elder.elderId)) {
    if (b.docType === "bill" && b.status === "due" && b.payer === "elder" && b.dueDate && b.dueDate <= addDays(today, 3) && !b.elderTold) await repo.putBill({ ...b, elderTold: true });
  }
}

export async function billsSummary(elder: Elder) {
  const today = localDate(elder.tz);
  const bills = await getRepo().listBills(elder.elderId);
  const due = bills.filter((b) => b.docType === "bill" && b.status === "due").sort((a, b) => (a.dueDate ?? "9").localeCompare(b.dueDate ?? "9"));
  const month = today.slice(0, 7);
  return {
    due: due.map((b) => ({ ...b, dueLabel: b.dueDate ? dayLabel(b.dueDate, today) : undefined, overdue: Boolean(b.dueDate && b.dueDate < today) })),
    recent: bills.filter((b) => !(b.docType === "bill" && b.status === "due")).slice(0, 12),
    stats: {
      dueTotal: due.reduce((s, b) => s + (b.amount ?? 0), 0),
      paidThisMonth: bills.filter((b) => b.status === "paid" && (b.paidAt ?? "").slice(0, 7) === month).length,
      scamsFlagged: bills.filter((b) => b.docType === "scam").length,
      lastPension: bills.find((b) => b.docType === "pension"),
    },
  };
}
