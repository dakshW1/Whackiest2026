"use client";
import { FamilyLineBoard } from "@/components/FamilyLine";
import { PageTitle } from "@/components/ui";
import { useElder } from "@/lib/elder";

export default function FamilyLinePage() {
  const { elderId, n } = useElder();
  return (
    <div className="space-y-5">
      <PageTitle kicker="Family line · Setu" title={<>One tap, and you're <span className="k-grad-text font-serif font-normal italic">talking to her</span>.</>}
        sub={`KaiseHo rings you, then ${n}, and joins you on one call. It works on any phone, no app needed. Join the call KaiseHo is having with her, ring the whole family at once, or start a story call with the grandchildren. In an emergency every phone rings: press 1 if you're going.`} />
      <FamilyLineBoard elderId={elderId} n={n} />
    </div>
  );
}
