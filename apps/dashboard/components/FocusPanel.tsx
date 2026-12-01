"use client";
/**
 * Focus mode for the overview tiles: a tile grows into a large panel with the same data laid out
 * so Ravi can take it in at a glance. Only data the overview already has; one existing action each.
 */
import { ArrowUpRight, HeartPulse, Maximize2, PhoneOutgoing, Pill, Smile, Users, X, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { C, DoseChart, MiniBars, TrendChart } from "@/components/charts";
import { HandNote } from "@/components/ui";
import type { FamilyCalls, TrendPoint } from "@/lib/api";
import { useApi } from "@/lib/live";

export type FocusKind = "mood" | "meds" | "pain" | "family";

const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function Fact({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-[18px] border border-sand bg-paper-2 p-4">
      <p className="text-[12px] text-muted">{label}</p>
      <p className="mt-1 text-[1.5rem] leading-none font-semibold tracking-[-0.03em] tabular">{value}</p>
      {sub && <p className="mt-1.5 text-[11.5px] text-muted">{sub}</p>}
    </div>
  );
}

type Rota = { members: { name: string; relation: string; thisWeek: number; daysSince: number | null }[]; nextUp: { name: string; daysSince: number | null } | null };

export function FocusPanel({ open, onClose, elderId, n, trend, highlight, familyCalls, refill, onCall, calling }: {
  open: FocusKind | null; onClose: () => void; elderId: string; n: string; trend: TrendPoint[];
  highlight?: { date: string; text: string }; familyCalls: FamilyCalls;
  refill?: { name: string; daysLeft: number; runsOut: string }; onCall: () => void; calling: boolean;
}) {
  const { data: rota } = useApi<Rota>(open === "family" ? `/elders/${elderId}/rota` : null);

  const moods = trend.filter((t) => t.mood !== null) as (TrendPoint & { mood: number })[];
  const pains = trend.filter((t) => t.pain !== null) as (TrendPoint & { pain: number })[];
  const last7 = trend.slice(-7), prev7 = trend.slice(-14, -7);

  let icon: LucideIcon = Smile, title = "", kicker = "", body: ReactNode = null, action: ReactNode = null;
  if (open === "mood") {
    const now = mean(last7.flatMap((t) => (t.mood === null ? [] : [t.mood]))), before = mean(prev7.flatMap((t) => (t.mood === null ? [] : [t.mood])));
    const best = moods.slice().sort((a, b) => b.mood - a.mood)[0], low = moods.slice().sort((a, b) => a.mood - b.mood)[0];
    icon = Smile; kicker = "Mood she shared · 14 days"; title = `${n}'s mood`;
    body = (
      <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Fact label="This week" value={<>{now?.toFixed(1) ?? "—"}<span className="text-[13px] text-muted">/5</span></>} />
          <Fact label="Week before" value={<>{before?.toFixed(1) ?? "—"}<span className="text-[13px] text-muted">/5</span></>} sub={now !== null && before !== null ? `${now - before >= 0 ? "up" : "down"} ${Math.abs(now - before).toFixed(1)}` : undefined} />
          <Fact label="Brightest day" value={best ? `${best.mood}/5` : "—"} sub={best ? day(best.date) : undefined} />
          <Fact label="Lowest day" value={low ? `${low.mood}/5` : "—"} sub={low ? day(low.date) : undefined} />
        </div>
        <div className="mt-5 h-[260px]"><TrendChart data={trend.map((t) => ({ ...t }))} height="100%" domain={[0, 5]} yTicks={[1, 2, 3, 4, 5]} series={[{ key: "mood", name: "Mood", color: C.c1 }]} format={(v) => `${v}/5`} /></div>
        {highlight && <HandNote className="mt-5" by={`${n} · ${day(highlight.date)}`}>{highlight.text}</HandNote>}
      </>
    );
    action = <Link href="/app/wellbeing" className="inline-flex h-10 items-center gap-1.5 rounded-full bg-saffron px-4 text-[13px] font-semibold text-on-saffron">Open Wellbeing<ArrowUpRight className="size-4" /></Link>;
  } else if (open === "meds") {
    const taken = trend.reduce((a, t) => a + t.taken, 0), due = trend.reduce((a, t) => a + t.taken + t.missed, 0);
    const missedDays = trend.filter((t) => t.missed > 0);
    icon = Pill; kicker = "Doses she logged in her calls · 14 days"; title = `${n}'s medicines`;
    body = (
      <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Fact label="Taken" value={<>{due ? Math.round((taken / due) * 100) : "—"}<span className="text-[13px] text-muted">%</span></>} sub={`${taken} of ${due} doses`} />
          <Fact label="Missed doses" value={due - taken} sub={`on ${missedDays.length} day${missedDays.length === 1 ? "" : "s"}`} />
          <Fact label="Full days" value={trend.filter((t) => t.taken + t.missed > 0 && t.missed === 0).length} sub="every dose taken" />
          <Fact label="Next refill" value={refill ? <>{refill.daysLeft}<span className="text-[13px] text-muted"> days</span></> : "—"} sub={refill ? `${refill.name} · runs out ${new Date(`${refill.runsOut}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : "stock not tracked"} />
        </div>
        <div className="mt-5"><DoseChart data={trend} height={220} /></div>
        <div className="mt-4">
          <p className="mb-2 text-[12.5px] font-semibold">Days with a missed dose</p>
          {missedDays.length ? (
            <div className="flex flex-wrap gap-2">{missedDays.map((t) => <span key={t.date} className="rounded-full bg-danger-soft px-3 py-1 text-[12px] font-medium text-danger">{day(t.date)} · {t.missed} missed</span>)}</div>
          ) : <p className="text-[13px] text-muted">None in the last two weeks.</p>}
        </div>
      </>
    );
    action = <Link href="/app/health" className="inline-flex h-10 items-center gap-1.5 rounded-full bg-saffron px-4 text-[13px] font-semibold text-on-saffron">Open Health<ArrowUpRight className="size-4" /></Link>;
  } else if (open === "pain") {
    const first = pains[0]?.pain ?? null, latest = pains.at(-1)?.pain ?? null;
    const worst = pains.slice().sort((a, b) => b.pain - a.pain)[0];
    const comfy = pains.filter((p) => p.pain <= 3).length;
    const trendWord = first === null || latest === null ? "—" : latest < first ? "Easing" : latest > first ? "Rising" : "Steady";
    icon = HeartPulse; kicker = "Knee pain she reported · 14 days"; title = `${n}'s knee`;
    body = (
      <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Fact label="Latest" value={<>{latest ?? "—"}<span className="text-[13px] text-muted">/10</span></>} sub={pains.at(-1) ? day(pains.at(-1)!.date) : undefined} />
          <Fact label="Direction" value={trendWord} sub={first !== null && latest !== null ? `from ${first} to ${latest}` : undefined} />
          <Fact label="Worst day" value={worst ? `${worst.pain}/10` : "—"} sub={worst ? day(worst.date) : undefined} />
          <Fact label="Comfortable days" value={`${comfy}/${pains.length}`} sub="pain 3 or less" />
        </div>
        <div className="mt-5 h-[260px]"><TrendChart data={trend.map((t) => ({ ...t }))} height="100%" domain={[0, 10]} yTicks={[0, 2, 4, 6, 8, 10]} series={[{ key: "pain", name: "Knee pain", color: C.c4 }]} format={(v) => `${v}/10`} band={{ from: 0, to: 3 }} /></div>
        <p className="mt-3 text-[12px] text-muted">The shaded band is her comfortable range. KaiseHo never diagnoses; a steady rise is marked “worth mentioning to her doctor”.</p>
      </>
    );
    action = <Link href="/app/wellbeing" className="inline-flex h-10 items-center gap-1.5 rounded-full bg-saffron px-4 text-[13px] font-semibold text-on-saffron">Open Wellbeing<ArrowUpRight className="size-4" /></Link>;
  } else if (open === "family") {
    icon = Users; kicker = "Calls from the family · this week"; title = `Who's been calling ${n}`;
    body = (
      <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Fact label="This week" value={familyCalls.thisWeek} sub={`last week ${familyCalls.lastWeek}`} />
          <Fact label="Change" value={`${familyCalls.thisWeek - familyCalls.lastWeek >= 0 ? "+" : ""}${familyCalls.thisWeek - familyCalls.lastWeek}`} sub="vs last week" />
          <Fact label="Quiet days" value={familyCalls.byDay.filter((d) => d.count === 0).length} sub="no family call" />
          <Fact label="Whose turn" value={<span className="text-[1.2rem]">{rota?.nextUp?.name ?? "—"}</span>} sub={rota?.nextUp?.daysSince != null ? `${rota.nextUp.daysSince} days since their call` : "from the call rota"} />
        </div>
        <div className="mt-5"><MiniBars data={familyCalls.byDay.map((d) => d.count)} labels={familyCalls.byDay.map((d) => new Date(`${d.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short" }))} color={C.c2} height={170} /></div>
        {rota && (
          <ul className="mt-5 grid gap-2 sm:grid-cols-2">
            {rota.members.map((m) => (
              <li key={m.name} className="flex items-center justify-between rounded-[14px] border border-sand bg-paper-2 px-4 py-2.5 text-[13px]">
                <span><b className="font-semibold">{m.name}</b> <span className="text-muted">· {m.relation}</span></span>
                <span className="text-muted">{m.thisWeek} this week{m.daysSince !== null ? ` · ${m.daysSince}d ago` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </>
    );
    action = <button onClick={onCall} disabled={calling} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-saffron px-4 text-[13px] font-semibold text-on-saffron disabled:opacity-60"><PhoneOutgoing className="size-4" />{calling ? "Ringing…" : `Call ${n} now`}</button>;
  }
  return <FocusShell open={open} onClose={onClose} icon={icon} kicker={kicker} title={title} action={action}>{body}</FocusShell>;
}

/** The focus frame on its own: dims the page, grows the tile (matching layoutId `focus-<open>`) into a panel. */
export function FocusShell({ open, onClose, icon: Icon, kicker, title, action, children }: { open: string | null; onClose: () => void; icon: LucideIcon; kicker: string; title: string; action?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
          <motion.div className="absolute inset-0 bg-[#0f1a26]/45 backdrop-blur-[6px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div layoutId={`focus-${open}`} transition={{ type: "spring", stiffness: 260, damping: 30 }}
            className="relative w-full max-w-[920px] overflow-hidden rounded-[30px] border border-[var(--k-glass-edge)] bg-raised shadow-[var(--shadow-pop)]">
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.12 } }} exit={{ opacity: 0 }} className="p-6 sm:p-8">
              <div className="mb-6 flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span className="grid size-12 place-items-center rounded-[16px] bg-saffron-soft text-saffron"><Icon className="size-[22px]" /></span>
                  <div><p className="text-[12.5px] text-muted">{kicker}</p><h2 className="text-[1.6rem] leading-tight font-semibold tracking-[-0.03em]">{title}</h2></div>
                </div>
                <button onClick={onClose} aria-label="Close" className="grid size-10 place-items-center rounded-full border border-sand hover:bg-ink/[0.05]"><X className="size-4" /></button>
              </div>
              {children}
              <div className="mt-6 flex items-center justify-between gap-3 border-t border-sand pt-5">
                <p className="text-[12px] text-faint">Press Esc or click outside to close</p>
                {action}
              </div>
            </motion.div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/** A tile that opens a focus panel: hover lifts it, click or Enter opens it. */
export function FocusTile({ id, onOpen, children }: { id: string; onOpen: () => void; children: ReactNode }) {
  return (
    <motion.div layoutId={`focus-${id}`} role="button" tabIndex={0} title="Click to focus"
      onClick={onOpen} onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); onOpen(); } }}
      className="k-focusable group relative cursor-pointer rounded-[22px] outline-none focus-visible:ring-2 focus-visible:ring-saffron">
      {children}
      <span className="pointer-events-none absolute top-4 right-4 grid size-7 place-items-center rounded-full bg-white/60 text-ink opacity-0 transition group-hover:opacity-100"><Maximize2 className="size-3.5" /></span>
    </motion.div>
  );
}

export { Fact };
