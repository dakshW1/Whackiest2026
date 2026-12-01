"use client";
import {
  Bell, BookOpen, CalendarHeart, Command, PanelLeftClose, PanelLeftOpen, HeartPulse, LayoutGrid, Lock, Menu, MessageSquareText, Moon, PhoneCall,
  PhoneOutgoing, Play, Plug, Radio, ScrollText, Search, ShieldAlert, ShieldCheck, Sparkles, Sun, UserPlus, Users, Workflow, X, House, PhoneForwarded, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, post, type Alert, type Integrations } from "@/lib/api";
import { useElder } from "@/lib/elder";
import { timeAgo } from "@/lib/format";
import { useApi, useLive } from "@/lib/live";
import { AmmaPortrait } from "./AmmaPortrait";
import { cx } from "./ui";

type NavItem = { href: string; label: string; icon: LucideIcon; hint?: string };
export const NAV: { group: string; items: NavItem[] }[] = [
  { group: "Her day", items: [
    { href: "/app", label: "Overview", icon: LayoutGrid, hint: "today at a glance" },
    { href: "/app/health", label: "Health", icon: HeartPulse, hint: "medicines, readings, doctor" },
    { href: "/app/calls", label: "Calls", icon: PhoneCall, hint: "every call, style, schedule" },
    { href: "/app/wellbeing", label: "Wellbeing", icon: Sparkles, hint: "mood, patterns, mind gym" },
  ] },
  { group: "The family", items: [
    { href: "/app/errands", label: "Errands", icon: PhoneOutgoing, hint: "KaiseHo phones her shops" },
    { href: "/app/line", label: "Family line", icon: PhoneForwarded, hint: "talk to her now, family calls" },
    { href: "/app/family", label: "Family", icon: Users, hint: "needs, rota, messages" },
    { href: "/app/home", label: "Household", icon: House, hint: "hisaab, lab tests, fasting" },
    { href: "/app/automations", label: "Automations", icon: Workflow, hint: "16 things that just happen" },
    { href: "/app/stories", label: "Story book", icon: BookOpen, hint: "her life, in her words" },
    { href: "/app/life", label: "Life admin", icon: CalendarHeart, hint: "reminders, occasions, pension" },
    { href: "/app/alerts", label: "Alerts & safety", icon: ShieldCheck, hint: "scams, emergencies" },
  ] },
  { group: "Behind the scenes", items: [
    { href: "/live", label: "Live Ops", icon: Radio, hint: "tool calls as they happen" },
    { href: "/app/privacy", label: "Privacy & trust", icon: Lock },
    { href: "/app/audit", label: "Audit log", icon: ScrollText },
    { href: "/app/connect", label: "Connect Claude", icon: Plug, hint: "MCP for the family" },
  ] },
];

/** The mark: a saffron tile holding a speech bubble with a voice inside. */
export function LogoMark({ size = 34, live = true }: { size?: number; live?: boolean }) {
  return (
    <span className="relative grid shrink-0 place-items-center rounded-[30%] bg-saffron shadow-[inset_0_1px_0_rgba(255,255,255,.35),0_2px_8px_-2px_color-mix(in_oklab,var(--k-brand)_60%,transparent)]" style={{ width: size, height: size }}>
      <svg viewBox="0 0 32 32" style={{ width: size * 0.68, height: size * 0.68 }} aria-hidden>
        <path d="M16 5.5c6.4 0 11 4.1 11 9.4s-4.6 9.4-11 9.4c-1.3 0-2.6-.2-3.8-.5L7 26.3l1.4-4.6C6.3 20 5 17.6 5 14.9 5 9.6 9.6 5.5 16 5.5Z" fill="#fff" />
        {[11, 14.5, 18, 21.5].map((x, i) => (
          <rect key={x} x={x - 0.9} y={[12.6, 10.4, 11.6, 13.2][i]} width="1.8" height={[4.6, 9, 6.6, 3.4][i]} rx="0.9" fill="#1f0d02"
            className={live ? "wave-bar" : undefined} style={live ? { animationDelay: `${i * 0.14}s`, animationDuration: "1.5s" } : undefined} />
        ))}
      </svg>
    </span>
  );
}

export function Wordmark({ compact, href = "/app", size = 34 }: { compact?: boolean; href?: string; size?: number }) {
  return (
    <Link href={href} className="group flex items-center gap-2.5" aria-label="KaiseHo home">
      <LogoMark size={size} />
      {!compact && (
        <span className="leading-none">
          <span className="block text-[1.2rem] font-semibold tracking-[-0.035em]">Kaise<span className="font-serif text-[1.38rem] font-normal tracking-normal text-saffron italic">ho</span></span>
          <span className="mt-[3px] block text-[10.5px] font-medium text-muted">by Ek Call</span>
        </span>
      )}
    </Link>
  );
}

export function ThemeToggle({ className }: { className?: string }) {
  const [dark, setDark] = useState(false);
  useEffect(() => { setDark(document.documentElement.dataset.theme === "dark"); }, []);
  const flip = (e: React.MouseEvent) => {
    const next = dark ? "light" : "dark";
    const apply = () => { document.documentElement.dataset.theme = next; };
    const root = document.documentElement;
    root.style.setProperty("--vt-x", `${e.clientX}px`);
    root.style.setProperty("--vt-y", `${e.clientY}px`);
    const d = document as Document & { startViewTransition?: (cb: () => void) => void };
    if (d.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) d.startViewTransition(apply); else apply();
    try { localStorage.setItem("k-theme", next); } catch { /* private mode */ }
    setDark(!dark);
  };
  return (
    <button onClick={flip} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Light mode" : "Dark mode"}
      className={cx("relative grid size-9 place-items-center overflow-hidden rounded-[10px] text-muted transition hover:bg-ink/[0.06] hover:text-ink", className)}>
      <Sun className={cx("absolute size-[17px] transition duration-500", dark ? "translate-y-6 rotate-90 opacity-0" : "translate-y-0 opacity-100")} />
      <Moon className={cx("absolute size-[17px] transition duration-500", dark ? "translate-y-0 opacity-100" : "-translate-y-6 -rotate-90 opacity-0")} />
    </button>
  );
}

function Sidebar({ onNavigate, mini = false, onToggle }: { onNavigate?: () => void; mini?: boolean; onToggle?: () => void }) {
  const path = usePathname();
  const { data: alerts } = useApi<Alert[]>("/alerts");
  const urgent = (alerts ?? []).filter((a) => a.status === "open" && (a.severity === "urgent" || a.severity === "emergency")).length;
  const { elderId, elders, elder, setElderId } = useElder();
  const { data: errands } = useApi<{ errands: { status: string }[] }>(`/elders/${elderId}/errands`);
  const { data: ov } = useApi<{ members?: { name: string; role: string }[]; elders: { elder: { elderId: string }; ring: "green" | "amber" | "red" | "grey"; liveCall: unknown }[] }>("/family/overview");
  const waiting = (errands?.errands ?? []).filter((e) => e.status === "awaiting_approval").length;
  const me = ov?.members?.find((m) => m.role === "primary")?.name;
  const card = ov?.elders.find((x) => x.elder.elderId === elder?.elderId);
  const live = Boolean(card?.liveCall);
  const ring = card?.ring ?? "grey";
  const hour = new Date().getHours();
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  return (
    <nav className={cx("flex h-full flex-col overflow-y-auto pt-5 pb-3 no-scrollbar", mini ? "items-center px-2" : "px-3")}>
      {/* the toggle stays in the same top spot whether the sidebar is open or collapsed */}
      <div className={cx("flex items-center", mini ? "justify-center" : "justify-end px-1.5")}>
        {onToggle && (
          <button onClick={onToggle} aria-label={mini ? "Expand the sidebar" : "Collapse the sidebar"} title={mini ? "Expand  ( [ )" : "Collapse  ( [ )"}
            className={cx("grid place-items-center rounded-[10px] text-[var(--k-side-muted)] transition hover:bg-white/10 hover:text-[var(--k-side-ink)]", mini ? "size-10 bg-white/[0.06]" : "size-8")}>
            {mini ? <PanelLeftOpen className="size-[18px]" /> : <PanelLeftClose className="size-[17px]" />}
          </button>
        )}
      </div>

      {/* profile: her portrait, a greeting for you, and who you're looking after */}
      {!mini && <div className="mt-6 flex flex-col items-center text-center">
        <div className="rounded-full bg-[linear-gradient(160deg,rgba(255,255,255,.35),rgba(255,255,255,.05))] p-1.5 shadow-[0_14px_30px_-12px_rgba(0,0,0,.55)]">
          {elder ? <AmmaPortrait elderId={elder.elderId} live={live} ring={ring} round zoom={2.1} className="size-[104px] ring-2 ring-white/25" /> : <div className="size-[104px] rounded-full bg-white/10" />}
        </div>
        <p className="mt-3 text-[1.25rem] leading-tight font-semibold tracking-[-0.02em]">{hello}{me ? `, ${me}` : ""}!</p>
        {elder && (
          <p className="mt-1 flex items-center gap-1.5 text-[12px] text-[var(--k-side-muted)]">
            <span className={cx("size-1.5 rounded-full", live ? "animate-pulse bg-saffron" : ring === "green" ? "bg-good" : ring === "red" ? "bg-danger" : ring === "amber" ? "bg-warn" : "bg-white/40")} />
            {elder.preferredName} · {live ? "on a call now" : ring === "green" ? "all fine today" : ring === "red" ? "needs attention" : ring === "amber" ? "worth a look" : "not called yet"}
          </p>
        )}
        {elders.length > 1 && (
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            {elders.map((e) => (
              <button key={e.elderId} onClick={() => { setElderId(e.elderId); onNavigate?.(); }}
                className={cx("rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition", e.elderId === elder?.elderId ? "bg-white/90 text-[#1d2937]" : "bg-white/10 text-[var(--k-side-muted)] hover:bg-white/20")}>
                {e.preferredName}
              </button>
            ))}
          </div>
        )}
      </div>}

      {NAV.map((g) => (
        <div key={g.group} className={cx("mt-5", mini && "w-full")}>
          {mini ? <span className="mx-auto mb-2 block h-px w-8 bg-white/15" /> : <p className="mb-1.5 px-3 font-mono text-[10px] tracking-[0.16em] text-[var(--k-side-muted)] uppercase opacity-80">{g.group}</p>}
          {g.items.map(({ href, label, icon: Icon }) => {
            const active = href === "/app" ? path === "/app" : path.startsWith(href);
            const count = label === "Alerts & safety" ? urgent : label === "Errands" ? waiting : 0;
            return (
              <Link key={href} href={href} onClick={onNavigate} title={mini ? label : undefined} aria-label={label}
                className={cx("k-side-item group relative mb-1 flex h-10 items-center rounded-[14px] text-[13.5px] font-medium transition", mini ? "mx-auto w-11 justify-center" : "gap-3 px-3", active && "is-active")}>
                <Icon className={cx("size-[17px] shrink-0 transition", active ? "text-saffron" : "")} strokeWidth={2} />
                {mini ? (count > 0 && <span className={cx("absolute top-1.5 right-1.5 size-2 rounded-full", label === "Alerts & safety" ? "animate-danger bg-danger" : "bg-saffron")} />) : <span className="flex-1">{label}</span>}
                {!mini && count > 0 && <span className={cx("grid min-w-5 place-items-center rounded-full px-1.5 text-[10.5px] font-bold", label === "Alerts & safety" ? "animate-danger bg-danger text-white" : "bg-saffron text-on-saffron")}>{count}</span>}
                {!mini && label === "Live Ops" && <span className="relative flex size-1.5"><span className="absolute inset-0 animate-ping rounded-full bg-good opacity-60" /><span className="relative size-1.5 rounded-full bg-good" /></span>}
              </Link>
            );
          })}
        </div>
      ))}
      <Link href="/app/onboard" onClick={onNavigate} title={mini ? "Add a parent" : undefined} aria-label="Add a parent"
        className={cx("k-side-item mt-3 flex h-10 items-center rounded-[14px] border border-dashed border-white/20 text-[13px] font-medium", mini ? "w-11 justify-center" : "gap-3 px-3")}>
        <UserPlus className="size-4" />{!mini && " Add a parent"}
      </Link>

      {/* bottom card, like the reference's "Go Premium" (a single button when collapsed) */}
      {mini ? (
        <Link href="/live" onClick={onNavigate} title="Open Live Ops" aria-label="Open Live Ops" className="mt-auto grid size-11 shrink-0 place-items-center rounded-full bg-saffron text-on-saffron shadow-[0_8px_18px_-8px_rgba(0,0,0,.6)]"><Radio className="size-[18px]" /></Link>
      ) : <div className="mt-auto pt-6">
        <div className="rounded-[22px] bg-black/20 p-4 text-center shadow-[inset_0_1px_0_rgba(255,255,255,.06),inset_0_-1px_0_rgba(0,0,0,.2)]">
          <span className="mx-auto grid size-11 place-items-center rounded-full bg-white/10"><Radio className="size-5 text-[var(--k-side-ink)]" /></span>
          <p className="mt-2.5 font-serif text-[1.2rem] leading-tight italic">One call a day.</p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--k-side-muted)]">Watch every tool call as KaiseHo talks to her.</p>
          <Link href="/live" onClick={onNavigate} className="mt-3 inline-flex h-9 items-center justify-center rounded-full bg-saffron px-4 text-[12.5px] font-semibold text-on-saffron shadow-[inset_0_1px_0_rgba(255,255,255,.35),0_8px_18px_-8px_rgba(0,0,0,.6)]">Open Live Ops</Link>
        </div>
      </div>}
    </nav>
  );
}

type Cmd = { id: string; label: string; hint?: string; icon: LucideIcon; group: string; run: () => void | Promise<void> };

function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { elderId, n } = useElder();
  const { bump } = useLive();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const cmds: Cmd[] = useMemo(() => [
    { id: "call", group: "Actions", label: `Call ${n} now`, hint: "real phone call", icon: PhoneOutgoing, run: async () => { await post(`/elders/${elderId}/call-now`); bump(); router.push("/live"); } },
    { id: "demo", group: "Actions", label: "Play the demo call", hint: "simulated, no phone", icon: Play, run: async () => { await post("/demo/play-call", { scam: true, elderId }); bump(); router.push("/live"); } },
    { id: "msg", group: "Actions", label: `Leave a message for ${n}`, hint: "she hears it in the next call", icon: MessageSquareText, run: () => router.push("/app/family#messages") },
    { id: "story", group: "Actions", label: `Ask ${n} for a story`, hint: "story book", icon: BookOpen, run: () => router.push("/app/stories#ask") },
    { id: "theme", group: "Actions", label: "Toggle light / dark", icon: Moon, run: () => { const d = document.documentElement; const next = d.dataset.theme === "light" ? "dark" : "light"; d.dataset.theme = next; try { localStorage.setItem("k-theme", next); } catch { /* */ } } },
    ...NAV.flatMap((g) => g.items.map((it) => ({ id: it.href, group: "Pages", label: it.label, hint: it.hint, icon: it.icon, run: () => router.push(it.href) }))),
    { id: "home", group: "Pages", label: "Landing page", icon: Sparkles, run: () => router.push("/") },
  ], [router, elderId, n, bump]);
  const list = cmds.filter((c) => (c.label + " " + (c.hint ?? "")).toLowerCase().includes(q.toLowerCase()));
  useEffect(() => { if (open) { setQ(""); setI(0); setTimeout(() => input.current?.focus(), 10); } }, [open]);
  if (!open) return null;
  const run = async (c?: Cmd) => { if (!c) return; onClose(); await c.run(); };
  let lastGroup = "";
  return (
    <div className="fixed inset-0 z-[60] grid place-items-start justify-center bg-black/30 px-4 pt-[14vh] backdrop-blur-[3px] dark:bg-black/55" onClick={onClose}>
      <div className="animate-slide-in w-full max-w-[580px] overflow-hidden rounded-[16px] border border-sand bg-raised shadow-[var(--shadow-pop)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-sand px-4">
          <Search className="size-4 text-muted" />
          <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setI(0); }} placeholder="Search pages and actions…"
            onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(list.length - 1, x + 1)); } if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); } if (e.key === "Enter") void run(list[i]); if (e.key === "Escape") onClose(); }}
            className="h-13 flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint" />
          <kbd className="rounded-md border border-sand px-1.5 py-0.5 font-mono text-[10px] text-muted">esc</kbd>
        </div>
        <ul className="max-h-[52vh] overflow-y-auto p-1.5 scrollbar-thin">
          {list.map((c, k) => {
            const head = c.group !== lastGroup ? (lastGroup = c.group) : null;
            return (
              <li key={c.id}>
                {head && <p className="px-3 pt-2.5 pb-1 text-[11.5px] font-medium text-faint">{head}</p>}
                <button onMouseEnter={() => setI(k)} onClick={() => void run(c)} className={cx("flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left text-[13.5px]", k === i && "bg-ink/[0.06]")}>
                  <span className={cx("grid size-7 place-items-center rounded-[8px]", k === i ? "bg-saffron-soft text-saffron" : "bg-ink/[0.05] text-muted")}><c.icon className="size-3.5" /></span>
                  <span className="flex-1 font-medium">{c.label}</span>
                  {c.hint && <span className="text-[12px] text-faint">{c.hint}</span>}
                </button>
              </li>
            );
          })}
          {!list.length && <li className="px-3 py-6 text-center text-sm text-muted">Nothing matches “{q}”.</li>}
        </ul>
      </div>
    </div>
  );
}

function AlertsDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: alerts, reload } = useApi<Alert[]>("/alerts");
  const list = (alerts ?? []).slice().sort((a, b) => (a.status === "open" ? 0 : 1) - (b.status === "open" ? 0 : 1) || b.createdAt.localeCompare(a.createdAt)).slice(0, 25);
  const sev = { emergency: "bg-danger", urgent: "bg-danger", watch: "bg-warn", info: "bg-teal" } as const;
  return (
    <div className={cx("fixed inset-0 z-[55] transition", open ? "pointer-events-auto" : "pointer-events-none")}>
      <div className={cx("absolute inset-0 bg-black/25 transition-opacity dark:bg-black/50", open ? "opacity-100" : "opacity-0")} onClick={onClose} />
      <aside className={cx("absolute inset-y-2 right-2 flex w-[min(420px,calc(100vw-16px))] flex-col rounded-[18px] border border-sand bg-raised shadow-[var(--shadow-pop)] transition-transform duration-500 ease-[cubic-bezier(.2,.8,.2,1)]", open ? "translate-x-0" : "translate-x-[110%]")}>
        <div className="flex items-center justify-between border-b border-sand px-5 py-4">
          <div><p className="text-[12px] font-medium text-muted">Notifications</p><p className="text-[16px] font-semibold">What needs you</p></div>
          <button onClick={onClose} className="grid size-8 place-items-center rounded-[9px] hover:bg-ink/[0.07]" aria-label="Close"><X className="size-4" /></button>
        </div>
        <ul className="flex-1 space-y-2 overflow-y-auto p-3 scrollbar-thin">
          {list.map((a) => (
            <li key={a.alertId} className={cx("rounded-[14px] border border-sand p-3.5 transition", a.status === "open" ? "bg-paper" : "opacity-55")}>
              <div className="flex items-start gap-3">
                <span className={cx("mt-1.5 size-2 shrink-0 rounded-full", sev[a.severity], a.status === "open" && (a.severity === "urgent" || a.severity === "emergency") && "animate-danger")} />
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] leading-snug font-semibold">{a.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-[12.5px] text-muted">{a.body}</p>
                  <p className="mt-1.5 text-[11px] text-faint">{a.severity} · {timeAgo(a.createdAt)}{a.status !== "open" ? ` · handled${a.ackedBy ? ` by ${a.ackedBy.replace("family:mem_", "")}` : ""}` : ""}</p>
                </div>
                {a.status === "open" && <button onClick={async () => { await post(`/alerts/${a.alertId}/ack`); reload(); }} className="rounded-[8px] bg-ink/[0.06] px-2.5 py-1 text-[11.5px] font-semibold hover:bg-forest-soft hover:text-forest">Seen</button>}
              </div>
            </li>
          ))}
          {!list.length && <li className="px-3 py-10 text-center text-sm text-muted">All quiet. Nothing needs you right now.</li>}
        </ul>
        <Link href="/app/alerts" onClick={onClose} className="border-t border-sand px-5 py-3 text-center text-[13px] font-semibold text-saffron hover:underline">Open Alerts & safety</Link>
      </aside>
    </div>
  );
}

function UrgentBanner() {
  const { data: alerts, reload } = useApi<Alert[]>("/alerts");
  const urgent = (alerts ?? []).find((a) => a.status === "open" && (a.severity === "urgent" || a.severity === "emergency"));
  if (!urgent) return null;
  return (
    <div className="animate-slide-in relative mb-5 flex flex-wrap items-center gap-3 overflow-hidden rounded-[16px] border border-danger/35 bg-danger-soft px-4 py-3">
      <span className="animate-danger grid size-9 place-items-center rounded-full bg-danger text-white"><ShieldAlert className="size-4.5" /></span>
      <p className="min-w-0 flex-1 text-[13.5px]"><b className="font-semibold">{urgent.severity === "emergency" ? "Emergency" : "Urgent"} · {urgent.title}.</b> <span className="text-muted">{urgent.body.slice(0, 120)}{urgent.body.length > 120 ? "…" : ""}</span></p>
      <button onClick={async () => { await post(`/alerts/${urgent.alertId}/ack`); reload(); }} className="h-8 rounded-[9px] bg-danger px-3.5 text-[12.5px] font-bold text-white hover:brightness-110">I&apos;m on it</button>
      <Link href="/app/alerts" className="text-[12.5px] font-semibold text-muted hover:text-ink">Details</Link>
    </div>
  );
}

function StatusPill() {
  const { online } = useLive();
  const [integ, setInteg] = useState<Integrations | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { api<Integrations>("/health/integrations").then(setInteg).catch(() => setInteg(null)); }, [online]);
  const dots = [
    { ok: online, label: online ? "Server live" : "Server offline" },
    { ok: Boolean(integ?.elevenlabs), label: integ?.elevenlabs ? "Real phone calls" : "Simulated calls" },
    { ok: Boolean(integ?.telegram), label: "Telegram" },
    { ok: Boolean(integ?.llm && integ.llm !== "rules"), label: integ?.llm && integ.llm !== "rules" ? `AI · ${integ.llm}` : "Rules AI" },
  ];
  const allOk = dots.every((d) => d.ok);
  return (
    <span className="relative hidden xl:block" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <span className="flex h-9 items-center gap-2 rounded-[10px] px-2.5 text-[12.5px] font-medium text-muted">
        <span className="relative flex size-2">{online && <span className="absolute inset-0 animate-ping rounded-full bg-good opacity-50" />}<span className={cx("relative size-2 rounded-full", online ? (allOk ? "bg-good" : "bg-warn") : "bg-danger")} /></span>
        {online ? (allOk ? "All systems live" : "Live · partial") : "Offline"}
      </span>
      {open && (
        <span className="animate-slide-in absolute top-full right-0 z-40 mt-1 block w-56 rounded-[12px] border border-sand bg-raised p-2 shadow-[var(--shadow-pop)]">
          {dots.map((d) => <span key={d.label} className="flex items-center gap-2 px-2 py-1.5 text-[12.5px]"><span className={cx("size-1.5 rounded-full", d.ok ? "bg-good" : "bg-faint")} />{d.label}</span>)}
        </span>
      )}
    </span>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [menu, setMenu] = useState(false);
  const [mini, setMini] = useState(false);
  useEffect(() => { try { setMini(localStorage.getItem("k-side-mini") === "1"); } catch { /* private mode */ } }, []);
  const toggleMini = useCallback(() => setMini((m) => { const next = !m; try { localStorage.setItem("k-side-mini", next ? "1" : "0"); } catch { /* private mode */ } return next; }), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      if (e.key === "[" && !e.metaKey && !e.ctrlKey && !e.altKey && !typing) { e.preventDefault(); toggleMini(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleMini]);
  const [palette, setPalette] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const path = usePathname();
  const { elderId, n } = useElder();
  const { bump } = useLive();
  const [calling, setCalling] = useState(false);
  const { data: alerts } = useApi<Alert[]>("/alerts");
  const open = (alerts ?? []).filter((a) => a.status === "open").length;
  const current = NAV.flatMap((g) => g.items).find((x) => (x.href === "/app" ? path === "/app" : path.startsWith(x.href)));
  const group = NAV.find((g) => g.items.some((x) => x === current))?.group;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); } };
    const onMove = (e: PointerEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.(".k-spot") as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - r.left}px`);
      el.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointermove", onMove); };
  }, []);
  useEffect(() => { setMenu(false); }, [path]);

  const callNow = useCallback(async () => {
    setCalling(true);
    try { await post(`/elders/${elderId}/call-now`); bump(); } finally { setTimeout(() => setCalling(false), 2500); }
  }, [elderId, bump]);

  return (
    <div className={cx("k-app relative min-h-screen text-ink transition-[grid-template-columns] duration-300 ease-out lg:grid", mini ? "lg:grid-cols-[88px_1fr]" : "lg:grid-cols-[284px_1fr]")}>
      <div className="k-app-bg" aria-hidden />
      <aside className="sticky top-0 hidden h-screen flex-col p-3 pr-0 lg:flex">
        <div className={cx("flex h-14 shrink-0 items-center", mini ? "justify-center" : "px-3")}>
          {mini ? (
            <Link href="/" aria-label="KaiseHo landing page" title="Back to the landing page" className="flex flex-col items-center gap-1">
              <LogoMark size={30} />
              <span className="text-[11.5px] leading-none font-semibold tracking-[-0.02em]">Kaise<span className="font-serif text-[13px] font-normal text-saffron italic">ho</span></span>
            </Link>
          ) : <Wordmark size={34} href="/" />}
        </div>
        <div className="k-side mt-3 min-h-0 flex-1 overflow-hidden rounded-[30px]"><Sidebar mini={mini} onToggle={toggleMini} /></div>
      </aside>
      {menu && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/30 dark:bg-black/55" onClick={() => setMenu(false)} />
          <aside className="k-side animate-slide-in absolute inset-y-2 left-2 w-[280px] overflow-hidden rounded-[26px]"><Sidebar onNavigate={() => setMenu(false)} /></aside>
        </div>
      )}
      <div className="min-w-0">
        <header className="sticky top-0 z-30 px-3 pt-3 sm:px-5">
          <div className="k-glass flex h-14 items-center justify-between gap-3 rounded-[20px] px-3 sm:px-4">
            <div className="flex min-w-0 items-center gap-3">
              <button onClick={() => setMenu(true)} className="grid size-9 place-items-center rounded-[10px] hover:bg-ink/[0.06] lg:hidden" aria-label="Menu"><Menu className="size-5" /></button>
              <span className="lg:hidden"><Wordmark compact size={30} href="/" /></span>
              <p className="hidden min-w-0 truncate sm:block">
                <span className="text-[1.35rem] font-semibold tracking-[-0.03em] text-ink [text-shadow:0_1px_0_rgba(255,255,255,.6)]">{current?.label ?? "KaiseHo"}</span>
                <span className="ml-2.5 text-[12.5px] text-muted">{group ?? ""}</span>
              </p>
            </div>
            <div className="flex items-center gap-1">
              <StatusPill />
              <button onClick={() => setPalette(true)} className="mr-1 hidden h-9 w-64 items-center gap-2 rounded-full border border-[var(--k-glass-edge)] bg-paper/60 px-3.5 text-[13px] text-faint transition hover:bg-paper hover:text-muted md:flex">
                <Search className="size-3.5" />Search or jump to…<kbd className="ml-auto flex items-center gap-0.5 rounded-[6px] border border-sand px-1.5 py-0.5 font-mono text-[10px] text-muted"><Command className="size-2.5" />K</kbd>
              </button>
              <button onClick={() => setDrawer(true)} className="relative grid size-9 place-items-center rounded-full border border-[var(--k-glass-edge)] bg-paper/60 text-muted transition hover:bg-paper hover:text-ink" aria-label="Notifications">
                <Bell className="size-[17px]" />
                {open > 0 && <span className="absolute top-1 right-1 grid min-w-4 place-items-center rounded-full bg-saffron px-1 text-[9.5px] font-bold text-on-saffron ring-2 ring-cream">{open}</span>}
              </button>
              <ThemeToggle />
              <button onClick={callNow} disabled={calling} className="ml-1.5 hidden h-9 items-center gap-2 rounded-full bg-saffron px-3.5 text-[13px] font-semibold text-on-saffron shadow-[inset_0_1px_0_rgba(255,255,255,.35),0_1px_2px_rgba(0,0,0,.12)] transition hover:bg-[color-mix(in_oklab,var(--k-brand)_88%,#000)] disabled:opacity-60 sm:flex">
                <PhoneOutgoing className="size-4" />{calling ? "Ringing…" : `Call ${n}`}
              </button>
            </div>
          </div>
        </header>
        <main className={cx("mx-auto px-3 py-6 sm:px-5 sm:py-8", mini ? "max-w-[1560px]" : "max-w-[1320px]")}>
          <UrgentBanner />
          {children}
        </main>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <AlertsDrawer open={drawer} onClose={() => setDrawer(false)} />
    </div>
  );
}
