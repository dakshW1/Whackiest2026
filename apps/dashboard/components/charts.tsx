"use client";
/**
 * KaiseHo data viz kit. One look for every chart: hairline grid, no axis lines, gradient area fills,
 * rounded bars, a card-style tooltip, and colours from the --k-c1..c5 series tokens so light and dark
 * mode both stay readable.
 */
import type { LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { useId, type ReactNode } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, Pie, PieChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Delta, cx } from "./ui";

export const C = { c1: "var(--k-c1)", c2: "var(--k-c2)", c3: "var(--k-c3)", c4: "var(--k-c4)", c5: "var(--k-c5)", good: "var(--k-good)", danger: "var(--k-danger)", warn: "var(--k-warn)", faint: "var(--k-faint)" };

const dayNum = (d: string) => String(new Date(`${d}T00:00:00`).getDate());
const dayLong = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const tick = { fontSize: 11, fill: "var(--k-faint)" };

/* ---------- tooltip ---------- */
type TipRow = { name?: string | number; value?: unknown; color?: string; dataKey?: unknown; payload?: Record<string, unknown> };
export function ChartTooltip({ active, payload, label, format, labelFormat = dayLong }: { active?: boolean; payload?: TipRow[]; label?: unknown; format?: (v: number, key: string) => string; labelFormat?: (l: string) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-[150px] rounded-[12px] border border-sand bg-raised px-3 py-2.5 text-[12px] shadow-[var(--shadow-pop)]">
      <p className="mb-1.5 font-medium text-muted">{labelFormat(String(label ?? ""))}</p>
      {payload.filter((p) => p.value !== null && p.value !== undefined).map((p) => (
        <p key={String(p.dataKey)} className="flex items-center gap-2 py-0.5">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          <span className="flex-1 text-muted">{p.name}</span>
          <span className="font-semibold text-ink tabular">{format ? format(Number(p.value), String(p.dataKey)) : String(p.value)}</span>
        </p>
      ))}
    </div>
  );
}

/* ---------- smooth path helper (Catmull-Rom → Bézier) ---------- */
function smoothPath(pts: [number, number][]) {
  if (pts.length < 2) return "";
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    const t = 0.18;
    d += ` C${p1[0] + (p2[0] - p0[0]) * t},${p1[1] + (p2[1] - p0[1]) * t} ${p2[0] - (p3[0] - p1[0]) * t},${p2[1] - (p3[1] - p1[1]) * t} ${p2[0]},${p2[1]}`;
  }
  return d;
}

/** Tiny trend line with a gradient wash and a live dot on the latest value. */
export function Sparkline({ data, color = C.c1, width = 132, height = 40, domain, className }: { data: (number | null)[]; color?: string; width?: number; height?: number; domain?: [number, number]; className?: string }) {
  const id = useId().replace(/:/g, "");
  const vals = data.map((v, i) => [i, v] as const).filter(([, v]) => v !== null) as [number, number][];
  if (vals.length < 2) return <div style={{ width, height }} className={className} />;
  const lo = domain?.[0] ?? Math.min(...vals.map((v) => v[1]));
  const hi = domain?.[1] ?? Math.max(...vals.map((v) => v[1]));
  const span = hi - lo || 1;
  const pad = 4;
  const pts = vals.map(([i, v]) => [pad + (i / (data.length - 1)) * (width - pad * 2), pad + (1 - (v - lo) / span) * (height - pad * 2)] as [number, number]);
  const line = smoothPath(pts);
  const last = pts[pts.length - 1];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={cx("overflow-visible", className)} aria-hidden>
      <defs><linearGradient id={`sp${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.28} /><stop offset="100%" stopColor={color} stopOpacity={0} /></linearGradient></defs>
      <path d={`${line} L${last[0]},${height} L${pts[0][0]},${height} Z`} fill={`url(#sp${id})`} />
      <motion.path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: [0.4, 0, 0.2, 1] }} />
      <circle cx={last[0]} cy={last[1]} r={6} fill={color} opacity={0.18} />
      <circle cx={last[0]} cy={last[1]} r={3} fill={color} stroke="var(--k-surface)" strokeWidth={1.5} />
    </svg>
  );
}

/** Tiny bars (calls per day, doses). */
export function MiniBars({ data, color = C.c2, height = 40, highlightLast = true, labels }: { data: number[]; color?: string; height?: number; highlightLast?: boolean; labels?: string[] }) {
  const max = Math.max(1, ...data);
  return (
    <div className="flex items-end gap-[5px]" style={{ height: height + (labels ? 16 : 0) }}>
      {data.map((v, i) => (
        <div key={i} className="flex flex-1 flex-col items-center gap-1">
          <div className="flex w-full items-end" style={{ height }}>
            <motion.div initial={{ height: 0 }} animate={{ height: `${v ? 18 + (v / max) * 82 : 8}%` }} transition={{ duration: 0.7, delay: i * 0.04, ease: [0.2, 0.8, 0.2, 1] }}
              className="w-full rounded-[4px]" style={{ background: v ? color : "var(--k-line)", opacity: v && highlightLast && i !== data.length - 1 ? 0.55 : 1 }} />
          </div>
          {labels && <span className="text-[10px] text-faint">{labels[i]}</span>}
        </div>
      ))}
    </div>
  );
}

/** 270° gauge for a 0–100 score. */
export function ScoreRing({ value, size = 188, stroke = 14, label, sub, color = C.c1, baseline }: { value: number | null; size?: number; stroke?: number; label?: ReactNode; sub?: ReactNode; color?: string; baseline?: number | null }) {
  const id = useId().replace(/:/g, "");
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const arc = circ * 0.75;
  const v = Math.max(0, Math.min(100, value ?? 0));
  const angleFor = (p: number) => (135 + (p / 100) * 270) * (Math.PI / 180);
  const bx = baseline !== null && baseline !== undefined ? size / 2 + r * Math.cos(angleFor(baseline)) : null;
  const by = baseline !== null && baseline !== undefined ? size / 2 + r * Math.sin(angleFor(baseline)) : null;
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="1" x2="1" y2="0"><stop offset="0%" stopColor="var(--k-c4)" /><stop offset="55%" stopColor={color} /><stop offset="100%" stopColor="var(--k-warn)" /></linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--k-line)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${arc} ${circ}`} transform={`rotate(135 ${size / 2} ${size / 2})`} />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#g${id})`} strokeWidth={stroke} strokeLinecap="round" transform={`rotate(135 ${size / 2} ${size / 2})`}
          initial={{ strokeDasharray: `0 ${circ}` }} animate={{ strokeDasharray: `${(v / 100) * arc} ${circ}` }} transition={{ duration: 1.4, ease: [0.3, 0.7, 0.2, 1] }} />
        {bx !== null && by !== null && <circle cx={bx} cy={by} r={4} fill="var(--k-surface)" stroke="var(--k-ink)" strokeWidth={2} />}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <p className="text-[3rem] leading-none font-semibold tracking-[-0.05em] tabular">{value ?? "—"}</p>
          {label && <p className="mt-1 text-[12px] font-medium text-muted">{label}</p>}
          {sub}
        </div>
      </div>
    </div>
  );
}

/* ---------- main trend chart ---------- */
export type Series = { key: string; name: string; color: string; dashed?: boolean; area?: boolean };
export function TrendChart({ data, series, height = 240, domain, format, yTicks, band, xKey = "date", referenceY }: {
  data: Record<string, unknown>[]; series: Series[]; height?: number | `${number}%`; domain?: [number, number]; format?: (v: number, key: string) => string; yTicks?: number[];
  band?: { from: number; to: number; label?: string }; xKey?: string; referenceY?: { y: number; label: string };
}) {
  const id = useId().replace(/:/g, "");
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
        <defs>
          {series.map((s) => (
            <linearGradient key={s.key} id={`a${id}${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={0.3} /><stop offset="95%" stopColor={s.color} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid strokeDasharray="0" vertical={false} />
        {band && <ReferenceArea y1={band.from} y2={band.to} fill="var(--k-good)" fillOpacity={0.07} stroke="none" />}
        {referenceY && <ReferenceLine y={referenceY.y} stroke="var(--k-faint)" strokeDasharray="4 4" label={{ value: referenceY.label, position: "insideTopRight", fill: "var(--k-faint)", fontSize: 11 }} />}
        <XAxis dataKey={xKey} tickFormatter={dayNum} tick={tick} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={14} />
        <YAxis domain={domain ?? ["auto", "auto"]} ticks={yTicks} tick={tick} axisLine={false} tickLine={false} width={34} />
        <Tooltip cursor={{ stroke: "var(--k-line-strong)", strokeWidth: 1 }} content={(p) => <ChartTooltip active={p.active} payload={p.payload as unknown as TipRow[]} label={p.label} format={format} />} />
        {series.map((s) => (
          <Area key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2.2} strokeDasharray={s.dashed ? "5 4" : undefined}
            fill={s.area === false ? "transparent" : `url(#a${id}${s.key})`} connectNulls dot={false}
            activeDot={{ r: 4.5, strokeWidth: 2, stroke: "var(--k-surface)", fill: s.color }} animationDuration={900} />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Stacked dose bars: taken vs missed per day. */
export function DoseChart({ data, height = 200 }: { data: { date: string; taken: number; missed: number }[]; height?: number | `${number}%` }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
        <CartesianGrid vertical={false} />
        <XAxis dataKey="date" tickFormatter={dayNum} tick={tick} axisLine={false} tickLine={false} interval={0} />
        <YAxis allowDecimals={false} tick={tick} axisLine={false} tickLine={false} width={28} />
        <Tooltip cursor={{ fill: "var(--k-line)", opacity: 0.5 }} content={(p) => <ChartTooltip active={p.active} payload={p.payload as unknown as TipRow[]} label={p.label} />} />
        <Bar dataKey="taken" stackId="a" name="Taken" fill={C.good} radius={[0, 0, 4, 4]} animationDuration={800} />
        <Bar dataKey="missed" stackId="a" name="Missed" fill={C.danger} radius={[4, 4, 0, 0]} animationDuration={800} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Readings with the doctor's target band; out-of-range dots turn warm. */
export function VitalChart({ data, range, unit, color = C.c2, height = 210, name }: { data: { date: string; value: number; status?: string }[]; range?: [number, number]; unit: string; color?: string; height?: number; name: string }) {
  const id = useId().replace(/:/g, "");
  const vals = data.map((d) => d.value);
  const lo = Math.min(...vals, range?.[0] ?? Infinity);
  const hi = Math.max(...vals, range?.[1] ?? -Infinity);
  const pad = (hi - lo) * 0.18 || 10;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
        <defs><linearGradient id={`v${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.25} /><stop offset="95%" stopColor={color} stopOpacity={0} /></linearGradient></defs>
        <CartesianGrid vertical={false} />
        {range && <ReferenceArea y1={range[0]} y2={range[1]} fill="var(--k-good)" fillOpacity={0.08} stroke="none" />}
        {range && <ReferenceLine y={range[1]} stroke="var(--k-good)" strokeOpacity={0.5} strokeDasharray="4 4" />}
        <XAxis dataKey="date" tickFormatter={dayNum} tick={tick} axisLine={false} tickLine={false} minTickGap={12} />
        <YAxis domain={[Math.floor(lo - pad), Math.ceil(hi + pad)]} tick={tick} axisLine={false} tickLine={false} width={36} />
        <Tooltip cursor={{ stroke: "var(--k-line-strong)" }} content={(p) => <ChartTooltip active={p.active} payload={p.payload as unknown as TipRow[]} label={p.label} format={(v) => `${v} ${unit}`} />} />
        <Area type="monotone" dataKey="value" name={name} stroke={color} strokeWidth={2.2} fill={`url(#v${id})`} animationDuration={900}
          dot={(props: { cx?: number; cy?: number; payload?: { status?: string }; index?: number }) => {
            const out = props.payload?.status && props.payload.status !== "normal";
            return <circle key={props.index} cx={props.cx} cy={props.cy} r={out ? 4 : 2.6} fill={out ? "var(--k-warn)" : color} stroke="var(--k-surface)" strokeWidth={out ? 2 : 1} />;
          }}
          activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--k-surface)", fill: color }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Ring chart with a centre label. */
export function Donut({ data, size = 168, thickness = 18, center }: { data: { name: string; value: number; color: string }[]; size?: number; thickness?: number; center?: ReactNode }) {
  const total = data.reduce((a, b) => a + b.value, 0);
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={total ? data : [{ name: "none", value: 1, color: "var(--k-line)" }]} dataKey="value" innerRadius={size / 2 - thickness} outerRadius={size / 2} paddingAngle={total && data.length > 1 ? 3 : 0} cornerRadius={6} stroke="none" startAngle={90} endAngle={-270} animationDuration={900}>
            {(total ? data : [{ name: "none", value: 1, color: "var(--k-line)" }]).map((d) => <Cell key={d.name} fill={d.color} />)}
          </Pie>
          {total > 0 && <Tooltip content={(p) => <ChartTooltip active={p.active} payload={(p.payload as unknown as TipRow[])?.map((x) => ({ ...x, color: (x.payload as { color?: string })?.color }))} label={(p.payload?.[0] as { name?: string } | undefined)?.name} labelFormat={(l) => l} />} />}
        </PieChart>
      </ResponsiveContainer>
      {center && <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">{center}</div>}
    </div>
  );
}

/** Horizontal meter with "before" marker (wellbeing dimensions). */
export function MeterRow({ label, now, before, color = C.c1 }: { label: string; now: number; before?: number | null; color?: string }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[12.5px]">
        <span className="font-medium">{label}</span>
        <span className="flex items-center gap-2 text-muted tabular">{now}{before !== null && before !== undefined && <Delta value={now - before} />}</span>
      </div>
      <div className="relative h-2 rounded-full bg-ink/[0.07]">
        <motion.div className="h-full rounded-full" style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${Math.max(3, now)}%` }} transition={{ duration: 1, ease: [0.3, 0.7, 0.2, 1] }} />
        {before !== null && before !== undefined && <span className="absolute top-1/2 h-3.5 w-[2px] -translate-y-1/2 rounded-full bg-ink/45" style={{ left: `${before}%` }} title={`two weeks ago: ${before}`} />}
      </div>
    </div>
  );
}

/** KPI card: label, value, delta, a chart slot and a footnote. */
export function Kpi({ label, value, unit, delta, deltaGood = "up", deltaSuffix, foot, chart, icon: Icon, tone = "c1", className }: {
  label: string; value: ReactNode; unit?: ReactNode; delta?: number | null; deltaGood?: "up" | "down"; deltaSuffix?: string; foot?: ReactNode; chart?: ReactNode; icon?: LucideIcon; tone?: "c1" | "c2" | "c3" | "c4" | "c5"; className?: string;
}) {
  const t = { c1: "bg-saffron-soft text-saffron", c2: "bg-teal-soft text-teal", c3: "bg-violet-soft text-violet", c4: "bg-rose-soft text-rose", c5: "bg-good-soft text-good" }[tone];
  return (
    <section className={cx("k-glass k-spot flex flex-col rounded-[18px] p-4.5", className)}>
      <div className="flex items-center gap-2">
        {Icon && <span className={cx("grid size-7 place-items-center rounded-[8px]", t)}><Icon className="size-3.5" strokeWidth={2.3} /></span>}
        <p className="text-[12.5px] font-medium text-muted">{label}</p>
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <p className="flex shrink-0 items-baseline gap-1 text-[1.9rem] leading-none font-semibold tracking-[-0.04em] whitespace-nowrap tabular">{value}{unit && <span className="text-[14px] font-medium tracking-normal text-muted">{unit}</span>}</p>
        {chart && <div className="flex min-w-0 justify-end overflow-hidden">{chart}</div>}
      </div>
      <div className="mt-3 flex min-h-5 items-center gap-1.5 overflow-hidden border-t border-sand pt-2.5 text-[12px] whitespace-nowrap text-muted"><Delta value={delta} good={deltaGood} suffix={deltaSuffix} /><span className="truncate">{foot}</span></div>
    </section>
  );
}

export function LegendDot({ color, children, dashed }: { color: string; children: ReactNode; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
      {dashed ? <span className="h-0 w-3.5 border-t-2 border-dashed" style={{ borderColor: color }} /> : <span className="size-2 rounded-full" style={{ background: color }} />}{children}
    </span>
  );
}

export { Line };
