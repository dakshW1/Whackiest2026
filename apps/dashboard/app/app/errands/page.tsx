"use client";
import { ErrandsBoard } from "@/components/Errands";
import { PageTitle } from "@/components/ui";
import { useElder } from "@/lib/elder";

export default function ErrandsPage() {
  const { elderId, n } = useElder();
  return (
    <div className="space-y-5">
      <PageTitle kicker="Errands · Ho Jayega" title={<>Her chores, <span className="k-grad-text font-serif font-normal italic">handled by phone</span>.</>}
        sub={`KaiseHo phones ${n}'s own gas agency, chemist and kirana, books what she needs, and tells her the date in her next call. You approve with one tap; it never pays and shares only what the shop needs.`} />
      <ErrandsBoard elderId={elderId} n={n} />
    </div>
  );
}
