import { LANG_NAME, type Elder, type Slot } from "@kaiseho/shared";
import { localDate } from "../../engine/ids";
import { weatherNote } from "../../engine/weather";
import { getRepo } from "../../repo";
import { nextDrill } from "./health";
import { occasionsNote } from "./occasions";
import { pensionNote } from "./pension";
import { conversationPlan } from "./wellbeing";
import { vitalsNote } from "./vitals";
import { needsNote } from "./needs";
import { storyPrompt } from "./stories";
import { gameNote } from "./mindgym";
import { errandsNote } from "./errands";
import { advisoryNote } from "./automations";
import { familyPlansNote } from "./plans";
import { billsNote } from "./bills";
import { householdNote } from "./household";
import { fastingNote, healthCheckNote, labNote } from "./careplus";

/**
 * Context builder (plan.md Section 12.3): everything the agent needs, pushed as
 * ElevenLabs dynamic variables at call start, so the first 30 s need zero tool calls.
 * All values are strings (lists JSON-encoded). Private memories contribute topics only.
 */
const SLOT_WORDS: Record<Slot, string> = { morning: "after breakfast", afternoon: "after lunch", evening: "in the evening", night: "after dinner" };

export type DynamicVariables = Record<string, string>;

/** The agent's first line, in her language (English by default). n = her name, f = the family contact. */
export const GREETING: Record<string, (n: string, f: string) => string> = {
  en: (n, f) => `Hello ${n}, this is Saathi from KaiseHo, ${f}'s AI helper. How are you today?`,
  hi: (n, f) => `नमस्ते ${n}, मैं KaiseHo से साथी हूँ, ${f} की AI सहायक। आज आप कैसी हैं?`,
  kn: (n, f) => `ನಮಸ್ಕಾರ ${n}, ನಾನು KaiseHo ಇಂದ ಸಾಥಿ, ${f} ಅವರ AI ಸಹಾಯಕಿ. ಇವತ್ತು ಹೇಗಿದ್ದೀರಾ?`,
  ta: (n, f) => `வணக்கம் ${n}, நான் KaiseHo-விலிருந்து சாத்தி, ${f} அவர்களின் AI உதவியாளர். இன்று எப்படி இருக்கிறீர்கள்?`,
  te: (n, f) => `నమస్కారం ${n}, నేను KaiseHo నుండి సాథి, ${f} గారి AI సహాయకురాలిని. ఈ రోజు ఎలా ఉన్నారు?`,
  mr: (n, f) => `नमस्कार ${n}, मी KaiseHo कडून साथी, ${f} यांची AI मदतनीस. आज तुम्ही कशा आहात?`,
  bn: (n, f) => `নমস্কার ${n}, আমি KaiseHo থেকে সাথী, ${f}-এর AI সহায়ক। আজ কেমন আছেন?`,
  gu: (n, f) => `નમસ્તે ${n}, હું KaiseHo તરફથી સાથી, ${f}ની AI સહાયક. આજે તમે કેમ છો?`,
  ml: (n, f) => `നമസ്കാരം ${n}, ഞാൻ KaiseHo-യിൽ നിന്ന് സാഥി, ${f}-ന്റെ AI സഹായി. ഇന്ന് സുഖമാണോ?`,
  pa: (n, f) => `ਸਤ ਸ੍ਰੀ ਅਕਾਲ ${n}, ਮੈਂ KaiseHo ਤੋਂ ਸਾਥੀ, ${f} ਦੀ AI ਸਹਾਇਕ। ਅੱਜ ਤੁਸੀਂ ਕਿਵੇਂ ਹੋ?`,
};

export async function buildContext(
  elder: Elder,
  reason: string,
  callId: string,
  extras: { reminder_text?: string } = {},
): Promise<DynamicVariables> {
  const repo = getRepo();
  const today = localDate(elder.tz);
  const members = await repo.listMembers(elder.familyId);
  const primary = members.find((m) => m.role === "primary");
  const secondary = members.find((m) => m.role === "secondary");
  const neighbour = members.find((m) => m.role === "neighbour");
  const isDaily = reason === "daily" || reason === "checkin" || reason === "inbound";

  const meds = (await repo.listMedications(elder.elderId)).filter((m) => m.active);
  const medsToday = meds.flatMap((m) => m.slots.map((s) => `${m.name} ${m.dose} ${SLOT_WORDS[s]}`));
  const medIds: Record<string, string> = {};
  for (const m of meds) for (const s of m.slots) medIds[`${m.name} ${m.dose}|${s}`] = m.medId;

  const memories = await repo.listMemories(elder.elderId);
  const followUps = memories
    .filter((m) => !m.private && m.followUpAfter && m.followUpAfter <= today && !m.followUpDone)
    .sort((a, b) => b.importance - a.importance)
    .slice(0, 2)
    .map((m) => m.text);
  const privateTopics = memories.filter((m) => m.private).map((m) => m.type);

  const messages = (await repo.listMessages(elder.elderId))
    .filter((m) => m.direction === "to_elder" && !m.delivered)
    .slice(0, 2)
    .map((m) => ({ id: m.messageId, from: m.fromName, text: m.text }));

  const lastCompleted = (await repo.listCalls(elder.elderId)).find((c) => c.status === "completed" && c.summary);
  const lastSummary = lastCompleted?.summary?.family_en.split(/(?<=\.)\s/)[0] ?? "";

  // Weekly scam "vaccine" drill on regular check-ins only.
  const drill = reason === "daily" || reason === "checkin" ? await nextDrill(elder) : null;

  const now = new Date();
  const localTime = new Intl.DateTimeFormat("en-IN", { timeZone: elder.tz, hour: "numeric", minute: "2-digit", weekday: "long" }).format(now);

  return {
    elder_id: elder.elderId,
    call_id: callId,
    preferred_name: elder.preferredName,
    elder_name: elder.name,
    language: LANG_NAME[elder.primaryLanguage],
    family_contact_name: primary?.name ?? "your family",
    call_reason: reason,
    local_time: localTime,
    meds_today: medsToday.join("; ") || "none",
    med_ids: JSON.stringify(medIds),
    follow_ups: followUps.join("; ") || "none",
    family_messages: JSON.stringify(messages),
    last_call_summary: lastSummary || "This is one of the first calls.",
    weather_note: await weatherNote(elder.city, elder.lat, elder.lon),
    reminder_text: extras.reminder_text ?? "",
    scam_drill: drill ? `[id:${drill.id}] Ask: "${drill.q}" Safe answer: ${drill.good}` : "none",
    today_topics: reason === "daily" || reason === "checkin" ? await conversationPlan(elder, today) : "none",
    vitals_note: reason === "daily" || reason === "checkin" ? await vitalsNote(elder) : "none",
    needs_update: reason === "reminder" || reason === "quicktest" ? "none" : await needsNote(elder, today),
    errands_note: reason === "reminder" || reason === "quicktest" ? "none" : await errandsNote(elder, today),
    advisory_note: await advisoryNote(elder),
    family_plans_note: reason === "reminder" ? "none" : await familyPlansNote(elder),
    bills_note: reason === "reminder" || reason === "quicktest" ? "none" : await billsNote(elder),
    pension_note: reason === "daily" || reason === "checkin" ? pensionNote(elder, primary?.name ?? "the family", today) : "none",
    occasions: reason === "reminder" || reason === "quicktest" ? "none" : await occasionsNote(elder, today),
    story_prompt: reason === "daily" || reason === "checkin" ? await storyPrompt(elder, today) : "none",
    brain_game: await gameNote(elder, reason, today),
    voice_style: elder.voiceStyle === "warm"
      ? "WARM: she enjoys chatting. Take your time, react with feeling, follow her stories; still get every task done."
      : "PRECISE: short and to the point. One question at a time, no filler, no repeating what she said. Aim for 90 seconds unless something needs care.",
    household_note: isDaily ? await householdNote(elder) : "none",
    fasting_note: reason === "reminder" ? "none" : await fastingNote(elder),
    lab_note: reason === "reminder" ? "none" : await labNote(elder),
    health_check_note: isDaily ? await healthCheckNote(elder) : "none",
    elder_phone: elder.phone,
    primary_name: primary?.name ?? "the family", primary_phone: primary?.phone ?? "",
    secondary_name: secondary?.name ?? "none", secondary_phone: secondary?.phone ?? "",
    neighbour_name: neighbour?.name ?? "none", neighbour_phone: neighbour?.phone ?? "",
    caller_name: "none", family_status: "none", vendor_note: "none",
    greeting: reason === "inbound"
      ? `${(GREETING[elder.primaryLanguage] ?? GREETING.en)(elder.preferredName, primary?.name ?? "your family").split(/[,،]/)[0]}! KaiseHo here. Is everything all right, or can I do something for you?`
      : (GREETING[elder.primaryLanguage] ?? GREETING.en)(elder.preferredName, primary?.name ?? "your family"),
    agent_team: "Sehat Didi (health worries, symptoms, stroke check), Chaukidar (suspicious calls, scams, OTP/KYC), Munshi ji (bills, pension, bank, paperwork, shop orders)",
    privacy_note: privateTopics.length ? `She asked to keep some ${[...new Set(privateTopics)].join("/")} topics private. Never bring them up or share them.` : "none",
  };
}
