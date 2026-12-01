import type { Elder } from "@kaiseho/shared";

/**
 * Saathi's two call styles, chosen by her (by voice) or the family (dashboard). They differ in
 * what the agent says AND how it sounds: the prompt gets a style guide, and the call itself gets
 * per-conversation overrides (speaking speed, steadiness, a hard time cap).
 *
 *   clear  Clear & quick     ~2 min   brisk, no fillers, every question still asked
 *   warm   Warm & unhurried  ~5 min   slower voice, pauses, follows her stories
 *
 * Both are equally polite: respectful forms in every language, always.
 */
export type CallStyle = "clear" | "warm";

export const CALL_STYLES: Record<CallStyle, {
  label: string; tagline: string; minutes: string; maxSeconds: number; speed: number; stability: number;
  pace: string; pauses: string; covers: string; extras: string; sample: { en: string; hi: string };
}> = {
  clear: {
    label: "Clear & quick", tagline: "Polite, crisp, done in about 2 minutes", minutes: "about 2 minutes", maxSeconds: 240, speed: 1.06, stability: 0.6,
    pace: "Brisk: replies the moment she finishes, 1–2 short sentences, then the next question",
    pauses: "Almost none: no fillers, no repeating her words back",
    covers: "Sleep, food, pain, every medicine by name, readings, family messages, household needs, her requests",
    extras: "Stories and mind games only if she asks",
    sample: { en: "Good morning, Amma. Did you take your Metformin after breakfast?", hi: "नमस्ते अम्मा जी। नाश्ते के बाद Metformin ले ली आपने?" },
  },
  warm: {
    label: "Warm & unhurried", tagline: "Like a grandchild with time to chat, about 5 minutes", minutes: "about 5 minutes", maxSeconds: 540, speed: 0.9, stability: 0.42,
    pace: "Gentle: a slower voice, lets her finish, a soft “achha…” before replying",
    pauses: "Natural pauses and back-channels; follows her stories with one open question",
    covers: "The same checklist, woven into the conversation: nothing is skipped",
    extras: "A story question and a mind game when she's in the mood",
    sample: { en: "Good morning, Amma… how did you sleep? Did the jasmine flower today?", hi: "नमस्ते अम्मा… रात को नींद अच्छी आई? आज चमेली में फूल आए?" },
  },
};

export const styleOf = (elder: Pick<Elder, "voiceStyle">): CallStyle => (elder.voiceStyle === "warm" ? "warm" : "clear");

const POLITE = "Respect, always: Hindi “aap”, “-iye”, “ji” (never “tum”); Kannada “neevu”, “-ri”, “avare”; Tamil “neenga”, “-nga”; Telugu “meeru”, “-andi”; Marathi “tumhi”, “-a”; Bengali “apni”; Gujarati “tame”; Malayalam “ningal”; Punjabi “tusi”, “ji”; English “please” and “thank you”.";

/** The {{voice_style}} block in Saathi's prompt. */
export function styleGuide(elder: Pick<Elder, "voiceStyle" | "preferredName">, reason = "daily"): string {
  const n = elder.preferredName;
  const s = styleOf(elder);
  const short = reason === "reminder" || reason === "quicktest" || reason === "followup";
  if (s === "clear") {
    return [
      `CLEAR & QUICK (${short ? "under a minute" : "about 2 minutes"}). Respectful and efficient, like a kind receptionist who knows ${n} well.`,
      `- ${POLITE} Greet her and thank her every call.`,
      "- Pace: brisk and smooth. Reply as soon as she finishes: at most 2 short sentences, then one question. No fillers (hmm, achha), no pauses, no repeating her words, no long reactions.",
      "- Cover everything needed without small talk: sleep and food, any pain, each medicine by name, readings, family messages, household needs and her requests, today's notes. Prefer yes/no questions (\"Did you sleep well?\").",
      "- Skip the story question and the mind game unless she asks for them.",
      "- If she starts chatting, give one warm sentence, then gently move on.",
      "- Close in one line: what's arranged, when you'll call next, a polite goodbye.",
    ].join("\n");
  }
  return [
    `WARM & UNHURRIED (${short ? "a minute or two" : "about 5 minutes"}). Like a caring grandchild who has time for ${n}.`,
    `- ${POLITE} Add affection: “Amma”, “ji”.`,
    "- Pace: slow and gentle. Let her finish, then leave a short beat before replying (write … for a natural pause). Start with a soft acknowledgement (\"Achha…\", \"Hmm, haan\", \"Oh, how nice\"), then reply.",
    "- React with feeling and ask ONE open follow-up about what she just said (\"What did you cook?\", \"How is Kamala aunty now?\"). Bring up something she told you before.",
    "- Weave the same checklist into the chat: sleep, food, pain, every medicine by name, readings, messages, household, requests. Never skip a medicine or a request.",
    "- When she's in the mood: the story question and the mind game.",
    "- Never rush her goodbye: close warmly and say when you'll call next.",
  ].join("\n");
}

/**
 * Per-call ElevenLabs overrides (conversation_config_override). The agent must allow these fields
 * (setup enables them); placeOutboundCall retries without them if it doesn't.
 */
export function styleOverrides(elder: Pick<Elder, "voiceStyle">, reason = "daily"): Record<string, unknown> {
  const st = CALL_STYLES[styleOf(elder)];
  const out: Record<string, unknown> = { tts: { speed: st.speed, stability: st.stability } };
  // Quick tests and reminders keep the agent's own (shorter) cap.
  if (reason === "daily" || reason === "checkin" || reason === "inbound") out.conversation = { max_duration_seconds: st.maxSeconds };
  return out;
}
