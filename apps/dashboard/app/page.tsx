"use client";
import {
  ArrowRight, BookOpen, Brain, Check, FileText, Flame, Languages, Lock, Phone, PhoneCall, PhoneForwarded,
  Pill, ReceiptIndianRupee, ShieldCheck, Sparkles, Store, Timer, UserCheck, Wrench,
} from "lucide-react";
import { motion, useScroll, useSpring, useTransform } from "motion/react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LogoMark, ThemeToggle, Wordmark } from "@/components/AppShell";
import { C, MeterRow, MiniBars, ScoreRing, Sparkline, TrendChart } from "@/components/charts";
import { AmmaStory } from "@/components/landing/story";
import { Counter, CyclingWord, Magnetic, Marquee, Reveal, useLenis } from "@/components/landing/fx";
import { cx } from "@/components/ui";

/* ---------------------------------------------------------------- nav */
function Nav() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => { const f = () => setScrolled(window.scrollY > 30); f(); window.addEventListener("scroll", f, { passive: true }); return () => window.removeEventListener("scroll", f); }, []);
  return (
    <header className="fixed inset-x-0 top-0 z-50 flex justify-center px-3 pt-3">
      <nav className={cx("flex w-full items-center justify-between gap-4 rounded-[16px] px-3 py-2 transition-all duration-500", scrolled ? "k-frost max-w-[1000px] shadow-[var(--shadow-lift)]" : "max-w-[1280px] border border-transparent")}>
        <Wordmark href="/" size={32} />
        <div className="hidden items-center gap-0.5 text-[13.5px] font-medium text-muted md:flex">
          {[["#story", "Her day"], ["#app", "Family app"], ["#features", "Features"], ["#claude", "For Claude"], ["#trust", "Trust"]].map(([h, l]) => (
            <a key={h} href={h} className="rounded-[9px] px-3 py-1.5 whitespace-nowrap transition hover:bg-ink/[0.06] hover:text-ink">{l}</a>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <ThemeToggle />
          <Link href="/app" className="group flex h-9 items-center gap-1.5 rounded-[10px] bg-inverse px-3.5 text-[13px] font-semibold whitespace-nowrap text-on-inverse transition hover:opacity-90">Open app<ArrowRight className="size-3.5 transition group-hover:translate-x-0.5" /></Link>
        </div>
      </nav>
    </header>
  );
}

/* ---------------------------------------------------------------- the problem */
function Problem() {
  const stats = [
    { n: 22, s: "%", l: "of India's elderly live alone or only with a spouse", src: "BKPAI survey" },
    { n: 22495, p: "₹", s: " cr", l: "lost to cyber fraud in 2025, much of it by phone", src: "NCRP data" },
    { n: 33.7, s: "%", d: 1, l: "of elders take five or more medicines a day", src: "six-city study" },
    { n: 250, s: "M+", l: "Indians still use a keypad phone", src: "TelecomTalk" },
  ];
  const unsaid = ["the skipped BP tablet", "the knee getting worse", "three dinners alone", "the “CBI officer” yesterday"];
  return (
    <section id="problem" className="relative mx-auto max-w-[1280px] px-4 py-28 sm:px-6">
      <div className="grid items-end gap-10 lg:grid-cols-[1.1fr_1fr]">
        <Reveal>
          <p className="text-[13px] font-medium text-muted">Every Sunday call</p>
          <h2 className="mt-3 text-[clamp(2.3rem,5vw,4.2rem)] leading-[0.98] font-semibold tracking-[-0.045em]">“Sab theek hai, <span className="font-serif font-normal text-saffron italic">beta.”</span></h2>
          <p className="mt-5 max-w-[46ch] text-[16.5px] leading-relaxed text-muted">She doesn&apos;t want to worry you. So the weekly call leaves out the things that matter.</p>
        </Reveal>
        <Reveal delay={0.1}>
          <ul className="grid gap-2.5 sm:grid-cols-2">
            {unsaid.map((u, i) => (
              <motion.li key={u} initial={{ opacity: 0, x: 20 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ delay: 0.1 + i * 0.08 }}
                className="flex items-center gap-3 rounded-[14px] border border-sand bg-paper px-4 py-3 text-[14.5px] font-medium shadow-[var(--shadow-card)]">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-danger-soft text-[13px] font-bold text-danger">?</span><span className="line-through decoration-danger/50 decoration-2">{u}</span>
              </motion.li>
            ))}
          </ul>
        </Reveal>
      </div>
      <div className="mt-14 grid gap-px overflow-hidden rounded-[22px] border border-sand bg-sand sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s, i) => (
          <Reveal key={s.l} delay={i * 0.06} className="bg-paper p-6">
            <p className="text-[2.6rem] leading-none font-semibold tracking-[-0.045em]"><Counter to={s.n} prefix={s.p} suffix={s.s} decimals={s.d ?? 0} /></p>
            <p className="mt-3 text-[14px] leading-relaxed text-muted">{s.l}</p>
            <p className="mt-3 text-[11.5px] text-faint">{s.src}</p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- the family app, tilting in */
const DEMO_TREND = [62, 66, 71, 58, 64, 69, 41, 38, 44, 60, 74, 78, 81, 79].map((v, k) => ({ date: `2026-11-${String(17 + k).padStart(2, "0")}`, index: v }));
function BrowserFrame({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[20px] border border-sand bg-cream shadow-[var(--shadow-pop)]">
      <div className="flex items-center gap-2 border-b border-sand bg-paper px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-[#ff5f57]" /><span className="size-2.5 rounded-full bg-[#febc2e]" /><span className="size-2.5 rounded-full bg-[#28c840]" />
        <span className="mx-auto flex h-6 w-[min(340px,60%)] items-center justify-center gap-1.5 rounded-[7px] bg-ink/[0.05] text-[11.5px] text-muted"><Lock className="size-3" />kaiseho.app/amma</span>
      </div>
      {children}
    </div>
  );
}
function AppPreview() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "center center"] });
  const rotateX = useTransform(scrollYProgress, [0, 1], [26, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.86, 1]);
  const y = useTransform(scrollYProgress, [0, 1], [60, 0]);
  return (
    <section id="app" className="relative mx-auto max-w-[1280px] px-4 py-20 sm:px-6">
      <Reveal className="mx-auto max-w-3xl text-center">
        <p className="text-[13px] font-medium text-muted">The family app</p>
        <h2 className="mt-3 text-[clamp(2.3rem,5vw,4.2rem)] leading-[0.98] font-semibold tracking-[-0.045em]">Her week, <span className="font-serif font-normal text-saffron italic">at a glance.</span></h2>
        <p className="mx-auto mt-5 max-w-[52ch] text-[16.5px] leading-relaxed text-muted">A wellbeing index that learns her usual, readings she gives by voice, every call summarised, and one-tap approvals. In light or dark, on any screen.</p>
      </Reveal>
      <div ref={ref} className="mt-14 [perspective:1600px]">
        <motion.div style={{ rotateX, scale, y, transformOrigin: "50% 0%" }}>
          <BrowserFrame>
            <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-[1.35fr_1fr]">
              <div className="k-glass rounded-[18px] p-5">
                <p className="text-[12.5px] text-muted">Amma · Lakshmi, 68 · Mysuru</p>
                <p className="mt-3 text-[clamp(1.6rem,3vw,2.4rem)] leading-[1.05] font-semibold tracking-[-0.04em]">Amma is having a <span className="font-serif font-normal text-saffron italic">good</span> day.</p>
                <p className="mt-2 max-w-[48ch] text-[13.5px] text-muted">Slept well, both doses taken, knee 3/10 and easing. Wants Ravi to come after five.</p>
                <div className="mt-4"><TrendChart data={DEMO_TREND} height={170} domain={[0, 100]} yTicks={[0, 50, 100]} series={[{ key: "index", name: "Wellbeing", color: C.c1 }]} referenceY={{ y: 66, label: "her usual" }} /></div>
              </div>
              <div className="grid gap-4">
                <div className="k-glass flex items-center gap-4 rounded-[18px] p-4">
                  <ScoreRing value={79} size={120} stroke={11} label="today" baseline={66} />
                  <div className="grid flex-1 gap-2.5"><MeterRow label="Mood" now={75} before={68} color={C.c1} /><MeterRow label="Sleep" now={88} before={73} color={C.c3} /><MeterRow label="Comfort" now={70} before={47} color={C.c4} /></div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="k-glass rounded-[18px] p-4"><p className="text-[12px] text-muted">Medicines</p><p className="mt-1 text-[1.6rem] font-semibold tracking-[-0.04em]">92<span className="text-[13px] text-muted">%</span></p><div className="mt-2"><MiniBars data={[2, 2, 1, 2, 2, 2, 2]} color={C.c5} height={30} /></div></div>
                  <div className="k-glass rounded-[18px] p-4"><p className="text-[12px] text-muted">Fasting sugar</p><p className="mt-1 text-[1.6rem] font-semibold tracking-[-0.04em]">116</p><Sparkline data={[124, 118, 112, 131, 126, 120, 138, 141, 136, 122, 119, 116]} color={C.c2} width={120} height={34} /></div>
                </div>
                <div className="k-glass rounded-[18px] p-4">
                  <div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-[11px] bg-saffron-soft text-saffron"><Flame className="size-4" /></span><div className="min-w-0 flex-1"><p className="text-[13.5px] font-semibold">Gas cylinder refill</p><p className="text-[12px] text-muted">Chamundi Gas · waiting for your OK</p></div><span className="rounded-[9px] bg-saffron px-3 py-1.5 text-[12px] font-semibold text-on-saffron">Go ahead</span></div>
                </div>
              </div>
            </div>
          </BrowserFrame>
        </motion.div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- features bento */
function Tile({ icon: Icon, tone, title, body, children, className, delay = 0 }: { icon: typeof Pill; tone: string; title: string; body: string; children?: ReactNode; className?: string; delay?: number }) {
  return (
    <Reveal delay={delay} className={cx("h-full", className)}>
      <div className="k-glass k-spot group flex h-full flex-col overflow-hidden rounded-[22px] p-5 transition duration-300 hover:-translate-y-1 hover:shadow-[var(--shadow-lift)]">
        <span className={cx("grid size-10 place-items-center rounded-[12px]", tone)}><Icon className="size-[18px]" strokeWidth={2.1} /></span>
        <p className="mt-4 text-[17px] font-semibold tracking-[-0.02em]">{title}</p>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{body}</p>
        {children && <div className="mt-auto pt-5">{children}</div>}
      </div>
    </Reveal>
  );
}
const HELLOS = ["Kaise ho?", "ಹೇಗಿದ್ದೀರಾ?", "எப்படி இருக்கீங்க?", "ఎలా ఉన్నారు?", "कसे आहात?", "কেমন আছেন?", "કેમ છો?", "സുഖമാണോ?", "ਕੀ ਹਾਲ ਹੈ?", "How are you?"];
function Features() {
  return (
    <section id="features" className="relative mx-auto max-w-[1280px] px-4 py-20 sm:px-6">
      <Reveal>
        <p className="text-[13px] font-medium text-muted">Everything one call can do</p>
        <h2 className="mt-3 max-w-[18ch] text-[clamp(2.3rem,5vw,4.2rem)] leading-[0.98] font-semibold tracking-[-0.045em]">A good grandchild <span className="font-serif font-normal text-saffron italic">who never forgets.</span></h2>
      </Reveal>
      <div className="mt-12 grid auto-rows-[minmax(220px,auto)] gap-4 md:grid-cols-6">
        <Tile className="md:col-span-3 md:row-span-2" icon={Languages} tone="bg-saffron-soft text-saffron" title="Ten languages, switched mid-sentence" body="Starts in English; the moment she answers in Kannada or Hindi, KaiseHo follows. The language carries over when a specialist joins the call.">
          <div className="mb-6 text-center">
            <CyclingWord words={HELLOS} every={1700} className="font-serif text-[clamp(2.6rem,5vw,4.2rem)] leading-none text-saffron italic" />
            <p className="mt-3 text-[12.5px] text-muted">“How are you?”, the way she&apos;d say it</p>
          </div>
          <div className="space-y-2.5">
            <Marquee items={HELLOS.slice(0, 5).map((h) => <span key={h} className="rounded-[12px] border border-sand bg-paper-2 px-4 py-2 font-serif text-[22px] italic">{h}</span>)} />
            <Marquee reverse items={HELLOS.slice(5).map((h) => <span key={h} className="rounded-[12px] border border-sand bg-paper-2 px-4 py-2 font-serif text-[22px] italic">{h}</span>)} />
          </div>
        </Tile>
        <Tile className="md:col-span-3" delay={0.05} icon={Pill} tone="bg-teal-soft text-teal" title="Medicines, by name" body="Each dose asked by name and slot. One follow-up call for a missed critical medicine, and refills ordered before they run out.">
          <div className="flex gap-2">{["Morning ✓", "Afternoon ✓", "Night · 9 PM"].map((m, k) => <span key={m} className={cx("flex-1 rounded-[10px] py-2 text-center text-[12px] font-semibold", k < 2 ? "bg-good-soft text-good" : "border border-dashed border-sand-deep text-muted")}>{m}</span>)}</div>
        </Tile>
        <Tile className="md:col-span-3" delay={0.1} icon={ShieldCheck} tone="bg-good-soft text-good" title="Scam Shield" body="Digital arrest, KYC, OTP and lottery calls are spotted in her own words. A weekly 30-second quiz keeps her sharp.">
          <div className="flex flex-wrap gap-1.5">{["“CBI officer”", "KYC expired", "Share OTP", "Parcel seized"].map((x) => <span key={x} className="rounded-full bg-danger-soft px-2.5 py-1 text-[12px] font-medium text-danger line-through decoration-danger/60">{x}</span>)}</div>
        </Tile>
        <Tile className="md:col-span-2" delay={0.05} icon={Store} tone="bg-violet-soft text-violet" title="Errands, by phone" body="Her gas agency, chemist, kirana and electrician, called by KaiseHo after a family tap.">
          <div className="flex -space-x-2">{[Flame, Pill, Wrench, ReceiptIndianRupee].map((I, k) => <span key={k} className="grid size-9 place-items-center rounded-full border-2 border-paper bg-paper-2 text-muted"><I className="size-4" /></span>)}</div>
        </Tile>
        <Tile className="md:col-span-2" delay={0.1} icon={PhoneForwarded} tone="bg-rose-soft text-rose" title="Family line" body="Join her call live, ring everyone for a family call, or an emergency ring-all with press 1 / press 2.">
          <div className="flex items-center gap-2">{["R", "P", "A"].map((x, k) => <span key={x} className={cx("grid size-9 place-items-center rounded-full font-serif text-[17px] italic", ["bg-saffron-soft text-saffron", "bg-teal-soft text-teal", "bg-violet-soft text-violet"][k])}>{x}</span>)}<span className="h-px flex-1 bg-[repeating-linear-gradient(90deg,var(--k-line-strong)_0_6px,transparent_6px_10px)]" /><span className="grid size-9 place-items-center rounded-full bg-saffron text-on-saffron"><Phone className="size-4" /></span></div>
        </Tile>
        <Tile className="md:col-span-2" delay={0.15} icon={BookOpen} tone="bg-warn-soft text-warn" title="Her story book" body="Once a week she tells a story from her life. It becomes a chapter her grandchildren can read.">
          <p className="font-serif text-[16px] leading-snug italic">“Eat on time, call your mother, and keep one plant.”</p>
        </Tile>
        <Tile className="md:col-span-2" icon={FileText} tone="bg-teal-soft text-teal" title="Doctor brief" body="Two weeks of readings, doses and symptoms on one page for Dr. Rao." />
        <Tile className="md:col-span-2" delay={0.05} icon={Brain} tone="bg-violet-soft text-violet" title="Mind gym" body="Three-word recall and naming games, compared only with her own usual. Never a medical test." />
        <Tile className="md:col-span-2" delay={0.1} icon={ReceiptIndianRupee} tone="bg-saffron-soft text-saffron" title="Household hisaab" body="The maid's days, the milkman's count and the bills, totalled each month and settled with one tap." />
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- MCP: one brain, two doors */
function TwoDoors() {
  return (
    <section id="claude" className="relative mx-auto max-w-[1280px] px-4 py-20 sm:px-6">
      <Reveal>
        <p className="text-[13px] font-medium text-muted">Track 01 · Make MCP Matter</p>
        <h2 className="mt-3 text-[clamp(2.3rem,5vw,4.2rem)] leading-[0.98] font-semibold tracking-[-0.045em]">One brain, <span className="font-serif font-normal text-saffron italic">two doors.</span></h2>
        <p className="mt-5 max-w-[56ch] text-[16.5px] leading-relaxed text-muted">The same MCP server answers Amma&apos;s voice agent on the phone and her son&apos;s Claude on his laptop, with a control layer in between that decides what each door may do.</p>
      </Reveal>
      <Reveal className="mt-12">
        <div className="relative grid items-center gap-4 lg:grid-cols-[1fr_auto_1fr]">
          <div className="k-glass rounded-[22px] p-5">
            <p className="flex items-center gap-2 text-[12.5px] font-medium text-muted"><Phone className="size-3.5" />Amma&apos;s keypad phone · /mcp/agent</p>
            <div className="mt-4 space-y-2">
              <p className="w-fit max-w-[90%] rounded-[14px] rounded-bl-[4px] bg-paper-2 px-3.5 py-2 text-[14px]">Did you take your Metformin today?</p>
              <p className="ml-auto w-fit max-w-[90%] rounded-[14px] rounded-br-[4px] bg-[#fff4e6] px-3.5 py-2 font-serif text-[17px] text-[#2a1a10] italic dark:bg-[#33261b] dark:text-[#fbe9d6]">हाँ, ले ली। Gas bhi khatam hai.</p>
              <p className="flex flex-wrap gap-1.5 pt-1">{["log_medication", "log_wellbeing", "request_errand"].map((t) => <code key={t} className="rounded-[7px] bg-teal-soft px-2 py-0.5 font-mono text-[11.5px] text-teal">{t}</code>)}</p>
            </div>
          </div>
          <div className="relative mx-auto grid place-items-center py-4">
            <svg width="120" height="40" className="absolute top-1/2 -left-[60px] hidden -translate-y-1/2 lg:block" aria-hidden><path d="M0 20H120" stroke="var(--k-brand)" strokeWidth="2" className="k-flow" /></svg>
            <svg width="120" height="40" className="absolute top-1/2 -right-[60px] hidden -translate-y-1/2 lg:block" aria-hidden><path d="M0 20H120" stroke="var(--k-brand)" strokeWidth="2" className="k-flow" /></svg>
            <div className="relative grid size-44 place-items-center rounded-full border border-sand bg-paper shadow-[var(--shadow-lift)]">
              {[0, 1].map((k) => <span key={k} className="animate-ripple absolute inset-0 rounded-full border border-saffron/30" style={{ animationDelay: `${k * 1.2}s` }} />)}
              <div className="text-center"><LogoMark size={44} /><p className="mt-2 text-[14px] font-semibold">KaiseHo MCP</p><p className="text-[11.5px] text-muted">33 agent · 70 family tools</p></div>
            </div>
          </div>
          <div className="k-glass rounded-[22px] p-5">
            <p className="flex items-center gap-2 text-[12.5px] font-medium text-muted"><Sparkles className="size-3.5" />Ravi&apos;s Claude · /mcp/family</p>
            <div className="mt-4 space-y-2">
              <p className="ml-auto w-fit max-w-[90%] rounded-[14px] rounded-br-[4px] bg-ink px-3.5 py-2 text-[14px] text-cream">How was Amma this week? Book her gas.</p>
              <p className="w-fit max-w-[95%] rounded-[14px] rounded-bl-[4px] bg-paper-2 px-3.5 py-2 text-[14px]">Good week: 11 of 12 doses, knee easing to 3/10. I&apos;ve asked Chamundi Gas; it needs your OK in the app.</p>
              <p className="flex flex-wrap gap-1.5 pt-1">{["get_weekly", "get_vitals", "request_errand"].map((t) => <code key={t} className="rounded-[7px] bg-violet-soft px-2 py-0.5 font-mono text-[11.5px] text-violet">{t}</code>)}</p>
            </div>
          </div>
        </div>
      </Reveal>
      <Reveal className="mt-6 flex flex-wrap justify-center gap-2">
        {["No tool takes a phone number", "Money tools don't exist", "A person approves every errand", "Every call is audited"].map((x) => <span key={x} className="flex items-center gap-1.5 rounded-full border border-sand bg-paper px-3 py-1.5 text-[12.5px] font-medium"><Check className="size-3.5 text-good" strokeWidth={3} />{x}</span>)}
      </Reveal>
    </section>
  );
}

/* ---------------------------------------------------------------- trust */
function Trust() {
  const items = [
    { icon: UserCheck, t: "She says yes first.", d: "A welcome call explains everything. No daily calls until she agrees, at the time she picks." },
    { icon: Lock, t: "She decides what's shared.", d: "Medicines, mood, stories: each is her choice. “Don't tell Ravi” is respected." },
    { icon: Timer, t: "Transcripts gone in 24 h.", d: "Only short summaries are kept. No audio, no OTPs, no bank numbers, ever." },
    { icon: ShieldCheck, t: "Never a fake person.", d: "KaiseHo always says it's an AI helper. No cloned family voices." },
  ];
  return (
    <section id="trust" className="relative mx-auto max-w-[1280px] px-4 py-20 sm:px-6">
      <Reveal>
        <p className="text-[13px] font-medium text-muted">Dignity by design</p>
        <h2 className="mt-3 text-[clamp(2.3rem,5vw,4.2rem)] leading-[0.98] font-semibold tracking-[-0.045em]">Built <span className="font-serif font-normal italic">with</span> her, not <span className="font-serif font-normal text-saffron italic">about</span> her.</h2>
      </Reveal>
      <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((x, i) => (
          <Reveal key={x.t} delay={i * 0.06}>
            <div className="k-glass h-full rounded-[22px] p-5">
              <span className="grid size-10 place-items-center rounded-[12px] bg-good-soft text-good"><x.icon className="size-[18px]" /></span>
              <p className="mt-4 text-[16.5px] font-semibold tracking-[-0.02em]">{x.t}</p>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{x.d}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- final call to action */
function FinalCta() {
  return (
    <section className="relative px-4 py-16 sm:px-6">
      <div className="relative mx-auto max-w-[1280px] overflow-hidden rounded-[32px] bg-[#1d1b18] px-6 py-20 text-center text-[#f5f2ec] dark:bg-[#22201d]">
        <div className="k-dots absolute inset-0 opacity-[0.14] [mask-image:radial-gradient(ellipse_at_center,#000,transparent_70%)]" aria-hidden />
        <div className="absolute top-1/2 left-1/2 size-[520px] -translate-1/2 rounded-full bg-[radial-gradient(circle,rgba(255,122,48,.32),transparent_65%)]" aria-hidden />
        {[0, 1, 2].map((k) => <span key={k} className="animate-ripple absolute top-1/2 left-1/2 -mt-[150px] -ml-[150px] size-[300px] rounded-full border border-[#ff7a30]/30" style={{ animationDelay: `${k * 0.8}s` }} />)}
        <Reveal className="relative">
          <h2 className="text-[clamp(2.8rem,8vw,6.5rem)] leading-[0.92] font-semibold tracking-[-0.05em]">Call <span className="font-serif font-normal text-[#ff9a5f] italic">Amma</span> today.</h2>
          <p className="mx-auto mt-5 max-w-[46ch] text-[16.5px] text-[#b9b3a9]">KaiseHo tells you when to call, and what to ask. Our success metric is more family calls, not fewer.</p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Magnetic><Link href="/app" className="flex h-12 items-center gap-2 rounded-[13px] bg-[#ff7a30] px-6 text-[15px] font-semibold text-[#1f0d02] shadow-[0_16px_40px_-14px_rgba(255,122,48,.9)]">Open the family app<ArrowRight className="size-4" /></Link></Magnetic>
            <Link href="/live" className="flex h-12 items-center gap-2 rounded-[13px] border border-white/20 px-5 text-[15px] font-semibold hover:bg-white/[0.06]"><PhoneCall className="size-4" />See Live Ops</Link>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="relative border-t border-sand px-4 py-12 sm:px-6">
      <div className="mx-auto flex max-w-[1280px] flex-wrap items-start justify-between gap-8">
        <div>
          <Wordmark href="/" />
          <p className="mt-3 max-w-sm text-[13px] text-muted">A daily AI check-in call for elderly parents, built on Ek Call: ElevenLabs voice agents and our own MCP server.</p>
        </div>
        <div className="text-[13px] text-muted">
          <p className="mb-2 font-semibold text-ink">Team SantaClaude</p>
          <p>Shourya Chouhan · Shreya Singh Chouhan</p>
          <p>Daksh Bhatt · Devansh Jain</p>
          <p className="mt-2">M S Ramaiah Institute of Technology</p>
        </div>
        <div className="text-[13px] text-muted">
          <p className="mb-2 font-semibold text-ink">wHACKiest 2026</p>
          <p>Track 01 · Make MCP Matter</p>
          <p className="mt-2">Elderline 14567 · Cyber fraud 1930 · Emergency 112</p>
        </div>
      </div>
    </footer>
  );
}

export default function Landing() {
  useLenis();
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 24 });
  return (
    <div className="overflow-x-clip bg-cream">
      <motion.div style={{ scaleX: progress }} className="fixed inset-x-0 top-0 z-[60] h-[2px] origin-left bg-saffron" />
      <Nav />
      <AmmaStory />
      <div className="border-y border-sand bg-paper py-4">
        <Marquee items={["Medicines by name", "Scam Shield", "ಕನ್ನಡ", "हिन्दी", "English", "Errands by phone", "Emergency ring-all", "Story book", "Mind gym", "Doctor brief", "Household hisaab", "Claude via MCP"].map((t) => <span key={t} className={cx("text-[17px] font-semibold tracking-[-0.01em] whitespace-nowrap", /[^\x00-\x7F]/.test(t) && "font-serif text-[20px] font-normal italic")}>{t}</span>)} />
      </div>
      <Problem />
      <AppPreview />
      <Features />
      <TwoDoors />
      <Trust />
      <FinalCta />
      <Footer />
    </div>
  );
}
