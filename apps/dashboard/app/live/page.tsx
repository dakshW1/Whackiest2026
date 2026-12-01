"use client";
import {
  ArrowLeft, BadgeCheck, BellRing, Bot, Check, CheckCircle2, FileText, Lock, MessageSquareText, Phone, PhoneCall, PhoneOff, Play, ReceiptText, RotateCcw,
  ShieldAlert, ShieldCheck, Siren, Sparkles, Timer, Wrench, X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ThemeToggle, Wordmark } from "@/components/AppShell";
import { Segmented, cx } from "@/components/ui";
import { post, type Integrations, type Overview } from "@/lib/api";
import { toFeed, type FeedItem } from "@/lib/events";
import { clockSec } from "@/lib/format";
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

function Orb({ state, seconds }: { state: CallState; seconds: number }) {
  const mm = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  const look = {
    idle: { bg: "radial-gradient(circle at 35% 30%, #ffc79a, #f2671f 55%, #8a3208)", glow: "0 18px 50px -18px rgba(242,103,31,.7)", label: "Ready", sub: "waiting for a call", icon: Phone },
    ringing: { bg: "radial-gradient(circle at 35% 30%, #ffe0a6, #f5a623 50%, #8a4a0a)", glow: "0 0 70px rgba(245,166,35,.55)", label: "Ringing", sub: "Amma's phone", icon: PhoneCall },
    live: { bg: "radial-gradient(circle at 35% 30%, #ffb3a3, #e0451f 50%, #6a1408)", glow: "0 0 80px rgba(224,69,31,.5)", label: mm, sub: "live call", icon: PhoneCall },
    ended: { bg: "radial-gradient(circle at 35% 30%, #a9ecc6, #22a05a 50%, #0c4425)", glow: "0 0 60px rgba(34,160,90,.45)", label: "Ended", sub: "summary sent", icon: CheckCircle2 },
    no_answer: { bg: "radial-gradient(circle at 35% 30%, #d6d1ca, #7a746c 50%, #2e2b27)", glow: "0 0 40px rgba(120,115,108,.4)", label: "No answer", sub: "retry scheduled", icon: PhoneOff },
  }[state];
  const Icon = look.icon;
  return (
    <div className="relative mx-auto grid size-52 place-items-center">
      {(state === "ringing" || state === "live") && (
        <>
          <span className="absolute inset-2 animate-ping rounded-full bg-saffron/20" style={{ animationDuration: "1.8s" }} />
          <span className="absolute -inset-2 rounded-full border border-saffron/25" />
        </>
      )}
      <div className="relative grid size-44 place-items-center rounded-full transition-all duration-500" style={{ background: look.bg, boxShadow: look.glow }}>
        <div className="text-center text-white">
          <Icon className="mx-auto size-8 opacity-95" />
          <p className="mt-1.5 font-mono text-xl font-bold tracking-wide tabular">{look.label}</p>
          <p className="text-[11px] font-medium opacity-85">{look.sub}</p>
        </div>
      </div>
    </div>
  );
}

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

const Label = ({ children, icon: Icon }: { children: React.ReactNode; icon?: typeof Phone }) => (
  <p className="flex items-center gap-1.5 text-[12px] font-semibold text-muted">{Icon && <Icon className="size-3.5" />}{children}</p>
);

function FeedRow({ it }: { it: FeedItem }) {
  if (it.kind === "speech-agent" || it.kind === "speech-elder") {
    const agent = it.kind === "speech-agent";
    return (
      <div className={cx("animate-slide-in flex", agent ? "justify-start" : "justify-end")}>
        <div className={cx("max-w-[78%] rounded-[16px] px-4 py-2.5 text-[15px] leading-snug", agent ? "rounded-bl-[5px] border border-sand bg-paper" : "rounded-br-[5px] bg-[#fff1e2] text-[#2a1a10] dark:bg-[#33261b] dark:text-[#fbe9d6]")}>
          <p className="mb-0.5 flex items-center gap-1 text-[11px] font-semibold opacity-65">{agent ? <><Bot className="size-3" />Saathi · KaiseHo AI</> : "Amma"}</p>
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
  const toolItems = feed.filter((f) => f.kind === "tool");
  const blocked = feed.filter((f) => f.kind === "rejected").length;
  const byTier = Object.keys(TIER).map((k) => ({ k, n: toolItems.filter((t) => (t.tier ?? "T0") === k).length }));
  const maxTier = Math.max(1, ...byTier.map((x) => x.n));
  const card = ov?.elders[0];
  const elderId = card?.elder.elderId ?? "eld_lakshmi";
  const n = card?.elder.preferredName ?? "Amma";

  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }, [shown.length]);

  const act = async (key: string, path: string, body?: unknown) => {
    setBusy(key); setErr(null);
    try { await post(path, body); bump(); } catch (e) { setErr((e as Error).message); } finally { setTimeout(() => setBusy(null), 1500); }
  };

  const pill = "flex items-center gap-1.5 rounded-full border border-sand bg-paper px-3 py-1.5";
  const dot = (ok: boolean) => <span className={cx("size-1.5 rounded-full", ok ? "bg-good" : "bg-faint")} />;

  return (
    <div className="flex min-h-screen flex-col bg-cream text-ink">
      <header className="sticky top-0 z-20 border-b border-sand bg-[color-mix(in_oklab,var(--k-bg)_85%,transparent)] backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div className="flex items-center gap-3">
            <Link href="/app" className="grid size-9 place-items-center rounded-[10px] text-muted hover:bg-ink/[0.06] hover:text-ink" aria-label="Back to the app"><ArrowLeft className="size-4" /></Link>
            <Wordmark compact size={30} />
            <div className="leading-tight">
              <p className="text-[17px] font-semibold tracking-[-0.02em]">Live Ops</p>
              <p className="text-[12px] text-muted">Every MCP tool call the moment it happens · colour = risk tier</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[12px] font-medium">
            {state === "live" && <span className="flex items-center gap-1.5 rounded-full bg-danger px-3 py-1.5 font-semibold text-white"><span className="size-2 animate-pulse rounded-full bg-white" />Live call</span>}
            <span className={pill}>{dot(online)}Server {online ? "live" : "offline"}</span>
            <span className={pill}>{dot(Boolean(integ?.elevenlabs))}{integ?.elevenlabs ? "Real phone calls" : "Simulated voice"}</span>
            <span className={cx(pill, "hidden sm:flex")}>{dot(Boolean(integ?.telegram))}Telegram</span>
            <span className={cx(pill, "hidden md:flex")}><Lock className="size-3 text-muted" />Data in India</span>
            <span className={cx(pill, "font-mono tabular")}>{now ? new Date(now).toLocaleTimeString("en-IN", { hour12: false }) : "--:--:--"}</span>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <div className="grid flex-1 gap-4 p-4 lg:grid-cols-[300px_minmax(0,1fr)_340px] lg:p-5">
        {/* ---------- call status + controls ---------- */}
        <section className="k-glass flex flex-col rounded-[20px] p-5">
          <Label icon={PhoneCall}>Call status</Label>
          <div className="mt-3"><Orb state={state} seconds={seconds} /></div>
          <Wave on={state === "live"} />
          <div className="mt-2 grid grid-cols-3 gap-2 text-center">
            {[["Tool calls", toolItems.length], ["Blocked", blocked], ["Alerts", fanout.filter((f) => f.kind.startsWith("alert")).length]].map(([k, v]) => (
              <div key={k as string} className="rounded-[12px] border border-sand bg-paper-2 py-2">
                <p className="text-[1.25rem] leading-none font-semibold tabular">{v}</p>
                <p className="mt-1 text-[11px] text-muted">{k}</p>
              </div>
            ))}
          </div>
          <dl className="mt-4 space-y-2 text-[13px]">
            {[["Calling", card ? `${card.elder.preferredName} · ${card.elder.name}, ${card.elder.age}` : "…"], ["City", card?.elder.city ?? "…"], ["Agent", "Saathi (kaiseho-caller)"], ["Reason", reason ? reason.replace(/_/g, " ") : "daily check-in"]].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2 border-b border-sand pb-2"><dt className="text-muted">{k}</dt><dd className="text-right font-semibold">{v}</dd></div>
            ))}
          </dl>
          <div className="mt-auto space-y-2 pt-5">
            <Label>Demo controls</Label>
            <button disabled={!!busy} onClick={() => act("call", `/elders/${elderId}/call-now`)} className="flex w-full items-center gap-2 rounded-[11px] bg-saffron px-3 py-2.5 text-[13.5px] font-semibold text-on-saffron hover:brightness-95 disabled:opacity-50"><PhoneCall className="size-4" />{busy === "call" ? "Ringing…" : `Call ${n} now`}<span className="ml-auto text-[11px] font-medium opacity-75">real phone</span></button>
            <button disabled={!!busy} onClick={() => act("quick", `/elders/${elderId}/call-now`, { quick: true })} className="flex w-full items-center gap-2 rounded-[11px] border border-sand-deep bg-paper px-3 py-2.5 text-[13.5px] font-semibold hover:bg-paper-2 disabled:opacity-50"><Timer className="size-4" />Quick test call<span className="ml-auto text-[11px] font-medium text-muted">~45 s</span></button>
            <button disabled={!!busy} onClick={() => act("play", "/demo/play-call", { scam: true, elderId })} className="flex w-full items-center gap-2 rounded-[11px] border border-sand-deep bg-paper px-3 py-2.5 text-[13.5px] font-semibold hover:bg-paper-2 disabled:opacity-50"><Play className="size-4" />Play demo call<span className="ml-auto text-[11px] font-medium text-muted">free · no voice</span></button>
            <div className="grid grid-cols-3 gap-2">
              {[["em", "/demo/simulate-emergency", Siren, "Emergency", "text-danger"], ["na", "/demo/simulate-no-answer", PhoneOff, "No answer", "text-muted"], ["reset", "/demo/seed", RotateCcw, "Reset", "text-muted"]].map(([k, path, Icon, label, tone]) => {
                const I = Icon as typeof Phone;
                return <button key={k as string} disabled={!!busy} onClick={() => act(k as string, path as string)} className="flex flex-col items-center gap-1 rounded-[11px] border border-sand bg-paper-2 px-2 py-2 text-[11.5px] font-semibold hover:bg-ink/[0.05] disabled:opacity-50"><I className={cx("size-4", tone as string)} />{label as string}</button>;
              })}
            </div>
            {err && <p className="text-[12px] text-danger">{err}</p>}
          </div>
        </section>

        {/* ---------- conversation + tool timeline ---------- */}
        <section className="k-glass flex min-h-[60vh] flex-col rounded-[20px] p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <Label icon={MessageSquareText}>Conversation and tool calls, in real time</Label>
            <Segmented value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "speech", label: "Speech" }, { value: "tools", label: "Tools" }]} />
          </div>
          <div className="mb-3 flex flex-wrap gap-1.5 font-mono text-[10.5px] font-bold">
            {Object.values(TIER).map((v) => <span key={v.name} className={cx("rounded-[6px] px-1.5 py-0.5", v.tag)}>{v.name} {v.label.toUpperCase()}</span>)}
            <span className="rounded-[6px] bg-danger px-1.5 py-0.5 text-white">BLOCKED</span>
          </div>
          <div ref={scroller} className="scrollbar-thin flex-1 space-y-2 overflow-y-auto pr-1" style={{ maxHeight: "calc(100vh - 240px)" }}>
            {shown.length === 0 ? (
              <div className="grid h-full min-h-[300px] place-items-center text-center">
                <div className="max-w-sm">
                  <span className="mx-auto grid size-14 place-items-center rounded-full bg-saffron-soft text-saffron"><Phone className="size-6" /></span>
                  <p className="mt-3 text-[15px] font-semibold">{conversation.length ? "Nothing in this filter yet" : "Waiting for a call"}</p>
                  <p className="mt-1 text-[13px] text-muted">Press <b>Call {n} now</b> (real phone) or <b>Play demo call</b>. Every tool call lands here, colour-coded by risk tier.</p>
                </div>
              </div>
            ) : shown.map((it) => <FeedRow key={it.id} it={it} />)}
          </div>
        </section>

        {/* ---------- tiers, fan-out, summary ---------- */}
        <section className="flex flex-col gap-4">
          <div className="k-glass rounded-[20px] p-5">
            <Label icon={ShieldCheck}>Risk tiers this call</Label>
            <div className="mt-3 space-y-2">
              {byTier.map(({ k, n: count }) => (
                <div key={k} className="flex items-center gap-2.5 text-[12.5px]">
                  <span className="w-20 shrink-0 font-medium">{TIER[k].name} · {TIER[k].label}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-ink/[0.07]"><span className={cx("block h-full rounded-full transition-all duration-700", TIER[k].bar)} style={{ width: `${(count / maxTier) * 100}%` }} /></span>
                  <span className="w-5 text-right font-semibold tabular">{count}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11.5px] text-muted">T2 and T3 tools run only inside server-side rules; the model can ask, never approve.</p>
          </div>

          <div className="k-glass rounded-[20px] p-5">
            <Label icon={BellRing}>Alert fan-out</Label>
            {fanout.length === 0 ? <p className="mt-2 text-[13px] text-muted">No alerts this call. Scam or emergency alerts reach the family here within seconds.</p> : (
              <div className="mt-3 space-y-2">
                {fanout.slice(-8).map((it) => (
                  <div key={it.id} className={cx("animate-slide-in flex items-start gap-2.5 rounded-[12px] px-3 py-2.5 text-[13px]",
                    it.kind === "alert-urgent" ? "animate-danger bg-danger text-white" : it.kind === "ack" ? "bg-good-soft" : "bg-paper-2")}>
                    {it.kind === "alert-urgent" ? <ShieldAlert className="mt-0.5 size-4 shrink-0" /> : it.kind === "ack" ? <Check className="mt-0.5 size-4 shrink-0 text-good" /> : it.ok ? <Check className="mt-0.5 size-4 shrink-0 text-good" /> : <X className="mt-0.5 size-4 shrink-0 text-faint" />}
                    <div className="min-w-0"><p className="font-semibold">{it.text}</p>{it.detail && <p className="line-clamp-2 text-[12px] opacity-75">{it.detail}</p>}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {summary && (
            <div className="animate-slide-in rounded-[20px] border border-good/30 bg-good-soft p-5">
              <Label icon={FileText}>Summary for the family</Label>
              <p className="mt-2 text-[13.5px] leading-relaxed">{(summary.payload as { summary?: { family_en?: string } }).summary?.family_en}</p>
              <p className="mt-2 text-[12px] text-muted">{(summary.payload as { summary?: { family_native?: string } }).summary?.family_native}</p>
            </div>
          )}
          {nudge && (
            <div className="animate-slide-in rounded-[20px] border border-saffron/35 bg-saffron-soft p-5">
              <Label icon={Sparkles}>Nudge sent to the family</Label>
              <p className="mt-2 text-[16px] leading-snug font-semibold">{(nudge.payload as { nudge?: { text?: string } }).nudge?.text}</p>
              <p className="mt-1 text-[12px] text-muted">Ask: “{(nudge.payload as { nudge?: { starters?: { starter: string }[] } }).nudge?.starters?.[0]?.starter}”</p>
            </div>
          )}
        </section>
      </div>

      <footer className="overflow-hidden border-t border-sand py-2.5 text-[12px] font-medium text-muted">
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
      </footer>
    </div>
  );
}
