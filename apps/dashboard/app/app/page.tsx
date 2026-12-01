"use client";
import type { Errand } from "@kaiseho/shared";
import { ArrowUpRight, BookOpen, Brain, CalendarClock, Check, CheckCircle2, Clock3, HeartPulse, Maximize2, MessageSquareText, PhoneCall, Lightbulb, PhoneOutgoing, Pill, Play, ShieldCheck, ShoppingBasket, Smile, Users, Workflow } from "lucide-react";
import Link from "next/link";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { FocusPanel, type FocusKind } from "@/components/FocusPanel";
import { AmmaPortrait } from "@/components/AmmaPortrait";
import { DoseChart, Kpi, LegendDot, MeterRow, MiniBars, ScoreRing, Sparkline, TrendChart, C } from "@/components/charts";
import { KindIcon, errandWhat } from "@/components/Errands";
import { DAY_WORD, STATUS_WORD, type Wellbeing } from "@/components/Insight";
import { NudgeCard, SummaryBlock } from "@/components/cards";
import { Badge, Button, Card, CardHeader, Empty, HandNote, Segmented, Skeleton, cx } from "@/components/ui";
import { post, type Overview, type TimelineCall, type TrendPoint } from "@/lib/api";
import { useElder } from "@/lib/elder";
import { clock, shortDay, timeAgo } from "@/lib/format";
import { useApi, useLive } from "@/lib/live";

/** Time until the next daily call (her time = IST for the demo). */
function useNextCall(hhmm?: string) {
  const [left, setLeft] = useState<string>("");
  useEffect(() => {
    if (!hhmm) return;
    const tick = () => {
      const [h, m] = hhmm.split(":").map(Number);
      const now = new Date();
      const t = new Date(now); t.setHours(h, m, 0, 0);
      if (t <= now) t.setDate(t.getDate() + 1);
      const mins = Math.round((t.getTime() - now.getTime()) / 60000);
      setLeft(mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`);
    };
    tick();
    const id = setInterval(tick, 30000);
    return () => clearInterval(id);
  }, [hhmm]);
  return left;
}

const avg = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const DIM_COLOR: Record<string, string> = { mood: C.c1, sleep: C.c3, appetite: C.c5, social: C.c2, activity: "var(--k-warn)", pain: C.c4 };
const fmtTime = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return new Date(2000, 0, 1, h, m).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }); };

type Tab = "index" | "mood" | "pain" | "meds";

export default function OverviewPage() {
  const { elderId } = useElder();
  const { data, error } = useApi<Overview>("/family/overview");
  const { bump } = useLive();
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("index");
  const [focus, setFocus] = useState<FocusKind | null>(null);
  const e = data?.elders.find((x) => x.elder.elderId === elderId) ?? data?.elders[0];
  const id = e?.elder.elderId ?? null;
  const { data: w } = useApi<Wellbeing>(id ? `/elders/${id}/wellbeing` : null);
  const { data: trend } = useApi<TrendPoint[]>(id ? `/elders/${id}/trends?days=14` : null);
  const { data: starters } = useApi<{ starters: { starter: string; why: string }[] }>(id ? `/elders/${id}/starters` : null);
  const { data: errands, reload: reloadErrands } = useApi<{ errands: Errand[] }>(id ? `/elders/${id}/errands` : null);
  const { data: health } = useApi<{ refills: { name: string; daysLeft: number; runsOut: string }[] }>(id ? `/elders/${id}/health` : null);
  const { data: timeline } = useApi<TimelineCall[]>(id ? `/elders/${id}/timeline` : null);
  const next = useNextCall(e?.elder.callTimeLocal);
  const { data: needs } = useApi<{ needs: { item: string; status: string }[] }>(id ? `/elders/${id}/needs` : null);
  const { data: insights } = useApi<{ cards: { kind: string }[] }>(id ? `/elders/${id}/insights` : null);
  const { data: book } = useApi<{ stories: unknown[] }>(id ? `/elders/${id}/stories` : null);
  const openNeeds = (needs?.needs ?? []).filter((x) => x.status !== "done");
  const needsLine = !needs ? "Who's buying what" : openNeeds.length ? `${openNeeds.length} open: ${openNeeds.slice(0, 2).map((x) => x.item).join(", ")}` : "Nothing she needs right now";
  const kinds = (insights?.cards ?? []).reduce<Record<string, number>>((m, c) => ({ ...m, [c.kind]: (m[c.kind] ?? 0) + 1 }), {});
  const insightLine = !insights ? "From her own numbers" : [kinds.celebrate && `${kinds.celebrate} going well`, kinds.watch && `${kinds.watch} to keep an eye on`, kinds.action && `${kinds.action} to do`, kinds.pattern && `${kinds.pattern} pattern${kinds.pattern === 1 ? "" : "s"}`].filter(Boolean).join(" · ") || "Nothing new today";

  const act = async (key: string, path: string, body?: unknown) => {
    setBusy(key);
    try { await post(path, body); bump(); } finally { setTimeout(() => setBusy(null), 1500); }
  };

  const stats = useMemo(() => {
    const t = trend ?? [];
    const last7 = t.slice(-7), prev7 = t.slice(-14, -7);
    const moodNow = avg(last7.map((x) => x.mood)), moodPrev = avg(prev7.map((x) => x.mood));
    const pains = t.map((x) => x.pain).filter((x): x is number => x !== null);
    const taken7 = last7.reduce((a, x) => a + x.taken, 0), due7 = last7.reduce((a, x) => a + x.taken + x.missed, 0);
    return { moodNow, moodDelta: moodNow !== null && moodPrev !== null ? moodNow - moodPrev : null, painNow: pains.at(-1) ?? null, painDelta: pains.length > 1 ? pains.at(-1)! - pains[0] : null, taken7, due7 };
  }, [trend]);

  if (error) return <Card><Empty icon={ShieldCheck} title="Can't reach the KaiseHo server">Start it with <code>pnpm dev</code> ({error}).</Empty></Card>;
  if (!data || !e) return <div className="grid gap-5 lg:grid-cols-12"><Skeleton className="h-96 lg:col-span-12" /><Skeleton className="h-32 lg:col-span-3" /><Skeleton className="h-32 lg:col-span-3" /><Skeleton className="h-32 lg:col-span-3" /><Skeleton className="h-32 lg:col-span-3" /></div>;

  const n = e.elder.preferredName;
  const word = w ? DAY_WORD(w.status, w.today?.index ?? null) : null;
  const highlight = w?.highlights.at(-1);
  const today = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
  const waiting = (errands?.errands ?? []).filter((x) => x.status === "awaiting_approval");
  const lastDaily = (timeline ?? []).find((c) => c.reason === "daily" && c.summary);
  const series = w?.series ?? [];
  const chartData = (trend ?? []).map((t) => ({ ...t, index: series.find((s) => s.date === t.date)?.index ?? null }));
  const status = e.liveCall ? { tone: "saffron" as const, text: e.liveCall.status === "ringing" ? "Ringing her now" : "On a call right now" }
    : e.ring === "green" ? { tone: "forest" as const, text: "Checked in · all fine" } : e.ring === "amber" ? { tone: "warn" as const, text: "Worth a look" }
    : e.ring === "red" ? { tone: "danger" as const, text: "Needs attention" } : { tone: "neutral" as const, text: "Not called yet today" };

  const upNext = [
    { icon: PhoneCall, tone: "text-saffron bg-saffron-soft", t: `Daily call at ${fmtTime(e.elder.callTimeLocal)}`, d: next ? `in ${next}` : "", href: "/app/calls" },
    ...(health?.refills ?? []).filter((r) => r.daysLeft <= 7).map((r) => ({ icon: Pill, tone: "text-teal bg-teal-soft", t: `${r.name} runs out`, d: `in ${r.daysLeft} day${r.daysLeft === 1 ? "" : "s"} · refill ordered`, href: "/app/health" })),
    ...e.followUps.slice(0, 2).map((f) => ({ icon: MessageSquareText, tone: "text-violet bg-violet-soft", t: f, d: "KaiseHo will ask her", href: "/app/calls" })),
  ];

  return (
    <div className="space-y-5">
      {/* ---------- hero ---------- */}
      <section className="k-banner animate-fade-up relative overflow-hidden rounded-[30px] border">
        <div className="k-dots pointer-events-none absolute inset-y-0 right-0 w-1/2 [mask-image:linear-gradient(90deg,transparent,#000_60%)] opacity-60" aria-hidden />
        <div className="pointer-events-none absolute -top-40 -left-40 size-[420px] rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--k-brand)_16%,transparent),transparent_65%)]" aria-hidden />
        <div className="relative grid gap-6 p-5 sm:p-7 lg:grid-cols-[220px_minmax(0,1fr)_320px] lg:gap-8">
          <div className="mx-auto w-full max-w-[260px] lg:max-w-none"><AmmaPortrait elderId={e.elder.elderId} live={Boolean(e.liveCall)} ring={e.ring} className="shadow-[0_18px_40px_-16px_rgba(0,0,0,.6)] ring-1 ring-white/15" /></div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <div className="leading-tight">
                <p className="text-[14px] font-semibold">{n} <span className="font-normal text-muted">· {e.elder.name}{e.elder.age ? `, ${e.elder.age}` : ""} · {e.elder.city}</span></p>
                <p className="text-[12.5px] text-muted">{today}</p>
              </div>
              <Badge tone={status.tone} dot className="ml-auto sm:ml-2">{status.text}</Badge>
            </div>
            <h1 className="mt-5 text-[2.2rem] leading-[1.02] font-semibold tracking-[-0.045em] sm:text-[3rem]">
              {n} is having a <span className="font-serif font-normal tracking-[-0.02em] text-saffron italic">{word ?? "…"}</span> day.
            </h1>
            <p className="mt-4 max-w-[58ch] text-[15px] leading-relaxed text-muted">
              {e.lastCall?.summary?.family_en.split(/(?<=\.)\s/).slice(0, 2).join(" ") ?? `No call yet today. KaiseHo calls ${n} at ${fmtTime(e.elder.callTimeLocal)}.`}
            </p>
            {highlight && <HandNote className="mt-5 max-w-xl" by={`${n} · ${new Date(`${highlight.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long" })}`}>{highlight.text}</HandNote>}
            <div className="mt-7 flex flex-wrap gap-2">
              <Button size="lg" icon={PhoneOutgoing} disabled={busy === "call"} onClick={() => act("call", `/elders/${e.elder.elderId}/call-now`)}>{busy === "call" ? "Ringing…" : `Call ${n} now`}</Button>
              <Button size="lg" variant="secondary" icon={Play} disabled={busy === "play"} onClick={() => act("play", "/demo/play-call", { scam: true, elderId: e.elder.elderId })}>{busy === "play" ? "Playing…" : "Play demo call"}</Button>
              <Button size="lg" variant="ghost" icon={MessageSquareText} href="/app/family#messages">Leave a message</Button>
            </div>
          </div>

          <div className="flex flex-col items-center rounded-[22px] border border-[var(--k-glass-edge)] bg-paper-2 p-5">
            <div className="flex w-full items-center justify-between">
              <p className="text-[12.5px] font-medium text-muted">Wellbeing index</p>
              <Link href="/app/wellbeing" className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-saffron hover:underline">Patterns<ArrowUpRight className="size-3.5" /></Link>
            </div>
            {w ? (
              <>
                <ScoreRing value={w.today?.index ?? null} size={176} label={STATUS_WORD[w.status]} baseline={w.baseline.n >= 5 ? w.baseline.mean : null} />
                <p className="-mt-2 text-[11.5px] text-faint">○ marks her usual ({w.baseline.mean})</p>
                <div className="mt-4 grid w-full grid-cols-2 gap-x-4 gap-y-3">
                  {w.dims.filter((d) => d.now !== null).map((d) => <MeterRow key={d.dim} label={d.label} now={d.now!} before={d.before} color={DIM_COLOR[d.dim]} />)}
                </div>
              </>
            ) : <Skeleton className="mt-4 size-44 rounded-full" />}
          </div>
        </div>
      </section>

      {/* ---------- KPIs ---------- */}
      <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {([
          ["mood", <Kpi key="m" label="Mood · 7-day avg" icon={Smile} tone="c1" value={stats.moodNow?.toFixed(1) ?? "—"} unit="/5" delta={stats.moodDelta} foot="vs the week before"
            chart={<Sparkline data={(trend ?? []).map((t) => t.mood)} domain={[1, 5]} color={C.c1} width={112} />} />],
          ["meds", <Kpi key="d" label="Medicines · this week" icon={Pill} tone="c5" value={stats.due7 ? Math.round((stats.taken7 / stats.due7) * 100) : "—"} unit="%" foot={`${stats.taken7} of ${stats.due7} doses`}
            chart={<div className="w-[104px]"><MiniBars data={(trend ?? []).slice(-7).map((t) => t.taken)} color={C.c5} height={38} /></div>} />],
          ["pain", <Kpi key="p" label="Knee pain" icon={HeartPulse} tone="c4" value={stats.painNow ?? "—"} unit="/10" delta={stats.painDelta} deltaGood="down" foot="over 14 days"
            chart={<Sparkline data={(trend ?? []).map((t) => t.pain)} domain={[0, 10]} color={C.c4} width={112} />} />],
          ["family", <Kpi key="f" label="Family calls · this week" icon={Users} tone="c2" value={e.familyCalls.thisWeek} delta={e.familyCalls.thisWeek - e.familyCalls.lastWeek} foot={`last week ${e.familyCalls.lastWeek}`}
            chart={<div className="w-[112px]"><MiniBars data={e.familyCalls.byDay.map((d) => d.count)} labels={e.familyCalls.byDay.map((d) => shortDay(d.date))} color={C.c2} height={28} /></div>} />],
        ] as [FocusKind, React.ReactNode][]).map(([k, tile]) => (
          <motion.div key={k} layoutId={`focus-${k}`} role="button" tabIndex={0} title="Click to focus"
            onClick={() => setFocus(k)} onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); setFocus(k); } }}
            className="k-focusable group relative cursor-pointer rounded-[22px] outline-none focus-visible:ring-2 focus-visible:ring-saffron">
            {tile}
            <span className="pointer-events-none absolute top-4 right-4 grid size-7 place-items-center rounded-full bg-white/60 text-ink opacity-0 transition group-hover:opacity-100"><Maximize2 className="size-3.5" /></span>
          </motion.div>
        ))}
      </div>
      <FocusPanel open={focus} onClose={() => setFocus(null)} elderId={e.elder.elderId} n={n} trend={trend ?? []} highlight={w?.highlights.at(-1)}
        familyCalls={e.familyCalls} refill={health?.refills.slice().sort((x, y) => x.daysLeft - y.daysLeft)[0]}
        onCall={() => act("call", `/elders/${e.elder.elderId}/call-now`)} calling={busy === "call"} />

      {/* ---------- fortnight chart + needs you ---------- */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="flex flex-col lg:col-span-8">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-muted">From her daily calls</p>
              <h2 className="text-[16.5px] font-semibold tracking-[-0.015em]">Her last two weeks</h2>
            </div>
            <Segmented value={tab} onChange={setTab} options={[{ value: "index", label: "Wellbeing" }, { value: "mood", label: "Mood" }, { value: "pain", label: "Knee pain" }, { value: "meds", label: "Medicines" }]} />
          </div>
          <div className="min-h-[300px] flex-1">
          {!trend ? <Skeleton className="h-full" /> : tab === "meds" ? <DoseChart data={trend} height="100%" />
              : tab === "index" ? <TrendChart data={chartData} height="100%" domain={[0, 100]} yTicks={[0, 25, 50, 75, 100]} series={[{ key: "index", name: "Wellbeing", color: C.c1 }]} referenceY={w ? { y: w.baseline.mean, label: `her usual ${w.baseline.mean}` } : undefined} />
              : tab === "mood" ? <TrendChart data={chartData} height="100%" domain={[0, 5]} yTicks={[1, 2, 3, 4, 5]} series={[{ key: "mood", name: "Mood", color: C.c1 }]} format={(v) => `${v}/5`} />
              : <TrendChart data={chartData} height="100%" domain={[0, 10]} yTicks={[0, 2, 4, 6, 8, 10]} series={[{ key: "pain", name: "Knee pain", color: C.c4 }]} format={(v) => `${v}/10`} band={{ from: 0, to: 3 }} />}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-sand pt-3">
            {tab === "meds" ? <><LegendDot color={C.good}>Taken</LegendDot><LegendDot color={C.danger}>Missed</LegendDot></> : tab === "index" ? <><LegendDot color={C.c1}>Daily index (0–100)</LegendDot><LegendDot color={C.faint} dashed>Her usual</LegendDot></> : tab === "pain" ? <><LegendDot color={C.c4}>Pain she reported</LegendDot><LegendDot color={C.good}>Comfortable range</LegendDot></> : <LegendDot color={C.c1}>Mood she reported (1–5)</LegendDot>}
            {w?.patterns[0] && <p className="ml-auto max-w-[46ch] truncate text-[12px] text-muted"><span className="font-semibold text-ink">Pattern:</span> {w.patterns[0].title}</p>}
          </div>
        </Card>

        <div className="flex flex-col gap-5 lg:col-span-4">
          <Card className={cx(waiting.length > 0 && "k-ring")}>
            <CardHeader icon={CheckCircle2} tone="saffron" kicker="Errands" title={waiting.length ? `${waiting.length} waiting for your OK` : "Nothing waiting for you"}
              action={<Link href="/app/errands" className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-saffron hover:underline">All<ArrowUpRight className="size-3.5" /></Link>} />
            {waiting.length ? (
              <ul className="space-y-2.5">
                {waiting.slice(0, 2).map((x) => (
                  <li key={x.errandId} className="rounded-[14px] border border-sand bg-paper-2 p-3">
                    <div className="flex items-start gap-3">
                      <KindIcon kind={x.kind} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-semibold">{errandWhat(x)}</p>
                        <p className="truncate text-[12px] text-muted">{x.vendorName} · asked {timeAgo(x.createdAt)}</p>
                      </div>
                    </div>
                    <div className="mt-3 flex gap-2">
                      <Button size="sm" icon={Check} className="flex-1" onClick={async () => { await post(`/elders/${e.elder.elderId}/errands/${x.errandId}/approve`); reloadErrands(); bump(); }}>Go ahead, call them</Button>
                      <Button size="sm" variant="secondary" href="/app/errands">Details</Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="text-[13px] text-muted">When {n} asks for something on a call, it lands here for one tap.</p>}
          </Card>

          <Card className="flex-1">
            <CardHeader icon={CalendarClock} tone="navy" kicker="Coming up" title="Next for her" />
            <ol className="relative space-y-3.5 before:absolute before:top-2 before:bottom-2 before:left-[15px] before:w-px before:bg-sand">
              {upNext.slice(0, 4).map((u, i) => (
                <li key={i}>
                  <Link href={u.href} className="group relative flex items-start gap-3">
                    <span className={cx("relative grid size-8 shrink-0 place-items-center rounded-full ring-4 ring-paper", u.tone)}><u.icon className="size-3.5" strokeWidth={2.3} /></span>
                    <span className="min-w-0 pt-0.5">
                      <span className="block text-[13.5px] leading-snug font-medium group-hover:underline">{u.t}</span>
                      {u.d && <span className="flex items-center gap-1 text-[12px] text-muted"><Clock3 className="size-3" />{u.d}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      {/* ---------- latest check-in + nudge ---------- */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader icon={PhoneCall} tone="saffron" kicker={lastDaily?.startedAt ? `Latest check-in · ${clock(lastDaily.startedAt)} · ${timeAgo(lastDaily.startedAt)}` : "Latest check-in"} title="What she told KaiseHo"
            action={<Link href="/app/calls" className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-saffron hover:underline">All calls<ArrowUpRight className="size-3.5" /></Link>} />
          {e.lastCall?.summary ? <SummaryBlock summary={e.lastCall.summary} /> : <p className="text-sm text-muted">No summary yet. Press “Play demo call” to see one appear live.</p>}
          {lastDaily && (
            <div className="mt-5 grid grid-cols-2 gap-3 border-t border-sand pt-4 sm:grid-cols-4">
              <div><p className="text-[11.5px] text-muted">Duration</p><p className="text-[15px] font-semibold tabular">{lastDaily.durationSec ? `${Math.floor(lastDaily.durationSec / 60)}m ${lastDaily.durationSec % 60}s` : "—"}</p></div>
              <div><p className="text-[11.5px] text-muted">Mood</p><p className="text-[15px] font-semibold tabular">{lastDaily.mood ? `${lastDaily.mood}/5` : "—"}</p></div>
              <div><p className="text-[11.5px] text-muted">Quality checks</p><p className="text-[15px] font-semibold tabular">{lastDaily.qualityChecks ? `${Object.values(lastDaily.qualityChecks).filter(Boolean).length}/${Object.keys(lastDaily.qualityChecks).length} passed` : "—"}</p></div>
              <div><p className="text-[11.5px] text-muted">Transcript</p><p className="text-[15px] font-semibold">{lastDaily.transcriptAvailable ? "24 h, then gone" : "Deleted"}</p></div>
            </div>
          )}
        </Card>
        <div className="lg:col-span-5"><NudgeCard nudge={e.nudge} starters={starters?.starters ?? []} elderId={e.elder.elderId} name={n} /></div>
      </div>

      {/* ---------- everything else: one tap away, not on this page ---------- */}
      <section>
        <h2 className="mb-3 text-[1.25rem] font-medium tracking-[-0.03em]">More about {n}</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {[
            { href: "/app/wellbeing#insights", icon: Lightbulb, tone: "bg-[#d6ebf6] text-[#1f5f80]", t: "What to know & what to do", d: insightLine },
            { href: "/app/family", icon: ShoppingBasket, tone: "bg-saffron-soft text-saffron", t: "Household list", d: needsLine },
            { href: "/app/stories", icon: BookOpen, tone: "bg-[#fbefd6] text-[#8a5d0c]", t: "Story book", d: book ? `${book.stories.length} chapter${book.stories.length === 1 ? "" : "s"} in her words` : "Her life, in her words" },
            { href: "/app/wellbeing#mind", icon: Brain, tone: "bg-[#e7e6fa] text-[#4c4fa0]", t: "Mind gym", d: "Word games in her calls" },
            { href: "/app/automations", icon: Workflow, tone: "bg-good-soft text-good", t: "Automations", d: "Things that happen on their own" },
          ].map((x) => (
            <Link key={x.href} href={x.href} className="k-hcard group flex flex-col p-5 transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)]">
              <div className="flex items-start justify-between">
                <span className={cx("grid size-10 place-items-center rounded-full", x.tone)}><x.icon className="size-[18px]" /></span>
                <span className="grid size-8 place-items-center rounded-full border border-sand text-muted transition group-hover:bg-saffron group-hover:text-on-saffron"><ArrowUpRight className="size-4" /></span>
              </div>
              <p className="mt-4 text-[15px] leading-snug font-semibold">{x.t}</p>
              <p className="mt-1 line-clamp-2 text-[12.5px] leading-snug text-muted">{x.d}</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
