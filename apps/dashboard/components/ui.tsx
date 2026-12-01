"use client";
import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

/** Solid card with a hairline border. Tones keep their old names so every page re-themes. */
export function Card({ children, className, tone = "paper", crown, glow }: { children: ReactNode; className?: string; tone?: "paper" | "saffron" | "forest" | "danger" | "night"; crown?: boolean; glow?: boolean }) {
  const tones = {
    paper: "k-glass",
    saffron: "border-saffron/25 bg-[linear-gradient(180deg,var(--k-brand-soft),var(--k-surface)_65%)] shadow-[var(--shadow-card)]",
    // "forest" was the dark hero card: now an inverse ink card (dark in light mode, raised in dark mode).
    forest: "border-transparent bg-[#1d1b18] text-[#f5f2ec] [--k-muted:#b3ada3] [--k-faint:#8a847b] [--k-line:#34302b] [--k-line-strong:#46413a] [--k-ink:#f5f2ec] [--k-surface:#25221f] [--k-surface-2:#2a2723] [--k-brand-text:#ff9a5f] dark:bg-[#24211e]",
    danger: "border-danger/30 bg-[linear-gradient(180deg,var(--k-danger-soft),var(--k-surface)_65%)] shadow-[var(--shadow-card)]",
    night: "border-transparent bg-[#1d1b18] text-[#f5f2ec] [--k-muted:#b3ada3] [--k-line:#34302b] [--k-ink:#f5f2ec] dark:bg-[#24211e]",
  };
  return (
    <section className={cx("k-spot relative overflow-hidden rounded-[24px] border p-5 sm:p-6", tones[tone], glow && "k-ring", className)}>
      {crown && <div className="absolute inset-x-0 top-0 h-[3px] bg-saffron" aria-hidden />}
      {children}
    </section>
  );
}

export function CardHeader({ icon: Icon, title, kicker, action, tone = "forest", folio }: { icon?: LucideIcon; title: ReactNode; kicker?: ReactNode; action?: ReactNode; tone?: "forest" | "saffron" | "danger" | "navy" | "teal" | "light" | "rose"; folio?: string }) {
  const iconTone = {
    forest: "bg-forest-soft text-forest", saffron: "bg-saffron-soft text-saffron", danger: "bg-danger-soft text-danger",
    navy: "bg-navy-soft text-navy", teal: "bg-teal-soft text-teal", light: "bg-ink/[0.07] text-ink", rose: "bg-rose-soft text-rose",
  }[tone];
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {Icon && <span className={cx("grid size-9 shrink-0 place-items-center rounded-[12px] shadow-[inset_0_1px_0_rgba(255,255,255,.5)]", iconTone)}><Icon className="size-[17px]" strokeWidth={2} /></span>}
        <div className="min-w-0">
          {kicker && <p className="flex items-center gap-1.5 text-[12px] font-medium text-muted">{folio && <span className="font-mono text-saffron">{folio}</span>}{kicker}</p>}
          <h2 className="text-[16.5px] leading-tight font-semibold tracking-[-0.015em]">{title}</h2>
        </div>
      </div>
      {action}
    </div>
  );
}

type Tone = "neutral" | "forest" | "saffron" | "danger" | "navy" | "teal" | "rose" | "warn" | "t0" | "t1" | "t2" | "t3";
const BADGE: Record<Tone, string> = {
  neutral: "bg-ink/[0.06] text-muted",
  forest: "bg-forest-soft text-forest-deep",
  saffron: "bg-saffron-soft text-saffron-deep",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  navy: "bg-navy-soft text-navy",
  teal: "bg-teal-soft text-teal",
  rose: "bg-rose-soft text-rose",
  t0: "bg-ink/[0.06] text-muted",
  t1: "bg-teal-soft text-teal",
  t2: "bg-warn-soft text-warn",
  t3: "bg-danger-soft text-danger",
};
export function Badge({ children, tone = "neutral", className, dot }: { children: ReactNode; tone?: Tone; className?: string; dot?: boolean }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-[11.5px] font-medium whitespace-nowrap", BADGE[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}{children}
    </span>
  );
}

type BtnVariant = "primary" | "secondary" | "ghost" | "saffron" | "danger" | "light" | "ink";
const BTN: Record<BtnVariant, string> = {
  primary: "bg-saffron text-on-saffron shadow-[inset_0_1px_0_rgba(255,255,255,.35),0_1px_2px_rgba(0,0,0,.12)] hover:bg-[color-mix(in_oklab,var(--k-brand)_88%,#000)]",
  saffron: "bg-saffron text-on-saffron shadow-[inset_0_1px_0_rgba(255,255,255,.35),0_1px_2px_rgba(0,0,0,.12)] hover:bg-[color-mix(in_oklab,var(--k-brand)_88%,#000)]",
  ink: "bg-inverse text-on-inverse hover:opacity-90",
  secondary: "bg-paper text-ink ring-1 ring-inset ring-sand-deep shadow-[0_1px_2px_rgba(0,0,0,.05)] hover:bg-paper-2 hover:ring-faint/60",
  ghost: "text-muted hover:bg-ink/[0.06] hover:text-ink",
  danger: "bg-danger-soft text-danger ring-1 ring-inset ring-danger/25 hover:bg-danger/15",
  light: "bg-ink/[0.07] text-ink hover:bg-ink/[0.11]",
};
export function Button({ variant = "primary", icon: Icon, children, className, href, size = "md", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; icon?: LucideIcon; href?: string; size?: "sm" | "md" | "lg" }) {
  const cls = cx(
    "inline-flex items-center justify-center gap-2 rounded-[11px] font-semibold whitespace-nowrap transition duration-150 active:scale-[0.98] disabled:opacity-45 disabled:pointer-events-none",
    size === "sm" ? "h-8 rounded-[9px] px-3 text-[12.5px]" : size === "lg" ? "h-11 px-5 text-[14.5px]" : "h-9.5 px-4 text-[13.5px]",
    BTN[variant], className,
  );
  const inner = <>{Icon && <Icon className={size === "sm" ? "size-3.5" : "size-4"} strokeWidth={2.2} />}{children}</>;
  if (href) return href.startsWith("/") || href.startsWith("#") ? <Link href={href} className={cls}>{inner}</Link> : <a href={href} className={cls}>{inner}</a>;
  return <button className={cls} {...rest}>{inner}</button>;
}

/** Portrait monogram with a status ring; the ring pulses during a live call. */
export function Avatar({ name, ring = "grey", size = 64, pulse, hue = "brand" }: { name: string; ring?: "green" | "amber" | "red" | "grey"; size?: number; pulse?: boolean; hue?: "brand" | "teal" | "violet" | "rose" }) {
  const ringColor = { green: "var(--k-good)", amber: "var(--k-warn)", red: "var(--k-danger)", grey: "var(--k-line-strong)" }[ring];
  const fill = { brand: "bg-saffron-soft text-saffron-deep", teal: "bg-teal-soft text-teal", violet: "bg-violet-soft text-violet", rose: "bg-rose-soft text-rose" }[hue];
  return (
    <span className={cx("relative inline-grid shrink-0 place-items-center rounded-full", pulse && "animate-ring")} style={{ width: size, height: size, boxShadow: `0 0 0 2px var(--k-surface), 0 0 0 ${size > 40 ? 4 : 3.5}px ${ringColor}` }}>
      <span className={cx("grid size-full place-items-center rounded-full font-serif italic", fill)} style={{ fontSize: size * 0.5 }}>{name.slice(0, 1)}</span>
    </span>
  );
}

/** Numbers that count up when they first appear or change. */
export function CountUp({ value, duration = 900, decimals = 0, className }: { value: number; duration?: number; decimals?: number; className?: string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      setShown(a + (value - a) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(step); else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <span className={cx("tabular", className)}>{shown.toFixed(decimals)}</span>;
}

/** Up/down chip for KPI deltas. `good` says which direction is good news. */
export function Delta({ value, suffix = "", good = "up", className }: { value: number | null | undefined; suffix?: string; good?: "up" | "down"; className?: string }) {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  const flat = Math.abs(value) < 0.05;
  const up = value > 0;
  const positive = flat ? null : (up ? good === "up" : good === "down");
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cx("inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11.5px] font-semibold tabular", positive === null ? "bg-ink/[0.06] text-muted" : positive ? "bg-forest-soft text-forest-deep" : "bg-danger-soft text-danger", className)}>
      <Icon className="size-3" strokeWidth={2.6} />{flat ? "0" : `${up ? "+" : ""}${Math.round(value * 10) / 10}`}{suffix}
    </span>
  );
}

export function Stat({ label, value, sub, tone = "ink" }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "ink" | "forest" | "saffron" | "danger" }) {
  const c = { ink: "text-ink", forest: "text-forest", saffron: "text-saffron", danger: "text-danger" }[tone];
  return (
    <div>
      <p className="text-[12px] font-medium text-muted">{label}</p>
      <p className={cx("mt-1 text-[1.75rem] leading-none font-semibold tracking-[-0.03em] tabular", c)}>{value}</p>
      {sub && <p className="mt-1.5 text-xs text-muted">{sub}</p>}
    </div>
  );
}

/** Her own words, in serif italic. */
export function HandNote({ children, by, className }: { children: ReactNode; by?: string; className?: string }) {
  return (
    <figure className={cx("relative border-l-2 border-saffron/60 pl-4", className)}>
      <blockquote className="font-serif text-[1.3rem] leading-snug text-ink italic">“{children}”</blockquote>
      {by && <figcaption className="mt-1.5 text-[12px] text-muted">{by}</figcaption>}
    </figure>
  );
}

export function Empty({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="grid place-items-center rounded-2xl border border-dashed border-sand-deep px-6 py-10 text-center">
      <span className="grid size-11 place-items-center rounded-xl bg-ink/[0.05]"><Icon className="size-5 text-muted" /></span>
      <p className="mt-3 text-[15px] font-semibold">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-muted">{children}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("k-shimmer rounded-[20px] border border-sand bg-paper", className)} />;
}

/** Page header for app pages: small eyebrow, crisp title, actions on the right. */
export function PageTitle({ kicker, title, children, sub }: { kicker?: string; title: ReactNode; children?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="animate-fade-up mb-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          {kicker && <p className="flex items-center gap-2 font-mono text-[11px] tracking-[0.14em] text-muted uppercase"><span className="size-1.5 rounded-full bg-saffron" />{kicker}</p>}
          <h1 className="mt-2.5 text-[2rem] leading-[1.05] font-semibold tracking-[-0.04em] sm:text-[2.6rem]">{title}</h1>
          {sub && <p className="mt-2.5 max-w-[64ch] text-[14.5px] leading-relaxed text-muted">{sub}</p>}
        </div>
        {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      </div>
    </div>
  );
}

/** Section divider inside a page. */
export function SectionHead({ n, title, sub, id, action }: { n: string; title: string; sub?: string; id?: string; action?: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-28 pt-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <span className="font-mono text-[12px] text-saffron tabular">{n}</span>
          <h2 className="text-[1.2rem] leading-none font-semibold tracking-[-0.02em]">{title}</h2>
          {sub && <span className="hidden text-[13px] text-muted sm:inline">{sub}</span>}
        </div>
        {action}
      </div>
      <hr className="k-rule mt-3 mb-5" />
    </div>
  );
}

/** Small tile for bento grids: label, big value, footnote. */
export function Tile({ label, value, foot, icon: Icon, tone = "saffron", className, children }: { label: string; value?: ReactNode; foot?: ReactNode; icon?: LucideIcon; tone?: "saffron" | "forest" | "rose" | "navy" | "teal" | "danger"; className?: string; children?: ReactNode }) {
  const t = { saffron: "bg-saffron-soft text-saffron", forest: "bg-forest-soft text-forest", rose: "bg-rose-soft text-rose", navy: "bg-navy-soft text-navy", teal: "bg-teal-soft text-teal", danger: "bg-danger-soft text-danger" }[tone];
  return (
    <section className={cx("k-glass k-spot relative overflow-hidden rounded-[22px] p-5", className)}>
      {Icon && <span className={cx("mb-3.5 grid size-10 place-items-center rounded-[13px] shadow-[inset_0_1px_0_rgba(255,255,255,.5)]", t)}><Icon className="size-[18px]" strokeWidth={2.1} /></span>}
      <p className="text-[13px] font-medium text-muted">{label}</p>
      {value !== undefined && <p className="mt-1.5 text-[1.85rem] leading-none font-semibold tracking-[-0.04em] tabular">{value}</p>}
      {children}
      {foot && <p className="mt-2 text-[12px] text-muted">{foot}</p>}
    </section>
  );
}

/** Pill tabs (segmented control). */
export function Segmented<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string }) {
  return (
    <div className={cx("inline-flex rounded-full border border-[var(--k-glass-edge)] bg-ink/[0.05] p-1", className)} role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value} onClick={() => onChange(o.value)}
          className={cx("rounded-full px-3 py-1 text-[12px] font-semibold transition", o.value === value ? "bg-paper text-ink shadow-[0_1px_3px_rgba(0,0,0,.12)]" : "text-muted hover:text-ink")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** The row of key numbers under a page title: the first thing to read on every page. */
export function StatRow({ items, className }: { items: { label: string; value: ReactNode; foot?: ReactNode; icon?: LucideIcon; tone?: "saffron" | "forest" | "rose" | "navy" | "teal" | "danger" }[]; className?: string }) {
  return (
    <div className={cx("stagger grid grid-cols-2 gap-4 xl:grid-cols-4", className)}>
      {items.map((x) => <Tile key={x.label} label={x.label} value={x.value} foot={x.foot} icon={x.icon} tone={x.tone} />)}
    </div>
  );
}
