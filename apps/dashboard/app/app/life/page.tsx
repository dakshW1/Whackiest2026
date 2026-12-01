"use client";
import { BellRing, CalendarHeart, FileCheck2, PartyPopper } from "lucide-react";
import { OccasionsCard, PensionCard, RemindersCard } from "@/components/LifeCards";
import { PageTitle, StatRow } from "@/components/ui";
import { useElder } from "@/lib/elder";
import { useApi } from "@/lib/live";

type Occ = { upcoming: { title: string; daysAway: number; source: string }[] };
type Pension = { applicable: boolean; status: string; window: { open: boolean; daysLeft: number } };

export default function LifePage() {
  const { elderId, n } = useElder();
  const { data: rem } = useApi<{ reminders: unknown[] }>(`/elders/${elderId}/reminders`);
  const { data: occ } = useApi<Occ>(`/elders/${elderId}/occasions?days=60`);
  const { data: pen } = useApi<Pension>(`/elders/${elderId}/pension`);
  const next = occ?.upcoming[0];
  const festivals = (occ?.upcoming ?? []).filter((o) => o.source === "festival").length;
  const penWord = !pen ? "—" : !pen.applicable ? "Not needed" : pen.status === "done" ? "Done" : pen.window.open ? `${pen.window.daysLeft} days` : "Not yet";
  return (
    <div className="space-y-6">
      <PageTitle kicker="Life admin" title={<>The little things that <span className="k-grad-text font-serif font-normal italic">matter</span>.</>} sub={`Reminder calls, birthdays and festivals, and the pension life certificate every November. Set by the family, or by ${n} herself by voice.`} />
      <StatRow items={[
        { label: "Reminder calls", value: rem?.reminders.length ?? "—", foot: "set by voice or by family", icon: BellRing, tone: "saffron" },
        { label: "Next occasion", value: next ? <span className="text-[1.25rem]">{next.title}</span> : "—", foot: next ? (next.daysAway === 0 ? "today" : `in ${next.daysAway} day${next.daysAway === 1 ? "" : "s"}`) : "nothing in 60 days", icon: PartyPopper, tone: "rose" },
        { label: "Festivals · 60 days", value: festivals, foot: "greetings in her call", icon: CalendarHeart, tone: "teal" },
        { label: "Life certificate", value: <span className="text-[1.35rem]">{penWord}</span>, foot: pen?.window.open && pen.status !== "done" ? "left in the November window" : "Jeevan Pramaan", icon: FileCheck2, tone: pen?.status === "done" ? "forest" : "navy" },
      ]} />
      <div className="grid gap-5 lg:grid-cols-3">
        <RemindersCard elderId={elderId} name={n} />
        <OccasionsCard elderId={elderId} name={n} />
        <PensionCard elderId={elderId} name={n} />
      </div>
    </div>
  );
}
