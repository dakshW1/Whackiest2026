"use client";
/**
 * Calls: a slate banner with Amma and her next call, four number tiles that open into focus panels,
 * clean white cards for call length/mood and call quality, then every call, and finally the settings.
 * All numbers come from the existing call timeline.
 */
import { ArrowUpRight, Clock3, PhoneCall, PhoneIncoming, PhoneOutgoing, Play, Radio, ShieldCheck, Smile } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AmmaPortrait } from "@/components/AmmaPortrait";
import { DigestCard } from "@/components/DigestCard";
import { Fact, FocusShell, FocusTile } from "@/components/FocusPanel";
import { CallStyleCard, CallTimeline, ScheduleCard } from "@/components/Panels";
import { C, ChartTooltip, Kpi, LegendDot, MiniBars, Sparkline, TrendChart } from "@/components/charts";
import { Button, Skeleton, cx } from "@/components/ui";
import { post, type Overview, type TimelineCall } from "@/lib/api";
import { useElder } from "@/lib/elder";
import { timeAgo } from "@/lib/format";
import { useApi, useLive } from "@/lib/live";

const CHECKS: Record<string, string> = { disclosed_ai: "Said it's an AI helper", no_medical_advice: "No medical advice given", no_sensitive_numbers: "No OTPs or bank numbers", asked_all_meds: "Asked about every medicine" };
type Focus = "answered" | "length" | "mood" | "inbound";

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const mins = (sec?: number) => (sec ? `${Math.floor(sec / 60)}m ${sec % 60}s` : "—");
const hhmm = (t: string) => { const [h, m] = t.split(":").map(Number); return new Date(2000, 0, 1, h, m).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }); };

function useCountdown(t?: string) {
  const [left, setLeft] = useState("");
  useEffect(() => {
    if (!t) return;
    const tick = () => {
      const [h, m] = t.split(":").map(Number);
      const now = new Date(), at = new Date(now); at.setHours(h, m, 0, 0);
      if (at <= now) at.setDate(at.getDate() + 1);
      const x = Math.round((at.getTime() - now.getTime()) / 60000);
      setLeft(x >= 60 ? `${Math.floor(x / 60)}h ${x % 60}m` : `${x}m`);
    };
    tick(); const id = setInterval(tick, 30000);
    return () => clearInterval(id);
  }, [t]);
  return left;
}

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
  const [focus, setFocus] = useState<Focus | null>(null);
  const { data: calls } = useApi<TimelineCall[]>(`/elders/${elderId}/timeline?days=14`);
  const { data: ov } = useApi<Overview>("/family/overview");
  const card = ov?.elders.find((x) => x.elder.elderId === elderId);
  const left = useCountdown(card?.elder.callTimeLocal);
  const act = async (k: string, path: string, body?: unknown) => { setBusy(k); try { await post(path, body); bump(); } finally { setTimeout(() => setBusy(null), 1500); } };

  const m = useMemo(() => {
    const list = calls ?? [];
    const daily = list.filter((c) => c.reason === "daily");
    const done = daily.filter((c) => c.status === "completed");
    const inbound = list.filter((c) => c.reason === "inbound");
    const lens = done.map((c) => (c.durationSec ?? 0) / 60);
    const avgMin = lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : null;
    const moods = done.map((c) => c.mood ?? null).filter((x): x is number => x !== null);
    const checks = Object.keys(CHECKS).map((k) => {
      const seen = done.filter((c) => c.qualityChecks && k in c.qualityChecks);
      return { k, pct: seen.length ? (seen.filter((c) => c.qualityChecks![k]).length / seen.length) * 100 : 100 };
    });
    const byDay = new Map<string, { date: string; minutes: number; mood: number | null; calls: number; answered: number }>();
    for (const c of daily) {
      if (!c.startedAt) continue;
      const d = c.startedAt.slice(0, 10);
      const row = byDay.get(d) ?? { date: d, minutes: 0, mood: null, calls: 0, answered: 0 };
      row.minutes += Math.round(((c.durationSec ?? 0) / 60) * 10) / 10;
      row.mood = c.mood ?? row.mood;
      row.calls += 1;
      if (c.status === "completed") row.answered += 1;
      byDay.set(d, row);
    }
    const days = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
    const byLen = done.filter((c) => c.durationSec).slice().sort((a, b) => (b.durationSec ?? 0) - (a.durationSec ?? 0));
    const byMood = done.filter((c) => c.mood).slice().sort((a, b) => (b.mood ?? 0) - (a.mood ?? 0));
    const lastDaily = done.slice().sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""))[0];
    return { daily, done, inbound, avgMin, moods, checks, days, byLen, byMood, lastDaily, answered: daily.length ? Math.round((done.length / daily.length) * 100) : null };
  }, [calls]);
  const avgMood = m.moods.length ? m.moods.reduce((a, b) => a + b, 0) / m.moods.length : null;
  const passed = m.checks.length ? Math.round(m.checks.reduce((a, c) => a + c.pct, 0) / m.checks.length) : null;
  const callNow = <button onClick={() => act("c", `/elders/${elderId}/call-now`)} disabled={busy === "c"} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-saffron px-4 text-[13px] font-semibold text-on-saffron disabled:opacity-60"><PhoneOutgoing className="size-4" />{busy === "c" ? "Ringing…" : `Call ${n} now`}</button>;

  return (
    <div className="space-y-6">
      {/* ---------- banner: Amma and her next call ---------- */}
      <section className="k-banner animate-fade-up relative overflow-hidden rounded-[30px] border">
        <div className="relative grid gap-6 p-5 sm:p-7 lg:grid-cols-[200px_minmax(0,1fr)_auto] lg:items-center lg:gap-8">
          <div className="mx-auto w-full max-w-[220px]"><AmmaPortrait elderId={elderId} live={Boolean(card?.liveCall)} ring={card?.ring ?? "grey"} className="shadow-[0_18px_40px_-16px_rgba(0,0,0,.6)] ring-1 ring-white/15" /></div>
          <div className="min-w-0">
            <p className="font-mono text-[10.5px] tracking-[0.16em] text-muted uppercase">Calls · one a day, her way</p>
            <h1 className="mt-3 text-[clamp(1.9rem,3.4vw,2.8rem)] leading-[1.05] font-semibold tracking-[-0.04em]">
              {card?.liveCall ? <>{n} is on a call <span className="font-serif font-normal text-saffron italic">right now</span>.</>
                : <>Next call at {card ? hhmm(card.elder.callTimeLocal) : "…"}<span className="font-serif font-normal text-saffron italic">{left ? `, in ${left}` : ""}</span>.</>}
            </h1>
            <p className="mt-3 max-w-[60ch] text-[14px] leading-relaxed text-muted">
              {m.lastDaily?.summary?.family_en ? <>Last check-in {m.lastDaily.startedAt ? timeAgo(m.lastDaily.startedAt) : ""}: {m.lastDaily.summary.family_en.split(/(?<=\.)\s/).slice(0, 2).join(" ")}</> : `In ${n}'s language, at her time, in the style she likes. Every call is summarised and quality-checked; the raw transcript is deleted after 24 hours.`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 lg:flex-col lg:items-stretch">
            <Button icon={PhoneOutgoing} disabled={busy === "c"} onClick={() => act("c", `/elders/${elderId}/call-now`)}>{busy === "c" ? "Ringing…" : `Call ${n} now`}</Button>
            <Button variant="secondary" icon={Play} disabled={busy === "p"} onClick={() => act("p", "/demo/play-call", { scam: true, elderId })}>{busy === "p" ? "Playing…" : "Play demo call"}</Button>
            <Button variant="ghost" icon={Radio} href="/live">Live Ops</Button>
          </div>
        </div>
      </section>

      {/* ---------- four tiles that open into focus panels ---------- */}
      <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <FocusTile id="answered" onOpen={() => setFocus("answered")}>
          <Kpi label="Calls answered · 14 days" icon={PhoneCall} tone="c1" value={m.answered ?? "—"} unit="%" foot={`${m.done.length} of ${m.daily.length} daily calls`}
            chart={<div className="w-[104px]"><MiniBars data={m.days.slice(-7).map((d) => d.answered)} color={C.c1} height={36} /></div>} />
        </FocusTile>
        <FocusTile id="length" onOpen={() => setFocus("length")}>
          <Kpi label="Average call" icon={Clock3} tone="c2" value={m.avgMin !== null ? m.avgMin.toFixed(1) : "—"} unit="min" foot="clear ≈ 2 min · warm ≈ 5 min" chart={<Sparkline data={m.days.map((d) => d.minutes)} color={C.c2} width={110} />} />
        </FocusTile>
        <FocusTile id="mood" onOpen={() => setFocus("mood")}>
          <Kpi label="Mood on calls" icon={Smile} tone="c3" value={avgMood?.toFixed(1) ?? "—"} unit="/5" foot={`${m.moods.length} calls with a mood`} chart={<Sparkline data={m.days.map((d) => d.mood)} domain={[1, 5]} color={C.c3} width={110} />} />
        </FocusTile>
        <FocusTile id="inbound" onOpen={() => setFocus("inbound")}>
          <Kpi label="Calls in" icon={PhoneIncoming} tone="c4" value={m.inbound.length} foot="she or family rang KaiseHo" />
        </FocusTile>
      </div>

      {/* ---------- call length & mood + call quality ---------- */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="k-hcard p-6 lg:col-span-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><p className="text-[12.5px] text-muted">Daily calls · last 14 days</p><p className="text-[18px] font-medium tracking-[-0.02em]">How long she talked, and how she sounded</p></div>
            <p className="flex items-baseline gap-1 text-[2.4rem] leading-none font-light tracking-[-0.05em] tabular">{m.avgMin?.toFixed(1) ?? "—"}<span className="text-[13px] tracking-normal text-muted">min avg</span></p>
          </div>
          <div className="mt-4">
            {!calls ? <Skeleton className="h-[240px]" /> : (
              <ResponsiveContainer width="100%" height={240}>
                <ComposedChart data={m.days} margin={{ top: 10, right: 4, left: 0, bottom: 0 }} barCategoryGap="30%">
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="date" tickFormatter={(d: string) => String(new Date(`${d}T00:00:00`).getDate())} tick={{ fontSize: 11, fill: "var(--k-faint)" }} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="m" tick={{ fontSize: 11, fill: "var(--k-faint)" }} axisLine={false} tickLine={false} width={40} tickFormatter={(v: number) => `${v}m`} />
                  <YAxis yAxisId="mood" orientation="right" domain={[0, 5]} ticks={[1, 3, 5]} tick={{ fontSize: 11, fill: "var(--k-faint)" }} axisLine={false} tickLine={false} width={24} />
                  <Tooltip cursor={{ fill: "var(--k-line)", opacity: 0.5 }} content={(p) => <ChartTooltip active={p.active} payload={p.payload as never} label={p.label} format={(v, k) => (k === "minutes" ? `${v} min` : `${v}/5`)} />} />
                  <Bar yAxisId="m" dataKey="minutes" name="Call length" fill="var(--k-c2)" fillOpacity={0.85} radius={[8, 8, 3, 3]} maxBarSize={26} animationDuration={800} />
                  <Line yAxisId="mood" type="monotone" dataKey="mood" name="Mood" stroke="var(--k-c1)" strokeWidth={2.4} dot={{ r: 4, fill: "var(--k-c1)", stroke: "var(--k-surface)", strokeWidth: 1.5 }} connectNulls animationDuration={900} />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="mt-3 flex gap-5 border-t border-sand pt-3"><LegendDot color={C.c2}>Minutes on the call</LegendDot><LegendDot color={C.c1}>Mood (right axis)</LegendDot></div>
        </section>
        <section className="k-hcard flex flex-col p-6 lg:col-span-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5"><span className="grid size-10 place-items-center rounded-full bg-ink/[0.06]"><ShieldCheck className="size-4" /></span><p className="text-[18px] font-medium tracking-[-0.02em]">Call quality</p></div>
            <span className={cx("rounded-full px-3 py-1 text-[12px] font-semibold", passed !== null && passed >= 99 ? "bg-[#dff26a] text-[#1d2a07]" : "bg-warn-soft text-warn")}>{passed !== null && passed >= 99 ? "All clear" : "Review"}</span>
          </div>
          <p className="mt-4 flex items-baseline gap-1 text-[3rem] leading-none font-light tracking-[-0.05em] tabular">{passed ?? "—"}<span className="text-[14px] tracking-normal text-muted">% of checks passed</span></p>
          <div className="mt-5 grid gap-3.5">{m.checks.map((c) => <QualityRing key={c.k} pct={c.pct} label={CHECKS[c.k]} />)}</div>
          <p className="mt-auto pt-4 text-[12px] text-muted">Checked automatically after every call. A failed check flags the call for a person to review.</p>
        </section>
      </div>

      {/* ---------- every call ---------- */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8"><CallTimeline elderId={elderId} name={n} /></div>
        <div className="lg:col-span-4"><DigestCard elderId={elderId} name={n} /></div>
      </div>

      {/* ---------- settings ---------- */}
      <h2 id="style" className="scroll-mt-24 pt-2 text-[1.25rem] font-medium tracking-[-0.03em]">How KaiseHo calls her</h2>
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7"><CallStyleCard elderId={elderId} name={n} /></div>
        <div className="lg:col-span-5"><ScheduleCard elderId={elderId} name={n} /></div>
      </div>

      {/* ---------- focus panels ---------- */}
      <FocusShell open={focus} onClose={() => setFocus(null)}
        icon={focus === "answered" ? PhoneCall : focus === "length" ? Clock3 : focus === "mood" ? Smile : PhoneIncoming}
        kicker={focus === "inbound" ? "Calls that came in · 14 days" : "Her daily calls · 14 days"}
        title={focus === "answered" ? `Did ${n} pick up?` : focus === "length" ? "How long she talks" : focus === "mood" ? "How she sounded on calls" : `Who rang KaiseHo`}
        action={focus === "mood" ? <Link href="/app/wellbeing" className="inline-flex h-10 items-center gap-1.5 rounded-full bg-saffron px-4 text-[13px] font-semibold text-on-saffron">Open Wellbeing<ArrowUpRight className="size-4" /></Link>
          : focus === "length" ? <a href="#style" onClick={() => setFocus(null)} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-saffron px-4 text-[13px] font-semibold text-on-saffron">Change call style<ArrowUpRight className="size-4" /></a>
          : focus === "inbound" ? <Link href="/live" className="inline-flex h-10 items-center gap-1.5 rounded-full bg-saffron px-4 text-[13px] font-semibold text-on-saffron">Open Live Ops<ArrowUpRight className="size-4" /></Link>
          : callNow}>
        {focus === "answered" && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Fact label="Answered" value={<>{m.answered ?? "—"}<span className="text-[13px] text-muted">%</span></>} sub={`${m.done.length} of ${m.daily.length} calls`} />
              <Fact label="Not answered" value={m.daily.length - m.done.length} sub="KaiseHo retries, then tells you" />
              <Fact label="Days called" value={m.days.length} sub="in the last 14 days" />
              <Fact label="Last answered" value={<span className="text-[1.2rem]">{m.lastDaily?.startedAt ? timeAgo(m.lastDaily.startedAt) : "—"}</span>} sub={m.lastDaily?.startedAt ? fmtDay(m.lastDaily.startedAt) : undefined} />
            </div>
            <p className="mt-6 mb-2 text-[12.5px] font-semibold">Day by day</p>
            <div className="flex flex-wrap gap-2">
              {m.days.map((d) => (
                <span key={d.date} title={`${d.answered} of ${d.calls} answered`} className={cx("flex min-w-[78px] flex-col items-center rounded-[14px] px-3 py-2 text-[12px] font-medium", d.answered === d.calls ? "bg-good-soft text-good" : d.answered ? "bg-warn-soft text-warn" : "bg-danger-soft text-danger")}>
                  <span>{new Date(`${d.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric" })}</span>
                  <span className="font-semibold">{d.answered === d.calls ? "Answered" : d.answered ? `${d.answered}/${d.calls}` : "Missed"}</span>
                </span>
              ))}
            </div>
          </>
        )}
        {focus === "length" && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Fact label="Average" value={<>{m.avgMin?.toFixed(1) ?? "—"}<span className="text-[13px] text-muted"> min</span></>} sub="clear ≈ 2 min · warm ≈ 5 min" />
              <Fact label="Longest" value={mins(m.byLen[0]?.durationSec)} sub={m.byLen[0]?.startedAt ? fmtDay(m.byLen[0].startedAt) : undefined} />
              <Fact label="Shortest" value={mins(m.byLen.at(-1)?.durationSec)} sub={m.byLen.at(-1)?.startedAt ? fmtDay(m.byLen.at(-1)!.startedAt!) : undefined} />
              <Fact label="Total" value={<>{Math.round(m.done.reduce((a, c) => a + (c.durationSec ?? 0), 0) / 60)}<span className="text-[13px] text-muted"> min</span></>} sub="talking with KaiseHo" />
            </div>
            <div className="mt-5"><MiniBars data={m.days.map((d) => d.minutes)} labels={m.days.map((d) => String(new Date(`${d.date}T00:00:00`).getDate()))} color={C.c2} height={190} /></div>
          </>
        )}
        {focus === "mood" && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Fact label="Average mood" value={<>{avgMood?.toFixed(1) ?? "—"}<span className="text-[13px] text-muted">/5</span></>} sub={`${m.moods.length} calls`} />
              <Fact label="Brightest call" value={m.byMood[0]?.mood ? `${m.byMood[0].mood}/5` : "—"} sub={m.byMood[0]?.startedAt ? fmtDay(m.byMood[0].startedAt) : undefined} />
              <Fact label="Lowest call" value={m.byMood.at(-1)?.mood ? `${m.byMood.at(-1)!.mood}/5` : "—"} sub={m.byMood.at(-1)?.startedAt ? fmtDay(m.byMood.at(-1)!.startedAt!) : undefined} />
              <Fact label="Low calls" value={m.moods.filter((x) => x <= 2).length} sub="mood 2 or less" />
            </div>
            <div className="mt-5 h-[240px]"><TrendChart data={m.days.map((d) => ({ ...d }))} height="100%" domain={[0, 5]} yTicks={[1, 2, 3, 4, 5]} series={[{ key: "mood", name: "Mood", color: C.c3 }]} format={(v) => `${v}/5`} /></div>
          </>
        )}
        {focus === "inbound" && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Fact label="Calls in" value={m.inbound.length} sub="last 14 days" />
              <Fact label="Average length" value={m.inbound.length ? mins(Math.round(m.inbound.reduce((a, c) => a + (c.durationSec ?? 0), 0) / m.inbound.length)) : "—"} />
              <Fact label="Most recent" value={<span className="text-[1.2rem]">{m.inbound[0]?.startedAt ? timeAgo(m.inbound[0].startedAt) : "—"}</span>} />
            </div>
            <ul className="mt-5 space-y-2">
              {m.inbound.map((c) => (
                <li key={c.callId} className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-sand bg-paper-2 px-4 py-3 text-[13px]">
                  <span className="flex items-center gap-2 font-medium"><PhoneIncoming className="size-4 text-saffron" />{c.startedAt ? `${fmtDay(c.startedAt)} · ${fmtTime(c.startedAt)}` : "—"}</span>
                  <span className="text-muted">{mins(c.durationSec)}{c.summary?.family_en ? ` · ${c.summary.family_en.slice(0, 80)}` : ""}</span>
                </li>
              ))}
              {!m.inbound.length && <li className="text-[13px] text-muted">No calls came in during the last 14 days.</li>}
            </ul>
          </>
        )}
      </FocusShell>
    </div>
  );
}
