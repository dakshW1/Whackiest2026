"use client";
/**
 * Sky hero (design reference: a bright sky, a centred headline and a 3D "barrel" of cards).
 * KaiseHo twist: the sky stretches between Ravi's city and Amma's home, a call arc travels between
 * them, kites drift, and at night (dark theme) it becomes a dusk sky with lit windows.
 * The barrel turns through every feature; drag it, use the arrows, or click a card.
 */
import {
  ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Brain, Camera, FileText, HeartPulse, Languages, Phone,
  PhoneForwarded, Pill, ReceiptIndianRupee, ShieldCheck, Siren, Sparkles, Store, type LucideIcon,
} from "lucide-react";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue } from "motion/react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LogoMark, ThemeToggle } from "@/components/AppShell";
import { cx } from "@/components/ui";
import { AmmaRoom, type Face, type Pose } from "./amma";
import { CyclingWord, Reveal } from "./fx";

/* ------------------------------------------------------------------ nav */
export type Parent = "amma" | "appa";
export function SkyNav({ parent, onParent }: { parent?: Parent; onParent?: (p: Parent) => void }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const f = () => setScrolled(window.scrollY > window.innerHeight * 0.55);
    f(); window.addEventListener("scroll", f, { passive: true });
    return () => window.removeEventListener("scroll", f);
  }, []);
  const links: [string, string][] = [["#features", "Features"], ["#about", "Why KaiseHo"], ["#claude", "For Claude"], ["#trust", "Trust"]];
  return (
    <header className="fixed inset-x-0 top-0 z-50 flex justify-center px-4 pt-4 sm:px-6">
      <nav className={cx(
        "flex w-full items-center justify-between gap-4 rounded-[18px] px-3 py-2 transition-all duration-500 sm:px-4",
        scrolled ? "k-frost max-w-[1040px] text-ink shadow-[var(--shadow-lift)]" : "max-w-[1320px] text-ink",
      )}>
        <Link href="/" className="flex items-center gap-2.5">
          <LogoMark size={30} />
          <span className="text-[19px] font-semibold tracking-[-0.03em]">KaiseHo</span>
        </Link>
        <div className="hidden items-center gap-1 md:flex">
          {links.map(([h, l]) => (
            <a key={h} href={h} className={cx("rounded-full px-3.5 py-1.5 font-mono text-[11.5px] tracking-[0.14em] uppercase transition", "text-muted hover:bg-ink/[0.06] hover:text-ink")}>{l}</a>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {onParent && (
            <div className="hidden items-center rounded-full border border-[var(--k-line-strong)] bg-paper/70 p-1 backdrop-blur sm:flex" role="radiogroup" aria-label="Show Amma or Appa">
              {(["amma", "appa"] as const).map((x) => (
                <button key={x} role="radio" aria-checked={parent === x} onClick={() => onParent(x)}
                  className={cx("rounded-full px-3 py-1 text-[12px] font-semibold transition", parent === x ? "bg-saffron text-on-saffron shadow-sm" : "text-muted hover:text-ink")}>
                  {x === "amma" ? "Amma" : "Appa"}
                </button>
              ))}
            </div>
          )}
          <ThemeToggle />
          <Link href="/app" className="sky-cta group flex h-10 items-center gap-2 rounded-full pr-1.5 pl-4 font-mono text-[11.5px] font-semibold tracking-[0.12em] uppercase">
            Open app
            <span className="grid size-7 place-items-center rounded-full bg-[#14130f] text-white transition group-hover:rotate-45"><ArrowUpRight className="size-3.5" /></span>
          </Link>
        </div>
      </nav>
    </header>
  );
}

/* ------------------------------------------------------------------ the features on the barrel */
// Tiles follow the site's warm theme: paper surfaces, hairline borders, one saffron accent, serif for her words.
type Feature = { id: string; title: string; line: string; icon: LucideIcon; variant: "paper" | "ink" | "warm"; visual: ReactNode };

const Row = ({ l, r, ok }: { l: string; r: string; ok?: boolean }) => (
  <div className="flex items-center justify-between border-t border-sand py-1.5 text-[10.5px] first:border-0">
    <span className="font-medium">{l}</span><span className={ok ? "font-semibold text-good" : "text-faint"}>{r}</span>
  </div>
);
const Label = ({ children }: { children: ReactNode }) => <p className="font-mono text-[9.5px] tracking-[0.12em] uppercase opacity-55">{children}</p>;
const Avatars = ({ size = "size-8" }: { size?: string }) => (
  <div className="flex -space-x-2">
    {[["R", "bg-saffron-soft text-saffron"], ["P", "bg-teal-soft text-teal"], ["A", "bg-violet-soft text-violet"]].map(([x, t]) => (
      <span key={x} className={cx("grid place-items-center rounded-full border-2 border-paper font-serif text-[15px] italic", size, t)}>{x}</span>
    ))}
  </div>
);

const FEATURES: Feature[] = [
  { id: "call", title: "One call a day", line: "A warm 2–3 minute AI call every morning, at the time she chose, on any keypad phone.", icon: Phone, variant: "paper",
    visual: <div><Label>9:00 AM · Mysuru</Label><p className="mt-1 font-serif text-[17px] leading-tight italic">Calling Amma…</p><div className="mt-3 flex h-7 items-center gap-[3px]">{Array.from({ length: 18 }).map((_, k) => <span key={k} className="sky-wave w-[3px] rounded-full bg-saffron" style={{ height: `${30 + ((k * 37) % 70)}%`, animationDelay: `${(k % 6) * 0.12}s` }} />)}</div></div> },
  { id: "meds", title: "Medicines, by name", line: "Each dose asked by name and slot. A missed critical dose gets one gentle follow-up call.", icon: Pill, variant: "paper",
    visual: <div><Row l="Metformin 500" r="✓ taken" ok /><Row l="Telmisartan 40" r="✓ taken" ok /><Row l="Atorvastatin" r="9 PM" /></div> },
  { id: "scam", title: "Scam Shield", line: "Digital-arrest, KYC and OTP scams spotted in her own words. The family hears in seconds.", icon: ShieldCheck, variant: "ink",
    visual: <div><Label>She said</Label><p className="mt-1 font-serif text-[15px] leading-snug italic">“A CBI officer says my parcel has drugs…”</p><span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#ff7a7a]/40 px-2.5 py-1 text-[10.5px] font-semibold text-[#ff9a9a]"><span className="size-1.5 rounded-full bg-[#ff7a7a]" />Likely scam · 0.95</span></div> },
  { id: "wellbeing", title: "Wellbeing index", line: "Mood, sleep, comfort and company, compared only with her own usual. Never a diagnosis.", icon: HeartPulse, variant: "paper",
    visual: <div><div className="flex items-end justify-between"><p className="text-[28px] leading-none font-normal tracking-[-0.05em]">79</p><p className="text-[10px] font-semibold text-good">+13 vs usual</p></div><svg viewBox="0 0 120 36" className="mt-2 h-9 w-full"><path d="M0 28 L15 24 L30 26 L45 17 L60 20 L75 11 L90 14 L105 7 L120 5" fill="none" stroke="var(--k-brand)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /><circle cx="120" cy="5" r="2.6" fill="var(--k-brand)" /></svg></div> },
  { id: "family", title: "Family line", line: "Join her daily call live, or ring the whole family onto one call. Any phone, no app.", icon: PhoneForwarded, variant: "warm",
    visual: <div><Avatars /><p className="mt-3 text-[12px] font-semibold">Ravi joined the call</p><p className="font-serif text-[13px] italic opacity-70">“Amma, I’m here.”</p></div> },
  { id: "emergency", title: "Emergency ring-all", line: "“My chest hurts” rings every child and the neighbour, again and again until someone answers.", icon: Siren, variant: "paper",
    visual: <div><span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-danger"><span className="size-1.5 animate-pulse rounded-full bg-danger" />Ringing family</span><div className="mt-1.5"><Row l="Ravi" r="pressed 1 ✓" ok /><Row l="Suresh, next door" r="on the way" /></div></div> },
  { id: "errands", title: "Errands by phone", line: "Her gas agency, chemist and electrician, called by KaiseHo after one family tap.", icon: Store, variant: "paper",
    visual: <div><Label>Chamundi Gas</Label><p className="mt-1 font-serif text-[17px] leading-tight italic">Cylinder booked</p><div className="mt-2"><Row l="Approved by" r="Ravi ✓" ok /><Row l="Delivery" r="Thursday" /></div></div> },
  { id: "story", title: "Her story book", line: "Once a week she tells a story from her life. It becomes a chapter her grandchildren keep.", icon: BookOpen, variant: "warm",
    visual: <div><Label>Chapter 7 · 1968</Label><p className="mt-1.5 font-serif text-[14.5px] leading-snug italic">“We had bisi bele bath for four hundred people, cooked through the night.”</p></div> },
  { id: "languages", title: "Her language", line: "Kannada, Hindi, Tamil and seven more. If she switches mid-sentence, KaiseHo follows.", icon: Languages, variant: "paper",
    visual: <div className="grid h-[72px] place-items-center"><CyclingWord words={["ಹೇಗಿದ್ದೀರಾ?", "कैसे हो?", "எப்படி இருக்கீங்க?", "ఎలా ఉన్నారు?", "How are you?"]} every={1600} className="font-serif text-[24px] text-saffron italic" /></div> },
  { id: "claude", title: "Ask Claude about Amma", line: "The same MCP server answers her phone call and your Claude: “How was Amma this week?”", icon: Sparkles, variant: "ink",
    visual: <div className="space-y-1.5"><p className="ml-auto w-fit rounded-[10px] rounded-br-[3px] bg-on-inverse px-2.5 py-1.5 text-[10.5px] text-inverse">How was Amma this week?</p><p className="w-fit rounded-[10px] rounded-bl-[3px] border border-on-inverse/15 px-2.5 py-1.5 text-[10.5px]">Good week: 11 of 12 doses, knee easing.</p></div> },
  { id: "doctor", title: "Doctor brief", line: "Two weeks of readings, doses and symptoms on one printable page for her doctor.", icon: FileText, variant: "paper",
    visual: <div><Label>For Dr. Rao · 2 weeks</Label><div className="mt-2 space-y-1.5">{[92, 70, 84].map((w, k) => <div key={k} className="h-1.5 rounded-full bg-ink/[0.07]"><div className="h-1.5 rounded-full bg-saffron" style={{ width: `${w}%`, opacity: 1 - k * 0.25 }} /></div>)}</div><p className="mt-2 text-[10.5px] font-semibold">BP 132/84 · sugar 116</p></div> },
  { id: "rx", title: "Prescription photo", line: "Snap the prescription; the family confirms each line and her schedule is ready.", icon: Camera, variant: "paper",
    visual: <div><Label>3 medicines found</Label><div className="mt-1.5"><Row l="Amlodipine 5" r="confirm" /><Row l="Metformin 500" r="✓" ok /><Row l="Vitamin D3" r="✓" ok /></div></div> },
  { id: "mind", title: "Mind gym", line: "Three-word recall and naming games, compared only with her own usual.", icon: Brain, variant: "paper",
    visual: <div><Label>Today’s words</Label><div className="mt-2 flex flex-wrap gap-1.5">{["mango", "temple", "rain"].map((w) => <span key={w} className="rounded-full border border-sand px-2 py-0.5 font-serif text-[12.5px] italic">{w}</span>)}</div><p className="mt-2.5 text-[11.5px] font-semibold text-good">Recalled 3 of 3</p></div> },
  { id: "hisaab", title: "Household hisaab", line: "The maid’s days, the milkman’s count and the bills, totalled each month and settled in one tap.", icon: ReceiptIndianRupee, variant: "paper",
    visual: <div><Row l="Milk · 28 days" r="₹1,680" /><Row l="Maid · 26 days" r="₹4,000" /><Row l="Settled" r="✓" ok /></div> },
];

const VARIANT: Record<Feature["variant"], string> = {
  paper: "bg-paper text-ink border border-sand",
  ink: "bg-inverse text-on-inverse border border-transparent",
  warm: "bg-[color-mix(in_oklab,var(--k-brand)_7%,var(--k-surface))] text-ink border border-[color-mix(in_oklab,var(--k-brand)_22%,var(--k-line))]",
};

/* ------------------------------------------------------------------ the barrel */
function useBarrelSize() {
  const [s, setS] = useState({ w: 184, h: 228 });
  useEffect(() => {
    const f = () => setS(window.innerWidth < 640 ? { w: 140, h: 196 } : window.innerWidth < 1024 ? { w: 164, h: 214 } : { w: 184, h: 228 });
    f(); window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  return s;
}

function BarrelCard({ f, i, step, rot, radius, w, h, active, onPick }: { f: Feature; i: number; step: number; rot: MotionValue<number>; radius: number; w: number; h: number; active: boolean; onPick: () => void }) {
  // Where this card sits on the barrel right now (-180..180, 0 = facing you): fades the back half away.
  const angle = useTransform(rot, (r) => ((((i * step + r) % 360) + 540) % 360) - 180);
  const opacity = useTransform(angle, (a) => Math.max(0, Math.min(1, 1 - (Math.abs(a) - 58) / 22)));
  const blur = useTransform(angle, (a) => `blur(${Math.max(0, (Math.abs(a) - 40) / 14)}px)`);
  const Icon = f.icon;
  return (
    <motion.button
      type="button"
      onClick={onPick}
      aria-label={f.title}
      tabIndex={-1}
      className={cx("absolute top-0 left-0 flex flex-col overflow-hidden rounded-[20px] p-4 text-left shadow-[var(--shadow-lift)] [backface-visibility:hidden]", VARIANT[f.variant], active && "outline-2 outline-offset-2 outline-saffron/60 outline")}
      style={{ width: w, height: h, opacity, filter: blur, transform: `rotateY(${i * step}deg) translateZ(${radius}px)` }}
    >
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] tracking-[0.12em] opacity-45">{String((i % FEATURES.length) + 1).padStart(2, "0")}</span>
        <span className={cx("grid size-7 place-items-center rounded-full border", f.variant === "ink" ? "border-on-inverse/20 text-on-inverse" : "border-sand text-saffron")}><Icon className="size-3.5" strokeWidth={2} /></span>
      </div>
      <p className="mt-3 text-[14px] leading-tight font-semibold tracking-[-0.015em]">{f.title}</p>
      <div className="mt-auto">{f.visual}</div>
    </motion.button>
  );
}

function Barrel({ onActive }: { onActive?: (id: string) => void }) {
  // Each feature sits twice on the ring (opposite sides), so the front shows a wide arc of cards like the reference.
  const N = FEATURES.length;
  const RING = N * 2;
  const step = 360 / RING;
  const { w, h } = useBarrelSize();
  const radius = Math.round((w + 22) / 2 / Math.tan(Math.PI / RING));
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const target = useMotionValue(0);
  const rot = useSpring(target, { stiffness: 70, damping: 18, mass: 1 });
  const drag = useRef<{ x: number; start: number; moved: boolean } | null>(null);

  useEffect(() => { target.set(-index * step); }, [index, step, target]);
  useEffect(() => {
    if (reduce || paused) return;
    const t = setInterval(() => setIndex((k) => k + 1), 2800);
    return () => clearInterval(t);
  }, [reduce, paused]);

  const active = ((index % N) + N) % N;
  const pick = (i: number) => {
    if (drag.current?.moved) return;
    const cur = ((index % RING) + RING) % RING;
    let d = i - cur; if (d > RING / 2) d -= RING; if (d < -RING / 2) d += RING;
    setIndex((k) => k + d);
  };
  const pickFeature = (fi: number) => { let d = fi - active; if (d > N / 2) d -= N; if (d < -N / 2) d += N; setIndex((k) => k + d); };
  const onDown = (e: React.PointerEvent) => { drag.current = { x: e.clientX, start: target.get(), moved: false }; setPaused(true); };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    if (!drag.current.moved && Math.abs(dx) > 4) { drag.current.moved = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }
    if (!drag.current.moved) return;
    target.set(drag.current.start + dx * 0.22);
  };
  const onUp = () => {
    if (!drag.current) return;
    if (!drag.current.moved) { drag.current = null; return; }
    const next = Math.round(-target.get() / step);
    target.set(-next * step); setIndex(next);
    setTimeout(() => { drag.current = null; }, 0);
  };
  const f = FEATURES[active];
  useEffect(() => { onActive?.(f.id); }, [f.id, onActive]);

  return (
    <div id="features" tabIndex={0} aria-roledescription="carousel" aria-label="KaiseHo features" className="relative scroll-mt-24 outline-none" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onKeyDown={(e) => { if (e.key === "ArrowRight") setIndex((k) => k + 1); if (e.key === "ArrowLeft") setIndex((k) => k - 1); }}>
      <div
        className="relative mx-auto cursor-grab touch-pan-y select-none active:cursor-grabbing [perspective:1500px]"
        style={{ height: h + 70 }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      >
        <div className="absolute top-[34px] left-1/2" style={{ width: w, height: h, marginLeft: -w / 2, transformStyle: "preserve-3d", transform: `translateZ(${-radius}px)` }}>
          <motion.div className="absolute inset-0" style={{ rotateY: rot, transformStyle: "preserve-3d" }}>
            {Array.from({ length: RING }, (_, i) => <BarrelCard key={i} f={FEATURES[i % N]} i={i} step={step} rot={rot} radius={radius} w={w} h={h} active={i === ((index % RING) + RING) % RING} onPick={() => pick(i)} />)}
          </motion.div>
        </div>
      </div>

      <div className="relative mx-auto mt-2 flex max-w-[620px] items-center gap-3 px-2">
        <button type="button" aria-label="Previous feature" onClick={() => setIndex((k) => k - 1)} className="k-frost grid size-10 shrink-0 place-items-center rounded-full text-ink transition hover:scale-105"><ArrowLeft className="size-4" /></button>
        <div className="min-h-[64px] flex-1 text-center" aria-live="polite">
          <AnimatePresence mode="wait">
            <motion.div key={f.id} initial={{ opacity: 0, y: 8, filter: "blur(4px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -8, filter: "blur(4px)" }} transition={{ duration: 0.35 }}>
              <p className="text-[15px] font-semibold text-ink">{f.title}</p>
              <p className="mx-auto text-muted mt-1 max-w-[52ch] text-[13px] leading-snug">{f.line}</p>
            </motion.div>
          </AnimatePresence>
        </div>
        <button type="button" aria-label="Next feature" onClick={() => setIndex((k) => k + 1)} className="k-frost grid size-10 shrink-0 place-items-center rounded-full text-ink transition hover:scale-105"><ArrowRight className="size-4" /></button>
      </div>
      <div className="mt-3 flex justify-center gap-1.5">
        {FEATURES.map((ft, i) => <button key={ft.id} type="button" aria-label={`Show ${ft.title}`} onClick={() => pickFeature(i)} className={cx("h-1.5 rounded-full transition-all duration-500", i === active ? "w-6 bg-saffron" : "w-1.5 bg-ink/25 hover:bg-ink/45")} />)}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ sky scenery */
/* ------------------------------------------------------------------ Amma's scenes, one per feature */
type Who = "ai" | "amma" | "caller" | "ravi";
type Line = { who: Who; name: string; text: string; sub?: string };
type SceneDef = { pose: Pose; face: Face; ring?: boolean; alarm?: boolean; minutes: number; day: number; dim?: boolean; say: Line[] };
const AI = (text: string, name = "KaiseHo", sub?: string): Line => ({ who: "ai", name, text, sub });
const AM = (text: string, sub?: string): Line => ({ who: "amma", name: "Amma", text, sub });
// day: 0 = morning, 0.78 = late morning, 0.95 = night (drives the window sky, sun, moon and lamp).
const SCENES: Record<string, SceneDef> = {
  call: { pose: "phone", face: "listen", ring: true, minutes: 540, day: 0.05, say: [AI("Namaskara Amma! How did you sleep?"), AM("Achhi neend aayi, beta.", "“I slept well.”")] },
  meds: { pose: "phone", face: "smile", minutes: 541, day: 0.1, say: [AI("Did you take your Metformin after breakfast?"), AM("हाँ, ले ली।", "“Yes, I took it.”")] },
  scam: { pose: "phone", face: "worried", ring: true, minutes: 690, day: 0.78, dim: true, say: [{ who: "caller", name: "Unknown caller", text: "This is CBI. Your parcel has drugs. Pay now." }, AI("Amma, real police never ask for money on the phone. Please hang up.", "Chaukidar · scam guard")] },
  wellbeing: { pose: "phone", face: "smile", minutes: 542, day: 0.15, say: [AI("And the knee? Did you check your BP?"), AM("Ghutna ab theek hai. BP 130, 82.", "“The knee is better.”")] },
  family: { pose: "phone", face: "smile", minutes: 1110, day: 0.5, say: [AI("Ravi is joining your call now, Amma."), AM("Ravi? Kaisa hai, beta!", "“Ravi? How are you, son!”")] },
  emergency: { pose: "chest", face: "pain", alarm: true, minutes: 1300, day: 0.95, say: [AM("Seene mein dard ho raha hai…", "“My chest hurts…”"), AI("I’m ringing Ravi, Priya and Kamala aunty right now.", "Sehat Didi · health")] },
  errands: { pose: "phone", face: "smile", minutes: 543, day: 0.2, say: [AM("Gas khatam ho raha hai.", "“The gas is running out.”"), AI("Ho jayega. Chamundi Gas will deliver on Thursday.")] },
  story: { pose: "phone", face: "smile", minutes: 1050, day: 0.45, say: [AM("We married in 1968. It rained the whole morning…"), AI("Can I keep this story for Aarav?")] },
  languages: { pose: "phone", face: "smile", minutes: 544, day: 0.25, say: [AI("ಹೇಗಿದ್ದೀರಾ ಅಮ್ಮ?", "KaiseHo", "“How are you, Amma?”"), AM("ಚೆನ್ನಾಗಿದ್ದೀನಿ!", "“I’m well!”")] },
  claude: { pose: "rest", face: "smile", minutes: 600, day: 0.4, say: [{ who: "ravi", name: "Ravi asks Claude", text: "How was Amma this week?" }, AI("A good week: 11 of 12 doses, knee easing to 3/10.", "Claude · via KaiseHo MCP")] },
  doctor: { pose: "rest", face: "smile", minutes: 630, day: 0.5, say: [AI("Two weeks of readings, ready for Dr. Rao on Friday.", "Doctor brief")] },
  rx: { pose: "rest", face: "smile", minutes: 660, day: 0.55, say: [AI("Priya sent your new prescription: 3 medicines, starting tonight."), AM("Achha, theek hai.", "“Okay, fine.”")] },
  mind: { pose: "phone", face: "smile", minutes: 545, day: 0.3, say: [AI("Remember the three words? Mango, temple…"), AM("…and rain!")] },
  hisaab: { pose: "phone", face: "listen", minutes: 546, day: 0.35, say: [AM("Aaj kaamwali nahi aayi.", "“The maid didn’t come today.”"), AI("Noted. 26 days this month.")] },
};

function SceneBubble({ who, name, text, sub, side, delay }: Line & { side: "l" | "r"; delay: number }) {
  const tone = {
    ai: "bg-raised text-ink border-sand",
    amma: "bg-[#fff4e6] text-[#2a1a10] border-[#f3d7b4] dark:bg-[#33261b] dark:text-[#fbe9d6] dark:border-[#4a3626]",
    caller: "bg-danger-soft text-ink border-danger/30",
    ravi: "bg-[#14130f] text-white border-transparent",
  }[who];
  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.94, filter: "blur(6px)" }} animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }} exit={{ opacity: 0, y: -8, scale: 0.97, filter: "blur(4px)" }}
      transition={{ type: "spring", stiffness: 240, damping: 24, delay }}
      className={cx("w-max max-w-[300px] rounded-[16px] border px-3.5 py-2.5 shadow-[var(--shadow-pop)]", tone, side === "l" ? "rounded-br-[5px]" : "rounded-bl-[5px]")}
    >
      <p className="mb-0.5 flex items-center gap-1.5 text-[11px] font-semibold opacity-70">{who === "ai" && <LogoMark size={16} />}{name}</p>
      <p className={cx("leading-snug", who === "amma" ? "font-serif text-[18px] italic" : "text-[14px] font-medium")}>{text}</p>
      {sub && <p className="mt-0.5 text-[11.5px] opacity-60">{sub}</p>}
    </motion.div>
  );
}

/* ------------------------------------------------------------------ hero */
export function SkyHero({ parent = "amma" }: { parent?: Parent }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(1440);
  const [mounted, setMounted] = useState(false);
  const [feature, setFeature] = useState(FEATURES[0].id);
  const [beat, setBeat] = useState(0);
  const day = useMotionValue(SCENES[FEATURES[0].id].day);
  const nightShade = useTransform(day, [0.86, 0.91], [0, 0.42]);
  useEffect(() => {
    setMounted(true);
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const sc = SCENES[feature];
  // Each scene plays a tiny beat: the phone rings, then she answers. The window sky eases to the scene's time.
  useEffect(() => {
    setBeat(0);
    const c = animate(day, sc.day, { duration: 1.2, ease: [0.4, 0, 0.2, 1] });
    const t = setTimeout(() => setBeat(1), 900);
    return () => { c.stop(); clearTimeout(t); };
  }, [feature, sc.day, day]);

  const lg = w >= 1024;
  // Wide screens: the whole room, centred under the headline; wall and floor run on to the edges.
  const H = Math.round(Math.min(1040, Math.max(800, w * 0.69)));
  const T = 90;                                 // room starts below the nav
  const s = (H - T) / 560;                      // the room SVG is 640 × 560
  const headY = T + 215 * s, barrelTop = T + 282 * s, floorY = T + 425 * s;
  const ringing = !!sc.ring && beat === 0;
  const pose: Pose = ringing ? "rest" : sc.pose;
  // Read left to right in the order it was said: the first line on the left, the reply on the right.
  const swap = (t?: string) => (parent === "appa" && t ? t.replace(/Amma/g, "Appa").replace(/ಅಮ್ಮ/g, "ಅಪ್ಪ").replace("ले ली", "ले लिया") : t);
  const forParent = (l: Line): Line => ({ ...l, name: swap(l.name)!, text: swap(l.text)!, sub: swap(l.sub) });
  const left = sc.say[0] ? forParent(sc.say[0]) : undefined;
  const right = sc.say.slice(1).map(forParent);

  return (
    <section className="relative px-2 pt-2 sm:px-3 sm:pt-3">
      <div ref={box} className="relative overflow-hidden rounded-[28px] bg-[var(--st-wall)]" style={lg ? { height: H, background: `linear-gradient(180deg, var(--st-wall) ${floorY - 5}px, var(--st-skirting) ${floorY - 5}px, var(--st-skirting) ${floorY + 5}px, var(--st-floor) ${floorY + 5}px)` } : undefined}>
        {/* the room: full background on wide screens, a framed window into her home on phones */}
        <div className={lg ? "absolute" : "relative mx-3 mt-[300px] aspect-[16/11] overflow-hidden rounded-[22px] border border-sand"} style={lg ? { top: T, left: `calc(50% - ${320 * s}px)`, width: 640 * s, height: 560 * s } : undefined}>
          {mounted && <AmmaRoom p={day} pose={pose} face={ringing ? "smile" : sc.face} ringing={ringing} alarm={!!sc.alarm} talking={!ringing && sc.pose === "phone"} minutes={sc.minutes} fit={lg ? undefined : "xMidYMid slice"} bare={lg} who={parent} />}
        </div>
        <motion.div className="pointer-events-none absolute inset-0 bg-black" initial={false} style={{ opacity: 0 }} animate={{ opacity: sc.dim ? 0.2 : 0 }} transition={{ duration: 0.6 }} />
        {lg && <motion.div className="pointer-events-none absolute inset-0 bg-[#0b1030]" style={{ opacity: nightShade }} />}
        <AnimatePresence>{lg && sc.alarm && <motion.div key="alarm" className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse 60% 55% at 50% 45%, transparent 40%, rgba(255,59,59,.32) 100%)" }} initial={{ opacity: 0 }} animate={{ opacity: [0.4, 1, 0.4] }} exit={{ opacity: 0 }} transition={{ duration: 1.4, repeat: Infinity }} />}</AnimatePresence>
        {/* soft halos so the words stay readable over the room */}
        {lg && <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse 44% 26% at 50% 19%, color-mix(in oklab, var(--st-wall) 92%, transparent) 0%, color-mix(in oklab, var(--st-wall) 70%, transparent) 55%, transparent 100%)" }} />}
        {lg && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[260px] bg-gradient-to-t from-[color-mix(in_oklab,var(--k-bg)_92%,transparent)] to-transparent" />}

        <div className="absolute inset-x-0 top-0 z-10 mx-auto max-w-[900px] px-5 pt-24 text-center">
          <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }} className="mx-auto inline-flex items-center gap-2 rounded-full border border-sand bg-paper/80 px-3 py-1 font-mono text-[10.5px] tracking-[0.16em] text-muted uppercase backdrop-blur">
            <span className="size-1.5 rounded-full bg-saffron" />For the people who raised you
          </motion.p>
          <motion.h1 initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.08 }} className="mt-4 text-[clamp(2rem,3.6vw,3.4rem)] leading-[1.02] font-normal tracking-[-0.045em] text-ink">
            One call a day.<br /><span className="text-muted">Peace of mind for the family.</span>
          </motion.h1>
          <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.2 }} className="mt-6 flex flex-wrap justify-center gap-3">
            <Link href="/live" className="flex h-11 items-center rounded-full bg-[#14130f] px-5 font-mono text-[11.5px] font-semibold tracking-[0.14em] text-white uppercase transition hover:opacity-90 dark:bg-white dark:text-[#14130f]">View live demo</Link>
            <Link href="/app" className="sky-cta group flex h-11 items-center gap-2 rounded-full pr-1.5 pl-5 font-mono text-[11.5px] font-semibold tracking-[0.14em] uppercase">
              Open the family app<span className="grid size-8 place-items-center rounded-full bg-[#14130f] text-white transition group-hover:rotate-45"><ArrowUpRight className="size-4" /></span>
            </Link>
          </motion.div>
        </div>

        {/* what's being said in this scene, beside her head */}
        {lg && (
          <div className="pointer-events-none absolute inset-x-0 z-10" style={{ top: headY - 70 }}>
            <AnimatePresence mode="wait">
              <motion.div key={feature} className="absolute inset-x-0 top-0" initial={{ opacity: 1 }} exit={{ opacity: 0, y: -6, transition: { duration: 0.22 } }}>
                {left && <div className="absolute flex justify-end" style={{ right: `calc(50% + ${62 * s}px)` }}><SceneBubble {...left} side="l" delay={sc.ring ? 0.9 : 0.1} /></div>}
                {right.map((r, k) => <div key={k} className="absolute" style={{ left: `calc(50% + ${62 * s}px)`, top: k * 92 }}><SceneBubble {...r} side="r" delay={(sc.ring ? 1.3 : 0.45) + k * 0.4} /></div>)}
              </motion.div>
            </AnimatePresence>
          </div>
        )}

        <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, delay: 0.35 }} className={cx("z-10", lg ? "absolute inset-x-0" : "relative mt-4 pb-10")} style={lg ? { top: barrelTop } : undefined}>
          <Barrel onActive={setFeature} />
        </motion.div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ built-with strip */
export function BuiltWith() {
  const names = ["ElevenLabs", "Twilio", "Model Context Protocol", "Claude", "AWS", "Telegram", "Gemini"];
  const row = [...names, ...names];
  return (
    <div className="relative overflow-hidden py-8 [mask-image:linear-gradient(90deg,transparent,#000_12%,#000_88%,transparent)]">
      <p className="mb-4 text-center font-mono text-[10.5px] tracking-[0.18em] text-faint uppercase">Built with</p>
      <div className="flex w-max animate-[ticker_40s_linear_infinite] gap-14">
        {row.map((n, k) => <span key={k} className="flex items-center gap-2 text-[17px] font-semibold tracking-[-0.02em] whitespace-nowrap text-faint"><span className="size-2 rounded-full bg-sand-deep" />{n}</span>)}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ about + bento */
const Pill2 = ({ children, tone }: { children: ReactNode; tone: string }) => (
  <span className={cx("mx-1 inline-grid size-[0.9em] translate-y-[0.1em] place-items-center rounded-full align-baseline", tone)}>{children}</span>
);

export function AboutBento() {
  const tile = "group relative flex h-full flex-col overflow-hidden rounded-[24px] border border-sand bg-paper p-7 shadow-[var(--shadow-card)] transition duration-500 hover:-translate-y-1 hover:shadow-[var(--shadow-lift)]";
  const label = "font-mono text-[10.5px] tracking-[0.16em] text-faint uppercase";
  const big = "text-[clamp(3rem,5vw,4.2rem)] leading-none font-normal tracking-[-0.055em]";
  return (
    <section id="about" className="relative mx-auto max-w-[1180px] scroll-mt-24 px-4 pt-16 pb-24 sm:px-6">
      <Reveal className="text-center">
        <p className="font-mono text-[11px] tracking-[0.18em] text-muted uppercase">• Why KaiseHo</p>
        <h2 className="mx-auto mt-5 max-w-[20ch] text-[clamp(2rem,4.6vw,3.6rem)] leading-[1.06] font-normal tracking-[-0.045em]">
          A daily call that keeps families <Pill2 tone="bg-saffron text-on-saffron"><Phone className="size-[0.42em]" /></Pill2> close <span className="text-faint">and parents <Pill2 tone="bg-inverse text-on-inverse"><ShieldCheck className="size-[0.42em]" /></Pill2> <span className="font-serif italic">safe.</span></span>
        </h2>
      </Reveal>

      <div className="mt-14 grid gap-4 md:grid-cols-3">
        {/* languages: her own words, cycling */}
        <Reveal className="h-full">
          <div className={cx(tile, "min-h-[360px]")}>
            <p className={label}>Her language</p>
            <div className="grid flex-1 place-items-center py-6">
              <CyclingWord words={["ಹೇಗಿದ್ದೀರಾ?", "कैसे हो?", "எப்படி இருக்கீங்க?", "ఎలా ఉన్నారు?", "কেমন আছেন?", "How are you?"]} every={1800} className="font-serif text-[clamp(2rem,3.2vw,2.6rem)] text-saffron italic" />
            </div>
            <div className="border-t border-sand pt-5">
              <p className={big}>10</p>
              <p className="mt-2 text-[14px] leading-snug text-muted">Indian languages. When she switches mid-sentence, KaiseHo follows.</p>
            </div>
          </div>
        </Reveal>

        {/* the whole family, one short call */}
        <Reveal delay={0.06} className="h-full">
          <div className={cx(tile, "min-h-[360px]")}>
            <p className={label}>All it takes</p>
            <p className={cx(big, "mt-5")}>2–3 <span className="font-serif text-[0.55em] text-muted italic">minutes</span></p>
            <div className="mt-auto">
              <div className="flex items-center gap-3">
                <div className="flex -space-x-2">{[["R", "bg-saffron-soft text-saffron"], ["P", "bg-teal-soft text-teal"], ["A", "bg-violet-soft text-violet"], ["S", "bg-good-soft text-good"]].map(([x, t]) => <span key={x} className={cx("grid size-10 place-items-center rounded-full border-2 border-paper font-serif text-[17px] italic", t)}>{x}</span>)}</div>
                <span className="h-px flex-1 bg-[repeating-linear-gradient(90deg,var(--k-line-strong)_0_5px,transparent_5px_9px)]" />
                <span className="grid size-10 place-items-center rounded-full bg-saffron text-on-saffron"><Phone className="size-4" /></span>
              </div>
              <p className="mt-5 text-[14.5px] leading-snug">One call each morning, and Ravi, Priya and the neighbour all know how Amma really is.</p>
            </div>
          </div>
        </Reveal>

        <div className="grid gap-4">
          {/* any phone */}
          <Reveal delay={0.12}>
            <div className={cx(tile, "min-h-[200px]")}>
              <div className="flex items-start justify-between">
                <p className={label}>Works on any phone</p>
                <span className="grid h-11 w-7 place-items-center rounded-[8px] border border-sand-deep"><span className="mt-3 grid grid-cols-3 gap-[2px]">{Array.from({ length: 9 }).map((_, k) => <span key={k} className="size-[3px] rounded-full bg-faint" />)}</span></span>
              </div>
              <p className={cx(big, "mt-3")}>250M<span className="text-saffron">+</span></p>
              <p className="mt-auto pt-4 text-[14px] leading-snug text-muted">Indians still use a keypad phone. No app, no smartphone, no password.</p>
            </div>
          </Reveal>
          {/* privacy */}
          <Reveal delay={0.18}>
            <div className="group relative flex min-h-[136px] items-center justify-between overflow-hidden rounded-[24px] bg-inverse p-7 text-on-inverse transition duration-500 hover:-translate-y-1 hover:shadow-[var(--shadow-lift)]">
              <div>
                <p className="font-mono text-[10.5px] tracking-[0.16em] uppercase opacity-55">Transcripts deleted after</p>
                <p className="mt-2 max-w-[22ch] text-[13px] leading-snug opacity-70">No audio, OTPs or bank numbers. Ever.</p>
              </div>
              <p className="text-[3rem] leading-none font-normal tracking-[-0.055em]">24<span className="font-serif text-[0.6em] italic opacity-70">h</span></p>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
