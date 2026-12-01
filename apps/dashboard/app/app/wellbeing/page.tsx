"use client";
/**
 * Wellbeing, in a calm "mindfulness" layout: a glowing orb greeting, one soft aurora card for each
 * of the six areas, her own good moments, the patterns found in her history, then the 30-day view.
 * Every number comes from the existing wellbeing endpoint; nothing here is new data.
 */
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Eye, HeartHandshake, Minus, Mic, Quote, TrendingUp } from "lucide-react";
import { motion } from "motion/react";
import { IndexRiver, InsightCards, STATUS_WORD, type Wellbeing } from "@/components/Insight";
import { MindGymCard } from "@/components/Panels";
import { MoodPainChart } from "@/components/cards";
import { AmmaPortrait } from "@/components/AmmaPortrait";
import { Avatar, Card, CardHeader, Skeleton, cx } from "@/components/ui";
import type { TrendPoint } from "@/lib/api";
import { useElder } from "@/lib/elder";
import { useApi } from "@/lib/live";

const AREA: Record<string, { word: string; aurora: string }> = {
  mood: { word: "Mood", aurora: "k-aurora-mood" },
  sleep: { word: "Sleep", aurora: "k-aurora-sleep" },
  appetite: { word: "Appetite", aurora: "k-aurora-appetite" },
  social: { word: "People", aurora: "k-aurora-social" },
  activity: { word: "Activity", aurora: "k-aurora-activity" },
  pain: { word: "Comfort", aurora: "k-aurora-pain" },
};
/** Patterns, coloured by what they mean for her: good news, worth keeping an eye on, or worth acting on. */
const TONE: Record<string, { label: string; icon: typeof Eye; chip: string; text: string }> = {
  good: { label: "Good news", icon: HeartHandshake, chip: "bg-[#dff3e8] text-[#23744e] dark:bg-[#173a2a] dark:text-[#7fd6a8]", text: "text-[#23744e] dark:text-[#7fd6a8]" },
  watch: { label: "Keep an eye on it", icon: Eye, chip: "bg-[#fbefd6] text-[#8a5d0c] dark:bg-[#3a2e14] dark:text-[#f0c879]", text: "text-[#8a5d0c] dark:text-[#f0c879]" },
  act: { label: "Worth acting on", icon: AlertTriangle, chip: "bg-[#fbe3e3] text-[#a83a3a] dark:bg-[#3d1d1f] dark:text-[#f4a0a0]", text: "text-[#a83a3a] dark:text-[#f4a0a0]" },
};
const toneOf = (kind: string) => (kind === "good" || kind === "connection" ? TONE.good : kind === "watch" ? TONE.act : TONE.watch);

const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" });
const PILLS: [string, string][] = [["#today", "Today"], ["#areas", "Six areas"], ["#words", "Her words"], ["#patterns", "Patterns"], ["#month", "30 days"], ["#mind", "Mind gym"]];

/** How she's doing in one area, from its 0–100 score: the card's colour says it before you read a number. */
const LEVEL = (v: number | null) =>
  v === null ? { word: "No data yet", color: "#a9b6c4", text: "text-muted" }
  : v >= 75 ? { word: "Doing well", color: "#5cb88a", text: "text-[#23744e] dark:text-[#7fd6a8]" }
  : v >= 55 ? { word: "Okay", color: "#e2ae4f", text: "text-[#8a5d0c] dark:text-[#f0c879]" }
  : { word: "Low", color: "#e07a7a", text: "text-[#a83a3a] dark:text-[#f4a0a0]" };

function AreaCard({ d, i }: { d: Wellbeing["dims"][number]; i: number }) {
  const a = AREA[d.dim] ?? { word: d.label, aurora: "k-aurora-mood" };
  const lv = LEVEL(d.now);
  const change = d.now !== null && d.before !== null ? d.now - d.before : null;
  const Arrow = change === null || Math.abs(change) < 1 ? Minus : change > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i }} className="k-frame">
      <div className={cx("k-aurora k-aurora-level relative flex h-[168px] flex-col justify-between overflow-hidden rounded-[22px] p-4", a.aurora)} style={{ "--k-au-tint": lv.color } as React.CSSProperties}>
        <div className="flex items-start justify-between gap-2">
          <span className={cx("inline-flex items-center gap-1.5 text-[12px] font-semibold", lv.text)}><span className="size-2 rounded-full" style={{ background: lv.color }} />{lv.word}</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-paper/85 px-2.5 py-1 text-[11.5px] font-semibold text-ink">
            <Arrow className="size-3.5" />{change === null ? "new" : `${change > 0 ? "+" : ""}${change} vs last week`}
          </span>
        </div>
        <div className="flex items-end justify-between">
          <p className="text-[1.45rem] leading-none font-medium tracking-[-0.03em] text-ink">{a.word}</p>
          <p className="text-[2rem] leading-none font-light tracking-[-0.05em] text-ink tabular">{d.now ?? "—"}</p>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-ink/[0.08]"><div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${d.now ?? 0}%`, background: lv.color }} /></div>
      </div>
    </motion.div>
  );
}

export default function WellbeingPage() {
  const { elderId, n } = useElder();
  const { data: w } = useApi<Wellbeing>(`/elders/${elderId}/wellbeing`);
  const { data: trend } = useApi<TrendPoint[]>(`/elders/${elderId}/trends?days=14`);
  const { data: ov } = useApi<{ members?: { name: string; role: string }[]; elders: { elder: { elderId: string; name: string }; ring: "green" | "amber" | "red" | "grey"; liveCall: unknown }[] }>("/family/overview");
  const card = ov?.elders.find((x) => x.elder.elderId === elderId);
  const me = ov?.members?.find((m) => m.role === "primary")?.name;
  const h = new Date().getHours();
  const hello = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";

  return (
    <div className="k-wb space-y-7">
      {/* section pills, like the reference's tabs */}
      <nav className="flex flex-wrap gap-2" aria-label="Wellbeing sections">
        {PILLS.map(([href, label], i) => (
          <a key={href} href={href} className={cx("rounded-full border px-4 py-2 text-[13px] font-medium transition", i === 0 ? "border-white bg-white text-[#1d2937] shadow-[var(--shadow-card)] dark:border-transparent dark:bg-paper dark:text-ink" : "border-[var(--k-line-strong)] text-muted hover:bg-paper/60 hover:text-ink")}>{label}</a>
        ))}
      </nav>

      {!w ? <Skeleton className="h-[380px]" /> : (
        <>
          {/* ---------- greeting orb + six areas ---------- */}
          <div id="today" className="grid scroll-mt-24 gap-5 lg:grid-cols-12">
            <section className="k-frame lg:col-span-5">
              <div className="k-dotted relative flex h-full min-h-[360px] flex-col items-center justify-center rounded-[24px] px-6 py-10 text-center">
                <span className="rounded-full bg-[var(--k-hcard-bg)] p-1.5 shadow-[0_16px_34px_-14px_rgba(30,50,75,.55)]"><AmmaPortrait elderId={elderId} live={Boolean(card?.liveCall)} ring={card?.ring ?? "grey"} round zoom={2.1} className="size-[92px]" /></span>
                <h1 className="mt-7 text-[clamp(1.7rem,2.6vw,2.3rem)] leading-[1.15] font-normal tracking-[-0.03em]">
                  {hello}{me ? <>, <b className="font-semibold">{me}</b></> : ""}. {n} is <span className="font-serif italic">{STATUS_WORD[w.status]}</span> today.
                </h1>
                <p className="mt-4 text-[13px] text-muted">
                  Wellbeing index <b className="font-semibold text-ink tabular">{w.today?.index ?? "—"}</b>
                  {w.baseline.n >= 5 && <> · her usual {w.baseline.mean}</>}
                </p>
                {w.voice && (
                  <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-paper/80 px-3 py-1.5 text-[12px] text-muted shadow-[var(--shadow-card)]">
                    <Mic className="size-3.5" />{w.voice.wpm} words a minute · replies in {w.voice.replyGapSec.toFixed(1)}s
                  </span>
                )}
                <p className="mt-5 max-w-[40ch] text-[11.5px] text-faint">Read from conversation, never from ratings. Compared only with her own usual.</p>
              </div>
            </section>
            <div id="areas" className="grid scroll-mt-24 grid-cols-2 gap-4 sm:grid-cols-3 lg:col-span-7">
              {w.dims.map((d, i) => <AreaCard key={d.dim} d={d} i={i} />)}
              <p className="col-span-full flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11.5px] text-muted">
                {[["#5cb88a", "Doing well · 75+"], ["#e2ae4f", "Okay · 55–74"], ["#e07a7a", "Low · under 55"]].map(([c, l]) => <span key={l} className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: c }} />{l}</span>)}
                <span className="text-faint">Scores out of 100, from this week's calls</span>
              </p>
            </div>
          </div>

          {/* ---------- her words + patterns ---------- */}
          <div className="grid gap-5 lg:grid-cols-12">
            <section id="words" className="k-frame scroll-mt-24 lg:col-span-7">
              <div className="k-dotted h-full rounded-[24px] p-6">
                <p className="flex items-center gap-2 text-[12.5px] text-muted"><Quote className="size-4" />Good moments from her calls</p>
                <ul className="mt-4 space-y-4">
                  {w.highlights.slice(-4).reverse().map((x, i) => (
                    <li key={x.date + i} className={cx("flex flex-col", i % 2 ? "items-start text-left" : "items-end text-right")}>
                      <p className="flex items-center gap-2 text-[12.5px] font-semibold"><Avatar name={card?.elder.name ?? n} size={20} />{n}<span className="font-normal text-faint">· {day(x.date)}</span></p>
                      <p className="mt-1 max-w-[46ch] font-serif text-[1.2rem] leading-snug italic">“{x.text}”</p>
                    </li>
                  ))}
                  {!w.highlights.length && <li className="text-[13px] text-muted">Her good moments will appear here after a few calls.</li>}
                </ul>
              </div>
            </section>
            <section id="patterns" className="k-frame scroll-mt-24 lg:col-span-5">
              <div className="h-full rounded-[24px] p-6">
                <p className="font-mono text-[10.5px] tracking-[0.16em] text-muted uppercase">Found in her own history</p>
                <ul className="mt-4 divide-y divide-[var(--k-line)]">
                  {w.patterns.map((p) => {
                    const t = toneOf(p.kind);
                    return (
                      <li key={p.id} className="flex items-start gap-3 py-3.5 first:pt-0">
                        <span className={cx("mt-0.5 grid size-8 shrink-0 place-items-center rounded-full", t.chip)}><t.icon className="size-4" /></span>
                        <div className="min-w-0">
                          <p className={cx("text-[11px] font-semibold tracking-wide uppercase", t.text)}>{t.label}</p>
                          <p className="text-[14.5px] font-medium">{p.title}</p>
                          <p className="mt-0.5 text-[12.5px] leading-snug text-muted">{p.detail}</p>
                        </div>
                      </li>
                    );
                  })}
                  {!w.patterns.length && <li className="py-3 text-[13px] text-muted">No patterns yet. They appear after about two weeks of calls.</li>}
                </ul>
              </div>
            </section>
          </div>

          {/* ---------- 30 days ---------- */}
          <section id="month" className="k-frame scroll-mt-24">
            <div className="rounded-[24px] p-6">
              <CardHeader icon={TrendingUp} tone="saffron" kicker="30 days · hover any day" title="Day by day" />
              <IndexRiver w={w} height={190} />
            </div>
          </section>
        </>
      )}

      <div id="insights" className="scroll-mt-24">
        <p className="mb-3 font-mono text-[10.5px] tracking-[0.16em] text-muted uppercase">AI insight cards · refreshed daily</p>
        <InsightCards elderId={elderId} wide />
      </div>

      <div id="mind" className="grid scroll-mt-24 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7"><MindGymCard elderId={elderId} name={n} /></div>
        <Card className="lg:col-span-5">
          <CardHeader icon={TrendingUp} tone="rose" kicker="14 days" title="Mood & pain" />
          {trend ? <MoodPainChart data={trend} height={220} /> : <Skeleton className="h-[220px]" />}
        </Card>
      </div>
    </div>
  );
}
