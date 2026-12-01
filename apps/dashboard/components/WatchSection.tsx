"use client";
/**
 * "From her watch": Galaxy Watch data that arrives through Health Connect (docs/watch.md).
 * Same language as the Health page: white hcards, one big light number each, hand-drawn SVG charts.
 * Refreshes by itself: every sync emits a live event, and the app's poller re-fetches on any event.
 */
import { Footprints, HeartPulse, Moon, Watch } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { WatchDaySummary } from "@kaiseho/shared";
import { Skeleton, cx } from "@/components/ui";
import { useApi } from "@/lib/live";

interface WatchData { connected: boolean; lastSyncAt: string | null; days: WatchDaySummary[] }

const SKY = "#8cc8e6", LIME = "#a9c22a";
const STAGE = { deep: "#3d4bb0", rem: "#8f93ea", light: "#cdd0f7", awake: "#f0c24b" } as const;
const STEP_GOAL = 6000;

function Big({ value, unit, className }: { value: ReactNode; unit?: ReactNode; className?: string }) {
  return (
    <p className={cx("flex items-baseline gap-1 leading-none font-light tracking-[-0.05em] tabular", className)}>
      {value}{unit && <span className="text-[0.32em] font-normal tracking-normal opacity-70">{unit}</span>}
    </p>
  );
}
const Chip = ({ children }: { children: ReactNode }) => <span className="grid size-10 place-items-center rounded-full bg-ink/[0.06] text-ink">{children}</span>;
const hm = (m?: number) => (m === undefined ? "—" : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);
const dayLetter = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { weekday: "narrow" });
const fmt12 = (t?: string) => {
  if (!t) return "—";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};

function smooth(pts: [number, number][]) {
  if (pts.length < 2) return "";
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[Math.max(0, i - 1)], [x1, y1] = pts[i], [x2, y2] = pts[i + 1], [x3, y3] = pts[Math.min(pts.length - 1, i + 2)];
    d += ` C${x1 + (x2 - x0) / 6},${y1 + (y2 - y0) / 6} ${x2 - (x3 - x1) / 6},${y2 - (y3 - y1) / 6} ${x2},${y2}`;
  }
  return d;
}

/* ---------- heart rate across today, hour by hour, against her resting rate ---------- */
function HeartDay({ hourly, resting }: { hourly: (number | null)[]; resting?: number }) {
  const W = 600, H = 150, pad = 8;
  const vals = hourly.filter((v): v is number => v !== null);
  if (!vals.length) return <p className="py-10 text-center text-[13px] text-muted">No heart-rate readings yet today.</p>;
  const lo = Math.min(...vals, resting ?? Infinity) - 8, hi = Math.max(...vals) + 8;
  const x = (h: number) => pad + (h / 23) * (W - pad * 2);
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  const pts = hourly.map((v, h) => (v === null ? null : ([x(h), y(v)] as [number, number]))).filter(Boolean) as [number, number][];
  const line = smooth(pts);
  const last = pts.at(-1)!;
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H + 4}`} className="h-[150px] w-full overflow-visible" preserveAspectRatio="none">
        <defs>
          <linearGradient id="hrFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={SKY} stopOpacity="0.35" /><stop offset="100%" stopColor={SKY} stopOpacity="0" /></linearGradient>
        </defs>
        {resting && <line x1={0} x2={W} y1={y(resting)} y2={y(resting)} stroke="currentColor" strokeOpacity="0.25" strokeDasharray="4 6" strokeWidth="1.5" />}
        <path d={`${line} L${last[0]},${H} L${pts[0][0]},${H} Z`} fill="url(#hrFill)" />
        <path d={line} fill="none" stroke={SKY} strokeWidth="4" strokeLinecap="round" />
        <circle cx={last[0]} cy={last[1]} r="7" fill={SKY} stroke="var(--k-hcard-bg)" strokeWidth="3" />
      </svg>
      <div className="mt-2 flex justify-between text-[10.5px] text-faint tabular">{["12a", "6a", "12p", "6p", "11p"].map((t) => <span key={t}>{t}</span>)}</div>
    </div>
  );
}

/* ---------- last night's sleep as one bar of stages, then the week as columns ---------- */
function SleepCard({ days }: { days: WatchDaySummary[] }) {
  const night = [...days].reverse().find((d) => d.sleepMinutes !== undefined);
  const week = days.slice(-7);
  const max = Math.max(1, ...week.map((d) => d.sleepMinutes ?? 0));
  const st = night?.sleepStages ?? {};
  const total = (["deep", "rem", "light", "awake"] as const).reduce((a, k) => a + (st[k] ?? 0), 0) || 1;
  const avg = week.filter((d) => d.sleepMinutes).reduce((a, d, _, arr) => a + d.sleepMinutes! / arr.length, 0);
  return (
    <section className="k-hcard flex h-full min-h-[300px] flex-col p-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5"><Chip><Moon className="size-4" /></Chip><p className="text-[18px] font-medium tracking-[-0.02em]">Sleep</p></div>
        <p className="text-[12px] text-muted tabular">{night ? `${fmt12(night.bedtime)} → ${fmt12(night.wakeTime)}` : "—"}</p>
      </div>
      <Big value={hm(night?.sleepMinutes).replace(/m$/, "")} unit="last night" className="mt-5 text-[3rem]" />
      <div className="mt-5 flex h-3.5 overflow-hidden rounded-full bg-ink/[0.06]">
        {(["deep", "rem", "light", "awake"] as const).map((k) => <span key={k} style={{ width: `${((st[k] ?? 0) / total) * 100}%`, background: STAGE[k] }} title={`${k} ${st[k] ?? 0} min`} />)}
      </div>
      <div className="mt-2.5 grid grid-cols-4 gap-1 text-[11px]">
        {(["deep", "rem", "light", "awake"] as const).map((k) => (
          <div key={k}><p className="flex items-center gap-1.5 capitalize text-muted"><span className="size-2 rounded-full" style={{ background: STAGE[k] }} />{k === "rem" ? "REM" : k}</p><p className="mt-0.5 font-semibold tabular">{hm(st[k]).replace(/^0h /, "")}</p></div>
        ))}
      </div>
      <div className="mt-auto pt-5">
        <div className="flex h-[52px] items-end gap-2">
          {week.map((d, i) => (
            <div key={d.date} className="flex flex-1 flex-col items-center gap-1" title={`${d.date}: ${hm(d.sleepMinutes)}`}>
              <span className={cx("block w-full rounded-[6px]", i === week.length - 1 ? "bg-[#3d4bb0]" : "bg-[#8f93ea]/35")} style={{ height: `${Math.max(6, ((d.sleepMinutes ?? 0) / max) * 44)}px` }} />
            </div>
          ))}
        </div>
        <div className="mt-1.5 flex gap-2 text-[10.5px] text-faint">{week.map((d) => <span key={d.date} className="flex-1 text-center">{dayLetter(d.date)}</span>)}</div>
        <p className="mt-2 text-[11.5px] text-muted">Week average <b className="font-semibold text-ink tabular">{hm(Math.round(avg))}</b></p>
      </div>
    </section>
  );
}

/* ---------- steps per day, lime on days she reached the goal ---------- */
function StepsCard({ days }: { days: WatchDaySummary[] }) {
  const today = days.at(-1);
  const prev = days.slice(-8, -1).filter((d) => d.steps !== undefined);
  const avg = prev.length ? Math.round(prev.reduce((a, d) => a + d.steps!, 0) / prev.length) : undefined;
  const max = Math.max(STEP_GOAL * 1.2, ...days.map((d) => d.steps ?? 0));
  const goalY = 100 - (STEP_GOAL / max) * 100;
  const hit = days.filter((d) => (d.steps ?? 0) >= STEP_GOAL).length;
  return (
    <section className="k-hcard flex min-h-[270px] flex-col p-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5"><Chip><Footprints className="size-4" /></Chip><p className="text-[18px] font-medium tracking-[-0.02em]">Steps</p></div>
        <p className="text-[12px] text-muted"><b className="font-semibold text-ink tabular">{hit}</b> of {days.length} days over {STEP_GOAL.toLocaleString("en-IN")}</p>
      </div>
      <div className="mt-4 flex items-end justify-between gap-4">
        <Big value={(today?.steps ?? 0).toLocaleString("en-IN")} unit="today" className="text-[3rem]" />
        {avg !== undefined && <p className="pb-1 text-right text-[11.5px] leading-snug text-muted">7-day average<br /><b className="text-[15px] font-semibold text-ink tabular">{avg.toLocaleString("en-IN")}</b></p>}
      </div>
      <div className="relative mt-auto pt-5">
        <div className="relative flex h-[96px] items-end gap-[6px]">
          <span className="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink/20" style={{ top: `${goalY}%` }} />
          {days.map((d, i) => {
            const v = d.steps ?? 0;
            return <span key={d.date} title={`${d.date}: ${v.toLocaleString("en-IN")} steps`} className={cx("block flex-1 rounded-[5px] transition-[height] duration-700", i === days.length - 1 ? "bg-ink" : v >= STEP_GOAL ? "" : "bg-ink/[0.09]")} style={{ height: `${Math.max(4, (v / max) * 96)}px`, background: i !== days.length - 1 && v >= STEP_GOAL ? LIME : undefined }} />;
          })}
        </div>
        <div className="mt-1.5 flex gap-[6px] text-[10px] text-faint">{days.map((d) => <span key={d.date} className="flex-1 text-center">{dayLetter(d.date)}</span>)}</div>
      </div>
    </section>
  );
}

/* ---------- resting heart rate: the slow signal, two weeks ---------- */
function RestingCard({ days }: { days: WatchDaySummary[] }) {
  const series = days.map((d) => d.restingHr ?? null);
  const vals = series.filter((v): v is number => v !== null);
  const now = vals.at(-1);
  const first = vals.slice(0, 3), lastThree = vals.slice(-3);
  const delta = first.length && lastThree.length ? Math.round(lastThree.reduce((a, b) => a + b, 0) / lastThree.length - first.reduce((a, b) => a + b, 0) / first.length) : 0;
  const W = 300, H = 70, lo = Math.min(...vals, 60) - 3, hi = Math.max(...vals, 75) + 3;
  const pts = series.map((v, i) => (v === null ? null : ([(i / Math.max(1, series.length - 1)) * W, H - ((v - lo) / (hi - lo)) * H] as [number, number]))).filter(Boolean) as [number, number][];
  return (
    <section className="k-hcard flex min-h-[270px] flex-col p-6">
      <div className="flex items-center gap-2.5"><Chip><HeartPulse className="size-4" /></Chip><p className="text-[18px] font-medium tracking-[-0.02em]">Resting heart rate</p></div>
      <Big value={now ?? "—"} unit="bpm" className="mt-5 text-[3rem]" />
      <p className="mt-2 text-[12px] text-muted">{delta === 0 ? "Steady over two weeks" : `${delta > 0 ? "+" : ""}${delta} bpm vs two weeks ago`}</p>
      <svg viewBox={`0 0 ${W} ${H + 6}`} className="mt-auto h-[76px] w-full overflow-visible" preserveAspectRatio="none">
        <path d={smooth(pts)} fill="none" stroke="#e58fa6" strokeWidth="4" strokeLinecap="round" />
        {pts.at(-1) && <circle cx={pts.at(-1)![0]} cy={pts.at(-1)![1]} r="6.5" fill="#e58fa6" stroke="var(--k-hcard-bg)" strokeWidth="3" />}
      </svg>
    </section>
  );
}

/** "Synced 10:56 pm" with a live dot; re-renders every 30 s so "minutes ago" stays true. */
function SyncChip({ at }: { at: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  if (!at) return <span className="inline-flex items-center gap-2 rounded-full bg-ink/[0.06] px-3 py-1.5 text-[12px] text-muted"><Watch className="size-3.5" />Waiting for the first sync</span>;
  const mins = Math.max(0, Math.round((now - new Date(at).getTime()) / 60_000));
  const fresh = mins <= 45;
  const when = mins < 1 ? "just now" : mins < 60 ? `${mins} min ago` : new Date(at).toLocaleString("en-IN", { hour: "numeric", minute: "2-digit", day: mins > 1440 ? "numeric" : undefined, month: mins > 1440 ? "short" : undefined });
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-ink/[0.06] px-3 py-1.5 text-[12px] text-muted">
      <span className="relative flex size-2">{fresh && <span className="absolute inset-0 animate-ping rounded-full bg-[#4bb56b] opacity-60" />}<span className={cx("relative size-2 rounded-full", fresh ? "bg-[#4bb56b]" : "bg-[#e0a23b]")} /></span>
      Galaxy Watch · synced <b className="font-semibold text-ink">{when}</b>
    </span>
  );
}

export function WatchSection({ elderId }: { elderId: string }) {
  const { data } = useApi<WatchData>(`/elders/${elderId}/watch?days=14`);
  const days = data?.days ?? [];
  const today = days.at(-1);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <h2 className="text-[1.25rem] font-medium tracking-[-0.03em]">From her watch</h2>
        {data && <SyncChip at={data.lastSyncAt} />}
      </div>
      {!data ? <Skeleton className="h-[300px]" /> : !days.length ? (
        <section className="k-hcard p-6 text-[13px] text-muted">No watch data yet. Pair the phone app (docs/watch.md) and it appears here by itself.</section>
      ) : (
        <>
          <div className="grid gap-5 lg:grid-cols-12">
            <section className="k-hcard flex min-h-[300px] flex-col p-6 lg:col-span-7">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5"><Chip><HeartPulse className="size-4" /></Chip><p className="text-[18px] font-medium tracking-[-0.02em]">Heart rate today</p></div>
                <p className="flex items-center gap-2 text-[12px] text-muted"><span className="inline-block w-5 border-t-[1.5px] border-dashed border-ink/30" />resting {today?.restingHr ?? "—"} bpm</p>
              </div>
              <div className="mt-4 flex items-end justify-between">
                <Big value={today?.avgHr ?? "—"} unit="bpm average" className="text-[3rem]" />
                <div className="pb-1 text-right text-[11.5px] leading-snug text-muted"><p>Lowest · highest</p><p className="text-[15px] font-semibold text-ink tabular">{today?.minHr ?? "—"} · {today?.maxHr ?? "—"}</p></div>
              </div>
              <div className="mt-auto pt-4"><HeartDay hourly={today?.hourlyHr ?? []} resting={today?.restingHr} /></div>
            </section>
            <div className="lg:col-span-5"><SleepCard days={days} /></div>
          </div>
          <div className="grid gap-5 md:grid-cols-12">
            <div className="md:col-span-8"><StepsCard days={days} /></div>
            <div className="md:col-span-4"><RestingCard days={days} /></div>
          </div>
        </>
      )}
    </>
  );
}
