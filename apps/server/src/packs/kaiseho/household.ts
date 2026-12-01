import type { Elder, HouseholdService, ServiceKind, ServiceLog } from "@kaiseho/shared";
import { ToolRejected } from "../../control/tiers";
import { redactPII } from "../../control/redact";
import { emit } from "../../engine/events";
import { addDays, localDate, newId, nowIso } from "../../engine/ids";
import { getRepo } from "../../repo";
import { createAlert } from "./alerts";
import { rupees } from "./tgui";

/**
 * Ghar ka hisaab: the people and deliveries that keep her home running (maid, cook, milk,
 * newspaper, driver). Amma mentions it in passing ("Sunita didn't come today", "no milk today");
 * KaiseHo keeps the count, so on pay day the family knows the exact amount, and three absences
 * in a row are flagged (who's cleaning and cooking for her?). Only absences and extras are logged:
 * a day with no note counts as "came", like a real household diary.
 */
export const SERVICE_ICON: Record<ServiceKind, string> = { maid: "🧹", cook: "🍳", milk: "🥛", newspaper: "📰", driver: "🚗", watchman: "💂", other: "🏠" };
export const SERVICE_LABEL: Record<ServiceKind, string> = { maid: "Maid", cook: "Cook", milk: "Milk", newspaper: "Newspaper", driver: "Driver", watchman: "Watchman", other: "Help" };

const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
const dow = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const expectedOn = (s: HouseholdService, date: string) => !s.days.length || s.days.includes(dow(date));

export async function servicesFor(elder: Elder): Promise<HouseholdService[]> {
  return (await getRepo().listServices(elder.elderId)).filter((s) => s.active);
}

export async function addService(elder: Elder, input: { kind: ServiceKind; name: string; monthly?: number; paidLeaves?: number; rate?: number; unit?: string; dailyQty?: number; days?: number[]; payDay?: number; askInCall?: boolean }): Promise<HouseholdService> {
  const perUnit = input.kind === "milk" || input.kind === "newspaper" || input.rate !== undefined;
  if (perUnit && !input.rate) throw new ToolRejected("price per unit needed", "e.g. milk rate 56 per litre, 1 litre a day");
  if (!perUnit && !input.monthly) throw new ToolRejected("monthly pay needed", "e.g. maid 5000 a month, 2 paid leaves");
  const s: HouseholdService = {
    familyId: elder.familyId, elderId: elder.elderId, serviceId: newId("svc"), kind: input.kind, name: redactPII(input.name).slice(0, 40),
    pay: perUnit ? { type: "per_unit", rate: input.rate!, unit: input.unit ?? (input.kind === "milk" ? "litre" : "day"), dailyQty: input.dailyQty ?? 1 } : { type: "monthly", amount: input.monthly!, paidLeaves: input.paidLeaves ?? 2 },
    days: input.days ?? [], payDay: Math.min(28, Math.max(1, input.payDay ?? 1)), askInCall: input.askInCall ?? input.kind === "maid", active: true, createdAt: nowIso(),
  };
  await getRepo().putService(s);
  emit("household.updated", elder.familyId, { label: `${SERVICE_ICON[s.kind]} Added ${s.name} to the hisaab` }, elder.elderId);
  return s;
}

/** Finds a service by id, name or kind ("maid", "Sunita", "doodh"). */
export async function findService(elder: Elder, ref: string): Promise<HouseholdService | undefined> {
  const r = ref.toLowerCase().trim();
  const alias: Record<string, ServiceKind> = { bai: "maid", kaamwali: "maid", kamwali: "maid", maid: "maid", cook: "cook", khana: "cook", doodh: "milk", milk: "milk", paper: "newspaper", akhbaar: "newspaper", newspaper: "newspaper", driver: "driver" };
  const list = await servicesFor(elder);
  return list.find((s) => s.serviceId === ref) ?? list.find((s) => s.name.toLowerCase().includes(r) || r.includes(s.name.toLowerCase().split(" ")[0]))
    ?? list.find((s) => s.kind === (alias[r] ?? r)) ?? list.find((s) => Object.entries(alias).some(([k, v]) => r.includes(k) && s.kind === v));
}

export async function logService(elder: Elder, ref: string, status: ServiceLog["status"], opts: { date?: string; qty?: number; note?: string; source: ServiceLog["source"] }): Promise<{ log: ServiceLog; service: HouseholdService; streak: number }> {
  const s = await findService(elder, ref);
  if (!s) throw new ToolRejected(`no "${ref}" in her household list`, "the family can add the maid, milk or newspaper on the Household page");
  const date = opts.date ?? localDate(elder.tz);
  const log: ServiceLog = { elderId: elder.elderId, serviceId: s.serviceId, date, status, qty: opts.qty, note: opts.note ? redactPII(opts.note).slice(0, 120) : undefined, source: opts.source, createdAt: nowIso() };
  const repo = getRepo();
  await repo.putServiceLog(log);
  const streak = await absentStreak(elder, s, date);
  emit("household.updated", elder.familyId, { label: `${SERVICE_ICON[s.kind]} ${s.name}: ${status}${opts.qty ? ` (${opts.qty})` : ""} · ${date.slice(5)}` }, elder.elderId);
  if (status === "absent" && (s.kind === "maid" || s.kind === "cook") && streak === 3) {
    await createAlert({
      elder, severity: "watch", type: "household",
      title: `${s.name} hasn't come for 3 days`,
      body: `${elder.preferredName} said ${s.name} didn't come ${streak} days in a row. Who's ${s.kind === "cook" ? "cooking her meals" : "cleaning and washing up"}? Maybe call ${s.name}, or arrange help for a few days.`,
      data: { serviceId: s.serviceId, streak },
      buttons: [[{ text: `☎️ I'll sort it`, callback_data: `hs:${elder.elderId}:${s.serviceId}` }, { text: "🧹 Hisaab", callback_data: `hh:${elder.elderId}` }]],
    });
  }
  return { log, service: s, streak };
}

async function absentStreak(elder: Elder, s: HouseholdService, upTo: string): Promise<number> {
  const logs = await getRepo().listServiceLogs(elder.elderId, addDays(upTo, -14));
  let n = 0;
  for (let d = upTo, i = 0; i < 14; i++, d = addDays(d, -1)) {
    if (!expectedOn(s, d)) continue;
    const l = logs.find((x) => x.serviceId === s.serviceId && x.date === d);
    if (l?.status === "absent") n++; else break;
  }
  return n;
}

export interface HisaabLine { service: HouseholdService; expected: number; absent: number; extra: number; units: number; amount: number; detail: string; paid?: { amount: number; paidBy: string; paidAt: string } }

/** The month's count and amount for every service (absences beyond paid leave are deducted pro rata). */
export async function monthlyHisaab(elder: Elder, month = localDate(elder.tz).slice(0, 7)): Promise<{ month: string; lines: HisaabLine[]; total: number }> {
  const repo = getRepo();
  const today = localDate(elder.tz);
  const last = month === today.slice(0, 7) ? today : `${month}-${String(daysIn(month)).padStart(2, "0")}`;
  const logs = (await repo.listServiceLogs(elder.elderId, `${month}-01`)).filter((l) => l.date <= last);
  const paid = await repo.listHisaabPayments(elder.elderId);
  const lines: HisaabLine[] = [];
  for (const s of await servicesFor(elder)) {
    const start = s.createdAt.slice(0, 10) > `${month}-01` ? s.createdAt.slice(0, 10) : `${month}-01`;
    let expected = 0;
    for (let d = start; d <= last; d = addDays(d, 1)) if (expectedOn(s, d)) expected++;
    const mine = logs.filter((l) => l.serviceId === s.serviceId);
    const absent = mine.filter((l) => l.status === "absent").length;
    const extra = mine.filter((l) => l.status === "extra").reduce((a, l) => a + (l.qty ?? 1), 0);
    let amount: number, units: number, detail: string;
    if (s.pay.type === "monthly") {
      const full = daysIn(month);
      const unpaid = Math.max(0, absent - s.pay.paidLeaves);
      amount = Math.round(s.pay.amount - (s.pay.amount / full) * unpaid);
      units = expected - absent;
      detail = `${units}/${expected} days · ${absent} leave${absent === 1 ? "" : "s"} (${s.pay.paidLeaves} paid)${unpaid ? ` · −${rupees((s.pay.amount / full) * unpaid)}` : ""}`;
    } else {
      units = Math.max(0, (expected - absent) * s.pay.dailyQty + extra);
      amount = Math.round(units * s.pay.rate);
      detail = `${units} ${s.pay.unit}${units === 1 ? "" : "s"} × ${rupees(s.pay.rate)}${absent ? ` · ${absent} missed` : ""}${extra ? ` · +${extra} extra` : ""}`;
    }
    const p = paid.find((x) => x.serviceId === s.serviceId && x.month === month);
    lines.push({ service: s, expected, absent, extra, units, amount, detail, paid: p ? { amount: p.amount, paidBy: p.paidBy, paidAt: p.paidAt } : undefined });
  }
  return { month, lines, total: lines.reduce((a, l) => a + l.amount, 0) };
}

export async function markPaid(elder: Elder, serviceId: string, month: string, by: string): Promise<void> {
  const h = await monthlyHisaab(elder, month);
  const line = h.lines.find((l) => l.service.serviceId === serviceId);
  if (!line) throw new ToolRejected("unknown service");
  await getRepo().putHisaabPayment({ elderId: elder.elderId, serviceId, month, amount: line.amount, paidBy: by, paidAt: nowIso() });
  emit("household.updated", elder.familyId, { label: `✅ ${line.service.name} paid ${rupees(line.amount)} for ${month} (${by})` }, elder.elderId);
}

/** For her call: ask only about help expected today and not yet noted. One short question. */
export async function householdNote(elder: Elder): Promise<string> {
  const today = localDate(elder.tz);
  const logs = await getRepo().listServiceLogs(elder.elderId, today);
  const ask = (await servicesFor(elder)).filter((s) => s.askInCall && expectedOn(s, today) && !logs.some((l) => l.serviceId === s.serviceId));
  if (!ask.length) return "none";
  return `Ask once, briefly: did ${ask.map((s) => s.name.replace(/\s*\(.*\)$/, "")).join(" / ")} come today? Log the answer with log_household (absent only if she says they didn't come). If she mentions the milk or newspaper was missed, log that too.`;
}

/** Pay-day card the morning of each service's pay day (previous month's count). */
export async function payDayCards(elder: Elder, today = localDate(elder.tz)): Promise<string[]> {
  const day = Number(today.slice(8, 10));
  const due = (await servicesFor(elder)).filter((s) => s.payDay === day);
  if (!due.length) return [];
  const prevMonth = addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
  const h = await monthlyHisaab(elder, prevMonth);
  const lines = h.lines.filter((l) => due.some((s) => s.serviceId === l.service.serviceId) && !l.paid);
  if (!lines.length) return [];
  await createAlert({
    elder, severity: "info", type: "household",
    title: `Pay day: ${lines.map((l) => `${l.service.name} ${rupees(l.amount)}`).join(", ")}`,
    body: lines.map((l) => `${SERVICE_ICON[l.service.kind]} ${l.service.name}: ${rupees(l.amount)} (${l.detail})`).join("\n"),
    data: { month: prevMonth, services: lines.map((l) => l.service.serviceId) },
    buttons: [lines.slice(0, 3).map((l) => ({ text: `✅ Paid ${l.service.name.split(" ")[0]}`, callback_data: `hp:${elder.elderId}:${l.service.serviceId}:${prevMonth}` }))],
  });
  return lines.map((l) => l.service.name);
}
