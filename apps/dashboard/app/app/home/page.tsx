"use client";
import { CalendarDays, FileText, FlaskConical, ReceiptIndianRupee } from "lucide-react";
import { BillsPanel, type AutomationsData } from "@/components/Automations";
import { HouseholdBoard } from "@/components/Household";
import { PageTitle, StatRow } from "@/components/ui";
import { useElder } from "@/lib/elder";
import { useApi, useLive } from "@/lib/live";

type HomeSummary = { hisaab: { month: string; total: number; lines: { paid?: unknown }[] }; services: unknown[]; labs: { due: boolean; booked: boolean }[]; fasts: { date: string; occasion?: string }[] };

export default function HouseholdPage() {
  const { elderId, n } = useElder();
  const { data } = useApi<HomeSummary>(`/elders/${elderId}/home`);
  const { data: auto, reload: reloadBills } = useApi<AutomationsData>(`/elders/${elderId}/automations`);
  const { bump } = useLive();
  const bills = auto?.bills;
  const month = data ? new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" }).format(new Date(`${data.hisaab.month}-01T00:00:00Z`)) : "";
  const fast = data?.fasts[0];
  return (
    <div className="space-y-6">
      <PageTitle kicker="Household · Ghar" title={<>Her home, <span className="k-grad-text font-serif font-normal italic">running smoothly</span>.</>}
        sub={`The maid, the milk, the newspaper, counted from ${n}'s own words, with the exact amount on pay day. Lab tests booked at home, and her doctor's plan for fasting days repeated word for word.`} />
      <StatRow items={[
        { label: `Hisaab · ${month || "this month"}`, value: data ? `₹${Math.round(data.hisaab.total).toLocaleString("en-IN")}` : "—", foot: data ? `${data.hisaab.lines.filter((l) => l.paid).length} of ${data.hisaab.lines.length} paid` : "", icon: ReceiptIndianRupee, tone: "saffron" },
        { label: "Bills due", value: bills ? `₹${bills.stats.dueTotal.toLocaleString("en-IN")}` : "—", foot: bills?.due[0] ? `${bills.due[0].dueLabel ?? "next"} · ${bills.due.length} bill${bills.due.length === 1 ? "" : "s"}` : "nothing due", icon: FileText, tone: bills?.due.some((b) => b.overdue) ? "danger" : "teal" },
        { label: "Lab tests due", value: data ? data.labs.filter((l) => l.due && !l.booked).length : "—", foot: data ? `${data.labs.filter((l) => l.booked).length} booked at home` : "", icon: FlaskConical, tone: "rose" },
        { label: "Next fasting day", value: fast ? <span className="text-[1.35rem]">{new Date(`${fast.date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span> : "—", foot: fast?.occasion ?? "her doctor's plan is ready", icon: CalendarDays, tone: "navy" },
      ]} />
      <HouseholdBoard elderId={elderId} n={n} />
      <section id="bills" className="scroll-mt-24">
        <h2 className="mb-3 text-[1.25rem] font-medium tracking-[-0.03em]">Bills</h2>
        {bills ? <BillsPanel data={bills} elderId={elderId} n={n} onDone={() => { reloadBills(); bump(); }} /> : null}
      </section>
    </div>
  );
}
