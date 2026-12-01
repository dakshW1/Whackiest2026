"use client";
import type { Message, Need } from "@kaiseho/shared";
import { Flame, MessageSquareText, ShoppingBasket, Users } from "lucide-react";
import { RotaCard, VoiceNoteCard } from "@/components/Insight";
import { ReadbackCard } from "@/components/LifeCards";
import { MembersCard, MessagesPanel, NeedsBoard } from "@/components/Panels";
import { PageTitle, StatRow } from "@/components/ui";
import { useElder } from "@/lib/elder";
import { useApi } from "@/lib/live";

export default function FamilyPage() {
  const { elderId, n } = useElder();
  const { data: needs } = useApi<{ needs: Need[]; gas: { daysLeft: number } | null }>(`/elders/${elderId}/needs`);
  const { data: msgs } = useApi<Message[]>(`/elders/${elderId}/messages`);
  const { data: ov } = useApi<{ members: { telegramLinked: boolean }[] }>("/family/overview");
  const list = needs?.needs ?? [];
  const waitingMsgs = (msgs ?? []).filter((m) => m.direction === "to_elder" && !m.delivered).length;
  const members = ov?.members ?? [];
  return (
    <div className="space-y-6">
      <PageTitle kicker="The family" title={<>Everyone on the <span className="k-grad-text font-serif font-normal italic">same page</span>.</>} sub={`Who's buying the gas, whose turn it is to call, and what ${n} hears about each of you. Shared by every sibling, on the web and on Telegram.`} />
      <StatRow items={[
        { label: "Open needs", value: list.filter((x) => x.status === "open").length, foot: `${list.filter((x) => x.status === "claimed").length} claimed by family`, icon: ShoppingBasket, tone: "saffron" },
        { label: "Gas cylinder", value: needs?.gas ? <>{needs.gas.daysLeft}<span className="text-[1rem] text-muted"> days</span></> : "—", foot: "until it likely runs out", icon: Flame, tone: "rose" },
        { label: `Messages for ${n}`, value: waitingMsgs, foot: "she hears them in her next call", icon: MessageSquareText, tone: "teal" },
        { label: "Family circle", value: members.length, foot: `${members.filter((m) => m.telegramLinked).length} on Telegram`, icon: Users, tone: "navy" },
      ]} />
      <NeedsBoard elderId={elderId} name={n} />
      <div className="grid gap-5 lg:grid-cols-12">
        <section id="messages" className="scroll-mt-24 lg:col-span-7"><MessagesPanel elderId={elderId} name={n} /></section>
        <div className="space-y-5 lg:col-span-5"><RotaCard elderId={elderId} name={n} /><VoiceNoteCard elderId={elderId} name={n} /></div>
      </div>
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7"><ReadbackCard elderId={elderId} name={n} /></div>
        <div className="lg:col-span-5"><MembersCard name={n} /></div>
      </div>
    </div>
  );
}
