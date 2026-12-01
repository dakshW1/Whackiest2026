"use client";
import type { Bridge, BridgeLeg } from "@kaiseho/shared";
import { AudioLines, BookOpen, Bot, CircleStop, Headset, Languages, Loader2, PhoneForwarded, PhoneIncoming, Siren, Users } from "lucide-react";
import { useState } from "react";
import { post } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useApi, useLive } from "@/lib/live";
import { Badge, Button, Card, CardHeader, Empty, Skeleton, cx } from "./ui";

/**
 * Family line (Setu) + the agent team: real phone calls between Amma and her family, run by KaiseHo.
 * Connect / join her live call / family call / story call / emergency drill, with every leg live.
 */
interface Member { memberId: string; name: string; relation: string; role: string; phone: string; hasPhone: boolean }
interface TeamAgent { id: string; name: string; role: string; voice: string; configured: boolean }
interface LineData {
  bridges: Bridge[];
  inbound: { callId: string; at?: string; kind: string; who: string; seconds?: number; summary?: string }[];
  liveCall: { callId: string; startedAt?: string; mode?: string; agents: string[] } | null;
  members: Member[];
  twilio: boolean;
  team: TeamAgent[];
}

const KIND: Record<Bridge["kind"], { icon: string; label: string }> = {
  connect: { icon: "🤝", label: "Family line" }, join_live: { icon: "📞", label: "Joined her call" }, emergency: { icon: "🚨", label: "Emergency ring-all" },
  parivaar: { icon: "👨‍👩‍👧", label: "Family call" }, kahani: { icon: "📖", label: "Dadi ki Kahani" },
};
const LEG: Record<BridgeLeg["status"], { text: string; tone: string }> = {
  queued: { text: "waiting", tone: "bg-ink/20" }, ringing: { text: "ringing…", tone: "bg-saffron animate-pulse" }, answered: { text: "picked up", tone: "bg-forest" },
  joined: { text: "on the call", tone: "bg-forest" }, pressed1: { text: "going to her 🏃", tone: "bg-forest" }, pressed2: { text: "talking to her", tone: "bg-forest" },
  declined: { text: "declined", tone: "bg-danger" }, no_answer: { text: "no answer", tone: "bg-danger" }, busy: { text: "busy", tone: "bg-danger" }, failed: { text: "couldn't connect", tone: "bg-danger" },
  left: { text: "hung up", tone: "bg-ink/25" }, completed: { text: "done", tone: "bg-ink/25" }, cancelled: { text: "stopped", tone: "bg-ink/25" },
};
const ROLE_ICON: Record<BridgeLeg["role"], string> = { elder: "👵", family: "👤", neighbour: "🏘️", grandchild: "🧒", hospital: "🏥" };

function BridgeCard({ b, onDone }: { b: Bridge; onDone: () => void }) {
  const { bump } = useLive();
  const active = b.status === "ringing" || b.status === "live";
  return (
    <div className={cx("rounded-[20px] border p-4", b.kind === "emergency" && active ? "border-danger/40 bg-danger-soft/60" : active ? "border-forest/30 bg-forest/[0.05]" : "border-sand bg-paper/70")}>
      <div className="flex items-center gap-3">
        <span className="text-2xl">{KIND[b.kind].icon}</span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-[1rem] font-semibold">{b.kind === "emergency" && b.claimedBy ? `${b.claimedBy} is going to her` : KIND[b.kind].label}</p>
          <p className="text-[11.5px] text-muted">{timeAgo(b.createdAt)}{b.mode === "simulated" ? " · simulated" : " · real phones"}{b.storyQuestion ? ` · “${b.storyQuestion}”` : ""}</p>
        </div>
        <Badge tone={b.status === "live" ? "forest" : b.status === "ringing" ? "saffron" : b.status === "failed" ? "danger" : "neutral"}>{b.status === "live" ? "● live" : b.status}</Badge>
      </div>
      {b.kind === "emergency" && <p className="mt-2 text-[12.5px] text-muted">{b.reason}</p>}
      <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
        {b.legs.map((l) => (
          <div key={l.legId} className="flex items-center gap-2.5 rounded-xl bg-paper/80 px-3 py-2 ring-1 ring-sand">
            <span className="text-lg">{ROLE_ICON[l.role]}</span>
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{l.who}<span className="ml-1.5 font-normal text-muted">{l.phoneMasked}</span></span>
            <span className={cx("size-2 shrink-0 rounded-full", LEG[l.status].tone)} />
            <span className="text-[12px] text-muted">{LEG[l.status].text}</span>
          </div>
        ))}
      </div>
      {active && (
        <div className="mt-3 flex gap-2">
          {b.kind === "emergency" && !b.claimedBy && <Button size="sm" onClick={async () => { await post(`/line/${b.bridgeId}/claim`); onDone(); bump(); }}>🏃 I&apos;m going</Button>}
          <Button size="sm" variant="ghost" icon={CircleStop} onClick={async () => { await post(`/line/${b.bridgeId}/end`); onDone(); bump(); }}>End</Button>
        </div>
      )}
    </div>
  );
}

function Action({ icon, title, sub, onClick, tone = "paper", danger }: { icon: string; title: string; sub: string; onClick: () => Promise<void>; tone?: "paper" | "saffron"; danger?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <button disabled={busy} onClick={async () => { setBusy(true); setErr(null); try { await onClick(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } }}
      className={cx("group flex w-full items-start gap-3 rounded-[20px] border p-4 text-left transition hover:-translate-y-0.5 hover:shadow-[0_14px_30px_-20px_rgba(0,0,0,.45)] disabled:opacity-60", tone === "saffron" ? "border-saffron/40 bg-saffron/10" : "border-sand-deep bg-paper/80")}>
      <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-ink/[0.05] text-[22px]">{busy ? <Loader2 className="size-5 animate-spin" /> : icon}</span>
      <span className="min-w-0">
        <span className="block font-display text-[1rem] font-semibold">{title}</span>
        <span className="block text-[12.5px] leading-snug text-muted">{sub}</span>
        {danger && <span className="mt-1 block text-[11px] text-danger">{danger}</span>}
        {err && <span className="mt-1 block text-[11.5px] text-danger">{err}</span>}
      </span>
    </button>
  );
}

export function FamilyLineBoard({ elderId, n }: { elderId: string; n: string }) {
  const { data, reload } = useApi<LineData>(`/elders/${elderId}/line`);
  const { bump } = useLive();
  const [question, setQuestion] = useState("");
  const [record, setRecord] = useState(false);
  if (!data) return <div className="grid gap-5 lg:grid-cols-12"><Skeleton className="h-56 lg:col-span-8" /><Skeleton className="h-56 lg:col-span-4" /><Skeleton className="h-72 lg:col-span-12" /></div>;
  const kids = data.members.filter((m) => (m.role === "primary" || m.role === "secondary") && m.hasPhone);
  const grandkid = data.members.find((m) => m.role === "grandchild");
  const go = async (path: string, body?: unknown) => { await post(path, body); reload(); bump(); };
  const active = data.bridges.filter((b) => b.status === "ringing" || b.status === "live");
  const past = data.bridges.filter((b) => !active.includes(b)).slice(0, 6);
  return (
    <div className="space-y-5">
      {data.liveCall && (
        <Card tone="saffron" glow>
          <div className="flex flex-wrap items-center gap-4">
            <span className="relative grid size-12 place-items-center rounded-2xl bg-saffron/20 text-2xl">📞<span className="absolute -right-0.5 -top-0.5 size-3 animate-ping rounded-full bg-forest" /></span>
            <div className="min-w-0 flex-1">
              <p className="k-label text-saffron">Happening now</p>
              <p className="font-display text-[1.15rem] font-semibold">KaiseHo is on a call with {n}{data.liveCall.agents.length > 1 ? ` (${data.liveCall.agents.join(" → ")})` : ""}</p>
              <p className="text-[12.5px] text-muted">Join it: her call becomes your call, KaiseHo steps out, your phone rings.</p>
            </div>
            <div className="flex flex-wrap gap-2">{kids.map((k) => <Button key={k.memberId} icon={PhoneForwarded} onClick={() => go(`/elders/${elderId}/line/join`, { memberId: k.memberId })}>{k.name} joins</Button>)}</div>
          </div>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader icon={PhoneForwarded} tone="saffron" kicker={data.twilio ? "Real phone calls · from KaiseHo's number · no app needed" : "Simulated (Twilio not set up) · the flow still plays out"} title={`Talk to ${n}, right now`} />
          <div className="grid gap-3 sm:grid-cols-2">
            {kids.map((k) => (
              <Action key={k.memberId} icon="🤝" title={`Connect ${k.name} ↔ ${n}`} sub={`${k.name}'s phone (${k.phone}) rings first; ${n}'s rings the moment ${k.name} picks up.`} onClick={() => go(`/elders/${elderId}/line/connect`, { memberId: k.memberId })} tone="saffron" />
            ))}
            <Action icon="👨‍👩‍👧" title="Family call, everyone now" sub={`${n} + ${kids.map((k) => k.name).join(" + ")} on one call. KaiseHo opens with a 20-second update, then leaves.`} onClick={() => go(`/elders/${elderId}/line/group`, { kind: "parivaar" })} />
            <Action icon="🚨" title="Emergency drill" sub="Every family phone rings with a 15-second briefing: press 1 if you're going, press 2 to talk to her." danger="Rings real phones (marked as a drill)" onClick={() => go(`/elders/${elderId}/line/drill`)} />
          </div>
        </Card>

        <Card tone="forest" className="lg:col-span-4">
          <CardHeader icon={BookOpen} tone="forest" kicker={grandkid ? `${n} + ${grandkid.name}` : "Add a grandchild on the Family page"} title="Dadi ki Kahani" />
          <p className="text-[12.5px] text-[color:var(--k-muted)]">A story call: KaiseHo asks {n} one question from {grandkid?.name ?? "the grandchild"}, then stays quiet.</p>
          <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="e.g. What was Mysuru Dasara like when you were small?" className="mt-3 h-10 w-full rounded-full border border-sand-deep bg-paper/70 px-3.5 text-[13px] outline-none focus:border-saffron" />
          <label className="mt-2 flex items-center gap-2 text-[12.5px]"><input type="checkbox" checked={record} onChange={(e) => setRecord(e.target.checked)} className="accent-[var(--k-saffron)]" />Record it into her story book (both are told)</label>
          <Button className="mt-3 w-full" icon={AudioLines} disabled={!grandkid} onClick={() => go(`/elders/${elderId}/line/group`, { kind: "kahani", question: question.trim().length >= 8 ? question.trim() : undefined, record })}>Start story time</Button>
        </Card>
      </div>

      <Card>
        <CardHeader icon={Users} tone="rose" kicker="Every leg updates live, here and on Telegram" title="On the line" />
        {active.length ? <div className="grid gap-3 lg:grid-cols-2">{active.map((b) => <BridgeCard key={b.bridgeId} b={b} onDone={reload} />)}</div>
          : <Empty icon={PhoneForwarded} title="No family call right now">Tap “Connect” above, or ask Claude: “connect me with {n}”.</Empty>}
        {past.length > 0 && (
          <div className="mt-4 divide-y divide-sand border-t border-sand pt-1">
            {past.map((b) => (
              <div key={b.bridgeId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[12.5px]">
                <span>{KIND[b.kind].icon}</span>
                <span className="min-w-0 flex-1 truncate font-semibold">{KIND[b.kind].label}<span className="font-normal text-muted"> · {b.legs.map((l) => `${l.who}: ${LEG[l.status].text}`).join(" · ")}</span></span>
                {b.claimedBy && <Badge tone="forest">{b.claimedBy} went</Badge>}
                <span className="text-muted">{timeAgo(b.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader icon={Bot} tone="navy" kicker="One call, several specialists · each with its own voice" title="KaiseHo's agent team" />
          <div className="grid gap-2.5 sm:grid-cols-2">
            {data.team.map((a) => (
              <div key={a.id} className="flex items-start gap-3 rounded-2xl bg-paper/70 p-3 ring-1 ring-sand">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-navy/10 text-lg">{{ saathi: "🙂", sehat: "🩺", chaukidar: "🛡️", munshi: "🧾", dukaan: "🏪", clinic: "🏥", setu: "🤝" }[a.id] ?? "🤖"}</span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-[13.5px] font-semibold">{a.name}<span className={cx("size-1.5 rounded-full", a.configured ? "bg-forest" : "bg-ink/25")} /></p>
                  <p className="text-[12px] leading-snug text-muted">{a.role}</p>
                  <p className="mt-0.5 text-[11px] text-muted/80">Voice: {a.voice}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <Languages className="size-4 text-navy" />
            {["English", "Hindi", "Kannada", "Tamil", "Telugu", "Marathi", "Bengali", "Gujarati", "Malayalam", "Punjabi"].map((l, i) => <span key={l} className={cx("rounded-full px-2 py-0.5 text-[11px] ring-1", i === 0 ? "bg-navy/10 ring-navy/30 font-semibold" : "bg-ink/[0.04] ring-sand")}>{l}{i === 0 ? " · default" : ""}</span>)}
          </div>
          <p className="mt-2 text-[11.5px] text-muted">Starts in English; switches the moment {n} speaks another language. The language carries over when Saathi hands the call to a specialist.</p>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader icon={PhoneIncoming} tone="teal" kicker="KaiseHo's number · picks up for anyone" title="Calls in" />
          {data.inbound.length ? (
            <div className="space-y-2">
              {data.inbound.map((c) => (
                <div key={c.callId} className="flex items-start gap-2.5 rounded-xl bg-paper/70 px-3 py-2 ring-1 ring-sand">
                  <span className="text-lg">{c.kind === "elder" ? "👵" : c.kind === "family" ? "👤" : c.kind === "vendor" ? "🏪" : "❔"}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold">{c.who}{c.kind === "elder" ? <span className="ml-1.5 text-[11px] font-normal text-forest">✓ check-in</span> : null}</p>
                    <p className="truncate text-[11.5px] text-muted">{c.summary ?? (c.seconds !== undefined && c.seconds < 10 ? "missed call: 'main theek hoon'" : "")}</p>
                  </div>
                  <span className="text-[11px] text-muted">{timeAgo(c.at)}</span>
                </div>
              ))}
            </div>
          ) : <Empty icon={Headset} title="No calls in yet">{n} can ring KaiseHo any time: a missed call means “main theek hoon”.</Empty>}
        </Card>
      </div>
    </div>
  );
}

/** Small header pill: "KaiseHo is on a call with her now · Join". */
export function LiveCallPill({ elderId }: { elderId: string }) {
  const { data } = useApi<LineData>(`/elders/${elderId}/line`);
  if (!data?.liveCall) return null;
  return <a href="/app/line" className="hidden items-center gap-1.5 rounded-full bg-forest/15 px-3 py-1.5 text-[12px] font-semibold text-forest ring-1 ring-forest/30 md:inline-flex"><Siren className="size-3.5" />On a call · Join</a>;
}

