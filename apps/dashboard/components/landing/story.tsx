"use client";
/**
 * "Amma's day": the landing page's pinned scroll story. One sticky stage (Amma's living room)
 * while the page scrolls through eight moments of her day; each moment pops the real product
 * around her (the call, medicines, wellbeing, an errand, Ravi's Telegram, a scam, an emergency).
 */
import { ArrowRight, BadgeCheck, Check, Flame, HeartPulse, Phone, PhoneCall, PhoneIncoming, Pill, Play, ShieldAlert, ShieldCheck, Siren, Store, Users } from "lucide-react";
import { AnimatePresence, motion, useMotionValueEvent, useScroll, useSpring, type MotionValue } from "motion/react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LogoMark } from "../AppShell";
import { cx } from "../ui";
import { AmmaRoom, type Face, type Pose } from "./amma";
import { Magnetic } from "./fx";

type Scene = { time: string; place: string; kicker: string; title: ReactNode; body: string; chips: string[]; pose: (phase: number) => Pose; face: (phase: number) => Face; ring?: (phase: number) => boolean };

const SCENES: Scene[] = [
  { time: "8:55 AM", place: "Mysuru", kicker: "For the people who raised you", title: <>Kaise ho, <span className="font-serif font-normal text-saffron italic">Amma?</span></>,
    body: "One warm AI phone call every morning, in her language, on any phone. Her medicines, her mood, her chores, the scam calls and the emergencies. Handled, and the whole family knows.",
    chips: ["Any keypad phone", "10 Indian languages", "She says yes first"], pose: () => "rest", face: () => "smile" },
  { time: "9:00 AM", place: "Mysuru", kicker: "The daily call", title: <>The phone rings. <span className="font-serif font-normal text-saffron italic">She picks up.</span></>,
    body: "No app, no smartphone, no password. KaiseHo calls her keypad phone at the time she chose, and talks the way she talks: Kannada, Hindi, English, or seven more.",
    chips: ["Her time, her language", "Says it's an AI helper"], pose: (f) => (f >= 1 ? "phone" : "rest"), face: (f) => (f >= 1 ? "listen" : "smile"), ring: (f) => f < 1 },
  { time: "9:01 AM", place: "Mysuru", kicker: "Medicines", title: <>Every medicine, <span className="font-serif font-normal text-saffron italic">by name.</span></>,
    body: "Not “did you take your tablets?” but “did you take your Metformin after breakfast?”. A missed dose gets one gentle follow-up call, and a refill is ordered before it runs out.",
    chips: ["Asked by name", "Refill before it runs out"], pose: () => "phone", face: (f) => (f === 1 ? "smile" : "listen") },
  { time: "9:02 AM", place: "Mysuru", kicker: "Wellbeing", title: <>How she <span className="font-serif font-normal text-saffron italic">really</span> is.</>,
    body: "Mood, sleep, her knee, the BP number she reads off the machine. KaiseHo learns her usual and tells you when this week is different. It never diagnoses.",
    chips: ["Wellbeing index", "Vitals by voice", "Doctor brief"], pose: () => "phone", face: () => "smile" },
  { time: "9:03 AM", place: "Mysuru", kicker: "Errands · Ho jayega", title: <>“The gas is running low.” <span className="font-serif font-normal text-saffron italic">Ho jayega.</span></>,
    body: "She mentions it once. KaiseHo asks Ravi for a one-tap OK, phones her own gas agency, books the cylinder and tells her the delivery day. It never pays and never shares more than the shop needs.",
    chips: ["Her saved shops only", "A person approves", "Never pays"], pose: () => "phone", face: (f) => (f === 0 ? "worried" : "smile") },
  { time: "9:04 AM", place: "Bengaluru", kicker: "The family", title: <>Ravi knows <span className="font-serif font-normal text-saffron italic">before his standup.</span></>,
    body: "One calm Telegram card for every sibling, 140 km away. “Go ahead” and the shop gets called. “I'll call her tonight” and nobody calls twice. Or ask Claude, through MCP.",
    chips: ["Telegram for everyone", "Family dashboard", "Claude via MCP"], pose: () => "rest", face: () => "smile" },
  { time: "11:30 AM", place: "Mysuru", kicker: "Scam Shield", title: <>A “CBI officer” calls <span className="font-serif font-normal text-saffron italic">about a parcel.</span></>,
    body: "Digital-arrest, KYC and OTP scams sound real and urgent. Chaukidar, KaiseHo's scam guard, talks her through it slowly, and her children know within a minute.",
    chips: ["Chaukidar scam guard", "Weekly safety quiz"], pose: (f) => (f >= 1 ? "phone" : "rest"), face: (f) => (f >= 1 && f < 3 ? "worried" : "smile"), ring: (f) => f < 1 },
  { time: "9:40 PM", place: "Mysuru", kicker: "Emergencies", title: <>If it&apos;s serious, <span className="font-serif font-normal text-saffron italic">every phone rings.</span></>,
    body: "Sehat Didi checks the warning signs, then rings Ravi, Priya, Kamala aunty next door and the hospital desk at the same moment. Press 1 if you're going. Press 2 to talk to her now.",
    chips: ["Ring-all in seconds", "Stroke check by phone", "Hospital desk"], pose: () => "chest", face: () => "pain" },
];
const N = SCENES.length;
const MINUTES = [535, 540, 541, 542, 543, 544, 690, 1300];

/* ---------- little building blocks ---------- */
const pop = { initial: { opacity: 0, y: 14, scale: 0.92, filter: "blur(6px)" }, animate: { opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }, exit: { opacity: 0, y: -8, scale: 0.97, filter: "blur(4px)" }, transition: { type: "spring" as const, stiffness: 260, damping: 24 } };

function Bubble({ who, children, sub, className }: { who: "kaiseho" | "amma" | "caller" | "chaukidar" | "sehat"; children: ReactNode; sub?: string; className?: string }) {
  const meta = {
    kaiseho: { name: "Saathi · KaiseHo", tone: "bg-raised border-sand", icon: <LogoMark size={22} /> },
    amma: { name: "Amma", tone: "bg-[#fff4e6] border-[#f3d7b4] text-[#2a1a10] dark:bg-[#33261b] dark:border-[#4a3626] dark:text-[#fbe9d6]", icon: null },
    caller: { name: "Unknown caller", tone: "bg-danger-soft border-danger/30", icon: <span className="grid size-[22px] place-items-center rounded-full bg-danger text-white"><PhoneIncoming className="size-3" /></span> },
    chaukidar: { name: "Chaukidar · scam guard", tone: "bg-raised border-good/40", icon: <span className="grid size-[22px] place-items-center rounded-full bg-good text-on-good"><ShieldCheck className="size-3" /></span> },
    sehat: { name: "Sehat Didi · health", tone: "bg-raised border-rose/40", icon: <span className="grid size-[22px] place-items-center rounded-full bg-rose text-white"><HeartPulse className="size-3" /></span> },
  }[who];
  return (
    <motion.div {...pop} className={cx("absolute max-w-[300px] rounded-[16px] border px-3.5 py-2.5 shadow-[var(--shadow-pop)]", meta.tone, who === "amma" ? "rounded-br-[5px]" : "rounded-bl-[5px]", className)}>
      <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold opacity-75">{meta.icon}{meta.name}</p>
      <p className={cx("leading-snug", who === "amma" ? "font-serif text-[18px] italic" : "text-[14px] font-medium")}>{children}</p>
      {sub && <p className="mt-1 text-[11.5px] opacity-65">{sub}</p>}
    </motion.div>
  );
}

function Pop({ children, className }: { children: ReactNode; className?: string }) {
  return <motion.div {...pop} className={cx("absolute w-[268px] rounded-[18px] border border-sand bg-raised p-3.5 text-ink shadow-[var(--shadow-pop)]", className)}>{children}</motion.div>;
}

function Wave({ live = true, color = "bg-good" }: { live?: boolean; color?: string }) {
  return <span className="flex h-4 items-center gap-[3px]">{[0, 1, 2, 3, 4].map((i) => <span key={i} className={cx("w-[3px] rounded-full", color, live && "wave-bar")} style={{ height: `${[8, 14, 10, 16, 7][i]}px`, animationDelay: `${i * 0.12}s` }} />)}</span>;
}

/* ---------- per-scene overlays ---------- */
function Overlays({ i, f }: { i: number; f: number }) {
  const AMMA = "top-[13%] right-[53%]";
  const AI = "top-[4%] left-[52%]";
  return (
    <AnimatePresence>
      {i === 0 && [
        <Pop key="0a" className="top-[6%] right-[4%] !w-auto"><p className="flex items-center gap-2 text-[13px] font-semibold"><span className="grid size-7 place-items-center rounded-full bg-saffron-soft text-saffron"><PhoneCall className="size-3.5" /></span>Daily call at 9:00 AM<span className="rounded-full bg-good-soft px-2 py-0.5 text-[11px] text-good">in 5 min</span></p></Pop>,
        <Pop key="0b" className="bottom-[7%] left-[4%] !w-auto"><p className="text-[12px] font-medium text-muted">She chose</p><p className="text-[14px] font-semibold">ಕನ್ನಡ · हिन्दी · English</p></Pop>,
      ]}

      {i === 1 && [
        <Pop key="1card" className="top-[34%] right-[3%]">
          <div className="flex items-center gap-3">
            <LogoMark size={36} />
            <div className="min-w-0 flex-1"><p className="text-[14px] font-semibold">KaiseHo</p><p className="text-[12px] text-muted">{f >= 1 ? "Connected · 00:0" + Math.min(9, f + 1) : "Daily check-in · ಕನ್ನಡ"}</p></div>
            {f >= 1 ? <Wave /> : <span className="relative grid size-9 place-items-center rounded-full bg-good text-white"><span className="absolute inset-0 animate-ping rounded-full bg-good/50" /><Phone className="relative size-4" /></span>}
          </div>
        </Pop>,
        f >= 2 && <Bubble key="1ai" who="kaiseho" className={AI}>Namaskara Amma! Raat ko neend kaisi aayi?</Bubble>,
        f >= 3 && <Bubble key="1am" who="amma" className={AMMA} sub="“Slept well, beta.”">Achhi neend aayi, beta.</Bubble>,
      ]}

      {i === 2 && [
        <Bubble key="2ai" who="kaiseho" className={AI}>Did you take your Metformin after breakfast?</Bubble>,
        f >= 1 && <Bubble key="2am" who="amma" className={AMMA} sub="“Yes, I took it.”">हाँ, ले ली।</Bubble>,
        f >= 2 && (
          <Pop key="2card" className="top-[46%] right-[3%]">
            <p className="mb-2 flex items-center gap-2 text-[12px] font-medium text-muted"><Pill className="size-3.5 text-teal" />Medicines today</p>
            {[["Metformin 500 mg", "Morning · after food", true], ["Metformin 500 mg", "Night · 9 PM", false]].map(([n, s, ok], k) => (
              <div key={k} className="flex items-center gap-2.5 border-t border-sand py-2 first:border-0">
                <motion.span initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 400, damping: 14, delay: 0.25 }} className={cx("grid size-6 place-items-center rounded-full", ok ? "bg-good text-on-good" : "bg-ink/[0.07] text-faint")}>{ok ? <Check className="size-3.5" strokeWidth={3} /> : <span className="size-1.5 rounded-full bg-current" />}</motion.span>
                <div className="min-w-0"><p className="text-[13px] font-semibold">{n as string}</p><p className="text-[11.5px] text-muted">{s as string}</p></div>
              </div>
            ))}
            <p className="mt-1 rounded-[10px] bg-teal-soft px-2.5 py-1.5 text-[11.5px] text-teal">8 tablets left · refill ordered for Thursday</p>
          </Pop>
        ),
      ]}

      {i === 3 && [
        <Bubble key="3ai" who="kaiseho" className={AI}>And the knee? Did you check your BP today?</Bubble>,
        f >= 1 && <Bubble key="3am" who="amma" className={AMMA} sub="“The knee is better. BP 130 by 82.”">Ghutna ab theek hai. BP 130, 82.</Bubble>,
        f >= 2 && (
          <Pop key="3card" className="top-[44%] right-[3%] !w-[290px]">
            <div className="flex items-center gap-3">
              <div className="relative grid size-16 place-items-center">
                <svg viewBox="0 0 64 64" className="absolute inset-0"><circle cx="32" cy="32" r="27" fill="none" stroke="var(--k-line)" strokeWidth="7" /><motion.circle cx="32" cy="32" r="27" fill="none" stroke="var(--k-c1)" strokeWidth="7" strokeLinecap="round" transform="rotate(-90 32 32)" initial={{ strokeDasharray: "0 170" }} animate={{ strokeDasharray: "134 170" }} transition={{ duration: 1.1 }} /></svg>
                <span className="text-[17px] font-semibold tabular">79</span>
              </div>
              <div><p className="text-[13.5px] font-semibold">Like her usual self</p><p className="text-[12px] text-muted">Wellbeing index today</p></div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-[10px] bg-paper-2 p-2"><p className="text-[11px] text-muted">Knee pain</p><p className="text-[14px] font-semibold">6 → 3<span className="text-[11px] font-medium text-good"> easing</span></p></div>
              <div className="rounded-[10px] bg-paper-2 p-2"><p className="text-[11px] text-muted">BP, by voice</p><p className="text-[14px] font-semibold tabular">130/82</p></div>
            </div>
          </Pop>
        ),
      ]}

      {i === 4 && [
        <Bubble key="4am" who="amma" className={AMMA} sub="“The gas is about to run out.”">Gas khatam hone wala hai, beta.</Bubble>,
        f >= 1 && <Bubble key="4ai" who="kaiseho" className={AI}>I&apos;ll ask Ravi and book it with Chamundi Gas.</Bubble>,
        f >= 2 && (
          <Pop key="4card" className="top-[46%] right-[3%]">
            <div className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-saffron-soft text-saffron"><Flame className="size-4" /></span>
              <div className="min-w-0"><p className="text-[13.5px] font-semibold">Gas cylinder refill</p><p className="text-[12px] text-muted">Chamundi Gas Agency · her shop</p></div>
            </div>
            <div className="mt-3 flex items-center gap-1.5 text-[11px]">
              {["Asked", "Ravi's OK", "Calling", "Booked"].map((s, k) => <span key={s} className={cx("flex-1 rounded-full py-1 text-center font-semibold", k === 0 ? "bg-good-soft text-good" : k === 1 ? "animate-pulse bg-saffron-soft text-saffron" : "bg-ink/[0.05] text-faint")}>{s}</span>)}
            </div>
            <p className="mt-2.5 text-[11.5px] text-muted">Shares only: her name, address, the order. Cash on delivery.</p>
          </Pop>
        ),
      ]}

      {i === 5 && <RaviPhone key="5" f={f} />}

      {i === 6 && [
        f < 1 && (
          <Pop key="6ring" className="top-[34%] right-[3%] !border-danger/40">
            <div className="flex items-center gap-3">
              <span className="relative grid size-9 place-items-center rounded-full bg-danger text-white"><span className="absolute inset-0 animate-ping rounded-full bg-danger/50" /><PhoneIncoming className="relative size-4" /></span>
              <div><p className="text-[14px] font-semibold">+91 9•••• ••210</p><p className="text-[12px] text-danger">Unknown · not in her contacts</p></div>
            </div>
          </Pop>
        ),
        f >= 1 && <Bubble key="6c" who="caller" className={AI}>This is CBI. Your parcel has drugs. Share the OTP to verify your Aadhaar, now.</Bubble>,
        f >= 2 && <Bubble key="6k" who="chaukidar" className="top-[38%] left-[52%]">Amma, put the phone down. Real police never ask for an OTP.</Bubble>,
        f >= 3 && (
          <Pop key="6card" className="bottom-[6%] left-[4%] !w-[300px]">
            <motion.div initial={{ rotate: -14, scale: 1.7, opacity: 0 }} animate={{ rotate: -8, scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 300, damping: 15 }} className="absolute -top-4 right-3 rounded-[8px] border-[3px] border-danger bg-raised px-2.5 py-0.5 text-[13px] font-black tracking-[0.14em] text-danger">STOPPED</motion.div>
            <p className="flex items-center gap-2 text-[13.5px] font-semibold"><ShieldAlert className="size-4 text-danger" />“Digital arrest” scam</p>
            <p className="mt-1 text-[12px] text-muted">She hung up. No OTP shared. Ravi and Priya were told at 11:31.</p>
          </Pop>
        ),
      ]}

      {i === 7 && [
        <Bubble key="7am" who="amma" className={AMMA} sub="“My chest hurts…”">Seene mein dard ho raha hai…</Bubble>,
        f >= 1 && <Bubble key="7s" who="sehat" className={AI}>Amma, stay seated. I&apos;m calling everyone right now.</Bubble>,
        f >= 2 && <RingAll key="7r" f={f} />,
      ]}
    </AnimatePresence>
  );
}

function RaviPhone({ f }: { f: number }) {
  return (
    <motion.div initial={{ x: "70%", opacity: 0, rotate: 6 }} animate={{ x: "0%", opacity: 1, rotate: 0 }} exit={{ x: "60%", opacity: 0 }} transition={{ type: "spring", stiffness: 120, damping: 20 }}
      className="absolute top-[5%] right-[4%] h-[90%] w-[300px] rounded-[34px] bg-[#111] p-[7px] shadow-[0_40px_80px_-30px_rgba(0,0,0,.7)]">
      <div className="flex h-full flex-col overflow-hidden rounded-[28px] bg-[#e9e3da] dark:bg-[#141210]">
        <div className="flex items-center gap-2.5 bg-[#f7f4ef] px-3.5 pt-4 pb-2.5 dark:bg-[#1e1b18]">
          <LogoMark size={28} live={false} />
          <div className="leading-tight"><p className="text-[13px] font-semibold text-[#1b1915] dark:text-[#f3f0ea]">KaiseHo · Amma</p><p className="text-[10.5px] text-[#6b655c] dark:text-[#a9a298]">Ravi, Priya, Aarav</p></div>
          <span className="ml-auto text-[10.5px] text-[#6b655c]">9:04</span>
        </div>
        <div className="flex flex-1 flex-col justify-end gap-2 p-2.5">
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 }} className="rounded-[14px] bg-white p-3 text-[#1b1915] shadow-sm dark:bg-[#24211e] dark:text-[#f3f0ea]">
            <p className="flex items-center gap-1.5 text-[12.5px] font-semibold"><BadgeCheck className="size-3.5 text-[#138a4a]" />Amma&apos;s check-in · 9:02 AM</p>
            <ul className="mt-1.5 space-y-0.5 text-[12px] text-[#4f4a43] dark:text-[#c8c1b6]">
              <li>● Slept well, in good spirits</li><li>● Metformin taken</li><li>● Knee 3/10, easing · BP 130/82</li>
              <li className="font-semibold text-[#c2470f] dark:text-[#ff9a5f]">● Gas is low: book with Chamundi Gas?</li>
            </ul>
            <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-[11.5px] font-semibold">
              <span className="relative overflow-hidden rounded-[9px] bg-[#f2671f] py-1.5 text-center text-[#1f0d02]">Go ahead{f === 1 && <motion.span initial={{ scale: 0, opacity: 0.6 }} animate={{ scale: 4, opacity: 0 }} transition={{ duration: 0.8 }} className="absolute top-1/2 left-1/2 size-6 -translate-1/2 rounded-full bg-white" />}</span>
              <span className="rounded-[9px] bg-[#efe9e1] py-1.5 text-center text-[#1b1915] dark:bg-[#2e2a26] dark:text-[#f3f0ea]">I&apos;ll call her</span>
            </div>
          </motion.div>
          {f >= 2 && (
            <motion.div initial={{ opacity: 0, y: 14, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} className="rounded-[14px] bg-white p-3 text-[#1b1915] shadow-sm dark:bg-[#24211e] dark:text-[#f3f0ea]">
              <p className="flex items-center gap-1.5 text-[12.5px] font-semibold"><Store className="size-3.5 text-[#0b7f91]" />Booked with Chamundi Gas</p>
              <p className="text-[12px] text-[#4f4a43] dark:text-[#c8c1b6]">Thursday, 10 AM–1 PM · ₹905 · ref 3920. Amma hears it in tomorrow&apos;s call.</p>
            </motion.div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

function RingAll({ f }: { f: number }) {
  const rows = [
    { who: "Ravi · son", where: "Bengaluru", done: "pressed 2 · talking to her", tone: "text-good" },
    { who: "Priya · daughter", where: "Pune", done: "pressed 1 · on her way", tone: "text-good" },
    { who: "Kamala aunty", where: "next door", done: "at her door in 2 min", tone: "text-good" },
    { who: "Apollo BGS desk", where: "hospital", done: "ambulance informed", tone: "text-teal" },
  ];
  return (
    <Pop className="top-[40%] right-[3%] !w-[300px] !border-danger/40">
      <p className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-danger"><Siren className="size-4" />Ringing everyone · 9:40 PM</p>
      {rows.map((r, k) => (
        <div key={r.who} className="flex items-center gap-2.5 border-t border-sand py-1.5 first:border-0">
          <span className={cx("relative grid size-7 shrink-0 place-items-center rounded-full", f >= 3 ? "bg-good-soft text-good" : "bg-danger-soft text-danger")}>
            {f < 3 && <span className="absolute inset-0 animate-ping rounded-full bg-danger/30" style={{ animationDelay: `${k * 0.2}s` }} />}
            {f >= 3 ? <Check className="size-3.5" strokeWidth={3} /> : <Phone className="relative size-3.5" />}
          </span>
          <div className="min-w-0 flex-1"><p className="truncate text-[12.5px] font-semibold">{r.who} <span className="font-normal text-muted">· {r.where}</span></p><p className={cx("text-[11.5px]", f >= 3 ? r.tone : "text-muted")}>{f >= 3 ? r.done : "ringing…"}</p></div>
        </div>
      ))}
    </Pop>
  );
}

/* ---------- the section ---------- */
export function AmmaStory() {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const p = useSpring(scrollYProgress, { stiffness: 140, damping: 30, mass: 0.4 });
  const [i, setI] = useState(0);
  const [f, setF] = useState(0);
  useMotionValueEvent(scrollYProgress, "change", (v) => setI(Math.min(N - 1, Math.max(0, Math.floor(v * N * 0.999)))));
  // Within a moment, the beats play on their own: ring → pick up → she speaks → the product reacts.
  useEffect(() => {
    setF(0);
    const ts = [900, 1900, 2900, 3900].map((ms, k) => setTimeout(() => setF(k + 1), ms));
    return () => ts.forEach(clearTimeout);
  }, [i]);
  const s = SCENES[i];
  const jump = (k: number) => {
    const el = ref.current; if (!el) return;
    const top = el.offsetTop + (el.offsetHeight - window.innerHeight) * ((k + 0.5) / N);
    const L = (window as unknown as { __lenis?: { scrollTo: (y: number, o?: object) => void } }).__lenis;
    if (L) L.scrollTo(top, { duration: 1.2 }); else window.scrollTo({ top, behavior: "smooth" });
  };

  return (
    <section ref={ref} id="story" className="relative" style={{ height: `${N * 92 + 30}vh` }}>
      <div className="sticky top-0 flex h-screen items-center overflow-hidden">
        <div className="mx-auto grid w-full max-w-[1280px] items-center gap-6 px-4 pt-16 sm:px-6 lg:grid-cols-[minmax(0,0.86fr)_minmax(0,1.14fr)] lg:gap-12 lg:pt-14">
          {/* words */}
          <div className="relative z-10 order-2 lg:order-1">
            <AnimatePresence mode="wait">
              <motion.div key={i} initial={{ opacity: 0, y: 18, filter: "blur(8px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -12, filter: "blur(6px)" }} transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}>
                <p className="flex items-center gap-2 text-[13px] font-medium text-muted">
                  {i > 0 && <span className="rounded-full bg-ink px-2 py-0.5 font-mono text-[11.5px] font-semibold text-cream">{s.time}</span>}
                  <span>{i === 0 ? s.kicker : `${s.place} · ${s.kicker}`}</span>
                </p>
                <h1 className={cx("mt-3 font-semibold tracking-[-0.045em] text-balance", i === 0 ? "text-[clamp(3rem,7.2vw,6.2rem)] leading-[0.95]" : "text-[clamp(2rem,4.2vw,3.5rem)] leading-[1.02]")}>{s.title}</h1>
                <p className="mt-4 max-w-[50ch] text-[clamp(15px,1.25vw,17.5px)] leading-relaxed text-muted">{s.body}</p>
                <div className="mt-5 hidden flex-wrap gap-2 sm:flex">{s.chips.map((c) => <span key={c} className="rounded-full border border-sand bg-paper px-3 py-1 text-[12.5px] font-medium">{c}</span>)}</div>
                {i === 0 && (
                  <div className="mt-7 flex flex-wrap items-center gap-3">
                    <Magnetic>
                      <Link href="/app" className="group flex h-12 items-center gap-2 rounded-[13px] bg-saffron px-6 text-[15px] font-semibold text-on-saffron shadow-[inset_0_1px_0_rgba(255,255,255,.35),0_12px_30px_-12px_var(--k-brand)] transition hover:gap-3">
                        Open the family app<ArrowRight className="size-4" />
                      </Link>
                    </Magnetic>
                    <button onClick={() => jump(1)} className="flex h-12 items-center gap-2.5 rounded-[13px] border border-sand-deep bg-paper px-5 text-[15px] font-semibold transition hover:bg-paper-2">
                      <span className="grid size-6 place-items-center rounded-full bg-ink text-cream"><Play className="size-2.5 fill-current" /></span>Watch her day
                    </button>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            {/* the day, as a rail */}
            <div className="mt-8 hidden sm:block">
              <div className="flex gap-1.5">
                {SCENES.map((sc, k) => (
                  <button key={k} onClick={() => jump(k)} className="group min-w-0 flex-1 text-left" aria-label={`Go to ${sc.time}`}>
                    <span className="block h-1 overflow-hidden rounded-full bg-ink/[0.09]"><motion.span className="block h-full rounded-full bg-saffron" initial={false} animate={{ width: k < i ? "100%" : k === i ? "60%" : "0%" }} transition={{ duration: 0.5 }} /></span>
                    <span className={cx("mt-1.5 block truncate font-mono text-[10.5px] transition", k === i ? "font-semibold text-ink" : "text-faint group-hover:text-muted")}>{sc.time.replace(" AM", "a").replace(" PM", "p")}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* stage */}
          <div className="order-1 lg:order-2">
            <Stage p={p} i={i} f={f} />
          </div>
        </div>
        {i === 0 && <ScrollCue />}
      </div>
    </section>
  );
}

function Stage({ p, i, f }: { p: MotionValue<number>; i: number; f: number }) {
  // The room is decorative and scroll-driven: draw it after mount so server HTML never disagrees with it.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Overlays are laid out on a fixed 680 × 595 canvas and scaled to the stage, so the composition
  // (bubbles beside her head, cards beside the sofa) is identical on a phone and on a projector.
  const box = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(1);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setK(e.contentRect.width / 680));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const s = SCENES[i];
  const pose = s.pose(f), face = s.face(f), ringing = s.ring?.(f) ?? false;
  const talking = (i === 1 && f === 3) || (i === 2 && f === 1) || (i === 3 && f === 1) || (i === 4 && f === 0) || i === 7 && f === 0;
  return (
    <motion.div ref={box} initial={{ opacity: 0, y: 30, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 1, ease: [0.2, 0.8, 0.2, 1] }}
      className="relative mx-auto aspect-[640/560] w-full max-w-[min(680px,calc((100vh-170px)*1.14))] overflow-hidden rounded-[28px] border border-sand shadow-[var(--shadow-lift)]">
      {mounted ? <AmmaRoom p={p} pose={pose} face={face} ringing={ringing} alarm={i === 7 && f >= 2} talking={talking} minutes={MINUTES[i]} /> : <div className="absolute inset-0 bg-[var(--st-wall)]" />}
      <motion.div className="pointer-events-none absolute inset-0 bg-black" animate={{ opacity: i === 5 ? 0.28 : 0 }} transition={{ duration: 0.5 }} />
      <div className="absolute top-3 left-3 z-10 flex origin-top-left items-center gap-2 rounded-full border border-white/40 bg-black/35 py-1 pr-3 pl-1.5 text-[12px] font-semibold text-white backdrop-blur-md" style={{ transform: `scale(${Math.max(0.75, k)})` }}>
        <span className="relative grid size-5 place-items-center rounded-full bg-white/20"><Users className="size-3" /></span>
        <AnimatePresence mode="wait"><motion.span key={s.time + s.place} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="tabular">{s.time} · {s.place}</motion.span></AnimatePresence>
      </div>
      <div className="absolute top-0 left-0 h-[595px] w-[680px] origin-top-left" style={{ transform: `scale(${k})` }}>
        <Overlays i={i} f={f} />
      </div>
    </motion.div>
  );
}

function ScrollCue() {
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.2 }} className="pointer-events-none absolute bottom-5 left-1/2 hidden -translate-x-1/2 flex-col items-center gap-2 text-[11.5px] font-medium text-muted lg:flex">
      Scroll through her day
      <span className="h-9 w-[1.5px] overflow-hidden rounded-full bg-ink/15"><span className="block h-3.5 w-full animate-[float_1.6s_ease-in-out_infinite] bg-saffron" /></span>
    </motion.div>
  );
}
