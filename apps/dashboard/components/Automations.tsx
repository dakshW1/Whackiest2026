"use client";
import type { AutomationId, Bill, DayAdvisory, FamilyBrief, FamilyPlan } from "@kaiseho/shared";
import { ChevronDown,
  ArrowUpRight, CalendarCheck, CalendarPlus, Camera, Check, ClipboardCopy, CloudSun, ExternalLink, FlaskConical, Hand, Link2, Loader2,
  Plug, Plus, ReceiptIndianRupee, Settings2, Sheet, ShieldCheck, Sparkles, Trash2, Workflow, X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, post } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useApi, useLive } from "@/lib/live";
import { Glyph } from "./glyph";
import { Badge, Button, Card, CardHeader, CountUp, Empty, Skeleton, Tile, cx } from "./ui";

/**
 * Automations: things that just happen for her, with the family in charge.
 * Built in today (forecast, SMS, Telegram, calendar and sheet feeds); n8n plugs in later.
 * Every card says when it runs, what it does, exactly what it shares, and has a "Try it".
 */
interface AutoView {
  automationId: AutomationId; icon: string; title: string; group: string; when: string; then: string; shares: string[];
  needsConsent: boolean; consentText?: string; testLabel: string; n8n: string;
  enabled: boolean; params: Record<string, string | number | boolean>; consentBy?: string; consentAt?: string; engine: "builtin" | "n8n";
  lastRun?: { at: string; ok: boolean; note: string; test?: boolean }; runs: number;
}
type BillRow = Bill & { dueLabel?: string; overdue?: boolean };
export interface AutomationsData {
  automations: AutoView[];
  feeds: { calendar: { googleSubscribe: string; webcal: string; ics: string } | null; sheet: { formula: string; csv: string } | null };
  advisory: DayAdvisory | null;
  neighbour: { name: string; smsReady: boolean } | null;
  engines: { builtin: string[]; n8n: { connected: boolean; door: boolean; tools: boolean } };
  bills: { due: BillRow[]; recent: Bill[]; stats: { dueTotal: number; paidThisMonth: number; scamsFlagged: number; lastPension?: Bill } };
  plans: (FamilyPlan & { spoken: string })[];
  brief: FamilyBrief | null;
}
type TestResult = { ok: boolean; result: string; links?: Record<string, string> };

const rupees = (n?: number) => (n === undefined ? "" : `₹${n.toLocaleString("en-IN")}`);
const PARAM_LABEL: Record<string, string> = { heatC: "Warn at feels-like (°C)", checkAt: "Check forecast at", sendAt: "Send brief at", waitMin: "Wait before SMS (min)", count: "High readings", days: "Within days", remindDaysBefore: "Remind days before", day: "Day (0 = Sunday)", time: "Time" };

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (k: string, v: string) => { try { await navigator.clipboard.writeText(v); setCopied(k); setTimeout(() => setCopied(null), 1600); } catch { /* clipboard blocked */ } };
  return { copied, copy };
}

// ---------------------------------------------------------------- one automation

function Switch({ on, busy, onClick, label }: { on: boolean; busy?: boolean; onClick: () => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={onClick} disabled={busy}
      className={cx("relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-60", on ? "bg-forest" : "bg-ink/15")}>
      <span className={cx("absolute top-0.5 size-5 rounded-full bg-white shadow transition-all", on ? "left-[22px]" : "left-0.5")} />
    </button>
  );
}

function AutomationCard({ a, elderId, n, neighbour, onDone, all }: { a: AutoView; elderId: string; n: string; neighbour: AutomationsData["neighbour"]; onDone: () => void; all?: { open: boolean; n: number } }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (all && all.n > 0) setOpen(all.open); }, [all]);
  const [busy, setBusy] = useState<"toggle" | "test" | "save" | null>(null);
  const [res, setRes] = useState<TestResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState<Record<string, string | number | boolean>>(a.params);
  const [askConsent, setAskConsent] = useState(false);
  const { bump } = useLive();
  const { copied, copy } = useCopy();

  const toggle = async (confirm = false) => {
    if (!a.enabled && a.needsConsent && !confirm) { setAskConsent(true); setOpen(true); return; }
    setAskConsent(false); setBusy("toggle"); setErr(null);
    try { await api(`/elders/${elderId}/automations/${a.automationId}`, { method: "PATCH", body: JSON.stringify({ enabled: !a.enabled }) }); onDone(); bump(); }
    catch (e) { setErr((e as Error).message); setOpen(true); } finally { setBusy(null); }
  };
  const test = async () => {
    setBusy("test"); setErr(null); setRes(null);
    try { setRes(await post<TestResult>(`/elders/${elderId}/automations/${a.automationId}/test`)); onDone(); bump(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  const save = async () => {
    setBusy("save"); setErr(null);
    try { await api(`/elders/${elderId}/automations/${a.automationId}`, { method: "PATCH", body: JSON.stringify({ params: draft }) }); setEdit(false); onDone(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  const params = Object.entries(a.params);
  const smsWarning = a.automationId === "neighbour_sms" && neighbour?.smsReady;

  return (
    <div className={cx("flex flex-col rounded-[20px] border p-4 transition", a.enabled ? "border-sand-deep bg-paper/80 shadow-[0_12px_30px_-24px_rgba(0,0,0,.5)]" : "border-sand bg-ink/[0.02]")}>
      <div className="flex items-start gap-3">
        <span className={cx("grid size-11 shrink-0 place-items-center rounded-2xl text-[22px] ring-1", a.enabled ? "bg-saffron/15 ring-saffron/30" : "bg-ink/[0.04] ring-sand grayscale")}>{a.icon}</span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-[1.02rem] leading-tight font-semibold">{a.title}</p>
          <p className="mt-0.5 text-[11.5px] text-muted">{a.enabled ? (a.lastRun ? <>Last run {timeAgo(a.lastRun.at)}{a.lastRun.test ? " · test" : ""}</> : "On · waiting for its moment") : "Off"}{a.engine === "n8n" ? " · via n8n" : ""}</p>
        </div>
        <Switch on={a.enabled} busy={busy === "toggle"} onClick={() => void toggle()} label={`${a.title} on or off`} />
        <button onClick={() => setOpen((x) => !x)} aria-expanded={open} aria-label={open ? `Collapse ${a.title}` : `Expand ${a.title}`}
          className="grid size-8 shrink-0 place-items-center rounded-full border border-sand text-muted transition hover:bg-ink/[0.05] hover:text-ink">
          <ChevronDown className={cx("size-4 transition", open && "rotate-180")} />
        </button>
      </div>
      {!open && <p className="mt-2 line-clamp-1 pl-14 text-[12.5px] text-muted">{a.when}</p>}
      {open && <>
      <div className="mt-3 space-y-1.5 text-[13px] leading-snug">
        <p><span className="k-label mr-1.5 text-[9.5px] text-saffron">When</span>{a.when}</p>
        <p><span className="k-label mr-1.5 text-[9.5px] text-forest">Then</span>{a.then}</p>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-semibold text-muted">Shares:</span>
        {a.shares.map((s) => <span key={s} className="rounded-full bg-ink/[0.05] px-2 py-0.5 text-[11px] ring-1 ring-sand">{s}</span>)}
      </div>
      {a.enabled && a.consentBy && <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-muted"><ShieldCheck className="size-3.5 text-forest" />Switched on by {a.consentBy}{a.consentAt ? `, ${timeAgo(a.consentAt)}` : ""}</p>}

      {askConsent && (
        <div className="mt-3 rounded-xl bg-saffron/10 p-3 text-[12.5px] ring-1 ring-saffron/30">
          <p className="font-semibold">Switch on {a.title}?</p>
          <p className="mt-0.5 text-muted">{a.consentText} You&apos;ll be recorded as the family member who said yes; you can switch it off any time.</p>
          <div className="mt-2 flex gap-2"><Button size="sm" icon={Check} onClick={() => void toggle(true)}>Yes, switch on</Button><Button size="sm" variant="ghost" onClick={() => setAskConsent(false)}>Not now</Button></div>
        </div>
      )}

      {a.lastRun && (
        <p className={cx("mt-3 rounded-xl px-3 py-2 text-[12px] ring-1", a.lastRun.ok ? "bg-forest/[0.06] ring-forest/15" : "bg-danger-soft ring-danger/20 text-danger")}>
          {a.lastRun.ok ? "✓" : "⚠"} {a.lastRun.note}
        </p>
      )}

      {res && (
        <div className="mt-3 rounded-xl bg-navy/[0.06] p-3 text-[12.5px] ring-1 ring-navy/15">
          <p className="flex items-start gap-1.5"><FlaskConical className="mt-0.5 size-3.5 shrink-0 text-navy" /><span>{res.result}</span></p>
          {res.links && (
            <div className="mt-2 flex flex-col gap-1.5">
              {Object.entries(res.links).map(([k, v]) => v.startsWith("=") || v.startsWith("webcal:") ? (
                <button key={k} onClick={() => void copy(k, v)} className="flex items-center gap-2 rounded-lg bg-paper/80 px-2.5 py-1.5 text-left ring-1 ring-sand hover:ring-ink/25">
                  <ClipboardCopy className="size-3.5 shrink-0" /><span className="font-semibold">{k}</span><code className="min-w-0 flex-1 truncate text-[11px] text-muted">{v}</code><span className="text-[11px] text-forest">{copied === k ? "Copied" : "Copy"}</span>
                </button>
              ) : (
                <a key={k} href={v} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-lg bg-paper/80 px-2.5 py-1.5 font-semibold ring-1 ring-sand hover:ring-ink/25"><ExternalLink className="size-3.5" />{k}</a>
              ))}
            </div>
          )}
        </div>
      )}
      {err && <p className="mt-2 text-[12px] text-danger">{err}</p>}

      {edit && params.length > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-ink/[0.03] p-3 ring-1 ring-sand">
          {params.map(([k, v]) => (
            <label key={k} className="text-[11.5px] text-muted">{PARAM_LABEL[k] ?? k}
              <input value={String(draft[k] ?? v)} onChange={(ev) => setDraft({ ...draft, [k]: typeof v === "number" ? Number(ev.target.value) : ev.target.value })}
                type={typeof v === "number" ? "number" : "text"} className="mt-1 h-8 w-full rounded-lg border border-sand-deep bg-paper px-2 text-[13px] text-ink outline-none focus:border-saffron" />
            </label>
          ))}
          <div className="col-span-2 flex gap-2"><Button size="sm" onClick={() => void save()} disabled={busy === "save"}>Save</Button><Button size="sm" variant="ghost" onClick={() => { setEdit(false); setDraft(a.params); }}>Cancel</Button></div>
        </div>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-2 pt-3.5">
        <Button size="sm" variant="secondary" icon={busy === "test" ? Loader2 : FlaskConical} onClick={() => void test()} disabled={busy === "test"} className={busy === "test" ? "[&_svg]:animate-spin" : ""}>{a.testLabel}</Button>
        {params.length > 0 && !edit && <Button size="sm" variant="ghost" icon={Settings2} onClick={() => setEdit(true)}>Settings</Button>}
        {smsWarning && <span className="text-[11px] text-danger">Sends a real SMS to {neighbour?.name}</span>}
      </div>
      <p className="mt-2 text-[10.5px] text-muted/80">n8n-ready: {a.n8n}</p>
      </>}
    </div>
  );
}

// ---------------------------------------------------------------- today's advice

function AdvisoryBanner({ a, elderId, n, onDone }: { a: DayAdvisory; elderId: string; n: string; onDone: () => void }) {
  const { bump } = useLive();
  const test = a.source.startsWith("test");
  return (
    <Card tone={a.severity === "warning" ? "saffron" : "paper"} glow={a.severity === "warning"}>
      <div className="flex flex-wrap items-start gap-4">
        <Glyph name={["heat", "storm", "rain", "cold", "air"].includes(a.kind) ? a.kind : "advisory"} size="xl" />
        <div className="min-w-0 flex-1">
          <p className="k-label text-saffron">Today&apos;s advice for {n}{test ? " · test" : ""} · {a.source}</p>
          <p className="mt-1 font-display text-[1.15rem] font-semibold">{a.forFamily}</p>
          <p className="mt-2 text-[13.5px] leading-relaxed"><span className="font-semibold">In her next call:</span> <i>“{a.sayToHer}”</i>{a.toldAt ? <Badge tone="forest" className="ml-2">told {timeAgo(a.toldAt)}</Badge> : null}</p>
          {(a.facts?.tempMax !== undefined) && <p className="mt-1.5 text-[12px] text-muted">{a.facts.tempMax}°C{a.facts.feelsLike ? ` · feels like ${a.facts.feelsLike}°C` : ""}{a.facts.rainMm ? ` · ${a.facts.rainMm} mm rain` : ""}{a.facts.uv ? ` · UV ${a.facts.uv}` : ""}</p>}
        </div>
        <Button size="sm" variant="ghost" icon={X} onClick={async () => { await api(`/elders/${elderId}/advisory`, { method: "DELETE" }); onDone(); bump(); }}>Clear</Button>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- bills and pension


export function BillsPanel({ data, elderId, n, onDone }: { data: AutomationsData["bills"]; elderId: string; n: string; onDone: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const { bump } = useLive();
  const send = async (body: Record<string, unknown>) => {
    setBusy(true); setMsg(null);
    try { const r = await post<{ reply: string }>(`/elders/${elderId}/bills`, body); setMsg({ ok: true, text: r.reply }); setText(""); onDone(); bump(); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };
  const photo = (f?: File) => {
    if (!f) return;
    const r = new FileReader();
    r.onload = () => void send({ image: String(r.result), mediaType: f.type });
    r.readAsDataURL(f);
  };
  const act = async (b: Bill, action: string) => { await api(`/elders/${elderId}/bills/${b.billId}`, { method: "PATCH", body: JSON.stringify({ action }) }); onDone(); bump(); };
  const sample = "BESCOM: Bill of Rs.1,240.00 for A/c No XXXXXX4411 is generated. Due date 18-Dec-2026. Pay via BESCOM Mithra app.";
  return (
    <Card>
      <CardHeader icon={ReceiptIndianRupee} tone="saffron" kicker={`${rupees(data.stats.dueTotal)} due · ${data.stats.scamsFlagged} scam${data.stats.scamsFlagged === 1 ? "" : "s"} caught`} title="Bills & pension" />
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 10) void send({ text }); }}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="Paste a bill SMS or email, a pension credit, a delivery message, or anything that looks like a scam…"
          className="w-full resize-none rounded-2xl border border-sand-deep bg-paper/70 px-3.5 py-2.5 text-[13px] outline-none focus:border-saffron" />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button size="sm" icon={busy ? Loader2 : Sparkles} disabled={busy || text.trim().length < 10} className={busy ? "[&_svg]:animate-spin" : ""}>Read it</Button>
          <Button size="sm" variant="secondary" icon={Camera} type="button" onClick={() => file.current?.click()} disabled={busy}>Photo of a bill</Button>
          <input ref={file} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => photo(e.target.files?.[0])} />
          <button type="button" onClick={() => setText(sample)} className="text-[12px] text-muted underline decoration-dotted underline-offset-4 hover:text-ink">use a sample</button>
        </div>
      </form>
      {msg && <p className={cx("mt-2 rounded-xl px-3 py-2 text-[12.5px] ring-1", msg.ok ? "bg-forest/[0.06] ring-forest/15" : "bg-danger-soft text-danger ring-danger/20")}>{msg.text}</p>}
      <p className="mt-2 text-[11.5px] text-muted">On Telegram, just forward the SMS or send a photo to the bot. Account numbers are masked to the last 4 digits.</p>

      <div className="mt-4 space-y-2">
        {data.due.length === 0 && <p className="text-[13px] text-muted">Nothing due.</p>}
        {data.due.map((b) => (
          <div key={b.billId} className={cx("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl px-3.5 py-2.5 ring-1", b.overdue ? "bg-danger-soft ring-danger/25" : "bg-paper/70 ring-sand")}>
            <Glyph name="bill" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-semibold">{b.provider} <span className="tabular">{rupees(b.amount)}</span></p>
              <p className="text-[11.5px] text-muted">{b.overdue ? "Overdue · " : ""}due {b.dueLabel ?? "soon"}{b.refMasked ? ` · ref ${b.refMasked}` : ""} · {b.payer === "elder" ? `${n} pays it (she's reminded)` : "family pays"}</p>
            </div>
            <Button size="sm" icon={Check} onClick={() => void act(b, "paid")}>Paid</Button>
            <Button size="sm" variant="ghost" onClick={() => void act(b, b.payer === "elder" ? "family_pays" : "elder_pays")}>{b.payer === "elder" ? "We'll pay" : `${n} pays`}</Button>
          </div>
        ))}
      </div>
      {data.recent.length > 0 && (
        <div className="mt-4 divide-y divide-sand border-t border-sand pt-1">
          {data.recent.slice(0, 6).map((b) => (
            <div key={b.billId} className="flex items-center gap-3 py-2 text-[12.5px]">
              <Glyph name={b.docType === "other" ? "doc" : b.docType} size="xs" />
              <span className="min-w-0 flex-1 truncate">{b.docType === "scam" ? <span className="text-danger">{b.summary}</span> : <><b>{b.provider}</b> {rupees(b.amount)}</>}</span>
              <Badge tone={b.status === "paid" || b.status === "received" ? "forest" : b.status === "flagged" ? "danger" : "neutral"}>{b.status === "paid" ? `paid${b.paidBy ? ` · ${b.paidBy}` : ""}` : b.status}</Badge>
              <span className="w-20 text-right text-[11.5px] text-muted">{timeAgo(b.createdAt)}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- family plans

function PlansPanel({ plans, elderId, n, onDone }: { plans: AutomationsData["plans"]; elderId: string; n: string; onDone: () => void }) {
  const [who, setWho] = useState("Ravi");
  const [what, setWhat] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const { bump } = useLive();
  const add = async () => {
    setErr(null);
    try {
      const r = await post<{ calendarLink: string }>(`/elders/${elderId}/plans`, { who, what: what || "coming home", date, time: time || undefined });
      setLast(r.calendarLink); setWhat(""); setDate(""); setTime(""); onDone(); bump();
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Card>
      <CardHeader icon={CalendarCheck} tone="teal" kicker={`${n} hears each one once, and can ask “when is Ravi coming?”`} title="Who's coming" />
      <form className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_2fr]" onSubmit={(e) => { e.preventDefault(); if (date) void add(); }}>
        <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="Who" className="h-10 rounded-full border border-sand-deep bg-paper/70 px-3.5 text-[13px] outline-none focus:border-saffron" />
        <input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="coming home / video call / taking her to the temple" className="h-10 rounded-full border border-sand-deep bg-paper/70 px-3.5 text-[13px] outline-none focus:border-saffron" />
        <input value={date} onChange={(e) => setDate(e.target.value)} placeholder="Saturday, tomorrow, 12 Dec…" className="h-10 rounded-full border border-sand-deep bg-paper/70 px-3.5 text-[13px] outline-none focus:border-saffron" />
        <div className="flex gap-2">
          <input value={time} onChange={(e) => setTime(e.target.value)} type="time" className="h-10 min-w-0 flex-1 rounded-full border border-sand-deep bg-paper/70 px-3.5 text-[13px] outline-none focus:border-saffron" />
          <Button size="md" icon={Plus} disabled={!date || who.length < 2}>Add</Button>
        </div>
      </form>
      {err && <p className="mt-2 text-[12px] text-danger">{err}</p>}
      {last && <a href={last} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-forest hover:underline"><CalendarPlus className="size-3.5" />Saved. Add it to your Google Calendar</a>}
      <div className="mt-4 space-y-2">
        {plans.length === 0 && <p className="text-[13px] text-muted">Nothing planned. A visit, a video call, a temple trip: tell KaiseHo and {n} has something to look forward to.</p>}
        {plans.map((p) => (
          <div key={p.planId} className="flex items-center gap-3 rounded-2xl bg-paper/70 px-3.5 py-2.5 ring-1 ring-sand">
            <Glyph name={p.kind === "call" ? "call" : p.kind === "trip" ? "trip" : p.kind === "event" ? "event" : "visit"} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-semibold">{p.who}: {p.what}</p>
              <p className="text-[11.5px] text-muted">{p.spoken} · {p.elderTold ? `✓ ${n} knows` : `${n} hears it in her next call`}</p>
            </div>
            <button aria-label="Remove" onClick={async () => { await api(`/elders/${elderId}/plans/${p.planId}`, { method: "DELETE" }); onDone(); bump(); }} className="rounded-full p-1.5 text-muted hover:bg-ink/5 hover:text-danger"><Trash2 className="size-4" /></button>
          </div>
        ))}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- Sunday brief

function BriefCard({ brief, elderId, n, onDone }: { brief: FamilyBrief | null; elderId: string; n: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const { bump } = useLive();
  const make = async () => { setBusy(true); try { await post(`/elders/${elderId}/automations/sunday_brief/test`); onDone(); bump(); } finally { setBusy(false); } };
  const take = async (i: number) => { if (!brief) return; await post(`/elders/${elderId}/brief/${brief.briefId}/take/${i}`); onDone(); bump(); };
  return (
    <Card tone="night" crown>
      <CardHeader icon={Hand} tone="saffron" kicker={brief ? `Week of ${brief.weekStart.slice(5)} → ${brief.weekEnd.slice(5)} · ${brief.source === "llm" ? "written by AI from the facts" : "from the facts"}` : "Sunday 6 PM, on Telegram and here"} title="Sunday family brief"
        action={<Button size="sm" variant="primary" icon={busy ? Loader2 : Sparkles} onClick={() => void make()} disabled={busy} className={busy ? "[&_svg]:animate-spin" : ""}>Make this week&apos;s now</Button>} />
      {!brief ? <Empty icon={Hand} title="No brief yet">Every Sunday, one page for the siblings&apos; call: how {n} was, what&apos;s coming, and who does what.</Empty> : (
        <div className="grid gap-5 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <p className="font-display text-[1.2rem] leading-snug font-semibold">{brief.headline}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {brief.sections.map((s, si) => (
                <div key={`${si}-${s.title}`}>
                  <p className="k-label text-[10px] text-saffron">{s.title}</p>
                  <ul className="mt-1 space-y-0.5 text-[12.5px] leading-snug opacity-90">{s.lines.map((l, i) => <li key={`${i}-${l}`}>• {l}</li>)}</ul>
                </div>
              ))}
            </div>
          </div>
          <div className="lg:col-span-2">
            <p className="k-label text-[10px] text-saffron">To decide this week</p>
            <div className="mt-2 space-y-2">
              {brief.decisions.length === 0 && <p className="text-[13px] opacity-80">Nothing needs deciding. A good week.</p>}
              {brief.decisions.map((d, i) => (
                <div key={`${i}-${d.text}`} className="flex items-start gap-2.5 rounded-xl bg-white/[0.06] p-2.5 ring-1 ring-white/10">
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-saffron/25 text-[11px] font-bold">{i + 1}</span>
                  <p className="min-w-0 flex-1 text-[12.5px] leading-snug">{d.text}</p>
                  {d.owner ? <Badge tone="forest">✓ {d.owner}</Badge> : <button onClick={() => void take(i)} className="shrink-0 rounded-full bg-saffron/90 px-2.5 py-1 text-[11.5px] font-semibold text-on-saffron hover:brightness-105">I&apos;ll take it</button>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- your apps + n8n

function AppsCard({ data }: { data: AutomationsData }) {
  const { copied, copy } = useCopy();
  return (
    <Card>
      <CardHeader icon={Link2} tone="navy" kicker="No logins, no OAuth: works with the apps you already use" title="In your own apps" />
      <div className="space-y-3">
        <div className="rounded-2xl bg-paper/70 p-3.5 ring-1 ring-sand">
          <p className="flex items-center gap-2 text-[13.5px] font-semibold"><CalendarCheck className="size-4 text-teal" />Family calendar</p>
          {data.feeds.calendar ? (
            <>
              <p className="mt-1 text-[12px] text-muted">Subscribe once. Doctor visits, deliveries, family visits and birthdays appear by themselves (refreshed hourly).</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" href={data.feeds.calendar.googleSubscribe} icon={ExternalLink}>Add to Google Calendar</Button>
                <Button size="sm" variant="secondary" icon={ClipboardCopy} onClick={() => void copy("ics", data.feeds.calendar!.webcal)}>{copied === "ics" ? "Copied" : "Apple / Outlook link"}</Button>
              </div>
            </>
          ) : <p className="mt-1 text-[12px] text-muted">Switch on <b>Family calendar</b> above.</p>}
        </div>
        <div className="rounded-2xl bg-paper/70 p-3.5 ring-1 ring-sand">
          <p className="flex items-center gap-2 text-[13.5px] font-semibold"><Sheet className="size-4 text-forest" />Health sheet</p>
          {data.feeds.sheet ? (
            <>
              <p className="mt-1 text-[12px] text-muted">New Google Sheet → cell A1 → paste. It fills itself with readings and medicines.</p>
              <button onClick={() => void copy("sheet", data.feeds.sheet!.formula)} className="mt-2 flex w-full items-center gap-2 rounded-lg bg-ink/[0.04] px-2.5 py-2 text-left ring-1 ring-sand hover:ring-ink/25">
                <code className="min-w-0 flex-1 truncate text-[11.5px]">{data.feeds.sheet.formula}</code><span className="text-[11.5px] font-semibold text-forest">{copied === "sheet" ? "Copied ✓" : "Copy"}</span>
              </button>
            </>
          ) : <p className="mt-1 text-[12px] text-muted">Switch on <b>Health sheet</b> above (needs your consent).</p>}
        </div>
      </div>
    </Card>
  );
}

function N8nCard({ data }: { data: AutomationsData }) {
  const n = data.engines.n8n;
  const pipes = [
    { k: "Events out", on: n.connected, d: "Every automation event, signed (HMAC), to your n8n webhook" },
    { k: "n8n's own door", on: n.door, d: "n8n agents use /mcp/family with a read-and-log-only token" },
    { k: "n8n tools in", on: n.tools, d: "n8n workflows become MCP tools, behind KaiseHo's tiers" },
  ];
  return (
    <Card tone="forest">
      <CardHeader icon={Workflow} tone="forest" kicker={n.connected ? "Connected" : "Built in today · plugs in later"} title="n8n, when you're ready" />
      <p className="text-[12.5px] leading-relaxed text-[color:var(--k-muted)]">Everything above runs inside KaiseHo right now: {data.engines.builtin.join(", ")}. Connect n8n and each automation can hand its work to your own workflow (Gmail, Google Calendar, Sheets, WhatsApp) without losing the safety rules.</p>
      <div className="mt-3 space-y-2">
        {pipes.map((p) => (
          <div key={p.k} className="flex items-start gap-2.5">
            <span className={cx("mt-1 size-2.5 shrink-0 rounded-full ring-1", p.on ? "bg-emerald-400 ring-emerald-300/40" : "bg-white/15 ring-white/30")} />
            <p className="text-[12.5px]"><b>{p.k}</b> <span className="text-[color:var(--k-muted)]">· {p.d}</span></p>
          </div>
        ))}
      </div>
      <p className="mt-3 flex items-center gap-1.5 text-[11.5px] text-[color:var(--k-muted)]"><ShieldCheck className="size-3.5" />n8n can read and log. It can never approve, call anyone, or change these switches.</p>
    </Card>
  );
}

// ---------------------------------------------------------------- the page

export function AutomationsBoard({ elderId, n }: { elderId: string; n: string }) {
  const { data, reload } = useApi<AutomationsData>(`/elders/${elderId}/automations`);
  const [all, setAll] = useState<{ open: boolean; n: number }>({ open: false, n: 0 });
  const [group, setGroup] = useState<string>("all");
  if (!data) return <div className="grid gap-5 lg:grid-cols-12"><Skeleton className="h-28 lg:col-span-12" /><Skeleton className="h-96 lg:col-span-12" /></div>;
  const on = data.automations.filter((a) => a.enabled).length;
  const runs = data.automations.reduce((s, a) => s + a.runs, 0);
  const next = data.plans[0];
  const groups = [["all", "All"], ["safety", "Safety"], ["health", "Health"], ["home", "Home"], ["family", "Family"]] as const;
  const shown = data.automations.filter((a) => group === "all" || a.group === group);
  return (
    <div className="space-y-5">
      {data.advisory && <AdvisoryBanner a={data.advisory} elderId={elderId} n={n} onDone={reload} />}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Tile label="Automations on" icon={Workflow} value={<><CountUp value={on} /><span className="text-[1rem] text-muted">/{data.automations.length}</span></>} foot="you choose; each says what it shares" />
        <Tile label="Runs so far" icon={Sparkles} tone="navy" value={<CountUp value={runs} />} foot="checks, cards, reminders, briefs" />
        <Tile label="Coming up" icon={CalendarCheck} tone="teal" value={next ? <span className="text-[1.25rem]">{next.who}</span> : "—"} foot={next ? `${next.what}, ${next.spoken}` : "add a visit below"} />
      </div>

      <Card>
        <CardHeader icon={Workflow} tone="saffron" kicker="Switch on what helps · try any of them safely" title={`What KaiseHo does for ${n} by itself`}
          action={<div className="hidden flex-wrap rounded-full sm:inline-flex bg-ink/[0.05] p-1 ring-1 ring-sand">{groups.map(([k, l]) => <button key={k} onClick={() => setGroup(k)} className={cx("rounded-full px-3 py-1 text-[12px] font-semibold transition", group === k ? "bg-paper text-ink shadow-sm ring-1 ring-sand" : "text-muted")}>{l}</button>)}</div>} />
        <div className="mb-3 flex justify-end gap-2">
          <button onClick={() => setAll((x) => ({ open: true, n: x.n + 1 }))} className="rounded-full border border-sand px-3 py-1.5 text-[12px] font-semibold text-muted hover:bg-ink/[0.04] hover:text-ink">Expand all</button>
          <button onClick={() => setAll((x) => ({ open: false, n: x.n + 1 }))} className="rounded-full border border-sand px-3 py-1.5 text-[12px] font-semibold text-muted hover:bg-ink/[0.04] hover:text-ink">Collapse all</button>
        </div>
        <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((a) => <AutomationCard key={a.automationId} a={a} elderId={elderId} n={n} neighbour={data.neighbour} onDone={reload} all={all} />)}
          {group === "all" && (
            <div className="flex flex-col justify-center rounded-[20px] border border-dashed border-sand-deep p-5 text-center">
              <Workflow className="mx-auto size-7 text-saffron" />
              <p className="mt-2 font-display text-[1.02rem] font-semibold">Your own automation</p>
              <p className="mx-auto mt-1 max-w-[28ch] text-[12.5px] text-muted">Once n8n is connected, build your own (an outage SMS from your power board, the temple&apos;s festival calendar, a WhatsApp group update) with the same safety rules.</p>
              <p className="mt-3 text-[11.5px] text-muted">Or ask Claude: “switch on the heat watch for {n}”.</p>
            </div>
          )}
        </div>
      </Card>

      <PlansPanel plans={data.plans} elderId={elderId} n={n} onDone={reload} />

      <BriefCard brief={data.brief} elderId={elderId} n={n} onDone={reload} />

      <div className="grid gap-5 lg:grid-cols-2">
        <AppsCard data={data} />
        <N8nCard data={data} />
      </div>
    </div>
  );
}

/** Overview tile: today's advice, else the next thing that needs a family member. */
export function AutomationsTile({ elderId, n, wide }: { elderId: string; n: string; wide?: boolean }) {
  const { data } = useApi<AutomationsData>(`/elders/${elderId}/automations`);
  const due = data?.bills.due[0];
  return (
    <section className="k-glass k-spot relative overflow-hidden rounded-[22px] border p-4.5">
      <div className="flex items-center justify-between"><p className="k-label text-muted">Automations</p><Link href="/app/automations" className="text-muted hover:text-ink"><ArrowUpRight className="size-4" /></Link></div>
      {!data ? <Skeleton className="mt-3 h-12" /> : (
        <div className={cx("mt-2.5 text-[13px]", wide ? "grid gap-x-5 gap-y-2 sm:grid-cols-3" : "space-y-2")}>
          {data.advisory ? (
            <p className="flex items-start gap-2"><Glyph name={["heat", "storm", "rain", "cold", "air"].includes(data.advisory.kind) ? data.advisory.kind : "advisory"} size="sm" /><span><b>{data.advisory.forFamily.replace(/^\S+\s/, "")}</b></span></p>
          ) : <p className="flex items-center gap-2 text-muted"><CloudSun className="size-4" />No weather worries today for {n}.</p>}
          {due && <p className="flex items-center gap-2"><Glyph name="bill" size="sm" /><span className={cx(due.overdue && "text-danger")}>{due.provider} {rupees(due.amount)} due {due.dueLabel}</span></p>}
          {data.plans[0] && <p className="flex items-center gap-2"><Glyph name="plan" size="sm" /><span>{data.plans[0].who}: {data.plans[0].what}, {data.plans[0].spoken}</span></p>}
          <p className={cx("flex items-center gap-1.5 pt-0.5 text-[11.5px] text-muted", wide && "sm:col-span-3")}><Plug className="size-3" />{data.automations.filter((a) => a.enabled).length} of {data.automations.length} automations on</p>
        </div>
      )}
    </section>
  );
}
