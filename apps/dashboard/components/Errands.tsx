"use client";
import type { Errand, ErrandStatus, VendorKind } from "@kaiseho/shared";
import { ArrowUpRight, Ban, Bot, Car, Check, CheckCheck, Flame, FlaskConical, Lock, MessageSquareText, PhoneCall, PhoneOutgoing, Pill, Plus, RotateCcw, ShieldCheck, ShoppingBasket, Store, UserRound, Wrench, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api, post } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useApi, useLive } from "@/lib/live";
import { Donut, Kpi } from "./charts";
import { Badge, Button, Card, CardHeader, CountUp, Empty, Skeleton, cx } from "./ui";

/**
 * Errands ("Ho Jayega"): KaiseHo phones her saved shops. The family sees every step,
 * approves with one tap, and can read exactly what was shared with the shop.
 */
export interface ShopView {
  vendorId: string; name: string; kind: VendorKind; phone: string; language: string; customerRef?: string; notes?: string;
  hours?: { open: string; close: string; closedDays: number[] }; standing?: { autoApprove: boolean; maxPerMonth: number }; optedOut?: boolean;
  openNow: boolean; lastErrand: { status: ErrandStatus; at: string } | null; prices: { at: string; price: number }[];
  ivr?: string; learned?: { contactName?: string; facts: { text: string; at: string }[] };
}
export interface ErrandsData { errands: Errand[]; vendors: ShopView[]; stats: { month: number; done: number; waiting: number; needsYou: number; calls: number } }

const KIND_LUCIDE: Record<VendorKind, { icon: LucideIcon; tone: string }> = {
  gas: { icon: Flame, tone: "bg-saffron-soft text-saffron" }, chemist: { icon: Pill, tone: "bg-teal-soft text-teal" }, grocery: { icon: ShoppingBasket, tone: "bg-good-soft text-good" },
  repair: { icon: Wrench, tone: "bg-violet-soft text-violet" }, lab: { icon: FlaskConical, tone: "bg-rose-soft text-rose" }, driver: { icon: Car, tone: "bg-warn-soft text-warn" }, other: { icon: Store, tone: "bg-ink/[0.06] text-muted" },
};
/** Shop-kind tile (gas, chemist, kirana…). `inline` renders just the glyph. */
export function KindIcon({ kind, size = "md", inline }: { kind: VendorKind; size?: "sm" | "md" | "lg"; inline?: boolean }) {
  const k = KIND_LUCIDE[kind] ?? KIND_LUCIDE.other;
  if (inline) return <k.icon className={cx("size-[1em]", k.tone.split(" ").find((c) => c.startsWith("text-")))} strokeWidth={2.2} />;
  const box = size === "sm" ? "size-7 rounded-[8px]" : size === "lg" ? "size-11 rounded-[13px]" : "size-9 rounded-[11px]";
  const ico = size === "sm" ? "size-3.5" : size === "lg" ? "size-5" : "size-[17px]";
  return <span className={cx("grid shrink-0 place-items-center", box, k.tone)}><k.icon className={ico} strokeWidth={2.2} /></span>;
}
const KIND_LABEL: Record<VendorKind, string> = { gas: "Gas agency", chemist: "Chemist", grocery: "Grocery", repair: "Repairs", lab: "Lab", driver: "Driver", other: "Shop" };
const LANG: Record<string, string> = { kn: "Kannada", hi: "Hindi", en: "English" };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ACTIVE: ErrandStatus[] = ["awaiting_approval", "queued", "calling", "callback"];
const STATUS: Record<ErrandStatus, { label: string; tone: "saffron" | "forest" | "danger" | "navy" | "neutral" | "rose" | "teal" }> = {
  awaiting_approval: { label: "Needs your OK", tone: "saffron" }, queued: { label: "Will call soon", tone: "navy" }, calling: { label: "Calling now", tone: "rose" },
  callback: { label: "Calling back later", tone: "navy" }, booked: { label: "Booked", tone: "forest" }, answered: { label: "Answered", tone: "forest" },
  delivered: { label: "Delivered", tone: "teal" }, unavailable: { label: "Not available", tone: "danger" }, needs_family: { label: "Needs you", tone: "danger" },
  failed: { label: "Couldn't reach", tone: "danger" }, cancelled: { label: "Cancelled", tone: "neutral" },
};
const shortName = (s: string) => s.replace(/\s*\(.*\)\s*$/, "");
export function errandWhat(e: Errand): string {
  if (e.intent === "ask") return e.question ?? "A question";
  if (e.kind === "gas") return "Gas cylinder refill";
  return e.items.map((i) => `${i.qty ? `${i.qty} × ` : ""}${i.name}`).join(", ");
}

// ---------------------------------------------------------------- one errand

function Steps({ e }: { e: Errand }) {
  const steps = e.intent === "ask" ? ["Approved", "Calling", "Answered"] : ["Approved", "Calling", "Booked", "Delivered"];
  const at = e.status === "awaiting_approval" ? 0 : e.status === "queued" || e.status === "callback" ? 1 : e.status === "calling" ? 1.5 : e.status === "booked" || e.status === "answered" ? (e.intent === "ask" ? 3 : 3) : e.status === "delivered" ? 4 : -1;
  const failed = e.status === "needs_family" || e.status === "failed" || e.status === "unavailable";
  return (
    <ol className="mt-4 flex items-center gap-1.5">
      {steps.map((s, i) => {
        const done = at >= i + 1 || (failed && i === 0);
        const live = at === 1.5 && i === 1;
        const stuck = failed && i === 1;
        return (
          <li key={s} className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className={cx("relative grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ring-1",
              done ? "bg-forest text-on-forest ring-forest/40" : live ? "bg-rose text-white ring-rose/40" : stuck ? "bg-danger-soft text-danger ring-danger/40" : "bg-ink/[0.05] text-muted ring-sand-deep")}>
              {live && <span className="absolute inset-0 animate-ping rounded-full bg-rose/50" />}
              {done ? <Check className="size-3" strokeWidth={3} /> : stuck ? "!" : i + 1}
            </span>
            <span className={cx("truncate text-[11.5px]", done || live ? "font-semibold" : "text-muted")}>{s}</span>
            {i < steps.length - 1 && <span className={cx("h-px min-w-3 flex-1", done ? "bg-forest/50" : "bg-sand-deep")} />}
          </li>
        );
      })}
    </ol>
  );
}

function WhatWasSaid({ elderId, errandId }: { elderId: string; errandId: string }) {
  const { data } = useApi<{ summary: string; disclosed: string[]; turns: { who: string; text: string }[] }>(`/elders/${elderId}/errands/${errandId}/transcript`);
  if (!data) return <Skeleton className="mt-3 h-16" />;
  return (
    <div className="mt-3 space-y-2 rounded-2xl bg-ink/[0.03] p-3.5 ring-1 ring-sand">
      {data.turns.length ? data.turns.slice(0, 16).map((t, i) => (
        <div key={i} className={cx("flex", t.who === "KaiseHo" ? "justify-start" : "justify-end")}>
          <p className={cx("max-w-[85%] rounded-2xl px-3 py-2 text-[13px] leading-snug", t.who === "KaiseHo" ? "rounded-bl-md bg-violet/15" : "rounded-br-md bg-saffron-soft")}>
            <span className="k-label mb-0.5 block text-[8.5px] text-muted">{t.who}</span>{t.text}
          </p>
        </div>
      )) : <p className="text-[12.5px] text-muted">No transcript for this one: a simulated call, or already deleted after 24 hours. Outcome: {data.summary}</p>}
      <p className="pt-1 text-[11px] text-muted"><Lock className="mr-1 inline size-3" />Redacted, and deleted automatically after 24 hours.</p>
    </div>
  );
}

export function ErrandCard({ e, elderId, shops, onDone }: { e: Errand; elderId: string; shops: ShopView[]; onDone: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState(false);
  const [manual, setManual] = useState<{ phone: string; script: string } | null>(null);
  const { bump } = useLive();
  const st = STATUS[e.status];
  const act = async (action: string, body?: unknown) => {
    setBusy(action);
    try {
      const r = await post<{ phone?: string; script?: string }>(`/elders/${elderId}/errands/${e.errandId}/${action}`, body);
      if (action === "takeover" && r.phone) setManual({ phone: r.phone, script: r.script ?? "" });
      onDone(); bump();
    } finally { setBusy(null); }
  };
  const others = shops.filter((v) => v.kind === e.kind && v.vendorId !== e.vendorId && !v.optedOut).slice(0, 2);
  const o = e.outcome;
  return (
    <article className={cx("k-glass relative overflow-hidden rounded-[22px] border p-4.5", e.status === "calling" && "k-ring", (e.status === "needs_family" || e.status === "failed") && "border-danger/35")}>
      <div className="flex items-start gap-3">
        <KindIcon kind={e.kind} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate font-display text-[1.02rem] font-semibold tracking-tight">{e.intent === "ask" ? `“${errandWhat(e)}”` : errandWhat(e)}</p>
            <Badge tone={st.tone}>{e.status === "calling" && <span className="size-1.5 animate-pulse rounded-full bg-current" />}{st.label}</Badge>
            {e.callMode === "simulated" && <Badge>simulated call</Badge>}
          </div>
          <p className="mt-0.5 text-[12.5px] text-muted">
            {e.vendorName} · {e.requestedBy === "elder" ? "she asked in her call" : e.requestedBy.startsWith("claude:") ? "asked via Claude" : e.requestedBy === "system" ? "KaiseHo follow-up" : "added by the family"} · {timeAgo(e.createdAt)}
            {e.approvedBy && ` · approved by ${e.approvedBy.startsWith("standing:") ? "a standing OK" : e.approvedBy}`}
          </p>
        </div>
      </div>
      <Steps e={e} />
      {(e.instructions || e.options) && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[12px]">
          {e.instructions && <p className="w-full rounded-[10px] bg-paper-2 px-3 py-2 text-[12.5px] text-ink ring-1 ring-sand"><span className="font-semibold">Told the shop:</span> {e.instructions}</p>}
          {e.options?.connectMemberId && <Badge tone="teal">can put the shop through to family</Badge>}
          {e.options?.maxPrice && <Badge tone="warn">not above ₹{e.options.maxPrice}</Badge>}
          {e.options?.earliest && <Badge tone="navy">earliest slot</Badge>}
          {e.options?.askName && <Badge tone="navy">asks their name</Badge>}
          {e.options?.shareMemberId && <Badge tone="rose">a family number for delivery</Badge>}
        </div>
      )}

      {o?.summary && e.status !== "awaiting_approval" && (
        <div className={cx("mt-3.5 rounded-2xl px-3.5 py-3 text-[13px] leading-relaxed ring-1", e.status === "booked" || e.status === "answered" || e.status === "delivered" ? "bg-forest-soft/60 ring-forest/20" : e.status === "needs_family" || e.status === "failed" || e.status === "unavailable" ? "bg-danger-soft/60 ring-danger/20" : "bg-ink/[0.03] ring-sand")}>
          {e.status === "answered" && o.answer ? <><span className="font-semibold">They said:</span> {o.answer}</> : o.summary}
          {(o.reference || o.price) && e.status !== "answered" && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {o.etaSpoken && <Badge tone="forest">{o.etaSpoken}</Badge>}
              {o.price && <Badge tone="neutral">₹{o.price}{e.payment === "cash_on_delivery" ? " · cash on delivery" : ""}</Badge>}
              {o.reference && <Badge tone="neutral">ref {o.reference}</Badge>}
            </div>
          )}
          {e.priceFlag && <p className="mt-2 font-semibold text-danger">{e.priceFlag}</p>}
          {o.substituteOffered && <p className="mt-2">They offered <b>{o.substituteOffered}</b>. KaiseHo did not accept it. Check with her doctor if unsure.</p>}
        </div>
      )}

      {e.disclosed.length > 0 && (
        <div className="mt-3">
          <p className="k-label mb-1.5 flex items-center gap-1.5 text-muted"><ShieldCheck className="size-3" />{e.status === "awaiting_approval" ? "KaiseHo will share only" : "Shared with the shop"}</p>
          <div className="flex flex-wrap gap-1.5">{e.disclosed.map((d) => <span key={d} className="rounded-full bg-ink/[0.04] px-2.5 py-1 text-[11.5px] ring-1 ring-sand">{d}</span>)}</div>
        </div>
      )}

      {manual && (
        <div className="mt-3 rounded-2xl bg-saffron-soft px-3.5 py-3 text-[13px] ring-1 ring-saffron/25">
          <p className="font-semibold">{manual.phone}</p><p className="mt-1 font-serif text-[14px] italic">{manual.script}</p>
        </div>
      )}

      <div className="mt-3.5 flex flex-wrap gap-2">
        {e.status === "awaiting_approval" && <>
          <Button size="sm" icon={Check} disabled={!!busy} onClick={() => act("approve")}>Go ahead, call them</Button>
          <Button size="sm" variant="secondary" icon={X} disabled={!!busy} onClick={() => act("cancel")}>Not now</Button>
          <Button size="sm" variant="ghost" icon={UserRound} disabled={!!busy} onClick={() => act("takeover")}>I&apos;ll call myself</Button>
        </>}
        {(e.status === "queued" || e.status === "callback") && <Button size="sm" variant="secondary" icon={X} disabled={!!busy} onClick={() => act("cancel")}>Cancel</Button>}
        {e.status === "booked" && e.intent === "order" && <Button size="sm" variant="secondary" icon={CheckCheck} disabled={!!busy} onClick={() => act("delivered")}>It arrived</Button>}
        {(e.status === "needs_family" || e.status === "failed" || e.status === "unavailable") && <>
          {o?.substituteOffered && <Button size="sm" icon={Check} disabled={!!busy} onClick={() => act("accept-substitute")}>OK the substitute</Button>}
          {others.map((v) => <Button key={v.vendorId} size="sm" variant="secondary" icon={RotateCcw} disabled={!!busy} onClick={() => act("try-vendor", { vendorId: v.vendorId })}>Try {shortName(v.name)}</Button>)}
          {e.status === "failed" && <Button size="sm" variant="secondary" icon={RotateCcw} disabled={!!busy} onClick={() => act("retry")}>Try again</Button>}
          <Button size="sm" variant="ghost" icon={UserRound} disabled={!!busy} onClick={() => act("takeover")}>I&apos;ll handle it</Button>
        </>}
        {e.attempts.length > 0 && <Button size="sm" variant="ghost" icon={MessageSquareText} onClick={() => setSaid((x) => !x)}>{said ? "Hide" : "What was said"}</Button>}
      </div>
      {said && <WhatWasSaid elderId={elderId} errandId={e.errandId} />}
    </article>
  );
}

// ---------------------------------------------------------------- new errand

type Member = { memberId: string; name: string; relation: string; role: string };
const INSTRUCTION_IDEAS = ["Leave it with the watchman if she's resting", "Ring the bell twice, she's slow to the door", "No substitutes, exact brand only", "Ask for the bill with the delivery"];

export function NewErrand({ elderId, shops, n, onDone }: { elderId: string; shops: ShopView[]; n: string; onDone: () => void }) {
  const usable = shops.filter((v) => !v.optedOut);
  const [vendorId, setVendorId] = useState<string>("");
  const [intent, setIntent] = useState<"order" | "ask">("order");
  const [text, setText] = useState("");
  const [notes, setNotes] = useState("");
  const [connect, setConnect] = useState(true);
  const [earliest, setEarliest] = useState(false);
  const [askName, setAskName] = useState(false);
  const [share, setShare] = useState(false);
  const [limit, setLimit] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { bump } = useLive();
  const { data: overview } = useApi<{ members: Member[] }>("/family/overview");
  const me = overview?.members.find((m) => m.role === "primary");
  const v = usable.find((x) => x.vendorId === vendorId) ?? usable[0];
  if (!usable.length) return null;
  const shopShort = shortName(v.name);
  const submit = async () => {
    setErr(null); setBusy(true);
    try {
      const items = text.split(/,|\n/).map((x) => x.trim()).filter((x) => x.length >= 2).map((x) => { const m = x.match(/^(.*?)\s*[x×]\s*(\d+\s*\w*)$/i); return m ? { name: m[1], qty: m[2] } : { name: x }; });
      const options = { connectMemberId: connect ? me?.memberId : undefined, shareMemberId: share ? me?.memberId : undefined, earliest: earliest || undefined, askName: askName || undefined, maxPrice: Number(limit) > 0 ? Number(limit) : undefined };
      const instructions = notes.trim() || undefined;
      await post(`/elders/${elderId}/errands`, intent === "ask" ? { vendorId: v.vendorId, intent, question: text.trim(), instructions, options } : { vendorId: v.vendorId, intent, items, instructions, options });
      setText(""); setNotes(""); setLimit(""); onDone(); bump();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const chip = (on: boolean, set: (b: boolean) => void, label: string) => (
    <button type="button" onClick={() => set(!on)} aria-pressed={on} className={cx("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium ring-1 transition", on ? "bg-ink text-cream ring-ink" : "bg-paper text-muted ring-sand-deep hover:text-ink")}>
      <span className={cx("grid size-3.5 place-items-center rounded-full", on ? "bg-saffron text-on-saffron" : "ring-1 ring-sand-deep")}>{on && <Check className="size-2.5" strokeWidth={3.5} />}</span>{label}
    </button>
  );
  return (
    <Card tone="saffron">
      <CardHeader icon={PhoneOutgoing} tone="saffron" kicker="You ask, KaiseHo phones" title={`Send KaiseHo on an errand for ${n}`} />
      <div className="flex flex-wrap gap-2">
        {usable.map((s) => (
          <button key={s.vendorId} onClick={() => setVendorId(s.vendorId)} className={cx("flex items-center gap-2 rounded-full px-3.5 py-2 text-[13px] ring-1 transition", v.vendorId === s.vendorId ? "bg-ink text-cream ring-ink" : "bg-ink/[0.04] ring-sand-deep hover:ring-ink/30")}>
            <KindIcon kind={s.kind} inline />{shortName(s.name)}{!s.openNow && <span className="text-[10.5px] opacity-60">· closed</span>}
          </button>
        ))}
      </div>
      <div className="mt-3 inline-flex rounded-full bg-ink/[0.05] p-1 ring-1 ring-sand">
        {(["order", "ask"] as const).map((k) => <button key={k} onClick={() => setIntent(k)} className={cx("rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition", intent === k ? "bg-paper text-ink shadow-sm ring-1 ring-sand" : "text-muted")}>{k === "order" ? "Order / book" : "Ask a question"}</button>)}
      </div>
      <form className="mt-3 space-y-3" onSubmit={(ev) => { ev.preventDefault(); void submit(); }}>
        <input value={text} onChange={(ev) => setText(ev.target.value)} placeholder={intent === "ask" ? "e.g. Do you have Insulin Glargine in stock?" : v.kind === "gas" ? "Leave empty for one refill" : "e.g. Metformin 500 mg x 30, BP strip"}
          className="h-11 w-full rounded-[12px] border border-sand-deep bg-paper px-4 text-sm outline-none focus:border-saffron" />
        <div>
          <div className="mb-1.5 flex items-end justify-between"><label htmlFor="errand-notes" className="text-[12.5px] font-semibold">Instructions for KaiseHo</label><span className={cx("text-[11.5px] tabular", notes.length > 480 ? "text-danger" : "text-faint")}>{notes.length}/500</span></div>
          <textarea id="errand-notes" value={notes} onChange={(ev) => setNotes(ev.target.value.slice(0, 500))} rows={3} placeholder={`Anything ${shopShort} should be told, e.g. "the 5 kg cylinder, not 14 kg", "leave it with the watchman", "she naps 2 to 4, don't come then".`}
            className="w-full resize-y rounded-[12px] border border-sand-deep bg-paper px-4 py-2.5 text-[13.5px] leading-relaxed outline-none focus:border-saffron" />
          <div className="mt-1.5 flex flex-wrap gap-1.5">{INSTRUCTION_IDEAS.map((idea) => <button key={idea} type="button" onClick={() => setNotes((t) => (t ? `${t.replace(/[.\s]*$/, "")}. ${idea}.` : `${idea}.`).slice(0, 500))} className="rounded-full bg-paper-2 px-2.5 py-1 text-[11.5px] text-muted ring-1 ring-sand hover:text-ink">+ {idea}</button>)}</div>
        </div>
        <div>
          <p className="mb-1.5 text-[12.5px] font-semibold">What KaiseHo may do on this call</p>
          <div className="flex flex-wrap items-center gap-2">
            {me && chip(connect, setConnect, `Put ${shopShort} through to ${me.name} if they need a person`)}
            {chip(earliest, setEarliest, "Ask for the earliest slot")}
            {chip(askName, setAskName, "Ask their name for next time")}
            {me && chip(share, setShare, `They may have ${me.name}'s number for delivery`)}
            <label className="inline-flex items-center gap-1.5 rounded-full bg-paper px-3 py-1 text-[12.5px] text-muted ring-1 ring-sand-deep">Don&apos;t book above ₹
              <input value={limit} onChange={(ev) => setLimit(ev.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="any" className="w-14 bg-transparent font-semibold text-ink outline-none placeholder:text-faint" />
            </label>
          </div>
        </div>
        <div className="flex flex-col gap-3 rounded-[12px] border border-sand bg-paper-2 p-3 sm:flex-row sm:items-center">
          <p className="min-w-0 flex-1 text-[12.5px] text-muted"><span className="font-semibold text-ink">First thing {shopShort} hears:</span> “{v.language === "hi" ? `नमस्ते! मैं KaiseHo की तरफ़ से एक AI सहायक बोल रहा हूँ। क्या यह ${shopShort} है?` : `${v.language === "kn" ? "Namaskara" : "Hello"}! This is an AI assistant calling from KaiseHo. Am I speaking with ${shopShort}?`}” {n}&apos;s name and address only after they say yes.</p>
          <Button size="md" icon={PhoneCall} disabled={busy || (intent === "ask" ? text.trim().length < 5 : v.kind !== "gas" && text.trim().length < 2)}>Call {shopShort}</Button>
        </div>
      </form>
      {err && <p className="mt-2 text-[12.5px] text-danger">{err}</p>}
      <p className="mt-2.5 text-[12px] text-muted">Your tap is the approval. KaiseHo calls {v.openNow ? "right away" : "when they open"}, says it&apos;s an AI, shares only {n}&apos;s name, address, the order and your instructions, and never pays anything.</p>
    </Card>
  );
}

// ---------------------------------------------------------------- shops

function Sparkline({ prices }: { prices: { price: number }[] }) {
  if (prices.length < 2) return prices[0] ? <span className="text-[12px] text-muted">₹{prices[0].price} last time</span> : null;
  const vals = prices.map((p) => p.price);
  const min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * 80},${22 - ((v - min) / span) * 18}`).join(" ");
  return <span className="inline-flex items-center gap-2 text-[12px] text-muted"><svg viewBox="0 0 80 24" className="h-5 w-20"><polyline points={pts} fill="none" stroke="var(--k-saffron)" strokeWidth="2" strokeLinecap="round" /></svg>₹{vals.at(-1)}</span>;
}

function ShopCard({ v, elderId, onDone }: { v: ShopView; elderId: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    setBusy(true);
    try { await api(`/elders/${elderId}/vendors/${v.vendorId}`, { method: "PATCH", body: JSON.stringify({ standing: { autoApprove: !v.standing?.autoApprove, maxPerMonth: v.standing?.maxPerMonth ?? 2 } }) }); onDone(); } finally { setBusy(false); }
  };
  return (
    <div className="k-glass rounded-[20px] border p-4">
      <div className="flex items-start gap-3">
        <KindIcon kind={v.kind} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{v.name}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-muted">
            <span className="inline-flex items-center gap-1"><span className={cx("size-1.5 rounded-full", v.optedOut ? "bg-danger" : v.openNow ? "bg-forest" : "bg-muted")} />{v.optedOut ? "prefers a person" : v.openNow ? "open now" : "closed now"}</span>
            <span>{KIND_LABEL[v.kind]}</span><span>{LANG[v.language] ?? v.language}</span>
          </p>
        </div>
      </div>
      <div className="mt-3 space-y-1.5 text-[12px] text-muted">
        <p>{v.hours ? `${v.hours.open}–${v.hours.close}${v.hours.closedDays.length ? ` · closed ${v.hours.closedDays.map((d) => DAYS[d]).join(", ")}` : ""}` : "09:00–20:00"} · {v.phone}{v.customerRef ? ` · no. ${v.customerRef}` : ""}</p>
        {v.notes && <p className="italic">“{v.notes}”</p>}
        {(v.learned?.contactName || v.learned?.facts.length || v.ivr) && (
          <div className="rounded-[12px] bg-violet-soft/70 p-2.5 text-[12px] text-ink">
            <p className="mb-1 flex items-center justify-between gap-2 font-semibold text-violet"><span>KaiseHo learned</span>
              <button onClick={async () => { await api(`/elders/${elderId}/vendors/${v.vendorId}`, { method: "PATCH", body: JSON.stringify({ forgetLearned: true }) }); onDone(); }} className="text-[11px] font-medium text-muted hover:text-danger">forget</button>
            </p>
            <ul className="space-y-0.5">
              {v.learned?.contactName && <li>Ask for <b>{v.learned.contactName}</b></li>}
              {v.learned?.facts.slice(-3).map((f) => <li key={f.at + f.text}>{f.text}</li>)}
              {v.ivr && <li>Phone menu: {v.ivr}</li>}
            </ul>
          </div>
        )}
        <div className="flex items-center justify-between gap-2"><Sparkline prices={v.prices} />{v.lastErrand && <span>last: {STATUS[v.lastErrand.status].label.toLowerCase()} · {timeAgo(v.lastErrand.at)}</span>}</div>
      </div>
      <button onClick={toggle} disabled={busy || v.optedOut} className="mt-3 flex w-full items-center justify-between gap-3 rounded-xl bg-ink/[0.03] px-3 py-2 text-left text-[12.5px] ring-1 ring-sand transition hover:ring-ink/25 disabled:opacity-50">
        <span><b>Auto-OK</b> routine errands{v.standing?.autoApprove ? ` · max ${v.standing.maxPerMonth}/month` : ""}<br /><span className="text-muted">Never a shop&apos;s first errand.</span></span>
        <span className={cx("relative h-5 w-9 shrink-0 rounded-full transition", v.standing?.autoApprove ? "bg-forest" : "bg-ink/15")}><span className={cx("absolute top-0.5 size-4 rounded-full bg-white shadow transition-all", v.standing?.autoApprove ? "left-[18px]" : "left-0.5")} /></span>
      </button>
    </div>
  );
}

function AddShop({ elderId, onDone }: { elderId: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", kind: "chemist" as VendorKind, phone: "", language: "kn", customerRef: "", opens: "09:00", closes: "20:00" });
  const [err, setErr] = useState<string | null>(null);
  if (!open) return <button onClick={() => setOpen(true)} className="grid min-h-40 place-items-center rounded-[20px] border border-dashed border-sand-deep p-4 text-[13px] text-muted transition hover:border-saffron hover:text-ink"><span className="flex flex-col items-center gap-2"><Plus className="size-5" />Add a shop she uses</span></button>;
  const input = "h-10 w-full rounded-xl border border-sand-deep bg-paper/70 px-3 text-sm outline-none focus:border-saffron";
  return (
    <form className="k-glass space-y-2 rounded-[20px] border p-4" onSubmit={async (ev) => {
      ev.preventDefault(); setErr(null);
      try { await post(`/elders/${elderId}/vendors`, { ...f, customerRef: f.customerRef || undefined }); setOpen(false); setF({ ...f, name: "", phone: "", customerRef: "" }); onDone(); } catch (e) { setErr((e as Error).message); }
    }}>
      <input className={input} placeholder="Shop name, e.g. Apollo Pharmacy" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <div className="grid grid-cols-2 gap-2">
        <select className={input} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as VendorKind })}>{(Object.keys(KIND_LABEL) as VendorKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select>
        <select className={input} value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })}>{Object.entries(LANG).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </div>
      <input className={input} placeholder="Phone, e.g. +91 98450 12345" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
      <div className="grid grid-cols-2 gap-2"><input className={input} type="time" value={f.opens} onChange={(e) => setF({ ...f, opens: e.target.value })} /><input className={input} type="time" value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} /></div>
      {f.kind === "gas" && <input className={input} placeholder="LPG consumer no. (optional)" value={f.customerRef} onChange={(e) => setF({ ...f, customerRef: e.target.value })} />}
      {err && <p className="text-[12px] text-danger">{err}</p>}
      <div className="flex gap-2"><Button size="sm" icon={Store} disabled={f.name.length < 2 || f.phone.length < 8}>Save shop</Button><Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)}>Cancel</Button></div>
      <p className="text-[11px] text-muted">KaiseHo can only ever call shops saved here. The number is never shown to any AI.</p>
    </form>
  );
}

// ---------------------------------------------------------------- the page + tiles

const RULES = [
  { icon: Store, t: "Only her saved shops", d: "No tool takes a phone number. Claude can't make KaiseHo dial a stranger." },
  { icon: UserRound, t: "A person says yes", d: "Errands from Claude or from her call wait for a family tap. The AI can ask; only a human approves." },
  { icon: Ban, t: "Never pays", d: "No UPI, cards or OTPs, ever. Advance payment or a medicine substitute comes back to you." },
  { icon: ShieldCheck, t: "Shares the minimum", d: "Her name, address and the order. Every card shows exactly what was said." },
];

export function ErrandsBoard({ elderId, n }: { elderId: string; n: string }) {
  const { data, reload } = useApi<ErrandsData>(`/elders/${elderId}/errands`);
  if (!data) return <div className="grid gap-5 lg:grid-cols-12"><Skeleton className="h-40 lg:col-span-12" /><Skeleton className="h-80 lg:col-span-8" /><Skeleton className="h-80 lg:col-span-4" /></div>;
  const recent = (e: Errand) => Date.now() - Date.parse(e.updatedAt) < 86400_000;
  const active = data.errands.filter((e) => ACTIVE.includes(e.status) || e.status === "needs_family" || e.status === "booked" || e.status === "unavailable"
    || ((e.status === "failed" || e.status === "answered" || e.status === "delivered") && recent(e)));
  const history = data.errands.filter((e) => !active.includes(e)).slice(0, 12);
  return (
    <div className="space-y-5">
      <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Shop calls this month" icon={PhoneOutgoing} tone="c1" value={<CountUp value={data.stats.calls} />} foot={`${data.stats.month} errands for ${n}`} />
        <Kpi label="Done" icon={CheckCheck} tone="c5" value={<CountUp value={data.stats.done} />} foot="booked, answered or delivered" />
        <Kpi label="On the way" icon={Bot} tone="c2" value={<CountUp value={data.stats.waiting} />} foot="queued or calling now" />
        <Kpi label="Needs you" icon={UserRound} tone={data.stats.needsYou ? "c4" : "c3"} value={<CountUp value={data.stats.needsYou} />} foot="a yes, or a decision" />
      </div>
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8"><NewErrand elderId={elderId} shops={data.vendors} n={n} onDone={reload} /></div>
        <SpendCard errands={data.errands} />
      </div>
      <Card>
        <CardHeader icon={Bot} tone="rose" kicker="Live · every sibling sees the same cards on Telegram" title="Errands in progress & today" />
        {active.length ? <div className="grid gap-3 xl:grid-cols-2">{active.map((e) => <ErrandCard key={e.errandId} e={e} elderId={elderId} shops={data.vendors} onDone={reload} />)}</div>
          : <Empty icon={Bot} title="Nothing in progress">When {n} says “the gas is low” in her call, or you ask Claude, it shows up here.</Empty>}
      </Card>
      <Card>
        <CardHeader icon={Store} tone="saffron" kicker={`${data.vendors.length} saved · the only numbers KaiseHo can ever call`} title={`${n}'s shops`} />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{data.vendors.map((v) => <ShopCard key={v.vendorId} v={v} elderId={elderId} onDone={reload} />)}<AddShop elderId={elderId} onDone={reload} /></div>
      </Card>
      <div className="grid gap-5 lg:grid-cols-12">
      <Card tone="forest" className="lg:col-span-4">
        <p className="k-label text-[color:var(--k-muted)]">The rules, in code not in a prompt</p>
        <ul className="mt-3 space-y-3.5">
          {RULES.map((r) => <li key={r.t} className="flex gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-white/[0.07]"><r.icon className="size-4 text-saffron" /></span><div><p className="text-[13.5px] font-semibold">{r.t}</p><p className="text-[12.5px] leading-snug text-[color:var(--k-muted)]">{r.d}</p></div></li>)}
        </ul>
      </Card>
      {history.length > 0 && (
        <Card className="lg:col-span-8">
          <CardHeader icon={CheckCheck} tone="forest" kicker="Fair-price watch flags anything 15% above her usual" title="History" />
          <div className="divide-y divide-sand">
            {history.map((e) => (
              <div key={e.errandId} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-[13px]">
                <KindIcon kind={e.kind} size="sm" />
                <span className="min-w-0 flex-1 truncate font-semibold">{errandWhat(e)}<span className="font-normal text-muted"> · {shortName(e.vendorName)}</span></span>
                {e.outcome?.price ? <span className={cx("tabular", e.priceFlag && "font-semibold text-danger")}>₹{e.outcome.price}</span> : null}
                <Badge tone={STATUS[e.status].tone}>{STATUS[e.status].label}</Badge>
                <span className="w-24 text-right text-[12px] text-muted">{timeAgo(e.createdAt)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}
      </div>
    </div>
  );
}

const SHOP_COLORS = ["var(--k-c1)", "var(--k-c2)", "var(--k-c3)", "var(--k-c4)", "var(--k-c5)"];
/** Where her money went: every price a shop quoted on a booked or delivered errand. */
function SpendCard({ errands }: { errands: Errand[] }) {
  const byShop = new Map<string, number>();
  for (const e of errands) if (e.outcome?.price && (e.status === "booked" || e.status === "delivered" || e.status === "answered")) byShop.set(shortName(e.vendorName), (byShop.get(shortName(e.vendorName)) ?? 0) + e.outcome.price);
  const rows = [...byShop.entries()].sort((a, b) => b[1] - a[1]).map(([name, value], i) => ({ name, value, color: SHOP_COLORS[i % SHOP_COLORS.length] }));
  const total = rows.reduce((a, b) => a + b.value, 0);
  return (
    <Card className="lg:col-span-4">
      <CardHeader icon={Store} tone="teal" kicker="Quoted by her shops · cash on delivery" title="Where the money went" />
      <div className="flex items-center gap-5">
        <Donut data={rows} size={136} thickness={16} center={<div><p className="text-[1.25rem] leading-none font-semibold tracking-[-0.03em] tabular">₹{total.toLocaleString("en-IN")}</p><p className="mt-1 text-[11px] text-muted">total</p></div>} />
        <ul className="min-w-0 flex-1 space-y-2.5">
          {rows.map((r) => (
            <li key={r.name} className="text-[12.5px]">
              <div className="flex items-center gap-2"><span className="size-2 shrink-0 rounded-full" style={{ background: r.color }} /><span className="min-w-0 flex-1 truncate">{r.name}</span><span className="font-semibold tabular">₹{r.value}</span></div>
            </li>
          ))}
          {!rows.length && <li className="text-[12.5px] text-muted">No bookings yet.</li>}
        </ul>
      </div>
      <p className="mt-4 text-[12px] text-muted">KaiseHo never pays. It only records the price the shop said, and flags anything 15% above her usual.</p>
    </Card>
  );
}

/** Overview tile: the one errand that matters right now. */
export function ErrandTile({ elderId, n }: { elderId: string; n: string }) {
  const { data, reload } = useApi<ErrandsData>(`/elders/${elderId}/errands`);
  const { bump } = useLive();
  const e = data?.errands.find((x) => x.status === "awaiting_approval") ?? data?.errands.find((x) => x.status === "calling" || x.status === "needs_family") ?? data?.errands.find((x) => x.status === "booked" || x.status === "queued");
  return (
    <section className="k-glass k-spot relative overflow-hidden rounded-[22px] border p-4.5">
      <div className="flex items-center justify-between"><p className="k-label text-muted">Errands</p><Link href="/app/errands" className="text-muted hover:text-ink"><ArrowUpRight className="size-4" /></Link></div>
      {!data ? <Skeleton className="mt-3 h-12" /> : !e ? (
        <p className="mt-3 text-[13px] text-muted">KaiseHo can phone {n}&apos;s gas agency, chemist or kirana for you. <Link href="/app/errands" className="font-semibold text-ink underline decoration-saffron underline-offset-4">Send it on an errand</Link></p>
      ) : (
        <>
          <p className="mt-2.5 flex items-center gap-2 font-display text-[1.05rem] font-semibold"><KindIcon kind={e.kind} size="sm" /><span className="truncate">{errandWhat(e)}</span></p>
          <p className="mt-1 text-[12.5px] text-muted">{shortName(e.vendorName)} · <span className={cx(STATUS[e.status].tone === "danger" && "text-danger", STATUS[e.status].tone === "forest" && "text-forest")}>{e.status === "booked" && e.outcome?.etaSpoken ? `booked, ${e.outcome.etaSpoken}` : STATUS[e.status].label.toLowerCase()}</span></p>
          {e.status === "awaiting_approval" && <Button size="sm" icon={Check} className="mt-3 w-full" onClick={async () => { await post(`/elders/${elderId}/errands/${e.errandId}/approve`); reload(); bump(); }}>Go ahead, call them</Button>}
        </>
      )}
    </section>
  );
}
