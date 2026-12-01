"use client";
import { PhoneCall, PhoneForwarded, PhoneIncoming, Users } from "lucide-react";
import { FamilyLineBoard } from "@/components/FamilyLine";
import { PageTitle, StatRow } from "@/components/ui";
import { useElder } from "@/lib/elder";
import { useApi } from "@/lib/live";

type LineSummary = { bridges: { createdAt: string; status: string }[]; inbound: unknown[]; liveCall: unknown | null; members: { hasPhone: boolean }[] };

export default function FamilyLinePage() {
  const { elderId, n } = useElder();
  const { data } = useApi<LineSummary>(`/elders/${elderId}/line`);
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString();
  return (
    <div className="space-y-6">
      <PageTitle kicker="Family line · Setu" title={<>One tap, and you're <span className="k-grad-text font-serif font-normal italic">talking to her</span>.</>}
        sub={`KaiseHo rings you, then ${n}, and joins you on one call. It works on any phone, no app needed. Join the call KaiseHo is having with her, ring the whole family at once, or start a story call with the grandchildren. In an emergency every phone rings: press 1 if you're going.`} />
      <StatRow items={[
        { label: "Right now", value: <span className="text-[1.35rem]">{data?.liveCall ? "On a call" : "Quiet"}</span>, foot: data?.liveCall ? "you can join her call" : `ready to connect ${n}`, icon: PhoneCall, tone: data?.liveCall ? "saffron" : "forest" },
        { label: "Family calls · 7 days", value: data ? data.bridges.filter((b) => b.createdAt >= weekAgo).length : "—", foot: "joined, family and story calls", icon: PhoneForwarded, tone: "saffron" },
        { label: "Calls in", value: data?.inbound.length ?? "—", foot: "she or the family rang KaiseHo", icon: PhoneIncoming, tone: "teal" },
        { label: "Reachable family", value: data ? data.members.filter((m) => m.hasPhone).length : "—", foot: "phones that ring in an emergency", icon: Users, tone: "navy" },
      ]} />
      <FamilyLineBoard elderId={elderId} n={n} />
    </div>
  );
}
