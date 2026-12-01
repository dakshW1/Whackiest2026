"use client";
import type { HealthCheck, HouseholdService, LabTest, ServiceLog } from "@kaiseho/shared";
import { CalendarDays, Check, FlaskConical, HeartPulse, Plus, Save, Wallet } from "lucide-react";
import { useState } from "react";
import { api, post } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useApi, useLive } from "@/lib/live";
import { Badge, Button, Card, CardHeader, Empty, Skeleton, cx } from "./ui";

/** Household (Ghar): the hisaab of the people who keep her home running, lab tests at home, fasting days. */
interface Line { service: HouseholdService; expected: number; absent: number; extra: number; units: number; amount: number; detail: string; paid?: { amount: number; paidBy: string; paidAt: string } }
interface HomeData {
  hisaab: { month: string; lines: Line[]; total: number };
  services: HouseholdService[];
  logs: ServiceLog[];
  labs: (LabTest & { dueOn: string; due: boolean; overdueDays: number; booked: boolean })[];
  fasts: { date: string; occasion?: string }[];
  fastingPlan: { text: string; setBy: string; setAt: string } | null;
  diabetesMeds: string[];
  healthChecks: HealthCheck[];
}
const ICON: Record<string, string> = { maid: "🧹", cook: "🍳", milk: "🥛", newspaper: "📰", driver: "🚗", watchman: "💂", other: "🏠" };
const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const monthLabel = (m: string) => new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
const prevMonth = (m: string) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };

function Attendance({ s, logs, month }: { s: HouseholdService; logs: ServiceLog[]; month: string }) {
  const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="mt-2 flex flex-wrap gap-[3px]">
      {Array.from({ length: days }, (_, i) => {
        const d = `${month}-${String(i + 1).padStart(2, "0")}`;
        const l = logs.find((x) => x.serviceId === s.serviceId && x.date === d);
        const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
        const off = s.days.length > 0 && !s.days.includes(dow);
        const future = d > today;
        return <span key={d} title={`${d}${l ? `: ${l.status}` : ""}`} className={cx("size-3 rounded-[3px]", future ? "bg-ink/[0.05]" : l?.status === "absent" ? "bg-danger" : l?.status === "extra" ? "bg-saffron" : off ? "bg-ink/10" : "bg-forest/70")} />;
      })}
    </div>
  );
}

function AddService({ elderId, onDone }: { elderId: string; onDone: () => void }) {
  const [kind, setKind] = useState("maid");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const perUnit = kind === "milk" || kind === "newspaper";
  return (
    <form className="mt-4 grid gap-2 rounded-2xl bg-ink/[0.03] p-3 ring-1 ring-sand sm:grid-cols-[auto_1fr_auto_auto]" onSubmit={async (e) => {
      e.preventDefault(); setErr(null);
      try { await post(`/elders/${elderId}/home/services`, { kind, name: name || kind, ...(perUnit ? { rate: Number(amount), dailyQty: 1 } : { monthly: Number(amount), paidLeaves: 2 }) }); setName(""); setAmount(""); onDone(); }
      catch (x) { setErr((x as Error).message); }
    }}>
      <select value={kind} onChange={(e) => setKind(e.target.value)} className="h-9 rounded-full border border-sand-deep bg-paper px-3 text-[13px]">
        {["maid", "cook", "milk", "newspaper", "driver", "watchman", "other"].map((k) => <option key={k} value={k}>{ICON[k]} {k}</option>)}
      </select>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder={perUnit ? "e.g. Nandini milk" : "e.g. Sunita"} className="h-9 rounded-full border border-sand-deep bg-paper px-3 text-[13px] outline-none focus:border-saffron" />
      <input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" placeholder={perUnit ? "₹ per unit" : "₹ per month"} className="h-9 w-32 rounded-full border border-sand-deep bg-paper px-3 text-[13px] outline-none focus:border-saffron" />
      <Button size="sm" icon={Plus} disabled={!amount}>Add</Button>
      {err && <p className="text-[12px] text-danger sm:col-span-4">{err}</p>}
    </form>
  );
}

export function HouseholdBoard({ elderId, n }: { elderId: string; n: string }) {
  // First week of a month: open on last month (the full count, ready to pay).
  const [month, setMonth] = useState<string | undefined>(() => (new Date().getDate() <= 7 ? prevMonth(new Date().toISOString().slice(0, 7)) : undefined));
  const { data, reload } = useApi<HomeData>(`/elders/${elderId}/home${month ? `?month=${month}` : ""}`);
  const { bump } = useLive();
  const [plan, setPlan] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!data) return <div className="grid gap-5 lg:grid-cols-12"><Skeleton className="h-80 lg:col-span-7" /><Skeleton className="h-80 lg:col-span-5" /></div>;
  const m = data.hisaab.month;
  const current = new Date().toISOString().slice(0, 7);
  const due = data.labs.filter((t) => t.due && !t.booked);
  const act = async (fn: () => Promise<unknown>, note?: string) => { await fn(); if (note) setMsg(note); reload(); bump(); };
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader icon={Wallet} tone="saffron" kicker={`counted from ${n}'s calls · only absences are noted`} title={`Ghar ka hisaab · ${monthLabel(m)}`}
            action={<div className="inline-flex rounded-full bg-ink/[0.05] p-1 ring-1 ring-sand">{[current, prevMonth(current)].map((x) => <button key={x} onClick={() => setMonth(x === current ? undefined : x)} className={cx("rounded-full px-3 py-1 text-[12px] font-semibold", (month ?? current) === x ? "bg-paper shadow-sm ring-1 ring-sand" : "text-muted")}>{x === current ? "This month" : "Last month"}</button>)}</div>} />
          <p className="font-display text-[2rem] leading-none font-semibold tabular">{rupees(data.hisaab.total)}<span className="ml-2 text-[13px] font-normal text-muted">{m === current ? "so far" : "for the month"}</span></p>
          <div className="mt-4 space-y-3">
            {data.hisaab.lines.length === 0 && <Empty icon={Wallet} title="No household help yet">Add her maid, cook, milk or newspaper below. {n} mentions it in her call; KaiseHo keeps the count.</Empty>}
            {data.hisaab.lines.map((l) => (
              <div key={l.service.serviceId} className="rounded-2xl bg-paper/70 p-3.5 ring-1 ring-sand">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-xl">{ICON[l.service.kind]}</span>
                  <span className="min-w-0 flex-1"><b className="text-[14px]">{l.service.name}</b><span className="block text-[12px] text-muted">{l.detail}</span></span>
                  <span className="font-display text-[1.15rem] font-semibold tabular">{rupees(l.amount)}</span>
                  {l.paid ? <Badge tone="forest">paid · {l.paid.paidBy}</Badge> : <Button size="sm" icon={Check} onClick={() => act(() => post(`/elders/${elderId}/home/paid`, { serviceId: l.service.serviceId, month: m }))}>Paid</Button>}
                </div>
                <Attendance s={l.service} logs={data.logs} month={m} />
                {m === current && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button onClick={() => act(() => post(`/elders/${elderId}/home/log`, { serviceId: l.service.serviceId, status: "absent" }), `${l.service.name}: absent today noted`)} className="rounded-full bg-danger-soft px-2.5 py-1 text-[11.5px] font-semibold text-danger ring-1 ring-danger/25">Didn&apos;t come today</button>
                    {l.service.pay.type === "per_unit" && <button onClick={() => act(() => post(`/elders/${elderId}/home/log`, { serviceId: l.service.serviceId, status: "extra", qty: 1 }), "Extra noted")} className="rounded-full bg-saffron/15 px-2.5 py-1 text-[11.5px] font-semibold ring-1 ring-saffron/30">+1 extra</button>}
                  </div>
                )}
              </div>
            ))}
          </div>
          {msg && <p className="mt-2 text-[12px] text-forest">{msg}</p>}
          <AddService elderId={elderId} onDone={reload} />
          <p className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-muted"><span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-[3px] bg-forest/70" />came</span><span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-[3px] bg-danger" />absent</span><span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-[3px] bg-saffron" />extra</span><span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-[3px] bg-ink/10" />day off</span></p>
        </Card>

        <div className="space-y-5 lg:col-span-5">
          <Card>
            <CardHeader icon={FlaskConical} tone="navy" kicker="Booked by phone with her lab · she's told when to stop eating" title="Lab tests at home" />
            <div className="space-y-2">
              {data.labs.map((t) => (
                <div key={t.testId} className="flex items-center gap-3 rounded-2xl bg-paper/70 px-3.5 py-2.5 ring-1 ring-sand">
                  <span className={cx("size-2.5 rounded-full", t.booked ? "bg-navy" : t.due ? "bg-danger" : "bg-forest")} />
                  <span className="min-w-0 flex-1"><b className="text-[13.5px]">{t.name}</b><span className="block text-[11.5px] text-muted">{t.booked ? `home collection ${t.nextBooked?.replace("T", " ")}` : t.due ? `due${t.overdueDays ? ` · ${t.overdueDays} days overdue` : ""}` : `next ${t.dueOn}`}{t.fasting ? " · fasting" : ""}{t.lastDone ? ` · last ${t.lastDone}` : ""}</span></span>
                  {t.due && !t.booked && <button onClick={() => act(() => post(`/elders/${elderId}/labs/${t.testId}/done`), `${t.name} marked done`)} className="text-[11.5px] text-muted underline decoration-dotted">done</button>}
                </div>
              ))}
            </div>
            {due.length > 0 && <Button className="mt-3 w-full" icon={FlaskConical} onClick={() => act(() => post(`/elders/${elderId}/labs/book`, { testIds: due.map((t) => t.testId) }), "KaiseHo will call the lab (see Errands)")}>Book home collection: {due.map((t) => t.name).join(", ")}</Button>}
          </Card>

          <Card>
            <CardHeader icon={CalendarDays} tone="saffron" kicker={data.diabetesMeds.length ? `She takes ${data.diabetesMeds.join(", ")}` : "No diabetes medicines"} title="Fasting days" />
            <p className="text-[12.5px] text-muted">When {n} says “kal Ekadashi ka vrat hai”, the family is told and her call repeats her doctor&apos;s plan, word for word. KaiseHo never changes a dose itself.</p>
            <textarea value={plan ?? data.fastingPlan?.text ?? ""} onChange={(e) => setPlan(e.target.value)} rows={2} placeholder="Her doctor's plan for fast days, e.g. 'Skip Glimepiride; take Metformin only after the evening meal.'" className="mt-2 w-full resize-none rounded-2xl border border-sand-deep bg-paper/70 px-3 py-2 text-[13px] outline-none focus:border-saffron" />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button size="sm" icon={Save} disabled={!plan || plan.length < 10} onClick={() => act(() => api(`/elders/${elderId}/fasting-plan`, { method: "PUT", body: JSON.stringify({ text: plan }) }), "Fasting plan saved")}>Save plan</Button>
              <Button size="sm" variant="secondary" onClick={() => act(() => post(`/elders/${elderId}/fast`, { occasion: "Ekadashi" }), "Fast noted for tomorrow")}>She&apos;s fasting tomorrow</Button>
              {data.fastingPlan && <span className="text-[11px] text-muted">set by {data.fastingPlan.setBy} {timeAgo(data.fastingPlan.setAt)}</span>}
            </div>
            {data.fasts.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{data.fasts.map((f) => <Badge key={f.date} tone="saffron">🪔 {f.date}{f.occasion ? ` · ${f.occasion}` : ""}</Badge>)}</div>}
          </Card>

          <Card>
            <CardHeader icon={HeartPulse} tone="rose" kicker="Sehat Didi · symptoms and the stroke check" title="Health checks" />
            {data.healthChecks.length ? data.healthChecks.map((h) => (
              <div key={h.checkId} className="mb-2 rounded-2xl bg-paper/70 px-3.5 py-2.5 ring-1 ring-sand">
                <div className="flex items-center gap-2"><Badge tone={h.outcome === "emergency" ? "danger" : h.outcome === "doctor_soon" ? "saffron" : "forest"}>{h.outcome.replace("_", " ")}</Badge><span className="text-[11.5px] text-muted">{timeAgo(h.createdAt)}</span></div>
                <p className="mt-1 text-[13px]">{h.symptom}</p>
                {h.fast && (h.fast.face || h.fast.arms || h.fast.speech) && <p className="text-[11.5px] text-muted">Smile: {h.fast.face ?? "–"} · Arms: {h.fast.arms ?? "–"} · Speech: {h.fast.speech ?? "–"}</p>}
                {h.redFlags.length > 0 && <p className="text-[11.5px] text-danger">{h.redFlags.join(" · ")}</p>}
              </div>
            )) : <p className="text-[13px] text-muted">No checks yet. When {n} mentions a symptom, Saathi hands the call to Sehat Didi for a 1-minute check.</p>}
          </Card>
        </div>
      </div>
    </div>
  );
}
