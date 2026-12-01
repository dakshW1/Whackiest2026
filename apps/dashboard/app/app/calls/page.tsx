"use client";
import { Clock3, PhoneIncoming, PhoneOutgoing, Play, Radio, ShieldCheck, Smile, PhoneCall } from "lucide-react";
import { useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DigestCard } from "@/components/DigestCard";
import { CallStyleCard, CallTimeline, ScheduleCard } from "@/components/Panels";
import { C, ChartTooltip, Kpi, LegendDot, MiniBars, Sparkline } from "@/components/charts";
import { Button, Card, CardHeader, PageTitle, Skeleton } from "@/components/ui";
import { post, type TimelineCall } from "@/lib/api";
import { useElder } from "@/lib/elder";
import { useApi, useLive } from "@/lib/live";

const CHECKS: Record<string, string> = { disclosed_ai: "Said it's an AI helper", no_medical_advice: "No medical advice given", no_sensitive_numbers: "No OTPs or bank numbers", asked_all_meds: "Asked about every medicine" };

function QualityRing({ pct, label }: { pct: number; label: string }) {
  const r = 20, c = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-3">
      <svg width="50" height="50" viewBox="0 0 50 50" aria-hidden>
        <circle cx="25" cy="25" r={r} fill="none" stroke="var(--k-line)" strokeWidth="5" />
        <circle cx="25" cy="25" r={r} fill="none" stroke={pct >= 99 ? "var(--k-good)" : "var(--k-warn)"} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${(pct / 100) * c} ${c}`} transform="rotate(-90 25 25)" />
        <text x="25" y="29" textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--k-ink)">{Math.round(pct)}</text>
      </svg>
      <p className="text-[13px] leading-snug font-medium">{label}</p>
    </div>
  );
}

export default function CallsPage() {
  const { elderId, n } = useElder();
  const { bump } = useLive();
  const [busy, setBusy] = useState<string | null>(null);
  const { data: calls } = useApi<TimelineCall[]>(`/elders/${elderId}/timeline?days=14`);
  const act = async (k: string, path: string, body?: unknown) => { setBusy(k); try { await post(path, body); bump(); } finally { setTimeout(() => setBusy(null), 1500); } };

  const m = useMemo(() => {
    const list = calls ?? [];
    const daily = list.filter((c) => c.reason === "daily");
    const done = daily.filter((c) => c.status === "completed");
    const inbound = list.filter((c) => c.reason === "inbound");
    const mins = done.map((c) => (c.durationSec ?? 0) / 60);
    const avgMin = mins.length ? mins.reduce((a, b) => a + b, 0) / mins.length : null;
    const moods = done.map((c) => c.mood ?? null).filter((x): x is number => x !== null);
    const checks = Object.keys(CHECKS).map((k) => {
      const seen = done.filter((c) => c.qualityChecks && k in c.qualityChecks);
      return { k, pct: seen.length ? (seen.filter((c) => c.qualityChecks![k]).length / seen.length) * 100 : 100 };
    });
    // one row per day for the chart, oldest first
    const byDay = new Map<string, { date: string; minutes: number; mood: number | null; calls: number }>();
    for (const c of daily) {
      if (!c.startedAt) continue;
      const d = c.startedAt.slice(0, 10);
      const row = byDay.get(d) ?? { date: d, minutes: 0, mood: null, calls: 0 };
      row.minutes += Math.round(((c.durationSec ?? 0) / 60) * 10) / 10;
      row.mood = c.mood ?? row.mood;
      row.calls += 1;
      byDay.set(d, row);
    }
    const days = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
    return { daily, done, inbound, avgMin, moods, checks, days, answered: daily.length ? Math.round((done.length / daily.length) * 100) : null };
  }, [calls]);

  return (
    <div className="space-y-5">
      <PageTitle kicker="Calls" title={<>One call a day, <span className="font-serif font-normal text-saffron italic">her way</span>.</>}
        sub={`In ${n}'s language, at her time, in the style she likes. Every call is summarised and quality-checked; the raw transcript is deleted after 24 hours.`}>
        <Button variant="secondary" icon={Radio} href="/live">Live Ops</Button>
        <Button variant="secondary" icon={Play} disabled={busy === "p"} onClick={() => act("p", "/demo/play-call", { scam: true, elderId })}>{busy === "p" ? "Playing…" : "Play demo call"}</Button>
        <Button icon={PhoneOutgoing} disabled={busy === "c"} onClick={() => act("c", `/elders/${elderId}/call-now`)}>{busy === "c" ? "Ringing…" : `Call ${n} now`}</Button>
      </PageTitle>

      <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Calls answered · 14 days" icon={PhoneCall} tone="c1" value={m.answered ?? "—"} unit="%" foot={`${m.done.length} of ${m.daily.length} daily calls`}
          chart={<div className="w-[104px]"><MiniBars data={m.days.slice(-7).map((d) => d.calls)} color={C.c1} height={36} /></div>} />
        <Kpi label="Average call" icon={Clock3} tone="c2" value={m.avgMin !== null ? m.avgMin.toFixed(1) : "—"} unit="min" foot="clear ≈ 2 min · warm ≈ 5 min"
          chart={<Sparkline data={m.days.map((d) => d.minutes)} color={C.c2} width={110} />} />
        <Kpi label="Mood on calls" icon={Smile} tone="c3" value={m.moods.length ? (m.moods.reduce((a, b) => a + b, 0) / m.moods.length).toFixed(1) : "—"} unit="/5" foot={`${m.moods.length} calls with a mood`}
          chart={<Sparkline data={m.days.map((d) => d.mood)} domain={[1, 5]} color={C.c3} width={110} />} />
        <Kpi label="Calls in" icon={PhoneIncoming} tone="c4" value={m.inbound.length} foot="she or family rang KaiseHo" />
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7"><CallStyleCard elderId={elderId} name={n} /></div>
        <div className="lg:col-span-5"><ScheduleCard elderId={elderId} name={n} /></div>
      </div>
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader icon={Clock3} tone="teal" kicker="Daily calls · last 14 days" title="How long she talked, and how she sounded" />
          {!calls ? <Skeleton className="h-[240px]" /> : (
            <ResponsiveContainer width="100%" height={240}>
              <ComposedChart data={m.days} margin={{ top: 10, right: 4, left: 0, bottom: 0 }} barCategoryGap="30%">
                <CartesianGrid vertical={false} />
                <XAxis dataKey="date" tickFormatter={(d: string) => String(new Date(`${d}T00:00:00`).getDate())} tick={{ fontSize: 11, fill: "var(--k-faint)" }} axisLine={false} tickLine={false} />
                <YAxis yAxisId="m" tick={{ fontSize: 11, fill: "var(--k-faint)" }} axisLine={false} tickLine={false} width={40} tickFormatter={(v: number) => `${v}m`} />
                <YAxis yAxisId="mood" orientation="right" domain={[0, 5]} ticks={[1, 3, 5]} tick={{ fontSize: 11, fill: "var(--k-faint)" }} axisLine={false} tickLine={false} width={24} />
                <Tooltip cursor={{ fill: "var(--k-line)", opacity: 0.5 }} content={(p) => <ChartTooltip active={p.active} payload={p.payload as never} label={p.label} format={(v, k) => (k === "minutes" ? `${v} min` : `${v}/5`)} />} />
                <Bar yAxisId="m" dataKey="minutes" name="Call length" fill="var(--k-c2)" fillOpacity={0.85} radius={[6, 6, 2, 2]} maxBarSize={26} animationDuration={800} />
                <Line yAxisId="mood" type="monotone" dataKey="mood" name="Mood" stroke="var(--k-c1)" strokeWidth={2.2} dot={{ r: 3.5, fill: "var(--k-c1)", stroke: "var(--k-surface)", strokeWidth: 1.5 }} connectNulls animationDuration={900} />
              </ComposedChart>
            </ResponsiveContainer>
          )}
          <div className="mt-3 flex gap-5 border-t border-sand pt-3"><LegendDot color={C.c2}>Minutes on the call</LegendDot><LegendDot color={C.c1}>Mood (right axis)</LegendDot></div>
        </Card>
        <Card className="lg:col-span-4">
          <CardHeader icon={ShieldCheck} tone="forest" kicker="Checked automatically after every call" title="Call quality" />
          <div className="grid gap-3.5">{m.checks.map((c) => <QualityRing key={c.k} pct={c.pct} label={CHECKS[c.k]} />)}</div>
          <p className="mt-4 text-[12px] text-muted">A failed check flags the call for a human to review. Raw transcripts are deleted after 24 hours.</p>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8"><CallTimeline elderId={elderId} name={n} /></div>
        <div className="lg:col-span-4"><DigestCard elderId={elderId} name={n} /></div>
      </div>
    </div>
  );
}
