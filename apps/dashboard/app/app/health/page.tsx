"use client";
import { Activity, Droplet, HeartPulse, Pill, Stethoscope, Syringe } from "lucide-react";
import { useState } from "react";
import { AppointmentsCard, PrescriptionCard } from "@/components/CareCards";
import { HealthCard } from "@/components/HealthCard";
import { HealthCardQR } from "@/components/Insight";
import { MedicinesPanel } from "@/components/Panels";
import { Area, AreaChart, CartesianGrid, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { C, ChartTooltip, DoseChart, Kpi, LegendDot, Sparkline, VitalChart } from "@/components/charts";
import { Badge, Button, Card, CardHeader, PageTitle, Segmented, Skeleton, cx } from "@/components/ui";
import type { Profile, TrendPoint } from "@/lib/api";
import { useElder } from "@/lib/elder";
import { useApi } from "@/lib/live";

interface VitalPoint { date: string; at: string; value: number; value2?: number; context?: string; status: string }
interface VitalKind { kind: string; label: string; unit: string; count: number; avg: number | null; avg2?: number | null; min: number | null; max: number | null; outOfRange: number; latest?: { value: number; value2?: number; text: string; date: string; status: string }; series: VitalPoint[] }
interface Vitals { targets: { sugarFasting: [number, number]; sugarAfterFood: [number, number]; bpSystolic: [number, number]; bpDiastolic: [number, number]; spo2Min: number }; tracked: string[]; kinds: VitalKind[] }
interface HealthData { refills: { medId: string; name: string; stock: number; perDay: number; daysLeft: number; runsOut: string }[] }

/** Calendar strip: one square per dose-day, coloured by how many doses were taken. */
function DoseCalendar({ data }: { data: TrendPoint[] }) {
  return (
    <div className="grid grid-cols-7 gap-1.5">
      {data.map((d) => {
        const due = d.taken + d.missed;
        const pct = due ? d.taken / due : null;
        return (
          <div key={d.date} title={`${d.date}: ${d.taken}/${due} doses`} className={cx("grid aspect-square place-items-center rounded-[8px] text-[11px] font-semibold tabular",
            pct === null ? "bg-ink/[0.05] text-faint" : pct === 1 ? "bg-good text-on-good" : pct > 0 ? "bg-warn-soft text-warn ring-1 ring-warn/40" : "bg-danger-soft text-danger")}>
            {new Date(`${d.date}T00:00:00`).getDate()}
          </div>
        );
      })}
    </div>
  );
}

export default function HealthPage() {
  const { elderId, n } = useElder();
  const { data: trend } = useApi<TrendPoint[]>(`/elders/${elderId}/trends?days=14`);
  const { data: vitals } = useApi<Vitals>(`/elders/${elderId}/vitals`);
  const { data: health } = useApi<HealthData>(`/elders/${elderId}/health`);
  const { data: profile } = useApi<Profile>(`/elders/${elderId}/profile`);
  const [sugarCtx, setSugarCtx] = useState<"fasting" | "all">("fasting");

  const sugar = vitals?.kinds.find((k) => k.kind === "sugar");
  const bp = vitals?.kinds.find((k) => k.kind === "bp");
  const t = trend ?? [];
  const taken = t.reduce((a, x) => a + x.taken, 0), due = t.reduce((a, x) => a + x.taken + x.missed, 0);
  const adherence = due ? Math.round((taken / due) * 100) : null;
  const refill = health?.refills.slice().sort((a, b) => a.daysLeft - b.daysLeft)[0];
  const sugarSeries = (sugar?.series ?? []).filter((p) => sugarCtx === "all" || p.context === "fasting");
  const bpSeries = (bp?.series ?? []).map((p) => ({ date: p.date, value: p.value, value2: p.value2 ?? null, status: p.status }));
  const sugarDelta = sugar && sugar.series.length > 1 ? sugar.series.at(-1)!.value - sugar.series[0].value : null;

  return (
    <div className="space-y-5">
      <PageTitle kicker="Health" title={<>Medicines, readings, <span className="font-serif font-normal text-saffron italic">the doctor</span>.</>}
        sub={`Logged by voice in ${n}'s daily call: she reads the number off the machine and KaiseHo writes it down. It never diagnoses or changes a dose.`}>
        <Button variant="secondary" icon={Stethoscope} href={`/elder/${elderId}/brief`}>Doctor brief</Button>
      </PageTitle>

      {profile && (
        <div className="animate-fade-up -mt-2 flex flex-wrap items-center gap-2">
          {profile.elder.conditions.map((c) => <Badge key={c} tone="neutral" className="capitalize">{c}</Badge>)}
          <span className="text-[12px] text-faint">·</span>
          <span className="text-[12.5px] text-muted">{profile.meds.length} medicine{profile.meds.length === 1 ? "" : "s"} · readings: {vitals?.tracked.join(" & ") ?? "…"}</span>
        </div>
      )}

      {/* ---------- KPIs ---------- */}
      <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Doses taken · 14 days" icon={Pill} tone="c5" value={adherence ?? "—"} unit="%" foot={`${taken} of ${due} doses`}
          chart={<Sparkline data={t.map((x) => x.adherence)} domain={[0, 100]} color={C.c5} width={110} />} />
        <Kpi label="Fasting sugar · average" icon={Droplet} tone="c2" value={sugar?.avg ?? "—"} unit="mg/dL" delta={sugarDelta} deltaGood="down" foot={sugar ? `${sugar.outOfRange} of ${sugar.count} above target` : ""}
          chart={<Sparkline data={(sugar?.series ?? []).map((p) => p.value)} color={C.c2} width={110} />} />
        <Kpi label="Blood pressure · latest" icon={HeartPulse} tone="c4" value={bp?.latest ? `${bp.latest.value}/${bp.latest.value2}` : "—"} unit="mmHg" foot={bp?.avg ? `average ${bp.avg}/${bp.avg2}` : ""}
          chart={<Sparkline data={(bp?.series ?? []).map((p) => p.value)} color={C.c4} width={110} />} />
        <Kpi label="Next refill" icon={Syringe} tone="c1" value={refill ? refill.daysLeft : "—"} unit={refill ? (refill.daysLeft === 1 ? "day left" : "days left") : undefined}
          foot={refill ? `${refill.name} · ${refill.stock} tablets` : "stock not tracked"}
          chart={refill ? (
            <div className="w-[96px]">
              <div className="h-2 overflow-hidden rounded-full bg-ink/[0.07]"><div className={cx("h-full rounded-full", refill.daysLeft <= 5 ? "bg-danger" : "bg-saffron")} style={{ width: `${Math.min(100, (refill.daysLeft / 30) * 100)}%` }} /></div>
              <p className="mt-1.5 text-right text-[11px] text-faint">of a month</p>
            </div>
          ) : undefined} />
      </div>

      {/* ---------- vitals charts ---------- */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <CardHeader icon={Droplet} tone="teal" kicker={sugar?.latest ? `Latest: ${sugar.latest.text}` : "Blood sugar"} title="Sugar readings" />
            <Segmented value={sugarCtx} onChange={setSugarCtx} options={[{ value: "fasting", label: "Fasting" }, { value: "all", label: "All readings" }]} />
          </div>
          {!vitals ? <Skeleton className="h-[240px]" /> : sugarSeries.length ? <VitalChart data={sugarSeries} range={sugarCtx === "fasting" ? vitals.targets.sugarFasting : vitals.targets.sugarAfterFood} unit="mg/dL" name="Sugar" color={C.c2} height={240} /> : <p className="text-sm text-muted">No sugar readings yet.</p>}
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-sand pt-3">
            <LegendDot color={C.c2}>Reading</LegendDot><LegendDot color="var(--k-warn)">Above target</LegendDot><LegendDot color={C.good}>Doctor&apos;s target range</LegendDot>
            {sugar && <span className="ml-auto text-[12px] text-muted">range {sugar.min}–{sugar.max} mg/dL</span>}
          </div>
        </Card>
        <Card className="lg:col-span-5">
          <CardHeader icon={Activity} tone="rose" kicker={bp?.latest ? `Latest: ${bp.latest.text}` : "Blood pressure"} title="Blood pressure" />
          {!vitals ? <Skeleton className="h-[240px]" /> : bpSeries.length ? (
            <BPChart data={bpSeries} sys={vitals.targets.bpSystolic} dia={vitals.targets.bpDiastolic} />
          ) : <p className="text-sm text-muted">No BP readings yet.</p>}
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-sand pt-3">
            <LegendDot color={C.c4}>Systolic</LegendDot><LegendDot color={C.c3}>Diastolic</LegendDot>
            <span className="ml-auto text-[12px] text-muted">target under {vitals?.targets.bpSystolic[1]}/{vitals?.targets.bpDiastolic[1]}</span>
          </div>
        </Card>
      </div>

      {/* ---------- medicines ---------- */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          {/* MedicinesPanel is h-full; the wrapper keeps it from taking the whole column and pushing the appointments card into the next row. */}
          <div><MedicinesPanel elderId={elderId} /></div>
          <AppointmentsCard elderId={elderId} name={n} />
        </div>
        <Card className="lg:col-span-5">
          <CardHeader icon={Pill} tone="forest" kicker="Doses per day · 14 days" title="Adherence" action={adherence !== null ? <Badge tone={adherence >= 90 ? "forest" : adherence >= 70 ? "warn" : "danger"}>{adherence}% taken</Badge> : undefined} />
          {trend ? <DoseChart data={trend} height={170} /> : <Skeleton className="h-[170px]" />}
          {trend && <div className="mt-4"><p className="mb-2 text-[12px] font-medium text-muted">Day by day</p><DoseCalendar data={trend} /></div>}
          <p className="mt-3 text-[12px] text-muted">Critical medicines get one short follow-up call when a dose isn&apos;t taken yet.</p>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <PrescriptionCard elderId={elderId} />
        <HealthCardQR elderId={elderId} name={n} />
      </div>
      <HealthCard elderId={elderId} />
    </div>
  );
}

/* BP as two lines (systolic over diastolic) with the target band shaded. */
function BPChart({ data, sys, dia }: { data: { date: string; value: number; value2: number | null }[]; sys: [number, number]; dia: [number, number] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="bpSys" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--k-c4)" stopOpacity={0.22} /><stop offset="95%" stopColor="var(--k-c4)" stopOpacity={0} /></linearGradient>
        </defs>
        <CartesianGrid vertical={false} />
        <ReferenceArea y1={sys[0]} y2={sys[1]} fill="var(--k-good)" fillOpacity={0.06} stroke="none" />
        <ReferenceArea y1={dia[0]} y2={dia[1]} fill="var(--k-violet)" fillOpacity={0.05} stroke="none" />
        <XAxis dataKey="date" tickFormatter={(d: string) => String(new Date(`${d}T00:00:00`).getDate())} tick={{ fontSize: 11, fill: "var(--k-faint)" }} axisLine={false} tickLine={false} />
        <YAxis domain={[50, 160]} ticks={[60, 90, 120, 150]} tick={{ fontSize: 11, fill: "var(--k-faint)" }} axisLine={false} tickLine={false} width={34} />
        <Tooltip cursor={{ stroke: "var(--k-line-strong)" }} content={(p) => <ChartTooltip active={p.active} payload={p.payload as never} label={p.label} format={(v) => `${v} mmHg`} />} />
        <Area type="monotone" dataKey="value" name="Systolic" stroke="var(--k-c4)" strokeWidth={2.2} fill="url(#bpSys)" dot={{ r: 3, fill: "var(--k-c4)", stroke: "var(--k-surface)", strokeWidth: 1.5 }} animationDuration={900} />
        <Area type="monotone" dataKey="value2" name="Diastolic" stroke="var(--k-c3)" strokeWidth={2.2} fill="transparent" dot={{ r: 3, fill: "var(--k-c3)", stroke: "var(--k-surface)", strokeWidth: 1.5 }} animationDuration={900} />
      </AreaChart>
    </ResponsiveContainer>
  );
}
