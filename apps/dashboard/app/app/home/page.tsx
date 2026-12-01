"use client";
import { CalendarDays, FlaskConical, ReceiptIndianRupee, Users } from "lucide-react";
import { HouseholdBoard } from "@/components/Household";
import { PageTitle, StatRow } from "@/components/ui";
import { useElder } from "@/lib/elder";
import { useApi } from "@/lib/live";

type HomeSummary = { hisaab: { month: string; total: number; lines: { paid?: unknown }[] }; services: unknown[]; labs: { due: boolean; booked: boolean }[]; fasts: { date: string; occasion?: string }[] };

export default function HouseholdPage() {
  const { elderId, n } = useElder();
  const { data } = useApi<HomeSummary>(`/elders/${elderId}/home`);
  const month = data ? new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" }).format(new Date(`${data.hisaab.month}-01T00:00:00Z`)) : "";
  const fast = data?.fasts[0];
  return (
    <div className="space-y-6">
      <PageTitle kicker="Household · Ghar" title={<>Her home, <span className="k-grad-text font-serif font-normal italic">running smoothly</span>.</>}
        sub={`The maid, the milk, the newspaper, counted from ${n}'s own words, with the exact amount on pay day. Lab tests booked at home, and her doctor's plan for fasting days repeated word for word.`} />
      <StatRow items={[
        { label: `Hisaab · ${month || "this month"}`, value: data ? `₹${Math.round(data.hisaab.total).toLocaleString("en-IN")}` : "—", foot: data ? `${data.hisaab.lines.filter((l) => l.paid).length} of ${data.hisaab.lines.length} paid` : "", icon: ReceiptIndianRupee, tone: "saffron" },
        { label: "Home services", value: data?.services.length ?? "—", foot: "maid, milk, paper and more", icon: Users, tone: "teal" },
        { label: "Lab tests due", value: data ? data.labs.filter((l) => l.due && !l.booked).length : "—", foot: data ? `${data.labs.filter((l) => l.booked).length} booked at home` : "", icon: FlaskConical, tone: "rose" },
        { label: "Next fasting day", value: fast ? <span className="text-[1.35rem]">{new Date(`${fast.date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span> : "—", foot: fast?.occasion ?? "her doctor's plan is ready", icon: CalendarDays, tone: "navy" },
      ]} />
      <HouseholdBoard elderId={elderId} n={n} />
    </div>
  );
}
