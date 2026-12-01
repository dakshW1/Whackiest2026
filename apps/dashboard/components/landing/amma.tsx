"use client";
/**
 * Amma's living room, drawn in SVG. Flat, warm, Indian: marigold toran, arched window with a grill,
 * a wall clock, an indigo sofa, a tulsi pot, chai in a steel tumbler, and a keypad phone.
 * The page drives it: time of day (sky, lamp, clock) follows the scroll; pose and expression follow the scene.
 */
import { AnimatePresence, animate, motion, useMotionValue, useMotionValueEvent, useTransform, type MotionValue } from "motion/react";
import { useEffect, useState } from "react";

export type Pose = "rest" | "phone" | "chest";
export type Face = "smile" | "listen" | "worried" | "pain";

const MOUTH: Record<Face, string> = { smile: "M309 232 Q321 243 333 232", listen: "M311 234 Q321 240 331 234", worried: "M311 236 Q321 232 331 236", pain: "M310 236 Q315 233 321 236 Q327 239 332 235" };
const SKIN = "#b97a52", SKIN_D = "#9c623c", HAIR = "#e9e4dc", HAIR_D = "#cbc2b6";
const SAREE = "#9c2b52", SAREE_D = "#7c1f41", GOLD = "#e5ab3f", BLOUSE = "#2f7479";
/** Appa: a white veshti with a gold kasavu border and a light-blue kurta. */
const VESHTI = "#efe9dc", VESHTI_D = "#d6ccb6", KURTA = "#6f93b8", KURTA_D = "#56799d";

/** Wall clock: hands sweep to the scene's time (minutes since midnight). */
function Clock({ minutes }: { minutes: number }) {
  const mv = useMotionValue(minutes);
  const [m, setM] = useState(minutes);
  useEffect(() => { const c = animate(mv, minutes, { duration: 1.1, ease: [0.4, 0, 0.2, 1] }); return () => c.stop(); }, [minutes, mv]);
  useMotionValueEvent(mv, "change", setM);
  const h = ((m / 60) % 12) * 30, mn = (m % 60) * 6;
  return (
    <g>
      <line x1="540" y1="112" x2="540" y2="97" stroke="#2b211c" strokeWidth="3.4" strokeLinecap="round" transform={`rotate(${h} 540 112)`} />
      <line x1="540" y1="112" x2="540" y2="90" stroke="#2b211c" strokeWidth="2" strokeLinecap="round" transform={`rotate(${mn} 540 112)`} />
      <circle cx="540" cy="112" r="2.6" fill="#ef7d12" />
    </g>
  );
}

export function AmmaRoom({ p, pose, face, ringing, alarm, talking, minutes, fit, bare, who = "amma" }: { p: MotionValue<number>; pose: Pose; face: Face; ringing: boolean; alarm: boolean; talking: boolean; minutes: number; /** SVG preserveAspectRatio, e.g. "xMidYMin slice" to fill a wide hero. */ fit?: string; /** Skip the night shade and alarm glow (the hero draws them edge to edge). */ bare?: boolean; /** Which parent to draw: from the profile's gender, never guessed from a name. */ who?: "amma" | "appa" }) {
  // sky: morning → late morning → night
  // Scenes sit at p ≈ (k + 0.5) / 8: mornings until the scam (k = 6), night only for the emergency (k = 7).
  const appa = who === "appa";
  const TOP = appa ? KURTA : BLOUSE;
  const sky1 = useTransform(p, [0, 0.62, 0.76, 0.86, 0.9, 1], ["#8fc9ee", "#86c4ef", "#6fb8f0", "#6fb8f0", "#151b3a", "#10142c"]);
  const sky2 = useTransform(p, [0, 0.62, 0.76, 0.86, 0.9, 1], ["#fde2bf", "#e8eef0", "#d6ecfa", "#d6ecfa", "#2c2f5c", "#23264d"]);
  const sunY = useTransform(p, [0, 0.8, 0.9], [205, 104, 320]);
  const moonO = useTransform(p, [0.86, 0.9], [0, 1]);
  const shade = useTransform(p, [0.86, 0.91], [0, 0.42]);
  const lamp = useTransform(p, [0.86, 0.91], [0, 1]);

  return (
    <svg viewBox="0 0 640 560" preserveAspectRatio={fit} className="absolute inset-0 size-full" role="img" aria-label="An illustration of Amma at home on her sofa, with a keypad phone">
      <defs>
        <linearGradient id="k-sky" x1="0" y1="0" x2="0" y2="1">
          <motion.stop offset="0%" style={{ stopColor: sky1 }} />
          <motion.stop offset="100%" style={{ stopColor: sky2 }} />
        </linearGradient>
        <clipPath id="k-win"><path d="M78 262V128a82 82 0 0 1 164 0v134z" /></clipPath>
        <radialGradient id="k-lamp" cx="50%" cy="50%" r="50%"><stop offset="0%" stopColor="#ffc070" stopOpacity="0.75" /><stop offset="100%" stopColor="#ffc070" stopOpacity="0" /></radialGradient>
        <radialGradient id="k-alarm" cx="50%" cy="45%" r="60%"><stop offset="40%" stopColor="#ff3b3b" stopOpacity="0" /><stop offset="100%" stopColor="#ff3b3b" stopOpacity="0.35" /></radialGradient>
        <pattern id="k-rugdots" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="8" cy="8" r="1.6" fill="var(--st-rug-dot)" /></pattern>
      </defs>

      {/* wall, floor, rug */}
      <rect width="640" height="430" fill="var(--st-wall)" />
      <rect y="420" width="640" height="10" fill="var(--st-skirting)" />
      <rect y="430" width="640" height="130" fill="var(--st-floor)" />
      <ellipse cx="320" cy="512" rx="250" ry="36" fill="var(--st-rug)" />
      <ellipse cx="320" cy="512" rx="250" ry="36" fill="url(#k-rugdots)" />
      <ellipse cx="320" cy="512" rx="236" ry="29" fill="none" stroke={GOLD} strokeOpacity="0.55" strokeWidth="2" strokeDasharray="2 6" />

      {/* marigold toran */}
      <path d="M20 22 Q320 70 620 22" fill="none" stroke="#6c8a3c" strokeWidth="2" />
      {Array.from({ length: 23 }, (_, i) => {
        const t = i / 22, x = 20 + t * 600, y = 22 + Math.sin(Math.PI * t) * 24;
        return (
          <g key={i}>
            <circle cx={x} cy={y + 5} r="7.5" fill={i % 2 ? "#f6a21b" : "#ef7d12"} />
            <circle cx={x} cy={y + 5} r="3" fill={i % 2 ? "#ffc85c" : "#ffb04a"} />
            {i % 3 === 1 && <path d={`M${x - 5} ${y + 12} l5 12 l5 -12 z`} fill="#5f8a33" />}
          </g>
        );
      })}

      {/* arched window with sky, sun, moon, grill */}
      <path d="M70 268V128a90 90 0 0 1 180 0v140z" fill="var(--st-frame)" />
      <g clipPath="url(#k-win)">
        <rect x="70" y="30" width="190" height="240" fill="url(#k-sky)" />
        <motion.circle cx="190" cy={sunY} r="22" fill="#ffd36b" />
        <motion.circle cx="190" cy={sunY} r="34" fill="#ffd36b" opacity="0.25" />
        <motion.g style={{ opacity: moonO }}>
          <circle cx="128" cy="98" r="15" fill="#f4f1e6" /><circle cx="135" cy="93" r="13" fill="#1a1f42" />
          {[[200, 80], [220, 140], [110, 170], [160, 60], [230, 200]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.6" fill="#fff" className="animate-twinkle" />)}
        </motion.g>
        <path d="M78 262 Q130 236 170 246 T242 236 V262 Z" fill="#7f9b5a" opacity="0.55" />
      </g>
      <g stroke="var(--st-frame)" strokeWidth="5">
        <path d="M120 64V262M160 46V262M200 64V262" /><path d="M78 168H242" />
      </g>
      <rect x="60" y="264" width="200" height="12" rx="4" fill="var(--st-frame)" />

      {/* family photo + wall clock */}
      <rect x="396" y="78" width="78" height="62" rx="6" fill="var(--st-frame)" />
      <rect x="402" y="84" width="66" height="50" rx="3" fill="#d8c3a2" />
      <circle cx="420" cy="104" r="7" fill="#9c623c" /><rect x="412" y="112" width="16" height="22" rx="7" fill="#2f7479" />
      <circle cx="437" cy="101" r="8" fill="#b97a52" /><rect x="428" y="110" width="18" height="24" rx="8" fill="#9c2b52" />
      <circle cx="454" cy="106" r="6" fill="#9c623c" /><rect x="447" y="113" width="14" height="21" rx="6" fill="#e5ab3f" />
      <circle cx="540" cy="112" r="34" fill="var(--st-frame)" />
      <circle cx="540" cy="112" r="28" fill="var(--st-clock)" />
      {Array.from({ length: 12 }, (_, i) => <line key={i} x1={540 + Math.sin((i * Math.PI) / 6) * 22} y1={112 - Math.cos((i * Math.PI) / 6) * 22} x2={540 + Math.sin((i * Math.PI) / 6) * 25} y2={112 - Math.cos((i * Math.PI) / 6) * 25} stroke="#5a4a40" strokeWidth={i % 3 ? 1.2 : 2.4} />)}
      <Clock minutes={minutes} />

      {/* tulsi pot */}
      <g className="animate-sway">
        {[[-16, -54, -28], [0, -66, 0], [16, -54, 28], [-8, -40, -16], [9, -42, 18]].map(([dx, dy, rot], i) => (
          <ellipse key={i} cx={66 + dx} cy={420 + dy} rx="9" ry="17" fill={i % 2 ? "#4d7a35" : "#5f8f3e"} transform={`rotate(${rot} ${66 + dx} ${420 + dy})`} />
        ))}
        <path d="M66 414V368" stroke="#4d6a2c" strokeWidth="3" />
      </g>
      <path d="M38 412h56l-8 54H46z" fill="#c8643b" /><rect x="34" y="406" width="64" height="12" rx="4" fill="#b05530" />
      <path d="M52 428h28" stroke="#f4d9b0" strokeWidth="3" strokeLinecap="round" opacity="0.6" />

      {/* lamp glow (night) */}
      <motion.circle cx="600" cy="250" r="150" fill="url(#k-lamp)" style={{ opacity: lamp }} />
      <motion.g style={{ opacity: lamp }}><path d="M590 214h28l10 30h-48z" fill="#f2d39c" /><rect x="602" y="244" width="4" height="176" fill="#6b5847" /></motion.g>

      {/* sofa */}
      <rect x="150" y="250" width="340" height="160" rx="40" fill="var(--st-sofa)" />
      <rect x="168" y="268" width="304" height="20" rx="10" fill="var(--st-sofa-hi)" opacity="0.45" />
      <rect x="128" y="318" width="62" height="124" rx="28" fill="var(--st-sofa-d)" />
      <rect x="450" y="318" width="62" height="124" rx="28" fill="var(--st-sofa-d)" />
      <rect x="150" y="372" width="340" height="72" rx="24" fill="var(--st-sofa-d)" />
      <rect x="160" y="440" width="12" height="22" rx="4" fill="#4a3426" /><rect x="468" y="440" width="12" height="22" rx="4" fill="#4a3426" />
      <g transform="rotate(-12 205 328)"><rect x="174" y="296" width="68" height="62" rx="16" fill="#ef7d12" /><rect x="184" y="306" width="48" height="42" rx="10" fill="none" stroke="#ffc85c" strokeWidth="3" strokeDasharray="3 5" /></g>

      {/* side table with chai and the phone (when it rests) */}
      <ellipse cx="568" cy="392" rx="48" ry="11" fill="var(--st-table)" />
      <rect x="562" y="394" width="12" height="62" fill="var(--st-table-d)" />
      <ellipse cx="568" cy="458" rx="28" ry="6" fill="var(--st-table-d)" />
      <path d="M582 362h20l-3 28h-14z" fill="#c9cfd6" /><ellipse cx="592" cy="362" rx="10" ry="3" fill="#e9edf1" />
      {[0, 1].map((i) => <path key={i} d={`M${588 + i * 8} 352 q-5 -9 0 -17 q5 -8 0 -16`} fill="none" stroke="var(--st-steam)" strokeWidth="2.4" strokeLinecap="round" className="animate-steam" style={{ animationDelay: `${i * 1.2}s` }} />)}
      <AnimatePresence>
        {pose === "rest" && (
          <motion.g key="table-phone" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }}>
            <g className={ringing ? "animate-phone" : undefined} style={{ transformBox: "fill-box", transformOrigin: "center" }}>
              <rect x="536" y="356" width="22" height="36" rx="5" fill="#2a2744" />
              <rect x="540" y="360" width="14" height="11" rx="2" fill={ringing ? "#9ff0d6" : "#5c6a8a"} />
              {[0, 1, 2].map((r) => [0, 1, 2].map((c) => <rect key={`${r}${c}`} x={540 + c * 5} y={375 + r * 5} width="3.4" height="3" rx="0.8" fill="#6b6890" />))}
            </g>
            {ringing && [0, 1, 2].map((i) => <circle key={i} cx="547" cy="372" r="16" fill="none" stroke="#3fd6a8" strokeWidth="2.5" className="animate-ripple" style={{ animationDelay: `${i * 0.5}s`, transformBox: "fill-box", transformOrigin: "center" }} />)}
          </motion.g>
        )}
      </AnimatePresence>

      {/* ---------------- Amma (or Appa) ---------------- */}
      <g>
        {/* saree over the lap and legs */}
        <path d="M246 352 Q238 420 252 470 L262 500 H380 L390 470 Q404 420 396 352 Z" fill={appa ? VESHTI : SAREE} />
        <path d="M300 410V494M321 414V496M342 410V494" stroke={appa ? VESHTI_D : SAREE_D} strokeWidth="2" opacity="0.6" />
        <path d="M258 492 H384" stroke={GOLD} strokeWidth={appa ? 4 : 7} strokeLinecap="round" />
        {!appa && <path d="M258 482 H384" stroke={GOLD} strokeWidth="1.6" strokeDasharray="3 4" opacity="0.8" />}
        <ellipse cx="296" cy="507" rx="15" ry="6" fill={SKIN_D} /><ellipse cx="346" cy="507" rx="15" ry="6" fill={SKIN_D} />
        {!appa && <path d="M286 505h20M336 505h20" stroke={GOLD} strokeWidth="2" />}

        {/* torso: blouse, then the pallu across */}
        <path d="M270 268 Q321 256 372 268 L394 358 Q321 372 248 358 Z" fill={appa ? KURTA : BLOUSE} />
        {appa ? (
          <g>
            <path d="M321 266 V350" stroke={KURTA_D} strokeWidth="2.4" />
            {[284, 302, 320].map((y) => <circle key={y} cx="326" cy={y} r="2.4" fill="#e9eef4" />)}
            <path d="M262 352 Q321 366 380 352" stroke={KURTA_D} strokeWidth="2" fill="none" opacity="0.6" />
          </g>
        ) : (
          <>
            <path d="M262 272 L304 262 L400 356 L358 372 Z" fill={SAREE} />
            <path d="M304 262 L400 356" stroke={GOLD} strokeWidth="5" />
            <path d="M262 272 L358 372" stroke={GOLD} strokeWidth="3" opacity="0.85" />
            <path d="M298 300 l6 6 M318 318 l6 6 M338 338 l6 6" stroke={GOLD} strokeWidth="2.4" strokeLinecap="round" opacity="0.7" />
          </>
        )}

        {/* arms */}
        <AnimatePresence initial={false}>
          {pose === "chest" ? (
            <motion.g key="l-chest" initial={{ opacity: 0, rotate: -14 }} animate={{ opacity: 1, rotate: 0 }} exit={{ opacity: 0 }} transition={{ type: "spring", stiffness: 120, damping: 16 }} style={{ transformBox: "view-box", transformOrigin: "272px 278px" }}>
              <path d="M272 278 L258 334 L306 318" fill="none" stroke={SKIN} strokeWidth="19" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M272 278 L264 310" stroke={TOP} strokeWidth="25" strokeLinecap="round" />
              <circle cx="308" cy="316" r="11" fill={SKIN} />
              {!appa && <path d="M290 324 l4 -10" stroke={GOLD} strokeWidth="3" strokeLinecap="round" />}
            </motion.g>
          ) : (
            <motion.g key="l-rest" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
              <path d="M272 278 L254 340 L300 388" fill="none" stroke={SKIN} strokeWidth="19" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M272 278 L262 312" stroke={TOP} strokeWidth="25" strokeLinecap="round" />
              <circle cx="302" cy="389" r="11" fill={SKIN} />
              {appa ? <g><path d="M284 371 l8 8" stroke="#3b2c25" strokeWidth="5" strokeLinecap="round" /><circle cx="288" cy="375" r="3.6" fill="#e9eef4" stroke="#3b2c25" strokeWidth="1.4" /></g> : <path d="M283 372 l7 8 M287 368 l7 8" stroke={GOLD} strokeWidth="2.6" strokeLinecap="round" />}
            </motion.g>
          )}
        </AnimatePresence>
        <AnimatePresence initial={false}>
          {pose === "rest" ? (
            <motion.g key="r-rest" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
              <path d="M370 278 L390 338 L344 390" fill="none" stroke={SKIN} strokeWidth="19" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M370 278 L380 312" stroke={TOP} strokeWidth="25" strokeLinecap="round" />
              <circle cx="342" cy="391" r="11" fill={SKIN} />
              {!appa && <path d="M359 368 l-7 8 M355 364 l-7 8" stroke={GOLD} strokeWidth="2.6" strokeLinecap="round" />}
            </motion.g>
          ) : (
            <motion.g key="r-phone" initial={{ opacity: 0, rotate: 28 }} animate={{ opacity: 1, rotate: 0 }} exit={{ opacity: 0, rotate: 20 }} transition={{ type: "spring", stiffness: 110, damping: 15 }} style={{ transformBox: "view-box", transformOrigin: "370px 278px" }}>
              <path d="M370 278 L404 252 L366 216" fill="none" stroke={SKIN} strokeWidth="19" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M370 278 L392 262" stroke={TOP} strokeWidth="25" strokeLinecap="round" />
              <g transform="rotate(-18 360 206)">
                <rect x="350" y="184" width="19" height="42" rx="5" fill="#2a2744" />
                <rect x="353.5" y="188" width="12" height="10" rx="2" fill={talking ? "#9ff0d6" : "#5c6a8a"} />
              </g>
              <circle cx="366" cy="218" r="11" fill={SKIN} />
              {!appa && <path d="M392 246 l-9 -6 M396 242 l-9 -6" stroke={GOLD} strokeWidth="2.6" strokeLinecap="round" />}
            </motion.g>
          )}
        </AnimatePresence>

        {/* neck, mangalsutra */}
        <path d="M309 234h24v34h-24z" fill={SKIN_D} />
        {appa ? <path d="M304 264 L321 286 L338 264" fill="none" stroke={KURTA_D} strokeWidth="3" strokeLinejoin="round" /> : <>
          <path d="M300 262 Q321 286 342 262" fill="none" stroke="#2b211c" strokeWidth="1.6" strokeDasharray="1.5 2.5" />
          <circle cx="321" cy="280" r="3.4" fill={GOLD} />
        </>}

        {/* head (tilts toward the phone while she talks) */}
        <motion.g animate={{ rotate: pose === "rest" ? 0 : -6 }} transition={{ type: "spring", stiffness: 90, damping: 14 }} style={{ transformBox: "view-box", transformOrigin: "321px 252px" }}>
          {!appa && <circle cx="321" cy="166" r="21" fill={HAIR_D} />}
          <ellipse cx="321" cy="206" rx="37" ry="43" fill={SKIN} />
          {appa ? (
            <>
              <path d="M285 200 C283 166 359 166 357 200 C352 184 338 176 321 177 C304 176 290 184 285 200 Z" fill={HAIR} />
              <path d="M285 200 C283 208 284 214 287 218 L290 202 Z M357 200 C359 208 358 214 355 218 L352 202 Z" fill={HAIR} />
            </>
          ) : (
            <>
              <path d="M284 204 C282 158 360 158 358 204 C351 184 336 172 321 174 C306 172 291 184 284 204 Z" fill={HAIR} />
              <path d="M284 204 C281 214 283 224 287 230 L290 206 Z M358 204 C361 214 359 224 355 230 L352 206 Z" fill={HAIR} />
              <path d="M321 163 V176" stroke={HAIR_D} strokeWidth="2" />
              <path d="M296 176 Q308 168 321 170 M346 176 Q334 168 321 170" fill="none" stroke={HAIR_D} strokeWidth="1.5" opacity="0.7" />
            </>
          )}
          <ellipse cx="284" cy="212" rx="6" ry="10" fill={SKIN_D} /><ellipse cx="358" cy="212" rx="6" ry="10" fill={SKIN_D} />
          {!appa && <><circle cx="284" cy="225" r="3.6" fill={GOLD} /><circle cx="358" cy="225" r="3.6" fill={GOLD} /></>}
          {/* brows */}
          <path d={face === "pain" || face === "worried" ? "M297 191 q8 -2 15 3 M330 194 q7 -5 15 -3" : "M297 192 q8 -5 15 -1 M330 191 q7 -4 15 1"} fill="none" stroke="#8b7b70" strokeWidth="2.2" strokeLinecap="round" />
          {/* eyes behind glasses */}
          <g className="animate-blink">
            {face === "smile" ? (
              <path d="M300 209 q5 -5 10 0 M332 209 q5 -5 10 0" fill="none" stroke="#2b1d17" strokeWidth="2.4" strokeLinecap="round" />
            ) : (
              <><ellipse cx="305" cy="208" rx="2.6" ry="3" fill="#2b1d17" /><ellipse cx="337" cy="208" rx="2.6" ry="3" fill="#2b1d17" /></>
            )}
          </g>
          <circle cx="305" cy="207" r="12.5" fill="#ffffff" fillOpacity="0.16" stroke="#3b2c25" strokeWidth="2.2" />
          <circle cx="337" cy="207" r="12.5" fill="#ffffff" fillOpacity="0.16" stroke="#3b2c25" strokeWidth="2.2" />
          <path d="M317.5 206 q3.5 -3 7 0 M292.5 205 L286 202 M349.5 205 L356 202" fill="none" stroke="#3b2c25" strokeWidth="2" />
          {!appa && <circle cx="321" cy="189" r="3.4" fill="#c4262e" />}
          <path d="M321 213 q-4 9 1 11" fill="none" stroke={SKIN_D} strokeWidth="2" strokeLinecap="round" />
          {appa ? <path d="M303 229 Q312 222 321 226 Q330 222 339 229 Q330 231 321 228 Q312 231 303 229 Z" fill={HAIR} stroke={HAIR_D} strokeWidth="1" /> : <circle cx="327" cy="222" r="2" fill="none" stroke={GOLD} strokeWidth="1.4" />}
          <circle cx="296" cy="226" r="7" fill="#e0657a" opacity="0.22" /><circle cx="346" cy="226" r="7" fill="#e0657a" opacity="0.22" />
          {/* mouth */}
          <motion.path d={MOUTH[face]} initial={false} animate={{ d: MOUTH[face] }} transition={{ duration: 0.4 }} fill="none" stroke="#7a3b2a" strokeWidth="2.6" strokeLinecap="round" />
          {talking && <motion.ellipse cx="321" cy="236" rx="4" ry="2.6" fill="#7a3b2a" initial={{ scaleY: 0.4 }} animate={{ scaleY: [0.4, 1, 0.5, 1, 0.4] }} transition={{ duration: 0.9, repeat: Infinity }} style={{ transformBox: "fill-box", transformOrigin: "center" }} />}
        </motion.g>
      </g>

      {/* night shade + emergency glow */}
      {!bare && <motion.rect width="640" height="560" fill="#0b1030" style={{ opacity: shade }} pointerEvents="none" />}
      <motion.circle cx="600" cy="250" r="170" fill="url(#k-lamp)" style={{ opacity: lamp }} pointerEvents="none" />
      <AnimatePresence>{alarm && !bare && <motion.rect key="alarm" width="640" height="560" fill="url(#k-alarm)" initial={{ opacity: 0 }} animate={{ opacity: [0.4, 1, 0.4] }} exit={{ opacity: 0 }} transition={{ duration: 1.4, repeat: Infinity }} pointerEvents="none" />}</AnimatePresence>
    </svg>
  );
}
