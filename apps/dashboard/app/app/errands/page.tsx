"use client";
import { ErrandsBoard } from "@/components/Errands";
import { useElder } from "@/lib/elder";

/** Errands: the board carries its own banner (one sentence, one button), so no separate page title. */
export default function ErrandsPage() {
  const { elderId, n } = useElder();
  return <ErrandsBoard elderId={elderId} n={n} />;
}
