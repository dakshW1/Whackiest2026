"use client";
import {
  BadgeCheck, BellRing, Bot, Check, FileText, Lock, Phone, PhoneCall, PhoneOff, Play, ReceiptText, RotateCcw,
  ShieldAlert, ShieldCheck, Siren, Sparkles, Timer, Wrench, X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AmmaPortrait } from "@/components/AmmaPortrait";
import { Kpi } from "@/components/charts";
import { Button, Segmented, cx } from "@/components/ui";
import { post, type Integrations, type Overview } from "@/lib/api";
import { toFeed, type FeedItem } from "@/lib/events";
import { clockSec } from "@/lib/format";
import { useElder } from "@/lib/elder";
import { useApi, useLive } from "@/lib/live";

/**
 * Live Ops: the projector view of one call. Every MCP tool call appears the moment it runs,
 * colour-coded by risk tier, next to the conversation, the alert fan-out and the summary.
 * Follows the app's light/dark theme (it used to be hard-wired dark).
 */
type CallState = "idle" | "ringing" | "live" | "ended" | "no_answer";
type Filter = "all" | "speech" | "tools";

const TIER: Record<string, { card: string; tag: string; bar: string; name: string; label: string }> = {
  T0: { card: "border-sand bg-paper-2", tag: "bg-ink/[0.07] text-muted", bar: "bg-faint", name: "T0", label: "Read" },
  T1: { card: "border-teal/25 bg-teal-soft", tag: "bg-teal text-white dark:text-[#06181c]", bar: "bg-teal", name: "T1", label: "Log" },
  T2: { card: "border-warn/30 bg-warn-soft", tag: "bg-warn text-white dark:text-[#1f1503]", bar: "bg-warn", name: "T2", label: "Outward" },
  T3: { card: "border-danger/40 bg-danger-soft shadow-[0_0_0_1px_color-mix(in_oklab,var(--k-danger)_25%,transparent)]", tag: "bg-danger text-white", bar: "bg-danger", name: "T3", label: "Safety" },
};

function Wave({ on }: { on: boolean }) {
  return (
    <div className="flex h-12 items-center justify-center gap-1.5" aria-hidden>
      {Array.from({ length: 20 }).map((_, i) => (
        <span key={i} className={cx("w-1.5 rounded-full bg-saffron", on ? "wave-bar" : "opacity-25")}
          style={{ height: on ? `${30 + ((i * 37) % 70)}%` : "16%", animationDelay: `${(i % 6) * 0.11}s`, animationDuration: `${0.7 + (i % 4) * 0.18}s` }} />
      ))}
    </div>
  );
}


function FeedRow({ it, n }: { it: FeedItem; n: string }) {
  if (it.kind === "speech-agent" || it.kind === "speech-elder") {
    const agent = it.kind === "speech-agent";
    return (
      <div className={cx("animate-slide-in flex", agent ? "justify-start" : "justify-end")}>
        <div className={cx("max-w-[78%] rounded-[16px] px-4 py-2.5 text-[15px] leading-snug", agent ? "rounded-bl-[5px] border border-sand bg-paper" : "rounded-br-[5px] bg-[#fff1e2] text-[#2a1a10] dark:bg-[#33261b] dark:text-[#fbe9d6]")}>
          <p className="mb-0.5 flex items-center gap-1 text-[11px] font-semibold opacity-65">{agent ? <><Bot className="size-3" />Saathi · KaiseHo AI</> : n}</p>
          <span className={cx(!agent && "font-serif text-[17px] italic")}>{it.text.replace(/^“|”$/g, "")}</span>
        </div>
      </div>
    );
  }
  if (it.kind === "tool" || it.kind === "rejected") {
    const t = TIER[it.tier ?? "T0"] ?? TIER.T0;
    const rejected = it.kind === "rejected";
    return (
      <div className={cx("animate-slide-in flex items-center gap-3 rounded-[14px] border px-3.5 py-2.5", rejected ? "border-danger/40 bg-paper" : t.card)}>
        <span className={cx("grid size-8 shrink-0 place-items-center rounded-[9px]", rejected ? "bg-danger-soft text-danger" : "bg-paper/70")}>{rejected ? <X className="size-4" /> : <Wrench className="size-3.5 text-muted" />}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] leading-snug font-semibold">{it.text}</p>
          <p className="truncate font-mono text-[11px] text-muted">{clockSec(it.ts)} · {it.detail}</p>
        </div>
        <span className={cx("shrink-0 rounded-[7px] px-2 py-1 font-mono text-[10.5px] font-bold tracking-wide", rejected ? "bg-danger text-white" : t.tag)}>{rejected ? "BLOCKED" : `${t.name} ${t.label.toUpperCase()}`}</span>
      </div>
    );
  }
  const style = {
    "alert-urgent": "border-danger bg-danger text-white animate-danger",
    alert: "border-good/30 bg-good-soft",
    summary: "border-good/30 bg-good-soft",
    nudge: "border-saffron/40 bg-saffron-soft",
    call: "border-sand bg-paper-2",
    notify: "border-sand bg-paper-2",
    ack: "border-good/30 bg-good-soft",
    system: "border-transparent bg-transparent text-muted",
  }[it.kind as string] ?? "border-sand";
  return (
    <div className={cx("animate-slide-in rounded-[14px] border px-3.5 py-2.5", style)}>
      <p className="text-[13.5px] font-semibold">{it.text}</p>
      {it.detail && <p className="mt-0.5 line-clamp-2 text-[12px] opacity-75">{it.detail}</p>}
    </div>
  );
}

export default function LiveOps() {
  const { events, bump, online } = useLive();
  const { elderId, n } = useElder();
  const { data: ov } = useApi<Overview>("/family/overview");
  const { data: integ } = useApi<Integrations>("/health/integrations");
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [err, setErr] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  // Current call = everything since the most recent call.ringing / in_progress (or demo reset).
  const { session, state, startedAt, reason } = useMemo(() => {
    let start = 0;
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].type === "call.ringing" || events[i].type === "demo.reset") { start = i; break; }
      if (events[i].type === "call.in_progress" && start === 0) start = i;
    }
    const sess = events.slice(start);
    let st: CallState = "idle"; let at: string | undefined; let why: string | undefined;
    for (const ev of sess) {
      if (ev.type === "call.ringing") { st = "ringing"; at = undefined; why = (ev.payload as { reason?: string }).reason; }
      if (ev.type === "call.in_progress" || (ev.type === "tool.called" && (st === "ringing" || st === "idle"))) { st = "live"; at = at ?? ev.ts; }
      if (ev.type === "call.ended") st = (ev.payload as { status?: string }).status === "no_answer" ? "no_answer" : "ended";
    }
    return { session: sess, state: st, startedAt: at, reason: why };
  }, [events]);

  const feed = session.map(toFeed).filter(Boolean) as FeedItem[];
  const conversation = feed.filter((f) => !["notify", "ack", "alert-urgent", "alert", "summary", "nudge"].includes(f.kind));
  const shown = conversation.filter((f) => filter === "all" || (filter === "speech" ? f.kind.startsWith("speech") : f.kind === "tool" || f.kind === "rejected"));
  const fanout = feed.filter((f) => ["alert-urgent", "alert", "notify", "ack"].includes(f.kind));
  const summary = [...session].reverse().find((e) => e.type === "summary.ready");
  const nudge = [...session].reverse().find((e) => e.type === "nudge.created");
  const seconds = startedAt && state === "live" ? Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000)) : 0;
  const mm = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  const toolItems = feed.filter((f) => f.kind === "tool");
  const blocked = feed.filter((f) => f.kind === "rejected").length;
  const alerts = fanout.filter((f) => f.kind.startsWith("alert")).length;
  const byTier = Object.keys(TIER).map((k) => ({ k, n: toolItems.filter((t) => (t.tier ?? "T0") === k).length }));
  const maxTier = Math.max(1, ...byTier.map((x) => x.n));
  const card = ov?.elders.find((x) => x.elder.elderId === elderId) ?? ov?.elders[0];

  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }, [shown.length]);

  const act = async (key: string, path: string, body?: unknown) => {
    setBusy(key); setErr(null);
    try { await post(path, body); bump(); } catch (e) { setErr((e as Error).message); } finally { setTimeout(() => setBusy(null), 1500); }
  };

  const chip = "inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[12px] font-medium";
  const dot = (ok: boolean) => <span className={cx("size-1.5 rounded-full", ok ? "bg-good" : "bg-white/40")} />;
  const headline = {
    idle: <>Ready for {n}&apos;s next <span className="font-serif font-normal text-saffron italic">call</span>.</>,
    ringing: <>Ringing {n}&apos;s <span className="font-serif font-normal text-saffron italic">phone</span>…</>,
    live: <>On a call with {n} · <span className="font-mono font-semibold text-saffron tabular">{mm}</span></>,
    ended: <>Call ended. <span className="font-serif font-normal text-saffron italic">Summary sent</span>.</>,
    no_answer: <>{n} didn&apos;t answer. <span className="font-serif font-normal text-saffron italic">Retry scheduled</span>.</>,
  }[state];

  return (
    <div className="space-y-6">
      {/* ---------- banner: who, what's happening, the live system ---------- */}
      <section className="k-banner animate-fade-up relative overflow-hidden rounded-[30px] border">
        <div className="relative grid gap-6 p-5 sm:p-7 lg:grid-cols-[170px_minmax(0,1fr)_auto] lg:items-center lg:gap-8">
          <div className="relative mx-auto w-full max-w-[190px]">
            <AmmaPortrait elderId={elderId} live={state === "live" || state === "ringing"} ring={card?.ring ?? "grey"} className="shadow-[0_18px_40px_-16px_rgba(0,0,0,.6)] ring-1 ring-white/15" />
            {(state === "live" || state === "ringing") && <span className="pointer-events-none absolute -inset-1.5 animate-pulse rounded-[26px] ring-2 ring-saffron/60" />}
          </div>
          <div className="min-w-0">
            <p className="flex items-center gap-2 font-mono text-[10.5px] tracking-[0.16em] text-muted uppercase">
              {state === "live" && <span className="inline-flex items-center gap-1.5 rounded-full bg-danger px-2 py-0.5 text-white"><span className="size-1.5 animate-pulse rounded-full bg-white" />Live</span>}
              Live Ops · every tool call as it happens
            </p>
            <h1 className="mt-3 text-[clamp(1.8rem,3.2vw,2.6rem)] leading-[1.06] font-semibold tracking-[-0.04em]">{headline}</h1>
            <p className="mt-2 text-[13.5px] text-muted">{card ? `${card.elder.name}, ${card.elder.age} · ${card.elder.city}` : ""} · Saathi (kaiseho-caller) · {reason ? reason.replace(/_/g, " ") : "daily check-in"}</p>
            <div className="mt-4 h-8">{state === "live" && <Wave on />}</div>
            <div className="mt-2 flex flex-wrap gap-2">
              <span className={chip}>{dot(online)}Server {online ? "live" : "offline"}</span>
              <span className={chip}>{dot(Boolean(integ?.elevenlabs))}{integ?.elevenlabs ? "Real phone calls" : "Simulated voice"}</span>
              <span className={chip}>{dot(Boolean(integ?.telegram))}Telegram</span>
              <span className={chip}><Lock className="size-3" />Data in India</span>
              <span className={cx(chip, "font-mono tabular")}>{now ? new Date(now).toLocaleTimeString("en-IN", { hour12: false }) : "--:--:--"}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 lg:flex-col lg:items-stretch">
            <Button icon={PhoneCall} disabled={!!busy} onClick={() => act("call", `/elders/${elderId}/call-now`)}>{busy === "call" ? "Ringing…" : `Call ${n} now`}</Button>
            <Button variant="secondary" icon={Timer} disabled={!!busy} onClick={() => act("quick", `/elders/${elderId}/call-now`, { quick: true })}>Quick test call</Button>
            <Button variant="ghost" icon={Play} disabled={!!busy} onClick={() => act("play", "/demo/play-call", { scam: true, elderId })}>{busy === "play" ? "Playing…" : "Play demo call"}</Button>
          </div>
        </div>
      </section>

      {/* ---------- the numbers ---------- */}
      <div className="stagger grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Kpi label="Call time" icon={Timer} tone="c1" value={state === "live" ? mm : state === "idle" ? "—" : "done"} foot={state === "live" ? "live now" : "this call"} />
        <Kpi label="Tool calls" icon={Wrench} tone="c2" value={toolItems.length} foot="MCP tools this call" />
        <Kpi label="Alerts sent" icon={BellRing} tone="c3" value={alerts} foot="to the family, in seconds" />
        <Kpi label="Blocked" icon={ShieldAlert} tone="c4" value={blocked} foot="stopped by the server's rules" />
      </div>

      {/* ---------- the call, live + what the system did ---------- */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="k-hcard flex min-h-[560px] flex-col p-6 lg:col-span-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div><p className="text-[12.5px] text-muted">In real time</p><p className="text-[18px] font-medium tracking-[-0.02em]">The conversation and every tool call</p></div>
            <Segmented value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "speech", label: "Speech" }, { value: "tools", label: "Tools" }]} />
          </div>
          <div className="mb-4 flex flex-wrap gap-1.5 font-mono text-[10.5px] font-bold">
            {Object.values(TIER).map((v) => <span key={v.name} className={cx("rounded-full px-2 py-0.5", v.tag)}>{v.name} {v.label.toUpperCase()}</span>)}
            <span className="rounded-full bg-danger px-2 py-0.5 text-white">BLOCKED</span>
          </div>
          <div ref={scroller} className="scrollbar-thin flex-1 space-y-2 overflow-y-auto pr-1" style={{ maxHeight: "calc(100vh - 260px)" }}>
            {shown.length === 0 ? (
              <div className="grid h-full min-h-[320px] place-items-center text-center">
                <div className="max-w-sm">
                  <span className="mx-auto grid size-14 place-items-center rounded-full bg-saffron-soft text-saffron"><Phone className="size-6" /></span>
                  <p className="mt-3 text-[15px] font-semibold">{conversation.length ? "Nothing in this filter yet" : "Waiting for a call"}</p>
                  <p className="mt-1 text-[13px] text-muted">Press <b>Call {n} now</b> (real phone) or <b>Play demo call</b>. Every tool call lands here, colour-coded by risk tier.</p>
                </div>
              </div>
            ) : shown.map((it) => <FeedRow key={it.id} it={it} n={n} />)}
          </div>
        </section>

        <div className="space-y-5 lg:col-span-4">
          <section className="k-hcard p-6">
            <div className="flex items-center gap-2.5"><span className="grid size-10 place-items-center rounded-full bg-ink/[0.06]"><ShieldCheck className="size-4" /></span><p className="text-[18px] font-medium tracking-[-0.02em]">Risk tiers this call</p></div>
            <div className="mt-4 space-y-2.5">
              {byTier.map(({ k, n: count }) => (
                <div key={k} className="flex items-center gap-2.5 text-[12.5px]">
                  <span className="w-20 shrink-0 font-medium">{TIER[k].name} · {TIER[k].label}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-ink/[0.07]"><span className={cx("block h-full rounded-full transition-all duration-700", TIER[k].bar)} style={{ width: `${(count / maxTier) * 100}%` }} /></span>
                  <span className="w-5 text-right font-semibold tabular">{count}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11.5px] text-muted">T2 and T3 tools run only inside server-side rules; the model can ask, never approve.</p>
          </section>

          <section className="k-hcard p-6">
            <div className="flex items-center gap-2.5"><span className="grid size-10 place-items-center rounded-full bg-ink/[0.06]"><BellRing className="size-4" /></span><p className="text-[18px] font-medium tracking-[-0.02em]">Alert fan-out</p></div>
            {fanout.length === 0 ? <p className="mt-3 text-[13px] text-muted">No alerts this call. Scam or emergency alerts reach the family here within seconds.</p> : (
              <div className="mt-3 space-y-2">
                {fanout.slice(-8).map((it) => (
                  <div key={it.id} className={cx("animate-slide-in flex items-start gap-2.5 rounded-[14px] px-3 py-2.5 text-[13px]",
                    it.kind === "alert-urgent" ? "animate-danger bg-danger text-white" : it.kind === "ack" ? "bg-good-soft" : "bg-paper-2")}>
                    {it.kind === "alert-urgent" ? <ShieldAlert className="mt-0.5 size-4 shrink-0" /> : it.kind === "ack" ? <Check className="mt-0.5 size-4 shrink-0 text-good" /> : it.ok ? <Check className="mt-0.5 size-4 shrink-0 text-good" /> : <X className="mt-0.5 size-4 shrink-0 text-faint" />}
                    <div className="min-w-0"><p className="font-semibold">{it.text}</p>{it.detail && <p className="line-clamp-2 text-[12px] opacity-75">{it.detail}</p>}</div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {summary && (
            <section className="k-hcard animate-slide-in p-6 ring-2 ring-good/25">
              <p className="flex items-center gap-2 text-[12.5px] font-semibold text-good"><FileText className="size-4" />Summary for the family</p>
              <p className="mt-2 text-[14px] leading-relaxed">{(summary.payload as { summary?: { family_en?: string } }).summary?.family_en}</p>
              <p className="mt-2 text-[12px] text-muted">{(summary.payload as { summary?: { family_native?: string } }).summary?.family_native}</p>
            </section>
          )}
          {nudge && (
            <section className="k-hcard animate-slide-in p-6 ring-2 ring-saffron/30">
              <p className="flex items-center gap-2 text-[12.5px] font-semibold text-saffron"><Sparkles className="size-4" />Nudge sent to the family</p>
              <p className="mt-2 text-[16px] leading-snug font-semibold">{(nudge.payload as { nudge?: { text?: string } }).nudge?.text}</p>
              <p className="mt-1 text-[12px] text-muted">Ask: “{(nudge.payload as { nudge?: { starters?: { starter: string }[] } }).nudge?.starters?.[0]?.starter}”</p>
            </section>
          )}

          <section className="k-hcard p-6">
            <p className="font-mono text-[10.5px] tracking-[0.16em] text-muted uppercase">Demo controls</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {[["em", "/demo/simulate-emergency", Siren, "Emergency", "text-danger"], ["na", "/demo/simulate-no-answer", PhoneOff, "No answer", "text-muted"], ["reset", "/demo/seed", RotateCcw, "Reset", "text-muted"]].map(([k, path, Icon, label, tone]) => {
                const I = Icon as typeof Phone;
                return <button key={k as string} disabled={!!busy} onClick={() => act(k as string, path as string)} className="flex flex-col items-center gap-1.5 rounded-[16px] bg-paper-2 px-2 py-3 text-[12px] font-semibold ring-1 ring-sand hover:bg-ink/[0.05] disabled:opacity-50"><I className={cx("size-4", tone as string)} />{label as string}</button>;
              })}
            </div>
            {err && <p className="mt-2 text-[12px] text-danger">{err}</p>}
          </section>
        </div>
      </div>

      {/* ---------- the promises, quietly ---------- */}
      <div className="k-hcard overflow-hidden py-3 text-[12.5px] font-medium text-muted">
        <div className="animate-ticker flex w-max gap-12 whitespace-nowrap">
          {Array.from({ length: 2 }).map((_, k) => (
            <span key={k} className="flex gap-12">
              {[[Lock, "Approval lives in our server, not in the model"], [ReceiptText, "No money tools exist"], [BadgeCheck, "Every action audited"], [ShieldCheck, "No audio stored · transcripts deleted in 24 h"], [Lock, "Data stays in India"], [Check, `${n} consented and can stop it with one sentence`]].map(([I, t], i) => {
                const Icon = I as typeof Lock;
                return <span key={i} className="flex items-center gap-1.5"><Icon className="size-3.5 text-saffron" />{t as string}</span>;
              })}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
