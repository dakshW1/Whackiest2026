"use client";
import { HouseholdBoard } from "@/components/Household";
import { PageTitle } from "@/components/ui";
import { useElder } from "@/lib/elder";

export default function HouseholdPage() {
  const { elderId, n } = useElder();
  return (
    <div className="space-y-5">
      <PageTitle kicker="Household · Ghar" title={<>Her home, <span className="k-grad-text font-serif font-normal italic">running smoothly</span>.</>}
        sub={`The maid, the milk, the newspaper, counted from ${n}'s own words, with the exact amount on pay day. Lab tests booked at home, and her doctor's plan for fasting days repeated word for word.`} />
      <HouseholdBoard elderId={elderId} n={n} />
    </div>
  );
}
