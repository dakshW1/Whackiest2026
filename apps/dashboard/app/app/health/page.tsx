"use client";
/**
 * Health, laid out like a calm health tracker: a hero card, a medicines card where every tablet is a
 * small tablet (two-tone when taken), then three readings cards with one big number each. The detailed
 * charts, medicines list and papers follow, grouped under plain headings.
 */
import { ArrowRight, ChevronLeft, ChevronRight, Droplet, FileText, HeartPulse, Pill, Stethoscope, ThumbsUp } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AmmaPortrait } from "@/components/AmmaPortrait";
import { AppointmentsCard, PrescriptionCard } from "@/components/CareCards";
import { HealthCard } from "@/components/HealthCard";
import { HealthCardQR } from "@/components/Insight";
import { MedicinesPanel } from "@/components/Panels";
import { WatchSection } from "@/components/WatchSection";
import { C, ChartTooltip, LegendDot, VitalChart } from "@/components/charts";
import { Card, CardHeader, Segmented, Skeleton, cx } from "@/components/ui";
import type { Errand } from "@kaiseho/shared";
import type { Profile, TrendPoint } from "@/lib/api";
import { useElder } from "@/lib/elder";
import { useApi } from "@/lib/live";

interface VitalPoint { date: string; at: string; value: number; value2?: number; context?: string; status: string }
interface VitalKind { kind: string; label: string; unit: string; count: number; avg: number | null; avg2?: number | null; min: number | null; max: number | null; outOfRange: number; latest?: { value: number; value2?: number; text: string; date: string; status: string }; series: VitalPoint[] }
interface Vitals { targets: { sugarFasting: [number, number]; sugarAfterFood: [number, number]; bpSystolic: [number, number]; bpDiastolic: [number, number]; spo2Min: number }; tracked: string[]; kinds: VitalKind[] }
interface HealthData { refills: { medId: string; name: string; stock: number; perDay: number; daysLeft: number; runsOut: string }[] }

/** One big, light number with a small unit beside it. */
function Big({ value, unit, className }: { value: ReactNode; unit?: ReactNode; className?: string }) {
  return (
    <p className={cx("flex items-baseline gap-1 leading-none font-light tracking-[-0.05em] tabular", className)}>
      {value}{unit && <span className="text-[0.32em] font-normal tracking-normal opacity-70">{unit}</span>}
    </p>
  );
}

function IconChip({ children }: { children: ReactNode }) {
  return <span className="grid size-10 place-items-center rounded-full bg-ink/[0.06] text-ink">{children}</span>;
}

/* ---------- the medicines card: a tablet for every dose ---------- */
function DoseTablets({ trend }: { trend: TrendPoint[] }) {
  const [span, setSpan] = useState<7 | 14>(7);
  const days = trend.slice(-span);
  const rows = Math.max(2, ...days.map((d) => d.taken + d.missed));
  const taken = days.reduce((a, d) => a + d.taken, 0), due = days.reduce((a, d) => a + d.taken + d.missed, 0);
  const pct = due ? Math.round((taken / due) * 100) : null;
  return (
    <section className="k-hcard k-hcard-sky relative flex h-full flex-col overflow-hidden p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="max-w-[230px]">
          <p className="text-[13px] font-semibold">Medicines status:</p>
          <p className="mt-1 text-[12px] leading-snug opacity-75">Each tablet is one dose, asked by name in her daily call. Dark means taken.</p>
        </div>
        <span className={cx("inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold", pct !== null && pct >= 90 ? "bg-[#dff26a] text-[#1d2a07]" : "bg-white/80 text-[#3b2a07]")}>
          {pct !== null && pct >= 90 ? <>Well done <ThumbsUp className="size-3.5" /></> : "Worth a gentle nudge"}
        </span>
      </div>
      {/* one column per day, one tablet per dose: the darker the grid, the more she took */}
      <div className="mt-5 flex justify-between gap-1">
        {days.map((d) => (
          <div key={d.date} className="flex min-w-0 flex-1 flex-col items-center gap-1.5" title={`${d.date}: ${d.taken} of ${d.taken + d.missed} doses`}>
            {Array.from({ length: rows }).map((_, r) => {
              const isDue = r < d.taken + d.missed, ok = r < d.taken;
              return <span key={r} className={cx("block rounded-full transition-colors", span === 7 ? "h-[44px] w-[22px]" : "h-[36px] w-[15px]",
                ok ? "bg-[linear-gradient(180deg,#1f4d68_0_50%,#2f6886_50%_100%)] shadow-[inset_0_1px_0_rgba(255,255,255,.25),0_3px_6px_-2px_rgba(12,40,60,.5)]"
                  : isDue ? "bg-white shadow-[inset_0_0_0_1.5px_rgba(255,255,255,1),0_2px_4px_-2px_rgba(12,40,60,.25)]" : "bg-white/25")} />;
            })}
            <span className="mt-0.5 text-[10.5px] font-medium opacity-70">{new Date(`${d.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "narrow" })}</span>
          </div>
        ))}
      </div>
      <div className="mt-auto flex items-end justify-between pt-5">
        <div className="flex gap-1.5">
          {([7, 14] as const).map((x) => (
            <button key={x} onClick={() => setSpan(x)} className={cx("grid size-10 place-items-center rounded-full text-[12px] font-semibold transition", span === x ? "bg-white text-[#1d2937]" : "bg-white/30 text-white hover:bg-white/45")}>{x === 7 ? "W" : "2W"}</button>
          ))}
        </div>
        <div className="text-right">
          <Big value={pct ?? "—"} unit="%" className="text-[3.6rem] text-white" />
          <p className="mt-1 text-[13px] text-white/80">{taken} of {due} doses taken</p>
        </div>
      </div>
    </section>
  );
}

/* ---------- sugar: one tick per reading, lime when it's in her target ---------- */
function SugarTicks({ series, target }: { series: VitalPoint[]; target: [number, number] }) {
  return (
    <div className="flex h-[64px] items-end gap-[5px]">
      {series.map((p) => {
        const ok = p.value >= target[0] && p.value <= target[1];
        return <span key={p.at} title={`${p.date}: ${p.value} mg/dL`} className={cx("block h-full flex-1 rounded-[3px]", ok ? "bg-[#a9c22a]" : "bg-ink/[0.08]")} />;
      })}
    </div>
  );
}

/* ---------- BP: a soft wave ---------- */
function smooth(pts: [number, number][]) {
  if (pts.length < 2) return "";
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[Math.max(0, i - 1)], [x1, y1] = pts[i], [x2, y2] = pts[i + 1], [x3, y3] = pts[Math.min(pts.length - 1, i + 2)];
    d += ` C${x1 + (x2 - x0) / 6},${y1 + (y2 - y0) / 6} ${x2 - (x3 - x1) / 6},${y2 - (y3 - y1) / 6} ${x2},${y2}`;
  }
  return d;
}
function BPWave({ series }: { series: VitalPoint[] }) {
  const W = 300, H = 90, lo = 60, hi = 160;
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  const x = (i: number) => (series.length > 1 ? (i / (series.length - 1)) * W : W / 2);
  const sys = series.map((p, i) => [x(i), y(p.value)] as [number, number]);
  const dia = series.filter((p) => p.value2).map((p, i) => [x(i), y(p.value2!)] as [number, number]);
  const last = sys.at(-1);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[96px] w-full overflow-visible" preserveAspectRatio="none">
      <path d={smooth(dia)} fill="none" stroke="#bfe0f0" strokeWidth="10" strokeLinecap="round" opacity="0.7" />
      <path d={smooth(sys)} fill="none" stroke="#8cc8e6" strokeWidth="5" strokeLinecap="round" />
      {last && <circle cx={last[0]} cy={last[1]} r="7" fill="#8cc8e6" stroke="#fff" strokeWidth="3" />}
    </svg>
  );
}

export default function HealthPage() {
  const { elderId, n } = useElder();
  const { data: trend } = useApi<TrendPoint[]>(`/elders/${elderId}/trends?days=14`);
  const { data: vitals } = useApi<Vitals>(`/elders/${elderId}/vitals`);
  const { data: health } = useApi<HealthData>(`/elders/${elderId}/health`);
  const { data: profile } = useApi<Profile>(`/elders/${elderId}/profile`);
  const { data: ov } = useApi<{ elders: { elder: { elderId: string }; ring: "green" | "amber" | "red" | "grey"; liveCall: unknown }[] }>("/family/overview");
  const [sugarCtx, setSugarCtx] = useState<"fasting" | "all">("fasting");
  const [ri, setRi] = useState(0);
  const { data: errandData } = useApi<{ errands: Errand[] }>(`/elders/${elderId}/errands`);

  const card = ov?.elders.find((x) => x.elder.elderId === elderId);
  const sugar = vitals?.kinds.find((k) => k.kind === "sugar");
  const bp = vitals?.kinds.find((k) => k.kind === "bp");
  const refills = (health?.refills ?? []).slice().sort((a, b) => a.daysLeft - b.daysLeft);
  const refill = refills[ri % Math.max(1, refills.length)];
  // Is there a real chemist order for this medicine? Only then do we say so.
  const word = refill?.name.split(" ")[0].toLowerCase() ?? "";
  const order = refill ? (errandData?.errands ?? []).find((e) => e.kind === "chemist" && !["failed", "cancelled", "delivered", "unavailable"].includes(e.status) && e.items.some((it) => it.name.toLowerCase().includes(word))) : undefined;
  const orderWord = !order ? null : order.status === "awaiting_approval" ? "Order waiting for your OK" : order.status === "queued" || order.status === "calling" ? "Calling her chemist" : order.status === "needs_family" ? "Chemist needs you" : "Refill ordered";
  const runsOut = refill ? new Date(`${refill.runsOut}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "";
  const fasting = (sugar?.series ?? []).filter((p) => p.context === "fasting");
  const sugarSeries = (sugar?.series ?? []).filter((p) => sugarCtx === "all" || p.context === "fasting");
  const bpSeries = (bp?.series ?? []).map((p) => ({ date: p.date, value: p.value, value2: p.value2 ?? null, status: p.status }));
  const bpOk = (bp?.series ?? []).filter((p) => vitals && p.value <= vitals.targets.bpSystolic[1] && (p.value2 ?? 0) <= vitals.targets.bpDiastolic[1]).length;
  const sugarOk = vitals ? fasting.filter((p) => p.value >= vitals.targets.sugarFasting[0] && p.value <= vitals.targets.sugarFasting[1]).length : 0;

  return (
    <div className="space-y-6">
      {/* ---------- row 1: hero + medicines ---------- */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="k-hcard k-hcard-hero relative min-h-[300px] overflow-hidden p-7 lg:col-span-7">
          <div className="pointer-events-none absolute inset-y-0 right-0 w-[58%] [mask-image:linear-gradient(90deg,transparent,#000_35%)]">
            <AmmaPortrait elderId={elderId} live={Boolean(card?.liveCall)} ring={card?.ring ?? "grey"} label={false} zoom={1.5} className="!aspect-auto h-full w-full !rounded-none" />
          </div>
          <div className="relative flex h-full max-w-[56%] flex-col">
            <p className="font-mono text-[10.5px] tracking-[0.16em] text-muted uppercase">Health · {n}</p>
            <h1 className="mt-3 text-[clamp(1.9rem,3.2vw,2.7rem)] leading-[1.05] font-normal tracking-[-0.04em]">Her readings, straight from her own machine.</h1>
            <p className="mt-3 text-[13px] leading-relaxed text-muted">She reads the number aloud in her daily call and KaiseHo writes it down. It never diagnoses or changes a dose.</p>
            <div className="mt-auto flex flex-wrap items-end justify-between gap-3 pt-6">
              <div>
                <p className="text-[11.5px] text-muted">Looking after</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">{(profile?.elder.conditions ?? []).map((c) => <span key={c} className="rounded-full bg-white/70 px-2.5 py-1 text-[11.5px] font-medium capitalize text-[#1d2937]">{c}</span>)}</div>
              </div>
            </div>
          </div>
          <Link href={`/elder/${elderId}/brief`} className="absolute right-6 bottom-6 flex h-12 items-center gap-3 rounded-full bg-[#111] pr-1.5 pl-5 text-[14px] font-semibold text-white shadow-[0_14px_30px_-12px_rgba(0,0,0,.6)] transition hover:gap-4">
            Doctor brief<span className="grid size-9 place-items-center rounded-full bg-white text-[#111]"><ArrowRight className="size-4" /></span>
          </Link>
        </section>
        <div className="lg:col-span-5">{trend ? <DoseTablets trend={trend} /> : <Skeleton className="h-full min-h-[300px]" />}</div>
      </div>

      {/* ---------- row 2: three readings ---------- */}
      <div className="grid gap-5 md:grid-cols-3">
        {/* refill */}
        <section className="k-hcard flex min-h-[290px] flex-col p-6">
          <div className="flex -space-x-2">{[0, 1, 2].map((k) => <span key={k} className={cx("grid size-9 place-items-center rounded-full border-2 border-[var(--k-hcard-bg)]", ["bg-[#ffd7c2] text-[#b5521b]", "bg-[#d3ebea] text-[#1d6f73]", "bg-[#e2e3f6] text-[#4c4fa0]"][k])}><Pill className="size-4" /></span>)}</div>
          <p className="mt-4 text-[18px] leading-snug font-medium tracking-[-0.02em]">{refill ? <>{refill.name} runs low soon</> : "No refills to worry about"}</p>
          <div className="mt-auto">
            {refill && (orderWord
              ? <Link href="/app/errands" className="inline-flex items-center gap-1.5 rounded-full bg-[#111] px-3 py-1.5 text-[11.5px] font-semibold text-white"><Pill className="size-3" />{orderWord}</Link>
              : <Link href="/app/errands" className="inline-flex items-center gap-1.5 rounded-full border border-sand-deep px-3 py-1.5 text-[11.5px] font-semibold text-ink hover:bg-ink/[0.04]"><Pill className="size-3" />Order from her chemist</Link>)}
            {refill ? (
              <Link href="/app/errands" className={cx("group mt-3 flex items-center gap-3 rounded-[18px] p-3 transition hover:brightness-[0.98]",
                refill.daysLeft <= 5 ? "bg-danger-soft ring-1 ring-danger/25" : refill.daysLeft <= 10 ? "bg-warn-soft ring-1 ring-warn/30" : "bg-ink/[0.04] ring-1 ring-sand")}>
                <span className={cx("grid size-10 shrink-0 place-items-center rounded-full text-white", refill.daysLeft <= 5 ? "animate-danger bg-danger" : refill.daysLeft <= 10 ? "bg-warn" : "bg-ink/40")}><Pill className="size-4.5" /></span>
                <span className="min-w-0 flex-1">
                  <span className={cx("block text-[14px] leading-tight font-semibold", refill.daysLeft <= 5 ? "text-danger" : refill.daysLeft <= 10 ? "text-warn" : "text-ink")}>{refill.stock} tablets left · {refill.perDay} a day</span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-muted">Runs out on {runsOut}{order ? ` · ${order.vendorName}` : ""}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted transition group-hover:translate-x-0.5" />
              </Link>
            ) : <p className="mt-3 border-t border-sand pt-3 text-[12.5px] leading-relaxed text-muted">KaiseHo counts tablets from each dose she logs.</p>}
            <div className="mt-3 flex items-end justify-between">
              <Big value={refill?.daysLeft ?? "—"} unit={refill ? (refill.daysLeft === 1 ? "day left" : "days left") : undefined} className="text-[2.4rem]" />
              <div className="flex gap-1.5">
                <button aria-label="Previous medicine" disabled={refills.length < 2} onClick={() => setRi((i) => (i + refills.length - 1) % refills.length)} className="grid size-8 place-items-center rounded-full border border-sand disabled:opacity-40"><ChevronLeft className="size-4" /></button>
                <button aria-label="Next medicine" disabled={refills.length < 2} onClick={() => setRi((i) => (i + 1) % refills.length)} className="grid size-8 place-items-center rounded-full border border-sand disabled:opacity-40"><ChevronRight className="size-4" /></button>
              </div>
            </div>
          </div>
        </section>

        {/* sugar */}
        <section className="k-hcard flex min-h-[290px] flex-col p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5"><IconChip><Droplet className="size-4" /></IconChip><p className="text-[18px] font-medium tracking-[-0.02em]">Fasting sugar</p></div>
            <p className="text-[13px] font-semibold tabular">{vitals?.targets.sugarFasting.join("–")} <span className="font-normal text-muted">mg/dL</span></p>
          </div>
          <div className="mt-2 flex justify-between text-[11.5px] text-muted"><span>Latest reading</span><span>Her target</span></div>
          <Big value={sugar?.latest?.value ?? "—"} unit="/mg/dL" className="mt-4 text-[3.2rem]" />
          {vitals ? <div className="mt-4"><div className="mb-1.5 flex justify-between text-[10.5px] text-faint"><span>{fasting.length} readings</span><span>{sugarOk} in range</span></div><SugarTicks series={fasting} target={vitals.targets.sugarFasting} /></div> : <Skeleton className="mt-4 h-16" />}
          <div className="mt-auto grid grid-cols-3 gap-2 border-t border-sand pt-3">
            {[["Average", sugar?.avg], ["Lowest", sugar?.min], ["Highest", sugar?.max]].map(([l, v]) => (
              <div key={l as string}><p className="text-[17px] font-medium tabular">{(v as number | null) ?? "—"} <span className="text-[11px] font-normal text-muted">mg/dL</span></p><p className="text-[11px] text-muted">{l as string}</p></div>
            ))}
          </div>
        </section>

        {/* blood pressure */}
        <section className="k-hcard flex min-h-[290px] flex-col p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5"><IconChip><HeartPulse className="size-4" /></IconChip><p className="text-[18px] font-medium tracking-[-0.02em]">Blood pressure</p></div>
            <p className="text-[13px] font-semibold tabular">{bp?.avg ?? "—"}/{bp?.avg2 ?? "—"} <span className="font-normal text-muted">avg</span></p>
          </div>
          <div className="mt-2 flex justify-between text-[11.5px] text-muted"><span>Target under {vitals?.targets.bpSystolic[1]}/{vitals?.targets.bpDiastolic[1]}</span><span>14 days</span></div>
          <div className="mt-3">{bp ? <BPWave series={bp.series} /> : <Skeleton className="h-24" />}</div>
          <div className="mt-auto flex items-end justify-between pt-3">
            <Big value={bp?.latest ? `${bp.latest.value}/${bp.latest.value2}` : "—"} unit="mmHg" className="text-[2.6rem]" />
            <div className="text-right text-[11.5px] leading-snug text-muted"><p>{bpOk} of {bp?.series.length ?? 0} readings</p><p className="font-semibold text-ink">{bp && bpOk === bp.series.length ? "Keep it up!" : "in her range"}</p></div>
          </div>
        </section>
      </div>

      {/* ---------- from her watch (Galaxy Watch via Health Connect) ---------- */}
      <WatchSection elderId={elderId} />

      {/* ---------- medicines and appointments ---------- */}
      <h2 className="pt-2 text-[1.25rem] font-medium tracking-[-0.03em]">Medicines &amp; appointments</h2>
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7"><MedicinesPanel elderId={elderId} /></div>
        <div className="lg:col-span-5"><AppointmentsCard elderId={elderId} name={n} /></div>
      </div>

      {/* ---------- detailed readings ---------- */}
      <h2 className="pt-2 text-[1.25rem] font-medium tracking-[-0.03em]">Every reading</h2>
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <CardHeader icon={Droplet} tone="teal" kicker={sugar?.latest ? `Latest: ${sugar.latest.text}` : "Blood sugar"} title="Sugar readings" />
            <Segmented value={sugarCtx} onChange={setSugarCtx} options={[{ value: "fasting", label: "Fasting" }, { value: "all", label: "All readings" }]} />
          </div>
          {!vitals ? <Skeleton className="h-[240px]" /> : sugarSeries.length ? <VitalChart data={sugarSeries} range={sugarCtx === "fasting" ? vitals.targets.sugarFasting : vitals.targets.sugarAfterFood} unit="mg/dL" name="Sugar" color={C.c2} height={240} /> : <p className="text-sm text-muted">No sugar readings yet.</p>}
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-sand pt-3">
            <LegendDot color={C.c2}>Reading</LegendDot><LegendDot color="var(--k-warn)">Above target</LegendDot><LegendDot color={C.good}>Doctor&apos;s target range</LegendDot>
          </div>
        </Card>
        <Card className="lg:col-span-5">
          <CardHeader icon={HeartPulse} tone="rose" kicker={bp?.latest ? `Latest: ${bp.latest.text}` : "Blood pressure"} title="Blood pressure" />
          {!vitals ? <Skeleton className="h-[240px]" /> : bpSeries.length ? <BPChart data={bpSeries} sys={vitals.targets.bpSystolic} dia={vitals.targets.bpDiastolic} /> : <p className="text-sm text-muted">No BP readings yet.</p>}
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-sand pt-3">
            <LegendDot color={C.c4}>Systolic</LegendDot><LegendDot color={C.c3}>Diastolic</LegendDot>
          </div>
        </Card>
      </div>

      {/* ---------- papers ---------- */}
      <h2 className="flex items-center gap-2 pt-2 text-[1.25rem] font-medium tracking-[-0.03em]"><FileText className="size-5 text-muted" />Papers for the doctor</h2>
      <div className="grid gap-5 lg:grid-cols-2">
        <PrescriptionCard elderId={elderId} />
        <HealthCardQR elderId={elderId} name={n} />
      </div>
      <HealthCard elderId={elderId} />
      <p className="flex items-center gap-1.5 text-[12px] text-faint"><Stethoscope className="size-3.5" />KaiseHo never diagnoses. Anything unusual is marked “worth mentioning to her doctor”.</p>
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
