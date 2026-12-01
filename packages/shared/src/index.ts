/**
 * Shared types and constants for KaiseHo / Ek Call.
 * Section 11 (data model) and Section 6.2 (risk tiers) of plan.md are the contract.
 * Do not rename fields without updating plan.md first.
 */
import { z } from "zod";

// ---------- enums ----------
export const Slot = z.enum(["morning", "afternoon", "evening", "night"]);
export type Slot = z.infer<typeof Slot>;

export const MedStatus = z.enum(["taken", "missed", "unsure"]);
export type MedStatus = z.infer<typeof MedStatus>;

export const Severity = z.enum(["info", "watch", "urgent", "emergency"]);
export type Severity = z.infer<typeof Severity>;

export const AlertType = z.enum([
  "scam", "emergency", "no_answer", "missed_meds", "low_mood", "refill", "pause", "message", "health_change", "appointment",
  "pension", "occasion", "vital", "need", "story", "mind", "errand", "advisory", "bill", "plan", "automation",
  "bridge", "checkin", "household", "fasting", "lab", "voice",
]);
export type AlertType = z.infer<typeof AlertType>;

export const MemoryType = z.enum(["person", "event", "health", "preference", "story", "plan"]);
export type MemoryType = z.infer<typeof MemoryType>;

export const ScamPattern = z.enum([
  "digital_arrest", "courier_parcel", "kyc_update", "electricity_cut", "relative_emergency",
  "lottery_prize", "safe_account", "remote_access", "otp_request", "investment_scheme", "none",
]);
export type ScamPattern = z.infer<typeof ScamPattern>;

export const ScamVerdict = z.enum(["likely_scam", "possible_scam", "probably_safe"]);
export type ScamVerdict = z.infer<typeof ScamVerdict>;

/** Languages KaiseHo speaks. English is the default; the agents switch automatically when she speaks another. */
export type Lang = "en" | "hi" | "kn" | "ta" | "te" | "mr" | "bn" | "gu" | "ml" | "pa";
export const LANGS: Lang[] = ["en", "hi", "kn", "ta", "te", "mr", "bn", "gu", "ml", "pa"];
export const LANG_NAME: Record<Lang, string> = {
  en: "English", hi: "Hindi", kn: "Kannada", ta: "Tamil", te: "Telugu", mr: "Marathi", bn: "Bengali", gu: "Gujarati", ml: "Malayalam", pa: "Punjabi",
};

// ---------- risk tiers (Section 6.2) ----------
export const TIERS = ["T0", "T1", "T2", "T3"] as const;
export type Tier = (typeof TIERS)[number];
export const TIER_LABEL: Record<Tier, string> = {
  T0: "Read",
  T1: "Log",
  T2: "Outward",
  T3: "Safety override",
};

// ---------- entities (Section 11) ----------
export interface Family {
  familyId: string;
  name: string;
  createdAt: string;
  familyTokenHash?: string;
  /** Secret for the family's calendar feed (.ics) and health sheet (.csv) links. Rotatable. */
  feedToken?: string;
  settings: { quietHours?: { start: string; end: string }; digestDay: string; digestTime: string };
}

export interface Member {
  familyId: string;
  memberId: string;
  name: string;
  relation: "son" | "daughter" | "spouse" | "neighbour" | "grandchild" | "other";
  phone?: string;
  telegramChatId?: string;
  /** grandchild: joins story calls only, never gets alerts. */
  role: "primary" | "secondary" | "neighbour" | "grandchild";
  alertLevels: Severity[];
  language: Lang;
}

export interface Elder {
  elderId: string;
  familyId: string;
  name: string;
  preferredName: string;
  gender?: string;
  age?: number;
  languages: Lang[];
  primaryLanguage: Lang;
  phone: string;
  city: string;
  lat?: number;
  lon?: number;
  address?: string;
  tz: string;
  callTimeLocal: string;
  callDays: number[];
  conditions: string[];
  /** pending_consent: onboarded by family, no daily calls until the elder says yes in the consent call. */
  status: "active" | "paused" | "stopped" | "pending_consent";
  pausedUntil?: string;
  privacy: { shareMedicines: boolean; shareWellbeing: boolean; shareMemories: boolean };
  consentId?: string;
  /** Clinics the family has added (for the clinic-calling agent). */
  clinics?: Clinic[];
  /** Pension life certificate (Jeevan Pramaan), due every November (plan.md P2-9). */
  pension?: PensionInfo;
  /** Emergency health card (QR for neighbours / paramedics). */
  allergies?: string[];
  bloodGroup?: string;
  cardToken?: string;
  /** Readings she checks at home and can tell KaiseHo by voice. */
  vitalsTracked?: VitalKind[];
  /** Her doctor's ranges (defaults are general adult ranges, not medical advice). */
  vitalTargets?: Partial<VitalTargets>;
  /** LPG cylinder: last refill date and her usual interval, to ask before it runs out. */
  gas?: { lastRefill?: string; intervalDays?: number };
  /** How KaiseHo sounds to her: "clear" = short and to the point, "warm" = chatty and affectionate. Her choice. */
  voiceStyle?: VoiceStyle;
  /** Hospital emergency desk the family saved: rung with her details in an emergency. */
  hospital?: { name: string; phone: string };
  /** Her doctor's written plan for fasting days (Ekadashi, Navratri...): only the family sets it, KaiseHo only repeats it. */
  fastingPlan?: { text: string; setBy: string; setAt: string };
  /** Expiring read-only link to her doctor brief, for the doctor (Automations: doctor_brief). */
  doctorShare?: { token: string; expiresAt: string; appointmentId?: string };
  createdAt: string;
}
export type VoiceStyle = "clear" | "warm";

/** Her life stories, told in calls and kept as a book for the family (with her consent). */
export interface Story {
  elderId: string;
  familyId: string;
  storyId: string;
  title: string;
  text: string;
  era?: string;
  people: string[];
  place?: string;
  /** The question that prompted it (from the bank or a family member). */
  prompt?: string;
  askedBy?: string;
  callId?: string;
  createdAt: string;
}
/** A question a family member wants KaiseHo to ask her ("How did you and Appa meet?"). */
export interface StoryAsk {
  elderId: string;
  askId: string;
  question: string;
  fromName: string;
  status: "waiting" | "asked" | "answered";
  storyId?: string;
  createdAt: string;
}
/** Mind gym: playful memory games in calls, compared only with her own usual. */
export type GameKind = "word_recall" | "category_naming" | "story_recall";
export interface GameResult {
  elderId: string;
  gameId: string;
  date: string;
  game: GameKind;
  score: number;
  max: number;
  detail?: string;
  callId?: string;
  createdAt: string;
}

export interface Medication {
  elderId: string;
  medId: string;
  name: string;
  dose: string;
  slots: Slot[];
  withFood?: "before" | "after" | "any";
  startDate: string;
  endDate?: string;
  stockCount?: number;
  refillThresholdDays?: number;
  active: boolean;
  addedBy: string;
  /** Critical medicines get a short follow-up call when a dose isn't taken yet. */
  critical?: boolean;
}

export interface MedLog {
  elderId: string;
  sk: string; // `${date}#${medId}#${slot}`
  date: string;
  medId: string;
  medName: string;
  slot: Slot;
  status: MedStatus;
  callId: string;
  note?: string;
  loggedAt: string;
}

export interface CheckIn {
  elderId: string;
  callId: string;
  date: string;
  mood?: number;
  sleep?: "good" | "ok" | "poor";
  pain?: { where: string; level: number };
  energy?: number;
  appetite?: "good" | "ok" | "low";
  /** Who she saw or spoke to today (from natural conversation, not a rating). */
  social?: "met_people" | "phone_only" | "alone";
  /** Did she step out or move about today. */
  activity?: "went_out" | "active_home" | "rested";
  /** One good moment she shared ("the jasmine bloomed"). */
  highlight?: string;
  notes?: string;
  /** Weekly scam "vaccine" drill asked in this call (plan.md P2-7). */
  scamDrill?: { id: string; question: string; passed: boolean; answer?: string };
  updatedAt: string;
}

export type CallReason = "daily" | "consent" | "reminder" | "callback" | "followup" | "checkin" | "message" | "briefing" | "inbound";

export interface CallSummary {
  family_en: string;
  family_native: string;
  highlights: string[];
  flags: { type: string; severity: "watch" | "urgent"; evidence: string }[];
  mood?: number;
  source: "llm" | "rules";
}

export interface Call {
  elderId: string;
  callId: string;
  reason: string;
  status: "scheduled" | "ringing" | "in_progress" | "completed" | "no_answer" | "failed";
  attempt: number;
  conversationId?: string;
  callSid?: string;
  startedAt?: string;
  endedAt?: string;
  durationSec?: number;
  familyMessagesSent: number;
  /** "live" = placed through ElevenLabs; "simulated" = no keys configured (dev/demo). */
  mode?: "live" | "simulated" | "browser";
  summary?: CallSummary;
  qualityChecks?: Record<string, boolean>;
  /** Voice vitality from turn timings: speaking pace and how long she takes to reply. */
  voice?: { wpm: number; replyGapSec: number; turns: number };
  /** Inbound: who rang the KaiseHo number (elder / family member / shop / unknown). */
  inbound?: { kind: "elder" | "family" | "vendor" | "unknown"; who?: string; seconds?: number; /** What a child/shop/stranger said (never treated as her check-in). */ note?: string };
  /** Specialist agents that took over during the call (Sehat, Chaukidar, Munshi). */
  agents?: string[];
  /** A family member joined this live call (Setu). */
  joinedBy?: string;
  /** Requests she made that the agent didn't act on, created after the call by the safety net. */
  caught?: string[];
}

export interface Turn {
  callId: string;
  elderId: string;
  idx: number;
  role: "agent" | "elder";
  text: string; // always redacted
  purgeAt: string;
}

export interface Consent {
  elderId: string;
  consentId: string;
  callId: string;
  dailyCalls: boolean;
  preferredTime?: string;
  shareMedicines: boolean;
  shareWellbeing: boolean;
  shareMemories: boolean;
  notes?: string;
  recordedAt: string;
}

export interface Reminder {
  elderId: string;
  reminderId: string;
  kind: "reminder" | "callback";
  text: string;
  whenUtc: string;
  status: "scheduled" | "done" | "cancelled";
  createdAt: string;
  /** "elder" (asked in a call) or "family:<memberId>". */
  createdBy?: string;
}

export type VitalKind = "sugar" | "bp" | "weight" | "spo2" | "temperature";
export interface VitalTargets {
  sugarFasting: [number, number];
  sugarAfterFood: [number, number];
  bpSystolic: [number, number];
  bpDiastolic: [number, number];
  spo2Min: number;
}
/** A home reading she tells KaiseHo ("sugar was 140 this morning", "BP 150 by 90"). */
export interface Vital {
  elderId: string;
  vitalId: string;
  kind: VitalKind;
  value: number;
  /** Diastolic for BP. */
  value2?: number;
  unit: string;
  context?: "fasting" | "after_food" | "random" | "morning" | "evening";
  date: string;
  measuredAt: string;
  status: "normal" | "high" | "low" | "very_high" | "very_low";
  source: "voice" | "family" | "watch";
  callId?: string;
}

export type NeedCategory = "groceries" | "medicine" | "gas" | "household" | "repair" | "other";
/** Household needs she mentions ("atta is finishing", "the cylinder is low"); a sibling claims it. */
export interface Need {
  elderId: string;
  familyId: string;
  needId: string;
  item: string;
  category: NeedCategory;
  urgency: "normal" | "soon";
  status: "open" | "claimed" | "done";
  claimedBy?: string;
  /** What the elder has already been told ("claimed" = someone is arranging it, "done"). */
  elderToldStatus?: "claimed" | "done";
  createdAt: string;
  updatedAt: string;
  source: "voice" | "family";
}

export type LifeCertStatus = "pending" | "done" | "not_yet" | "needs_help";
export interface PensionInfo {
  pensioner: boolean;
  /** Where the pension is credited, e.g. "SBI, Mysuru main branch" (never an account number). */
  disbursedBy?: string;
  kind?: "central" | "state" | "defence" | "epfo" | "bank" | "other";
  /** Status for the current year's life certificate. */
  lifeCert?: { year: number; status: LifeCertStatus; method?: string; updatedAt: string; askedOn?: string };
}

export type OccasionKind = "birthday" | "anniversary" | "festival" | "other";
/** Family occasions (plan.md P2-10). Festivals come from festivals.json, not from this table. */
export interface Occasion {
  familyId: string;
  occasionId: string;
  /** The elder it matters to; undefined = every elder in the family. */
  elderId?: string;
  title: string; // "Aarav's birthday"
  kind: OccasionKind;
  /** "MM-DD" repeats every year; "YYYY-MM-DD" happens once. */
  date: string;
  person?: string; // "Aarav"
  relation?: string; // "grandson"
  /** True when the occasion is the elder's own (her birthday): KaiseHo wishes her, family is nudged. */
  isElders?: boolean;
  wishedYears?: number[];
  familyToldYears?: number[];
  createdBy: string;
  createdAt: string;
}

export interface FamilyCall {
  familyId: string;
  elderId: string;
  id: string;
  by: string; // member name
  source: "button" | "elder_mentioned";
  at: string;
}

export interface Clinic {
  clinicId: string;
  name: string;
  doctor: string;
  phone: string;
}

export type AppointmentStatus = "requested" | "calling" | "confirmed" | "no_slot" | "failed" | "cancelled";

/** Clinic-calling agent (plan.md P2-14): KaiseHo calls the clinic on the elder's behalf. */
export interface Appointment {
  elderId: string;
  familyId: string;
  appointmentId: string;
  clinicId: string;
  clinicName: string;
  doctor: string;
  preferred: string; // "Thursday morning" in the elder's words
  reason: string; // only ever "follow-up visit"-level detail is shared with the clinic
  status: AppointmentStatus;
  slotLocalIso?: string;
  slotSpoken?: string;
  notes?: string;
  requestedBy: string; // "elder" | "family:<memberId>"
  mode?: "live" | "simulated";
  createdAt: string;
  updatedAt: string;
}

export type VendorKind = "gas" | "chemist" | "grocery" | "repair" | "lab" | "driver" | "other";

/** A local business the family trusts (Errands). KaiseHo can only ever dial these. */
export interface Vendor {
  familyId: string;
  vendorId: string;
  /** Whose errands this shop serves (both parents can share a chemist). */
  elderIds: string[];
  name: string; // "Chamundi Gas Agency (Indane)"
  kind: VendorKind;
  /** Server-side only: never in MCP results, never in a prompt (masked in API responses). */
  phone: string;
  /** What the shop speaks. */
  language: Lang;
  hours?: { open: string; close: string; closedDays: number[] }; // "09:30", "19:00", [0] = Sunday
  /** e.g. the LPG consumer number. Told ONLY to this vendor, masked (••4411) everywhere else. */
  customerRef?: string;
  notes?: string; // "ask for Ramesh"
  /** Phone-menu path for shops with an IVR, e.g. "press 1 for refill, then say the consumer number". */
  ivr?: string;
  /** What the errands agent learned on its calls (the person at the counter, hours, delivery area…), used on the next call. */
  learned?: { contactName?: string; facts: { text: string; at: string }[] };
  /** The family's standing OK for routine errands (e.g. a monthly medicine refill). */
  standing?: { autoApprove: boolean; maxPerMonth: number };
  /** The shop asked not to be called by an AI: errands become manual cards for the family. */
  optedOut?: boolean;
  addedBy: string;
  createdAt: string;
  updatedAt: string;
}

export type ErrandIntent = "order" | "ask";
export interface ErrandOptions {
  /** If the shop needs a person (payment, a choice, directions), transfer the call to this family member. */
  connectMemberId?: string;
  /** Don't confirm above this price (rupees): the family decides. */
  maxPrice?: number;
  /** Ask for the earliest slot they have. */
  earliest?: boolean;
  /** The shop may have this family member's number to call before delivery. */
  shareMemberId?: string;
  /** Ask the name of the person on the phone, for next time. */
  askName?: boolean;
}
export type ErrandStatus =
  | "awaiting_approval" | "queued" | "calling"
  | "booked" | "answered" | "callback" | "unavailable" | "needs_family"
  | "failed" | "delivered" | "cancelled";
export interface ErrandItem { name: string; qty?: string; note?: string }
export type VendorRequest = "prescription_needed" | "advance_payment" | "address_confirm" | "other";

/** Errands (Ho Jayega): KaiseHo phones one of her saved shops to book something or ask a question. */
export interface Errand {
  elderId: string;
  familyId: string;
  errandId: string;
  vendorId: string;
  vendorName: string;
  kind: VendorKind;
  intent: ErrandIntent;
  items: ErrandItem[];
  question?: string;
  /** Household-list items this errand covers. */
  needIds?: string[];
  preferredWindow?: string;
  /** She asked for the shop to be called at a time ("call him at 3:15"): not before this, once approved. */
  callAfter?: string;
  payment: "cash_on_delivery" | "family_pays_vendor";
  requestedBy: string; // "elder" | "family:<memberId>" | "claude:<memberId>" | "system"
  /** A human member (or "standing:<vendorId>"); never the model. */
  approvedBy?: string;
  status: ErrandStatus;
  attempts: { at: string; conversationId?: string; result: string }[];
  nextAttemptAt?: string;
  outcome?: {
    summary: string;
    etaLocalIso?: string;
    etaSpoken?: string;
    price?: number;
    reference?: string;
    answer?: string;
    substituteOffered?: string;
    vendorRequests?: { kind: VendorRequest; detail?: string }[];
  };
  /** The family's own words for the shop agent (up to 500 characters), e.g. "ask for the 5 kg cylinder, not 14". */
  instructions?: string;
  /** Things the agent may do on this call, each switched on by the family. */
  options?: ErrandOptions;
  /** Exactly what KaiseHo told the shop (shown on cards, kept for the audit). */
  disclosed: string[];
  priceFlag?: string;
  elderTold?: boolean;
  deliveredConfirmedBy?: "elder" | "family";
  /** The Telegram/dashboard cards for this errand, so every copy updates live. */
  alertIds?: string[];
  callMode?: "live" | "simulated";
  createdAt: string;
  updatedAt: string;
}

// ---------- Automations (docs/n8n.md): built in today, n8n plugs in later ----------
export type AutomationId =
  | "calendar_sync" | "doctor_brief" | "heat_watch" | "bills_pension"
  | "bp_watch" | "sunday_brief" | "neighbour_sms" | "health_sheet"
  | "checkin_call" | "voice_watch" | "lab_due" | "refill_autopilot" | "parivaar_call" | "kahani_call" | "hisaab" | "fasting_guard";

/** One family's switch for one automation ("recipe"). */
export interface Automation {
  familyId: string;
  automationId: AutomationId;
  enabled: boolean;
  /** Settings the family can change (heat threshold, wait minutes, brief time...). */
  params: Record<string, string | number | boolean>;
  /** Who switched it on (needed when it shares with someone outside the family app). */
  consentBy?: string;
  consentAt?: string;
  /** "builtin" runs in this server; "n8n" hands the side effects to the family's n8n workflows. */
  engine: "builtin" | "n8n";
  lastRun?: { at: string; ok: boolean; note: string; test?: boolean };
  runs: number;
  /** Idempotency marks: "heat:<elderId>" → date already checked, "doc:<apptId>" → sent, ... */
  marks: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

/** Advice for today that goes into her call (heat, heavy rain, storm, cold). */
export interface DayAdvisory {
  elderId: string;
  date: string; // local YYYY-MM-DD
  kind: "heat" | "rain" | "storm" | "cold" | "air" | "other";
  severity: "info" | "watch" | "warning";
  /** What KaiseHo tells her, in plain words (the agent says it in her language). */
  sayToHer: string;
  /** One line for the family. */
  forFamily: string;
  facts: { tempMax?: number; feelsLike?: number; rainMm?: number; rainChance?: number; uv?: number; code?: number };
  source: string; // "Open-Meteo forecast" | "n8n" | "family"
  createdBy: string;
  toldAt?: string;
  createdAt: string;
}

export type BillDocType = "bill" | "pension" | "delivery" | "scam" | "other";
export type BillCategory = "electricity" | "water" | "gas" | "phone" | "internet" | "tax" | "insurance" | "rent" | "pension" | "medicine" | "other";
/** A bill, pension credit, delivery note or scam message the family forwarded (or she mentioned). */
export interface Bill {
  elderId: string;
  familyId: string;
  billId: string;
  docType: BillDocType;
  category: BillCategory;
  provider: string; // "BESCOM", "Indane", "SBI pension"
  amount?: number;
  dueDate?: string; // YYYY-MM-DD
  /** due → paid; pension: received; scam: flagged; delivery/other: info. */
  status: "due" | "paid" | "received" | "flagged" | "info";
  /** Who pays: the family (default) or she pays it herself (then her call reminds her). */
  payer: "family" | "elder";
  summary: string;
  /** Masked reference (••4411); never a full account, card or Aadhaar number. */
  refMasked?: string;
  scamPattern?: string;
  errandId?: string;
  paidBy?: string;
  paidAt?: string;
  remindedOn?: string[];
  elderTold?: boolean;
  source: "telegram" | "dashboard" | "claude" | "voice" | "n8n";
  addedBy: string;
  createdAt: string;
  updatedAt: string;
}

/** Family plans she'd love to know about ("Ravi visiting Saturday"). */
export interface FamilyPlan {
  familyId: string;
  planId: string;
  elderIds: string[];
  who: string; // "Ravi", "Priya and Aarav"
  kind: "visit" | "call" | "trip" | "event" | "other";
  what: string; // "coming home for the weekend"
  date: string; // YYYY-MM-DD local
  time?: string; // "18:00"
  elderTold?: boolean;
  createdBy: string;
  createdAt: string;
}

/** The Sunday family meeting brief: how she was, what needs a decision, who does what. */
export interface FamilyBrief {
  elderId: string;
  familyId: string;
  briefId: string;
  weekStart: string;
  weekEnd: string;
  headline: string;
  sections: { title: string; lines: string[] }[];
  decisions: { text: string; owner?: string }[];
  source: "llm" | "rules";
  sentVia: string[];
  createdAt: string;
}

// ---------- Family line (Setu): live bridges, group calls, emergency ring-all ----------
export type BridgeKind = "connect" | "join_live" | "emergency" | "parivaar" | "kahani" | "shop";
export type LegStatus = "queued" | "ringing" | "answered" | "joined" | "pressed1" | "pressed2" | "declined" | "no_answer" | "busy" | "failed" | "left" | "completed" | "cancelled";
export interface BridgeLeg {
  legId: string;
  who: string;
  relation: string;
  role: "elder" | "family" | "neighbour" | "grandchild" | "hospital" | "vendor";
  memberId?: string;
  vendorId?: string;
  phoneMasked: string;
  callSid?: string;
  status: LegStatus;
  digit?: string;
  intro?: string;
  updatedAt: string;
}
/** A real phone bridge between Amma and her family (Twilio conference), or an emergency ring-all. */
export interface Bridge {
  familyId: string;
  elderId: string;
  bridgeId: string;
  kind: BridgeKind;
  conference: string;
  status: "ringing" | "live" | "ended" | "failed";
  mode: "live" | "simulated";
  legs: BridgeLeg[];
  reason: string;
  createdBy: string;
  alertId?: string;
  claimedBy?: string;
  /** Story calls: the question, and the recording/transcript if the family switched recording on. */
  storyQuestion?: string;
  storyId?: string;
  recordingUrl?: string;
  createdAt: string;
  updatedAt: string;
  endedAt?: string;
}

// ---------- Household (Ghar ka hisaab): maid, cook, milk, newspaper, driver ----------
export type ServiceKind = "maid" | "cook" | "milk" | "newspaper" | "driver" | "watchman" | "other";
export interface HouseholdService {
  familyId: string;
  elderId: string;
  serviceId: string;
  kind: ServiceKind;
  name: string; // "Sunita (maid)", "Nandini milk"
  /** Monthly salary (maid, cook, driver) or price per unit (milk per litre, newspaper per day). */
  pay: { type: "monthly"; amount: number; paidLeaves: number } | { type: "per_unit"; rate: number; unit: string; dailyQty: number };
  /** Days of the week they come (0 = Sunday); empty = every day. */
  days: number[];
  payDay: number; // day of month
  /** Ask about attendance in her call (only on days they're expected). */
  askInCall: boolean;
  active: boolean;
  createdAt: string;
}
export interface ServiceLog {
  elderId: string;
  serviceId: string;
  date: string;
  status: "came" | "absent" | "extra" | "partial";
  qty?: number;
  note?: string;
  source: "voice" | "family";
  createdAt: string;
}
export interface HisaabPayment { elderId: string; serviceId: string; month: string; amount: number; paidBy: string; paidAt: string }

// ---------- Care plus: lab tests at home, fasting days, health checks ----------
export interface LabTest {
  elderId: string;
  testId: string;
  name: string; // "HbA1c"
  everyDays: number;
  lastDone?: string;
  fasting: boolean;
  errandId?: string;
  nextBooked?: string; // local ISO of the home collection
}
export interface FastDay { elderId: string; date: string; occasion?: string; source: "voice" | "family"; toldFamily: boolean; createdAt: string }
/** A structured symptom check by Sehat Didi (no diagnosis): what she said and the red flags found. */
/**
 * One day of smartwatch data for an elder: Galaxy Watch → Samsung Health → Android Health Connect →
 * the Life Dashboard app's webhook → POST /webhooks/health. Every field is keyed so a re-sent record
 * overwrites itself (heart rate by minute, sleep and steps by Health Connect record id).
 */
export interface WatchDay {
  elderId: string;
  /** Her local date. */
  date: string;
  /** Daily step total from Health Connect (already de-duplicated across phone and watch). */
  steps?: number;
  /** Step records by id, used only when no daily total was sent. */
  stepRecords?: Record<string, number>;
  distanceM?: number;
  /** Heart rate by local minute of the day ("0-1439") → bpm. */
  hr?: Record<string, number>;
  restingHr?: number;
  /** Sleep sessions by record id, filed under the day she woke up. */
  sleep?: Record<string, { start: string; end: string; minutes: number; stages: Partial<Record<"awake" | "light" | "deep" | "rem" | "sleeping" | "unknown", number>> }>;
  updatedAt: string;
}
/** What the dashboard and the call context read: one day, summarised. */
export interface WatchDaySummary {
  date: string;
  steps?: number;
  restingHr?: number;
  avgHr?: number;
  minHr?: number;
  maxHr?: number;
  /** 24 hourly averages (null when no reading that hour). */
  hourlyHr: (number | null)[];
  sleepMinutes?: number;
  sleepStages?: Partial<Record<"awake" | "light" | "deep" | "rem", number>>;
  bedtime?: string;
  wakeTime?: string;
}

export interface HealthCheck {
  elderId: string;
  checkId: string;
  callId?: string;
  symptom: string;
  onset?: string;
  fast?: { face?: "normal" | "droop" | "unsure"; arms?: "normal" | "weak" | "unsure"; speech?: "normal" | "slurred" | "unsure" };
  redFlags: string[];
  outcome: "emergency" | "doctor_soon" | "watch" | "fine";
  createdAt: string;
}

export interface Digest {
  familyId: string;
  elderId: string;
  digestId: string;
  weekStart: string;
  weekEnd: string;
  script: string;
  audio?: { file: string; bytes: number; voice: string };
  source: "llm" | "rules";
  createdAt: string;
  sentVia: string[];
}

export interface Nudge {
  elderId: string;
  nudgeId: string;
  text: string; // "Amma sounded low 3 days in a row. Call her tonight?"
  reason: string;
  starters: { starter: string; why: string }[];
  createdAt: string;
  status: "open" | "done";
}

export interface Memory {
  elderId: string;
  memoryId: string;
  type: MemoryType;
  text: string;
  importance: number;
  private: boolean;
  followUpAfter?: string;
  followUpDone?: boolean;
  source: "tool" | "postcall";
  lastMentionedAt: string;
  createdAt: string;
}

export interface Alert {
  familyId: string;
  alertId: string;
  elderId: string;
  severity: Severity;
  type: AlertType;
  title: string;
  body: string;
  data: Record<string, unknown>;
  status: "open" | "acked" | "resolved";
  ackedBy?: string;
  ackedAt?: string;
  createdAt: string;
  notifiedVia: string[];
  /** Telegram copies of this alert, so a tap by one sibling updates everyone's message. */
  telegram?: { chatId: string; messageId: number; member: string }[];
}

export interface Message {
  elderId: string;
  messageId: string;
  direction: "to_elder" | "from_elder";
  fromName: string;
  text: string;
  /** Voice notes (grandchildren): audio kept for the family; the transcript is what KaiseHo says in the call. */
  kind?: "text" | "voice";
  audioKey?: string;
  relation?: string;
  /** Messages she asks KaiseHo to pass on later ("tell Ravi at 3:15"): when, how, to whom. */
  deliverAt?: string;
  via?: "telegram" | "call" | "both";
  toNames?: string[];
  relayStatus?: string;
  delivered: boolean;
  deliveredAt?: string;
  createdAt: string;
}

export interface Audit {
  elderId: string;
  sk: string;
  ts: string;
  actor: string; // "agent" | `family:${memberId}` | "system"
  tool: string;
  tier: Tier;
  argsRedacted: Record<string, unknown>;
  resultSummary: string;
  ok: boolean;
  callId?: string;
}

export type LiveEventType =
  | "call.scheduled" | "call.ringing" | "call.in_progress" | "call.ended"
  | "tool.called" | "tool.rejected"
  | "alert.created" | "alert.notified" | "alert.acked"
  | "summary.ready" | "digest.ready" | "briefing.calling" | "demo.reset"
  | "nudge.created" | "family_call.logged" | "schedule.updated" | "message.queued" | "appointment.updated" | "need.updated" | "vital.logged"
  | "story.saved" | "game.logged" | "errand.updated" | "watch.synced"
  | "automation.ran" | "advisory.set" | "bill.updated" | "plan.updated" | "brief.ready"
  | "bridge.updated" | "agent.switched" | "checkin.logged" | "household.updated" | "lab.updated";

export interface LiveEvent {
  id: number;
  ts: string;
  familyId: string;
  elderId?: string;
  type: LiveEventType;
  payload: Record<string, unknown>;
}

// ---------- helplines (Section 6.6) ----------
export const HELPLINES = {
  emergency: "112",
  cyberFraud: "1930",
  teleManas: "14416",
  elderline: "14567",
} as const;
