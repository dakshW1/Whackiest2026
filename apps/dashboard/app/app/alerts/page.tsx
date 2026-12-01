"use client";
import { Bell, Check, CheckCheck, HeartPulse, Info, MessageCircleHeart, PhoneOff, ShieldAlert, Siren } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Card, CardHeader, Empty, PageTitle, Segmented, StatRow, cx } from "@/components/ui";
import { post, type Alert } from "@/lib/api";
import { clock, timeAgo } from "@/lib/format";
import { useApi, useLive } from "@/lib/live";

const ICON: Record<string, typeof Bell> = { scam: ShieldAlert, emergency: Siren, no_answer: PhoneOff, message: MessageCircleHeart, low_mood: HeartPulse, missed_meds: HeartPulse, health_change: HeartPulse };
const FILTERS = [["open", "Needs action"], ["all", "Everything"], ["scam", "Scams"], ["emergency", "Emergencies"], ["message", "Messages"]] as const;
const ROUTES: [string, string, "neutral" | "saffron" | "danger"][] = [
  ["info", "On the dashboard and in the evening digest", "neutral"],
  ["watch", "Included in the daily summary", "saffron"],
  ["urgent", "Instant Telegram to Ravi (and Priya for scams)", "danger"],
  ["emergency", "Everyone, briefing calls and the neighbour", "danger"],
];

export default function AlertsPage() {
  const { data } = useApi<Alert[]>("/alerts");
  const { bump } = useLive();
  const [f, setF] = useState<(typeof FILTERS)[number][0]>("open");
  const all = data ?? [];
  const list = all.filter((a) => (f === "all" ? true : f === "open" ? a.status === "open" && a.severity !== "info" : a.type === f));
  const monthAgo = new Date(Date.now() - 30 * 86400_000).toISOString();
  const needAction = all.filter((a) => a.status === "open" && a.severity !== "info").length;

  return (
    <div className="space-y-6">
      <PageTitle kicker="Alerts & safety" title={<>Only what <span className="k-grad-text font-serif font-normal italic">needs you</span>.</>}
        sub="Every alert is routed by how serious it is: a quiet note on the dashboard, a line in the daily summary, an instant message, or every phone ringing." />
      <StatRow items={[
        { label: "Needs action", value: needAction, foot: needAction ? "tap “Acknowledge” when you're on it" : "all quiet right now", icon: Bell, tone: needAction ? "danger" : "forest" },
        { label: "Scam alerts · 30 days", value: all.filter((a) => a.type === "scam" && a.createdAt >= monthAgo).length, foot: "cyber-fraud helpline 1930", icon: ShieldAlert, tone: "saffron" },
        { label: "Emergencies · 30 days", value: all.filter((a) => a.type === "emergency" && a.createdAt >= monthAgo).length, foot: "every phone rings", icon: Siren, tone: "rose" },
        { label: "Handled", value: all.filter((a) => a.status !== "open").length, foot: `of ${all.length} alerts so far`, icon: CheckCheck, tone: "teal" },
      ]} />

      <div className="grid gap-5 lg:grid-cols-12">
        {/* the feed */}
        <div className="space-y-4 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold tracking-[-0.02em]">{FILTERS.find(([k]) => k === f)?.[1]}<span className="ml-2 text-[13px] font-normal text-muted">{list.length}</span></h2>
            <Segmented value={f} onChange={setF} options={FILTERS.map(([value, label]) => ({ value, label }))} />
          </div>
          {list.length === 0 ? <Card><Empty icon={Check} title="Nothing needs you right now">KaiseHo will alert you the moment something does.</Empty></Card> : list.map((a) => {
            const Icon = ICON[a.type] ?? Info;
            const hot = a.severity === "urgent" || a.severity === "emergency";
            return (
              <Card key={a.alertId} tone={hot && a.status === "open" ? "danger" : "paper"} className="animate-fade-up !p-5">
                <div className="flex flex-wrap items-start gap-4">
                  <span className={cx("grid size-11 shrink-0 place-items-center rounded-[14px]", hot ? "bg-danger text-white" : "bg-saffron-soft text-saffron")}><Icon className="size-5" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[15px] font-semibold">{a.title}</h3>
                      <Badge tone={hot ? "danger" : a.severity === "watch" ? "saffron" : "neutral"}>{a.severity}</Badge>
                      {a.status === "acked" && <Badge tone="forest"><Check className="size-3" />acknowledged</Badge>}
                    </div>
                    <p className="mt-1 text-[14.5px] leading-relaxed">{a.body}</p>
                    <p className="mt-2 text-xs text-muted">{clock(a.createdAt)} · {timeAgo(a.createdAt)} · sent via {a.notifiedVia.join(", ")}{a.type === "scam" && " · Cyber-fraud helpline 1930"}{a.type === "emergency" && " · Emergency 112"}</p>
                  </div>
                  {a.status === "open" && hot && <Button icon={Check} onClick={async () => { await post(`/alerts/${a.alertId}/ack`); bump(); }}>Acknowledge</Button>}
                </div>
              </Card>
            );
          })}
        </div>

        {/* how routing works */}
        <div className="lg:col-span-4">
          <Card className="lg:sticky lg:top-24">
            <CardHeader icon={ShieldAlert} tone="saffron" kicker="Routed by severity" title="Who hears what" />
            <ol className="space-y-3">
              {ROUTES.map(([s, d, t]) => (
                <li key={s} className="flex items-start gap-3 rounded-[14px] border border-sand bg-paper-2 p-3">
                  <Badge tone={t} className="mt-0.5 w-[78px] justify-center">{s}</Badge>
                  <p className="text-[12.5px] leading-snug text-muted">{d}</p>
                </li>
              ))}
            </ol>
            <p className="mt-4 text-[12px] text-faint">Helplines: Elderline 14567 · Cyber fraud 1930 · Emergency 112</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
