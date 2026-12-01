"use client";
import { AutomationsBoard } from "@/components/Automations";
import { PageTitle } from "@/components/ui";
import { useElder } from "@/lib/elder";

export default function AutomationsPage() {
  const { elderId, n } = useElder();
  return (
    <div className="space-y-5">
      <PageTitle kicker="Automations · apne aap" title={<>The little things, <span className="k-grad-text font-serif font-normal italic">handled for her</span>.</>}
        sub={`A heatwave warning in ${n}'s call, a doctor brief the night before, bills that remind you, a neighbour who knocks when she misses calls. You switch each one on, see exactly what it shares, and can try any of them safely.`} />
      <AutomationsBoard elderId={elderId} n={n} />
    </div>
  );
}
