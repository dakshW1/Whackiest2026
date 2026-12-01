"use client";
/**
 * One icon language instead of emoji: each concept maps to a Lucide glyph on a tinted tile,
 * so lists read the same in light and dark mode and on every OS.
 */
import {
  Bell, Bike, BookHeart, BookOpen, Bot, Building2, CalendarDays, Car, CloudRain, CloudLightning, Croissant, Flame, FlaskConical, Gift, HandHeart, Handshake, HeartPulse, Home,
  Hospital, Landmark, Mail, Megaphone, Milk, Newspaper, Package, PartyPopper, Phone, PhoneCall, Pill, ReceiptIndianRupee, ShieldCheck, ShieldAlert, ShoppingBasket, Siren, Smile,
  Snowflake, Sparkles, SprayCan, Store, Sun, ThermometerSun, User, UserRound, Users, Wind, Wrench, Baby, Flower2, Clock, type LucideIcon,
} from "lucide-react";
import { cx } from "./ui";

type Hue = "brand" | "teal" | "violet" | "rose" | "good" | "warn" | "danger" | "neutral";
const MAP: Record<string, [LucideIcon, Hue]> = {
  // household needs
  groceries: [ShoppingBasket, "good"], medicine: [Pill, "teal"], gas: [Flame, "brand"], household: [SprayCan, "violet"], repair: [Wrench, "violet"], other: [Package, "neutral"],
  // household services
  maid: [Sparkles, "teal"], cook: [Croissant, "brand"], milk: [Milk, "neutral"], newspaper: [Newspaper, "neutral"], driver: [Car, "warn"], watchman: [ShieldCheck, "violet"],
  // advisories
  heat: [ThermometerSun, "danger"], storm: [CloudLightning, "violet"], rain: [CloudRain, "teal"], cold: [Snowflake, "teal"], air: [Wind, "warn"], advisory: [Megaphone, "brand"],
  // documents & plans
  bill: [ReceiptIndianRupee, "brand"], pension: [Landmark, "violet"], delivery: [Package, "teal"], scam: [ShieldAlert, "danger"], doc: [Mail, "neutral"],
  call: [Phone, "teal"], trip: [Bike, "warn"], event: [PartyPopper, "rose"], visit: [Home, "good"], plan: [CalendarDays, "violet"], reminder: [Clock, "brand"],
  festival: [Sun, "brand"], anniversary: [Flower2, "rose"], birthday: [Gift, "rose"],
  // family line
  connect: [Handshake, "teal"], join_live: [PhoneCall, "brand"], emergency: [Siren, "danger"], parivaar: [Users, "violet"], kahani: [BookOpen, "rose"],
  shop: [Store, "teal"], elder: [UserRound, "brand"], family: [User, "teal"], neighbour: [Building2, "violet"], grandchild: [Baby, "rose"], hospital: [Hospital, "danger"], vendor: [Store, "neutral"],
  // agents
  saathi: [Smile, "brand"], sehat: [HeartPulse, "rose"], chaukidar: [ShieldCheck, "good"], munshi: [ReceiptIndianRupee, "warn"], dukaan: [Store, "teal"], clinic: [Hospital, "violet"], setu: [Handshake, "teal"], bot: [Bot, "violet"],
  story: [BookHeart, "rose"], care: [HandHeart, "rose"], notify: [Bell, "brand"],
};
const HUE: Record<Hue, string> = {
  brand: "bg-saffron-soft text-saffron", teal: "bg-teal-soft text-teal", violet: "bg-violet-soft text-violet", rose: "bg-rose-soft text-rose",
  good: "bg-good-soft text-good", warn: "bg-warn-soft text-warn", danger: "bg-danger-soft text-danger", neutral: "bg-ink/[0.06] text-muted",
};

export function glyphOf(name: string): LucideIcon { return (MAP[name] ?? MAP.other)[0]; }

/** Tinted icon tile. `inline` renders only the coloured glyph at text size. */
export function Glyph({ name, size = "md", inline, className }: { name: string; size?: "xs" | "sm" | "md" | "lg" | "xl"; inline?: boolean; className?: string }) {
  const [Icon, hue] = MAP[name] ?? MAP.other;
  if (inline) return <Icon className={cx("inline size-[1.05em] -translate-y-px", HUE[hue].split(" ")[1], className)} strokeWidth={2.2} aria-hidden />;
  const box = { xs: "size-6 rounded-[7px]", sm: "size-7 rounded-[8px]", md: "size-9 rounded-[11px]", lg: "size-11 rounded-[13px]", xl: "size-14 rounded-[16px]" }[size];
  const ico = { xs: "size-3", sm: "size-3.5", md: "size-[17px]", lg: "size-5", xl: "size-6" }[size];
  return <span className={cx("grid shrink-0 place-items-center", box, HUE[hue], className)} aria-hidden><Icon className={ico} strokeWidth={2.1} /></span>;
}
