import type { Call, Elder, Errand, HealthCheck, LabTest } from "@kaiseho/shared";
import { ToolRejected } from "../../control/tiers";
import { redactPII } from "../../control/redact";
import { emit } from "../../engine/events";
import { addDays, localDate, newId, nowIso } from "../../engine/ids";
import { getRepo } from "../../repo";
import { createAlert } from "./alerts";

/**
 * Care plus:
 *  - Lab tests at home: HbA1c / thyroid / lipids fall due → one tap books a home collection with her
 *    saved lab (an errand). Her call tells her when to stop eating and who to let in.
 *  - Fasting guard: she says "kal Ekadashi ka vrat hai" → the family hears it the day before; on the
 *    day, her call repeats her doctor's written fasting plan. KaiseHo never changes a dose itself.
 *  - Sehat Didi's symptom check (FAST stroke signs, chest pain, breathlessness): red flags → emergency.
 *  - Voice watch: much slower speech or longer pauses than her own usual → family told, and the next
 *    call starts with a short Sehat check.
 */

// ---------------------------------------------------------------- lab tests

export async function labStatus(elder: Elder) {
  const today = localDate(elder.tz);
  return (await getRepo().listLabTests(elder.elderId)).map((t) => {
    const dueOn = t.lastDone ? addDays(t.lastDone, t.everyDays) : today;
    const daysOver = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueOn}T00:00:00Z`)) / 86400_000);
    return { ...t, dueOn, due: daysOver >= -7, overdueDays: Math.max(0, daysOver), booked: Boolean(t.nextBooked && t.nextBooked.slice(0, 10) >= today) };
  }).sort((a, b) => a.dueOn.localeCompare(b.dueOn));
}

/** Books a home sample collection for the given tests through her saved lab (family tap = approval). */
export async function bookLabTests(elder: Elder, testIds: string[], by: { actor: string; name: string }): Promise<Errand> {
  const repo = getRepo();
  const tests = (await repo.listLabTests(elder.elderId)).filter((t) => testIds.includes(t.testId));
  if (!tests.length) throw new ToolRejected("no such test", "use get_lab_tests for ids");
  const { createErrand, vendorsFor } = await import("./errands");
  const lab = (await vendorsFor(elder)).find((v) => v.kind === "lab");
  if (!lab) throw new ToolRejected("no lab saved for her", "add a home-collection lab on the Errands page");
  const fasting = tests.some((t) => t.fasting);
  const { errand } = await createErrand(elder, {
    vendorId: lab.vendorId, intent: "order",
    items: tests.map((t) => ({ name: `${t.name} home sample collection`, note: t.fasting ? "fasting sample" : undefined })),
    preferredWindow: fasting ? "tomorrow early morning, 7 to 9 AM (fasting sample)" : "tomorrow morning",
    requestedBy: by.actor.startsWith("automation") ? by.actor : `family:${by.actor.replace(/^family:/, "")}`, byName: by.name,
  });
  for (const t of tests) await repo.putLabTest({ ...t, errandId: errand.errandId });
  emit("lab.updated", elder.familyId, { label: `🧪 Home collection requested: ${tests.map((t) => t.name).join(", ")}` }, elder.elderId);
  return errand;
}

/** Errand hooks: booked → remember the slot (her call gets the fasting note); delivered → test done. */
export async function onLabErrand(elder: Elder, e: Errand): Promise<void> {
  if (e.kind !== "lab") return;
  const repo = getRepo();
  for (const t of await repo.listLabTests(elder.elderId)) {
    if (t.errandId !== e.errandId) continue;
    if (e.status === "booked") await repo.putLabTest({ ...t, nextBooked: e.outcome?.etaLocalIso ?? addDays(localDate(elder.tz), 1) });
    if (e.status === "delivered") await repo.putLabTest({ ...t, lastDone: localDate(elder.tz), nextBooked: undefined, errandId: undefined });
  }
}

export async function labNote(elder: Elder): Promise<string> {
  const today = localDate(elder.tz);
  const tomorrow = addDays(today, 1);
  const soon = (await getRepo().listLabTests(elder.elderId)).filter((t) => t.nextBooked && [today, tomorrow].includes(t.nextBooked.slice(0, 10)));
  if (!soon.length) return "none";
  const when = soon[0].nextBooked!.slice(0, 10) === today ? "today" : "tomorrow morning";
  const fasting = soon.some((t) => t.fasting);
  return `Tell her: the lab person comes ${when} for ${soon.map((t) => t.name).join(" and ")}.${fasting && when !== "today" ? " Nothing to eat after 10 PM tonight; water is fine; take morning medicines only after the sample unless her doctor said otherwise." : ""} Only let in the person from the lab she knows; they never ask for OTP or money beyond the bill.`;
}

// ---------------------------------------------------------------- fasting guard

const DIABETES = /(metformin|glimepiride|gliclazide|glipizide|insulin|sitagliptin|vildagliptin|teneligliptin|dapagliflozin|empagliflozin|glycomet|glyciphage|amaryl)/i;

export async function takesDiabetesMeds(elder: Elder): Promise<string[]> {
  return (await getRepo().listMedications(elder.elderId)).filter((m) => m.active && DIABETES.test(m.name)).map((m) => `${m.name} ${m.dose}`);
}

export async function logFast(elder: Elder, input: { date?: string; occasion?: string; source: "voice" | "family" }): Promise<{ date: string; planText?: string; meds: string[] }> {
  const repo = getRepo();
  const date = input.date ?? addDays(localDate(elder.tz), 1);
  const occasion = input.occasion ? redactPII(input.occasion).slice(0, 40) : undefined;
  await repo.putFastDay({ elderId: elder.elderId, date, occasion, source: input.source, toldFamily: true, createdAt: nowIso() });
  const meds = await takesDiabetesMeds(elder);
  const plan = elder.fastingPlan?.text;
  if (meds.length) {
    await createAlert({
      elder, severity: plan ? "info" : "watch", type: "fasting",
      title: `${elder.preferredName} is fasting ${date === localDate(elder.tz) ? "today" : date === addDays(localDate(elder.tz), 1) ? "tomorrow" : date}${occasion ? ` (${occasion})` : ""}`,
      body: plan
        ? `She takes ${meds.join(", ")}. Her call will repeat her doctor's fasting plan: “${plan}”. Maybe call her in the evening.`
        : `She takes ${meds.join(", ")}, which can make sugar drop too low on a fast. There's no fasting plan from her doctor yet: please ask ${elder.clinics?.[0]?.doctor ?? "her doctor"} and save it on the Household page. KaiseHo won't change any dose itself.`,
      data: { date, occasion },
      buttons: plan ? undefined : [[{ text: "✍️ Set her fasting plan", url: `${process.env.DASHBOARD_URL ?? "http://localhost:3000"}/app/home` }]],
    });
  }
  emit("household.updated", elder.familyId, { label: `🪔 Fast noted for ${date}${occasion ? ` (${occasion})` : ""}` }, elder.elderId);
  return { date, planText: plan, meds };
}

export async function setFastingPlan(elder: Elder, text: string, by: string): Promise<Elder> {
  const t = redactPII(text).trim();
  if (t.length < 10) throw new ToolRejected("write the plan in a sentence", "e.g. 'On fast days skip Glimepiride; take Metformin only after the evening meal' (from her doctor)");
  elder.fastingPlan = { text: t.slice(0, 300), setBy: by, setAt: nowIso() };
  await getRepo().putElder(elder);
  return elder;
}

export async function fastingNote(elder: Elder): Promise<string> {
  const today = localDate(elder.tz);
  const days = await getRepo().listFastDays(elder.elderId);
  const f = days.find((d) => d.date === today) ?? days.find((d) => d.date === addDays(today, 1));
  if (!f) return "none";
  const when = f.date === today ? "today" : "tomorrow";
  const meds = await takesDiabetesMeds(elder);
  if (!meds.length) return `She is fasting ${when}${f.occasion ? ` for ${f.occasion}` : ""}. Wish her warmly; remind her to drink water.`;
  return elder.fastingPlan
    ? `She is fasting ${when}${f.occasion ? ` for ${f.occasion}` : ""}. Repeat her doctor's plan for her diabetes medicines, word for word: “${elder.fastingPlan.text}”. If she feels shaky, sweaty or dizzy she should eat something sweet and tell the family.`
    : `She is fasting ${when}${f.occasion ? ` for ${f.occasion}` : ""} and takes diabetes medicines. The family is asking her doctor for a fasting plan. Don't advise on doses; say the family will tell her what the doctor says. If she feels shaky, sweaty or dizzy she should eat something sweet and tell the family.`;
}

// ---------------------------------------------------------------- Sehat Didi's check

const RED_FLAG_WORDS: [RegExp, string][] = [
  [/chest (pain|tight|heav|pressure)|seene mein|seena|ಎದೆ/i, "chest pain or pressure"],
  [/breath|saans|ಉಸಿರು/i, "trouble breathing"],
  [/faint|behosh|blacked out|passed out/i, "fainting"],
  [/confus|can't think|bhool gayi|disoriented/i, "sudden confusion"],
  [/worst headache|severe headache|tez sar dard/i, "sudden severe headache"],
  [/one side|ek taraf|numb|sunn/i, "weakness or numbness on one side"],
  [/fell|fall|gir gayi|gir gaya/i, "a fall"],
  [/vomit.*blood|blood.*(cough|stool|urine)|khoon/i, "bleeding"],
];

export async function logSymptomCheck(elder: Elder, input: { symptom: string; onset?: string; face?: "normal" | "droop" | "unsure"; arms?: "normal" | "weak" | "unsure"; speech?: "normal" | "slurred" | "unsure"; extra_flags?: string[]; callId?: string }): Promise<{ check: HealthCheck; say: string }> {
  const repo = getRepo();
  const text = redactPII(`${input.symptom} ${input.onset ?? ""}`);
  const flags = new Set<string>(input.extra_flags?.map((f) => f.slice(0, 60)) ?? []);
  for (const [re, label] of RED_FLAG_WORDS) if (re.test(text)) flags.add(label);
  if (input.face === "droop") flags.add("face drooping (stroke sign)");
  if (input.arms === "weak") flags.add("arm weakness (stroke sign)");
  if (input.speech === "slurred") flags.add("slurred speech (stroke sign)");
  const stroke = [...flags].some((f) => f.includes("stroke sign"));
  const emergencyFlags = [...flags].filter((f) => /stroke|chest|breathing|fainting|confusion|headache|one side|bleeding/.test(f));
  const outcome: HealthCheck["outcome"] = emergencyFlags.length ? "emergency" : flags.size ? "doctor_soon" : /pain|dizz|chakkar|fever|bukhar|cough|khansi|weak|kamzor/i.test(text) ? "watch" : "fine";
  const check: HealthCheck = {
    elderId: elder.elderId, checkId: newId("hck"), callId: input.callId, symptom: text.slice(0, 200), onset: input.onset?.slice(0, 60),
    fast: { face: input.face, arms: input.arms, speech: input.speech }, redFlags: [...flags], outcome, createdAt: nowIso(),
  };
  await repo.putHealthCheck(check);
  emit("tool.called", elder.familyId, { tool: "health_check", label: `🩺 Sehat check: ${outcome.replace("_", " ")}${flags.size ? ` (${[...flags].join(", ")})` : ""}` }, elder.elderId);
  if (outcome === "emergency") {
    const { raiseEmergency } = await import("./emergency");
    await raiseEmergency(elder, stroke ? "stroke_signs" : flags.has("chest pain or pressure") ? "chest_pain" : flags.has("trouble breathing") ? "breathing" : "other", `${input.symptom}. Red flags: ${emergencyFlags.join(", ")}`, input.callId);
    return { check, say: `Stay calm and kind. Tell her help is coming: her family is being called right now${stroke ? " (possible stroke signs: every minute matters)" : ""}. Ask her to sit or lie down safely, unlock the door if she can, and not to eat or drink. If she's alone and worse, ask her to call 108. Then call connect_family with emergency=true.` };
  }
  if (outcome === "doctor_soon") {
    await createAlert({ elder, severity: "watch", type: "health_change", title: `${elder.preferredName} should see a doctor soon`, body: `Sehat check: ${text.slice(0, 140)}. Flags: ${[...flags].join(", ")}.`, data: { checkId: check.checkId },
      buttons: [[{ text: `📞 Book ${elder.clinics?.[0]?.doctor ?? "the doctor"}`, callback_data: `bk:${elder.elderId}` }, { text: `☎️ I'll call ${elder.preferredName}`, callback_data: `called:${elder.elderId}` }]] });
    return { check, say: "Tell her calmly that her family will help her see the doctor soon, and ask if she'd like you to request an appointment (request_appointment after a yes)." };
  }
  return { check, say: outcome === "watch" ? "Note it kindly. Suggest rest and water; say you'll ask again tomorrow and tell the family." : "Glad she feels fine. Continue." };
}

// ---------------------------------------------------------------- voice watch

/** Compares this call's speaking pace and reply gap with her own last 7 calls. */
export async function voiceCheck(elder: Elder, call: Call): Promise<{ flagged: boolean; text?: string }> {
  if (!call.voice || call.voice.turns < 4) return { flagged: false };
  const prev = (await getRepo().listCalls(elder.elderId)).filter((c) => c.callId !== call.callId && c.voice && c.voice.turns >= 4).slice(0, 7);
  if (prev.length < 3) return { flagged: false };
  const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const wpm0 = med(prev.map((c) => c.voice!.wpm)), gap0 = med(prev.map((c) => c.voice!.replyGapSec));
  const slower = call.voice.wpm < wpm0 * 0.7;
  const pauses = call.voice.replyGapSec > Math.max(gap0 * 1.8, gap0 + 1.5);
  if (!slower && !pauses) return { flagged: false };
  const text = `${slower ? `spoke ${Math.round((1 - call.voice.wpm / wpm0) * 100)}% slower than usual (${call.voice.wpm} vs ${wpm0} words/min)` : ""}${slower && pauses ? " and " : ""}${pauses ? `took longer to reply (${call.voice.replyGapSec}s vs ${gap0}s)` : ""}`;
  return { flagged: true, text };
}

export async function healthCheckNote(elder: Elder): Promise<string> {
  const { getAutomation } = await import("./automations");
  const a = await getAutomation(elder.familyId, "voice_watch");
  const flagged = a.marks[`voice:${elder.elderId}`];
  const today = localDate(elder.tz);
  if (!a.enabled || !flagged || flagged < addDays(today, -1)) return "none";
  const checked = (await getRepo().listHealthChecks(elder.elderId)).some((h) => h.createdAt.slice(0, 10) >= flagged);
  return checked ? "none" : "Her speech sounded slower than usual last time. Early in the call, kindly ask how she feels and transfer to Sehat Didi for a 1-minute check.";
}
