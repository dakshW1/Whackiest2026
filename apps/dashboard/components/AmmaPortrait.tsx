"use client";
import { useMotionValue } from "motion/react";
import { useEffect, useState } from "react";
import { useApi } from "@/lib/live";
import { AmmaRoom } from "./landing/amma";
import { cx } from "./ui";

/** Amma at home right now: on the phone during a call, her face follows how the day is going,
 *  and the room's light follows the time of day. `round` crops her into a profile circle. */
export function AmmaPortrait({ live, ring, round, className, zoom = 1.35, label = true, elderId }: { live: boolean; ring: "green" | "amber" | "red" | "grey"; round?: boolean; className?: string; zoom?: number; label?: boolean; /** Draws Appa when this parent's profile says male. */ elderId?: string | null }) {
  const { data: prof } = useApi<{ elder: { gender?: string } }>(elderId ? `/elders/${elderId}/profile` : null);
  const who = prof?.elder.gender === "male" ? "appa" : "amma";
  const [mounted, setMounted] = useState(false);
  const now = new Date(), h = now.getHours();
  const day = useMotionValue(h >= 19 || h < 6 ? 0.95 : h >= 11 ? 0.78 : 0.1);
  useEffect(() => setMounted(true), []);
  return (
    <div className={cx("relative aspect-square overflow-hidden bg-[var(--st-wall)]", round ? "rounded-full" : "rounded-[22px]", className)}>
      {mounted && (
        <div className="absolute inset-0" style={{ transform: `scale(${zoom})`, transformOrigin: round ? "50% 36%" : "50% 42%" }}>
          <AmmaRoom p={day} pose={live ? "phone" : "rest"} face={ring === "red" ? "worried" : ring === "amber" ? "listen" : "smile"} ringing={false} alarm={false} talking={live} minutes={h * 60 + now.getMinutes()} fit="xMidYMid slice" who={who} />
        </div>
      )}
      {label && !round && (
        <span className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">
          <span className={cx("size-1.5 rounded-full", live ? "animate-pulse bg-saffron" : ring === "red" ? "bg-danger" : ring === "amber" ? "bg-warn" : "bg-good")} />{live ? "On a call" : "At home"}
        </span>
      )}
    </div>
  );
}
