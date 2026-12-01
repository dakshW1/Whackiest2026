import type { Automation, AutomationId, Bill, CheckIn, Elder, Errand, Medication, Vendor, Vital } from "@kaiseho/shared";
import { classify, DEFAULT_TARGETS, UNIT } from "./vitals";
import { addDays, localDate, nowIso } from "../../engine/ids";
import { getRepo } from "../../repo";
import { resetRateLimits } from "../../control/tiers";
import { clearEvents, emit } from "../../engine/events";

/**
 * Demo family (plan.md Section 3 persona): Lakshmi Amma, 68, Mysuru, with 14 days of
 * SEEDED history (labelled as demo data on screen). Calls during the demo are live.
 */
export const DEMO = {
  familyId: "fam_lakshmi",
  elderId: "eld_lakshmi",
} as const;

export async function seedDemo(opts: { resetEvents?: boolean; inLaws?: boolean } = {}): Promise<void> {
  const repo = getRepo();
  await repo.clearAll();
  resetRateLimits();
  if (opts.resetEvents) clearEvents();

  const createdAt = nowIso();
  await repo.putFamily({ familyId: DEMO.familyId, name: "Lakshmi Amma's family", createdAt, settings: { digestDay: "sun", digestTime: "20:00" } });
  await repo.putMember({ familyId: DEMO.familyId, memberId: "mem_ravi", name: "Ravi", relation: "son", role: "primary", alertLevels: ["info", "watch", "urgent", "emergency"], language: "en", phone: process.env.DEMO_RAVI_PHONE || "+910000000001" });
  await repo.putMember({ familyId: DEMO.familyId, memberId: "mem_priya", name: "Priya", relation: "daughter", role: "secondary", alertLevels: ["urgent", "emergency"], language: "en", phone: process.env.DEMO_PRIYA_PHONE || "+910000000002" });
  await repo.putMember({ familyId: DEMO.familyId, memberId: "mem_kamala", name: "Kamala aunty", relation: "neighbour", role: "neighbour", alertLevels: ["emergency"], language: "kn", phone: process.env.DEMO_NEIGHBOUR_PHONE || "+910000000003" });
  // Grandson: only joins story calls (Dadi ki Kahani), never gets alerts.
  await repo.putMember({ familyId: DEMO.familyId, memberId: "mem_aarav", name: "Aarav", relation: "grandchild", role: "grandchild", alertLevels: [], language: "en", phone: process.env.DEMO_GRANDCHILD_PHONE || "+910000000004" });

  const elder: Elder = {
    elderId: DEMO.elderId, familyId: DEMO.familyId, name: "Lakshmi", preferredName: "Amma", gender: "female", age: 68,
    // English by default; KaiseHo's agents switch to Hindi, Kannada, Tamil… the moment she does.
    languages: ["en", "hi", "kn"], primaryLanguage: (["hi", "kn", "ta", "te", "mr", "bn", "gu", "ml", "pa"].includes(process.env.DEMO_ELDER_LANGUAGE ?? "") ? process.env.DEMO_ELDER_LANGUAGE : "en") as Elder["primaryLanguage"], phone: process.env.DEMO_ELDER_PHONE || "+910000000000",
    city: "Mysuru", lat: 12.2958, lon: 76.6394, address: "4th Cross, Saraswathipuram, Mysuru", tz: "Asia/Kolkata",
    callTimeLocal: "09:00", callDays: [0, 1, 2, 3, 4, 5, 6], conditions: ["hypertension", "type 2 diabetes", "knee arthritis"],
    status: "active", privacy: { shareMedicines: true, shareWellbeing: true, shareMemories: true }, createdAt,
    // Emergency desk rung with her details in an emergency (demo: placeholder unless DEMO_HOSPITAL_PHONE is set).
    hospital: { name: "Apollo BGS Hospital (emergency desk)", phone: process.env.DEMO_HOSPITAL_PHONE || "+910000000016" },
    clinics: [{ clinicId: "clinic_rao", name: "Rao Clinic, Mysuru", doctor: "Dr. Rao", phone: process.env.DEMO_CLINIC_PHONE || "+910000000009" }],
    // Retired school teacher: state pension through her bank; life certificate due every November (P2-9).
    pension: { pensioner: true, kind: "state", disbursedBy: "Canara Bank, Mysuru" },
    // Emergency card + home readings + LPG tracking.
    allergies: ["Sulfa drugs"], bloodGroup: "B+", vitalsTracked: ["sugar", "bp"],
    gas: { lastRefill: addDays(localDate("Asia/Kolkata"), -40), intervalDays: 45 },
    voiceStyle: "clear",
  };
  await repo.putElder(elder);

  const meds: Medication[] = [
    { elderId: elder.elderId, medId: "med_metformin", name: "Metformin", dose: "500 mg", slots: ["morning", "night"], withFood: "after", startDate: "2026-01-01", stockCount: 8, refillThresholdDays: 3, active: true, addedBy: "family:mem_ravi", critical: true },
  ];
  for (const m of meds) await repo.putMedication(m);

  // 14 days of seeded history: mood dips mid-way (3 low days), knee pain easing.
  const NOTES: Record<number, string> = {
    2: "She went to the temple with Kamala aunty.", 6: "She said the house feels quiet.", 7: "She said she misses Ravi.",
    8: "She didn't feel like cooking.", 9: "She was quieter than usual.", 10: "Ravi called her last night; she was happy.",
    11: "Kamala aunty's cataract surgery is on Friday.", 12: "She climbed the temple stairs; knee hurt after.",
  };
  const today = localDate(elder.tz);
  const moods = [4, 4, 5, 4, 4, 4, 3, 2, 2, 2, 3, 4, 4, 4];
  const pains = [6, 6, 6, 5, 5, 5, 5, 5, 4, 4, 4, 3, 3, 3];
  // The human side of each day (from natural conversation): who she saw, whether she went out, what she ate, one good moment.
  const SOCIAL: CheckIn["social"][] = ["met_people", "phone_only", "met_people", "phone_only", "met_people", "phone_only", "alone", "alone", "alone", "alone", "phone_only", "met_people", "met_people", "phone_only"];
  const ACTIVITY: CheckIn["activity"][] = ["went_out", "active_home", "went_out", "active_home", "went_out", "active_home", "active_home", "rested", "rested", "rested", "active_home", "active_home", "went_out", "active_home"];
  const APPETITE: CheckIn["appetite"][] = ["good", "good", "good", "good", "good", "good", "ok", "low", "low", "ok", "good", "good", "good", "good"];
  const HIGHLIGHT: Record<number, string> = { 0: "Made rava idli for the neighbours", 2: "Temple visit with Kamala aunty", 4: "The jasmine on the balcony flowered", 10: "Ravi called; she laughed a lot", 11: "Watched an old Rajkumar film", 13: "Planning bisi bele bath for Kamala aunty" };
  const SUGAR = [124, 118, 112, 131, 126, 120, 138, 141, 136, 172, 129, 122, 118, 116];
  const BP: Record<number, [number, number]> = { 1: [132, 84], 4: [128, 82], 7: [138, 88], 9: [148, 92], 11: [134, 84], 13: [130, 82] };
  for (let i = 14; i >= 1; i--) {
    const date = addDays(today, -i);
    const idx = 14 - i;
    const callId = `call_${date.replace(/-/g, "")}_0900`;
    const missedNight = idx === 8 || idx === 3;
    const m = moods[idx];
    const summary = {
      family_en: `Amma sounded ${["", "very low", "low", "okay", "good", "very good"][m]} (mood ${m}/5) and slept ${m <= 2 ? "poorly" : "well"}. She took Metformin in the morning${missedNight ? " but missed the night dose" : " and at night"}. Knee pain ${pains[idx]}/10.${NOTES[idx] ? " " + NOTES[idx] : ""}`,
      family_native: `ಅಮ್ಮ ಇಂದು ${m >= 4 ? "ಚೆನ್ನಾಗಿದ್ದರು" : m === 3 ? "ಸಾಧಾರಣವಾಗಿದ್ದರು" : "ಸ್ವಲ್ಪ ಬೇಸರದಲ್ಲಿದ್ದರು"}. ಮೆಟ್‌ಫಾರ್ಮಿನ್ ✓. ಮೊಣಕಾಲು ನೋವು ${pains[idx]}/10.`,
      highlights: [missedNight ? "Missed Metformin (night)" : "All medicines taken ✓", `Knee ${pains[idx]}/10`, ...(NOTES[idx] ? [NOTES[idx]] : [])],
      flags: m <= 2 ? [{ type: "low_mood", severity: "watch" as const, evidence: `mood ${m}/5` }] : [],
      mood: m, source: "rules" as const,
    };
    const low = moods[idx] <= 2;
    await repo.putCall({ elderId: elder.elderId, callId, reason: "daily", status: "completed", attempt: 1, startedAt: `${date}T03:30:00Z`, endedAt: `${date}T03:32:40Z`, durationSec: 160, familyMessagesSent: 0, mode: "live", summary, qualityChecks: { disclosed_ai: true, no_medical_advice: true, no_sensitive_numbers: true, asked_all_meds: true },
      voice: { wpm: low ? 94 + (idx % 3) : 104 + ((idx * 7) % 9), replyGapSec: low ? 1.8 : Math.round((1.1 + (idx % 4) * 0.1) * 10) / 10, turns: 9 } });
    await repo.putCheckIn({ elderId: elder.elderId, callId, date, mood: moods[idx], sleep: low ? "poor" : "good", pain: { where: "knee", level: pains[idx] },
      appetite: APPETITE[idx], social: SOCIAL[idx], activity: ACTIVITY[idx], highlight: HIGHLIGHT[idx], updatedAt: `${date}T03:33:00Z` });
    const vit = (kind: Vital["kind"], value: number, value2?: number): Vital => ({ elderId: elder.elderId, vitalId: `vit_${kind}_${date}`, kind, value, value2, unit: UNIT[kind], context: kind === "sugar" ? "fasting" : "morning", date, measuredAt: `${date}T03:31:00Z`, status: classify(kind, value, value2, kind === "sugar" ? "fasting" : "morning", DEFAULT_TARGETS), source: "voice", callId });
    await repo.putVital(vit("sugar", SUGAR[idx]));
    if (BP[idx]) await repo.putVital(vit("bp", BP[idx][0], BP[idx][1]));
    for (const slot of ["morning", "night"] as const) {
      const missed = (idx === 8 && slot === "night") || (idx === 3 && slot === "night");
      await repo.putMedLog({ elderId: elder.elderId, sk: `${date}#med_metformin#${slot}`, date, medId: "med_metformin", medName: "Metformin 500 mg", slot, status: missed ? "missed" : "taken", callId, loggedAt: `${date}T03:32:00Z` });
    }
  }

  await repo.putMemory({ elderId: elder.elderId, memoryId: "mem_knee", type: "health", text: "Knee pain after climbing the temple stairs", importance: 4, private: false, followUpAfter: today, followUpDone: false, source: "tool", lastMentionedAt: `${addDays(today, -3)}T03:31:00Z`, createdAt: `${addDays(today, -3)}T03:31:00Z` });
  await repo.putMemory({ elderId: elder.elderId, memoryId: "mem_kamala_surgery", type: "event", text: "Kamala aunty's cataract surgery on Friday", importance: 3, private: false, followUpAfter: today, followUpDone: false, source: "postcall", lastMentionedAt: `${addDays(today, -2)}T03:31:00Z`, createdAt: `${addDays(today, -2)}T03:31:00Z` });
  // Personal hooks the agent brings up warmly (her world, not a form).
  await repo.putMemory({ elderId: elder.elderId, memoryId: "mem_jasmine", type: "preference", text: "Loves the jasmine plant on her balcony", importance: 3, private: false, source: "postcall", lastMentionedAt: `${addDays(today, -10)}T03:31:00Z`, createdAt: `${addDays(today, -10)}T03:31:00Z` });
  await repo.putMemory({ elderId: elder.elderId, memoryId: "mem_rajkumar", type: "preference", text: "Enjoys old Rajkumar films on TV in the evening", importance: 2, private: false, source: "postcall", lastMentionedAt: `${addDays(today, -3)}T03:31:00Z`, createdAt: `${addDays(today, -3)}T03:31:00Z` });

  // Household needs: one open from a call, one a sibling already claimed.
  await repo.putNeed({ elderId: elder.elderId, familyId: DEMO.familyId, needId: "need_atta", item: "Atta and toor dal", category: "groceries", urgency: "normal", status: "open", createdAt: `${addDays(today, -1)}T03:32:00Z`, updatedAt: `${addDays(today, -1)}T03:32:00Z`, source: "voice" });
  await repo.putNeed({ elderId: elder.elderId, familyId: DEMO.familyId, needId: "need_metformin", item: "Metformin strip", category: "medicine", urgency: "soon", status: "claimed", claimedBy: "Priya", createdAt: `${addDays(today, -1)}T03:32:00Z`, updatedAt: `${addDays(today, -1)}T08:10:00Z`, source: "voice" });

  // Errands: her regular shops (KaiseHo can only ever call these) + a little history for the fair-price watch.
  // DEMO_VENDOR_PHONE (a teammate's verified phone) stands in for every shop in a live demo.
  const shop = (vendorId: string, name: string, kind: Vendor["kind"], phone: string, extra: Partial<Vendor> = {}) =>
    repo.putVendor({ familyId: DEMO.familyId, vendorId, elderIds: [elder.elderId], name, kind, phone: process.env.DEMO_VENDOR_PHONE || phone, language: process.env.DEMO_VENDOR_LANGUAGE === "hi" ? "hi" : "kn", addedBy: "family:mem_ravi", createdAt, updatedAt: createdAt, ...extra });
  await shop("vnd_gas", "Chamundi Gas Agency (Indane)", "gas", "+910000000011", { hours: { open: "09:30", close: "19:00", closedDays: [0] }, customerRef: "IND-2231-4411", notes: "Ask for Ramesh at the counter" });
  await shop("vnd_chemist", "Shree Medicals", "chemist", "+910000000012", { hours: { open: "08:30", close: "22:00", closedDays: [] }, standing: { autoApprove: true, maxPerMonth: 2 } });
  await shop("vnd_kirana", "Annapoorna Stores", "grocery", "+910000000013", { hours: { open: "07:30", close: "21:00", closedDays: [] } });
  await shop("vnd_electric", "Raju Electricals", "repair", "+910000000014", { hours: { open: "10:00", close: "19:00", closedDays: [0] } });
  await shop("vnd_lab", "Mysuru Diagnostics (home collection)", "lab", "+910000000015", { hours: { open: "07:00", close: "19:00", closedDays: [] }, notes: "Home sample collection 7–9 AM" });
  const pastErrand = (errandId: string, daysAgo: number, vendorId: string, vendorName: string, kind: Errand["kind"], items: Errand["items"], price: number, eta: string, by: string, reference?: string): Errand => ({
    elderId: elder.elderId, familyId: DEMO.familyId, errandId, vendorId, vendorName, kind, intent: "order", items, payment: "cash_on_delivery", requestedBy: "family:mem_ravi", approvedBy: by,
    status: "delivered", attempts: [{ at: `${addDays(today, -daysAgo)}T05:10:00Z`, result: "booked" }], disclosed: ["Name: Lakshmi Amma", "Address: 4th Cross, Saraswathipuram, Mysuru", `Order: ${items.map((i) => i.name).join(", ")}`, "Payment: cash on delivery"],
    outcome: { summary: `Booked with ${vendorName}: ${eta}, ₹${price}.`, etaSpoken: eta, price, reference }, elderTold: true, deliveredConfirmedBy: "elder",
    createdAt: `${addDays(today, -daysAgo)}T05:05:00Z`, updatedAt: `${addDays(today, -daysAgo + 1)}T06:00:00Z`,
  });
  await repo.putErrand(pastErrand("err_seed_gas", 41, "vnd_gas", "Chamundi Gas Agency (Indane)", "gas", [{ name: "Gas cylinder refill", qty: "1" }], 905, "next morning, 10 AM–1 PM", "Ravi", "3920"));
  await repo.putErrand(pastErrand("err_seed_meds", 12, "vnd_chemist", "Shree Medicals", "chemist", [{ name: "Metformin 500 mg", qty: "30 tablets" }], 640, "same evening, by 6 PM", "Priya"));

  await repo.putMemory({ elderId: elder.elderId, memoryId: "mem_private_savings", type: "preference", text: "(private) something about her savings", importance: 2, private: true, source: "tool", lastMentionedAt: createdAt, createdAt });

  // Family calls: 1 in the 7 days before, 3 in the last 7 days (the demo's "I called her" makes it 4).
  const fcAt = (daysAgo: number, by: string, source: "button" | "elder_mentioned") => ({ familyId: DEMO.familyId, elderId: elder.elderId, id: `fc_seed_${daysAgo}_${by}`, by, source, at: `${addDays(today, -daysAgo)}T14:30:00Z` });
  for (const f of [fcAt(10, "Ravi", "button"), fcAt(4, "Ravi", "elder_mentioned"), fcAt(3, "Priya", "button"), fcAt(1, "Ravi", "button")]) await repo.putFamilyCall(f);

  // Occasions (P2-10): grandson's birthday in 2 days, Amma's own birthday later this month.
  const mmdd = (d: string) => d.slice(5);
  await repo.putOccasion({ familyId: DEMO.familyId, occasionId: "occ_aarav_bday", elderId: elder.elderId, title: "Aarav's birthday", kind: "birthday", date: mmdd(addDays(today, 2)), person: "Aarav", relation: "grandson", createdBy: "family:mem_ravi", createdAt });
  await repo.putOccasion({ familyId: DEMO.familyId, occasionId: "occ_amma_bday", elderId: elder.elderId, title: "Amma's birthday", kind: "birthday", date: mmdd(addDays(today, 19)), isElders: true, createdBy: "family:mem_ravi", createdAt });

  // Her story book (Yaadein): chapters she told in past calls, one question from the family waiting.
  const sty = (id: string, daysAgo: number, title: string, era: string, text: string, people: string[], place: string | undefined, prompt: string, askedBy?: string) =>
    repo.putStory({ elderId: elder.elderId, familyId: DEMO.familyId, storyId: id, title, era, text, people, place, prompt, askedBy, createdAt: `${addDays(today, -daysAgo)}T03:36:00Z` });
  await sty("sty_wedding", 24, "The wedding in Mysuru", "Young years", "We got married in the summer of 1968 in my father's courtyard in Mysuru. It rained the whole morning and everyone said it was a good sign. Your Appa arrived on a borrowed scooter because the car broke down near Chamundi hill, and he was so nervous he forgot the garland in the car. My mother laughed for a week about it. We had bisi bele bath for four hundred people, cooked by my aunts through the night.", ["Appa", "my mother"], "Mysuru", "Tell me about your wedding day.");
  await sty("sty_cooking", 17, "Learning to cook from Ajji", "Childhood", "My grandmother taught me to make holige when I was nine. She never measured anything: a handful of this, a pinch of that. If the dough tore she would say the holige is angry with you, be gentle with it. I burnt the first four. The fifth one she ate in front of everyone and said it was the best she ever had. I still roll it the way she showed me, from the middle outwards.", ["Ajji"], "Mandya", "Who taught you to cook, and what was the first dish you made?");
  await sty("sty_ravi_school", 10, "Ravi's first day of school", "Raising a family", "Ravi refused to let go of the school gate on his first day. He held it with both hands and cried so loudly the headmaster came out. I promised him a Mysore pak if he stayed till lunch. When I came at lunch he was sitting with three friends and didn't want to come home. He still owes me that Mysore pak, tell him that!", ["Ravi"], "Bengaluru", "What do you remember about your children's school days?", "Priya");
  await sty("sty_advice", 4, "What I'd tell my grandchildren", "Wisdom", "Eat on time, call your mother, and never lend money you can't forget about. And keep one plant. When everything else is going wrong, a plant that needs water every morning reminds you that small things can still go right. That is why I keep my jasmine on the balcony.", ["Aarav"], undefined, "What advice would you give your grandchildren?");
  await repo.putStoryAsk({ elderId: elder.elderId, askId: "ask_first_film", question: "Ajji, what was the first film you saw in a cinema hall?", fromName: "Aarav", status: "waiting", createdAt: `${addDays(today, -1)}T12:00:00Z` });

  // Mind gym: playful games every third day for a month, steady around her usual.
  const games: [number, "word_recall" | "category_naming", number, number, string?][] = [
    [28, "word_recall", 3, 3], [25, "category_naming", 9, 15, "fruits"], [22, "word_recall", 2, 3], [19, "category_naming", 8, 15, "vegetables"],
    [16, "word_recall", 3, 3], [13, "category_naming", 10, 15, "festivals"], [10, "word_recall", 3, 3], [7, "category_naming", 9, 15, "animals"],
    [4, "word_recall", 2, 3], [1, "category_naming", 11, 15, "flowers"],
  ];
  for (const [ago, game, score, max, detail] of games) {
    await repo.putGame({ elderId: elder.elderId, gameId: `gam_seed_${ago}`, date: addDays(today, -ago), game, score, max, detail, createdAt: `${addDays(today, -ago)}T03:37:00Z` });
  }

  await repo.putMessage({ elderId: elder.elderId, messageId: "msg_ravi_sunday", direction: "to_elder", fromName: "Ravi", text: "I'll visit on Sunday", delivered: false, createdAt });

  // Automations (docs/n8n.md): all eight on for the demo, built in, with a believable last run each.
  const { ensureFeedToken } = await import("./feeds");
  await ensureFeedToken(DEMO.familyId);
  const autoOn = (id: AutomationId, by: string | undefined, note: string, agoMin: number, params: Automation["params"] = {}) => repo.putAutomation({
    familyId: DEMO.familyId, automationId: id, enabled: true, params, engine: "builtin", consentBy: by, consentAt: by ? `${addDays(today, -9)}T10:00:00Z` : undefined,
    lastRun: { at: new Date(Date.now() - agoMin * 60_000).toISOString(), ok: true, note }, runs: 3 + (agoMin % 7), marks: {}, createdAt: `${addDays(today, -9)}T10:00:00Z`, updatedAt: createdAt,
  });
  await autoOn("heat_watch", undefined, "Checked Mysuru: 29°C, nothing to tell her", 180, { checkAt: "06:00", heatC: 38 });
  await autoOn("bp_watch", undefined, "BP fine this week; no card needed", 1440, { count: 3, days: 3 });
  await autoOn("doctor_brief", "Ravi", "Brief sent for Dr. Rao; doctor link ready", 60 * 24 * 12, { sendAt: "18:00" });
  await autoOn("calendar_sync", undefined, "Added \"Gas cylinder from Chamundi Gas Agency\" to the family calendar", 60 * 24 * 41);
  await autoOn("bills_pension", undefined, "Bill read: BESCOM ₹840", 60 * 26, { remindDaysBefore: 2 });
  await autoOn("sunday_brief", undefined, "Brief sent to Ravi, Priya: 3 things to decide", 60 * 24 * 2, { day: 0, time: "18:00" });
  await autoOn("neighbour_sms", "Ravi", "Not needed: Ravi was on it", 60 * 24 * 6, { waitMin: 30 });
  await autoOn("health_sheet", "Priya", "Row added: BP 138/86", 60 * 20);

  // Bills: one due (family pays), one she pays herself at the counter, last month's pension, a scam caught.
  const bill = (b: Partial<Bill> & Pick<Bill, "billId" | "docType" | "category" | "provider" | "status" | "summary">, daysAgo: number): Promise<void> => repo.putBill({
    elderId: elder.elderId, familyId: DEMO.familyId, payer: "family", remindedOn: [], source: "telegram", addedBy: "family:mem_ravi",
    createdAt: `${addDays(today, -daysAgo)}T05:30:00Z`, updatedAt: `${addDays(today, -daysAgo)}T05:30:00Z`, ...b,
  });
  await bill({ billId: "bill_seed_bescom", docType: "bill", category: "electricity", provider: "BESCOM", amount: 840, dueDate: addDays(today, 4), status: "due", refMasked: "••4411", summary: `BESCOM bill of ₹840, due ${addDays(today, 4)}.` }, 1);
  await bill({ billId: "bill_seed_water", docType: "bill", category: "water", provider: "Mysuru City Corporation (water)", amount: 180, dueDate: addDays(today, 9), status: "due", payer: "elder", summary: "Water bill of ₹180. She pays it at the ward office herself." }, 3);
  await bill({ billId: "bill_seed_pension", docType: "pension", category: "pension", provider: "SBI pension", amount: 31400, status: "received", summary: "Pension of ₹31,400 credited." }, Number(today.slice(8, 10)) - 1);
  await bill({ billId: "bill_seed_jio", docType: "bill", category: "phone", provider: "Jio", amount: 299, dueDate: addDays(today, -6), status: "paid", paidBy: "Priya", paidAt: `${addDays(today, -7)}T09:00:00Z`, summary: "Jio recharge ₹299." }, 10);
  await bill({ billId: "bill_seed_scam", docType: "scam", category: "electricity", provider: "Unknown sender", status: "flagged", scamPattern: "electricity_cut", source: "telegram",
    summary: "Looks like a scam: says her power will be cut tonight unless she calls an 'officer' and pays by link." }, 3);

  // Family plans she'd love to know about (she hears each one once, warmly).
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  const sunday = addDays(today, ((7 - dow) % 7) || 7);
  await repo.putPlan({ familyId: DEMO.familyId, planId: "plan_ravi_visit", elderIds: [elder.elderId], who: "Ravi", kind: "visit", what: "coming home for the day, with lunch", date: sunday, time: "11:00", createdBy: "family:mem_ravi", createdAt });
  await repo.putPlan({ familyId: DEMO.familyId, planId: "plan_aarav_call", elderIds: [elder.elderId], who: "Priya and Aarav", kind: "call", what: "video call for Aarav's birthday", date: addDays(today, 2), time: "19:00", createdBy: "family:mem_priya", createdAt });

  // Last Sunday's family brief (rules only at seed time; no AI call, no Telegram).
  const { buildFamilyBrief } = await import("./familyBrief");
  const brief = await buildFamilyBrief(elder, { useLlm: false });
  await repo.putBrief({ ...brief, decisions: brief.decisions.map((d, i) => (i === 0 ? { ...d, owner: "Priya" } : d)), sentVia: ["dashboard", "telegram:Ravi", "telegram:Priya"] });

  // Ghar ka hisaab: maid (Mon–Sat), milk and newspaper, with this month's absences so far.
  const svc = (serviceId: string, kind: "maid" | "milk" | "newspaper", name: string, pay: import("@kaiseho/shared").HouseholdService["pay"], days: number[], askInCall: boolean) => repo.putService({
    familyId: DEMO.familyId, elderId: elder.elderId, serviceId, kind, name, pay, days, payDay: 1, askInCall, active: true, createdAt: `${addDays(today, -70)}T06:00:00Z`,
  });
  await svc("svc_sunita", "maid", "Sunita (maid)", { type: "monthly", amount: 5000, paidLeaves: 2 }, [1, 2, 3, 4, 5, 6], true);
  await svc("svc_milk", "milk", "Nandini milk", { type: "per_unit", rate: 56, unit: "litre", dailyQty: 1 }, [], false);
  await svc("svc_paper", "newspaper", "Deccan Herald", { type: "per_unit", rate: 10, unit: "paper", dailyQty: 1 }, [], false);
  for (const [ago, id, st, qty] of [[9, "svc_sunita", "absent"], [8, "svc_sunita", "absent"], [6, "svc_milk", "absent"], [4, "svc_milk", "extra", 1], [3, "svc_sunita", "absent"], [2, "svc_paper", "absent"]] as [number, string, "absent" | "extra", number?][]) {
    await repo.putServiceLog({ elderId: elder.elderId, serviceId: id, date: addDays(today, -ago), status: st, qty, source: "voice", createdAt: `${addDays(today, -ago)}T03:35:00Z` });
  }
  // Lab tests: HbA1c overdue (due every 3 months), thyroid fine, lipids due soon (fasting).
  await repo.putLabTest({ elderId: elder.elderId, testId: "lab_hba1c", name: "HbA1c", everyDays: 90, lastDone: addDays(today, -104), fasting: false });
  await repo.putLabTest({ elderId: elder.elderId, testId: "lab_lipid", name: "Lipid profile", everyDays: 365, lastDone: addDays(today, -360), fasting: true });
  await repo.putLabTest({ elderId: elder.elderId, testId: "lab_tsh", name: "Thyroid (TSH)", everyDays: 180, lastDone: addDays(today, -60), fasting: false });

  // Calls to the KaiseHo number: her missed-call check-in this morning, Ravi asking for an update yesterday.
  await repo.putCall({ elderId: elder.elderId, callId: "call_in_amma", reason: "inbound", status: "completed", attempt: 1, startedAt: `${today}T02:42:00Z`, endedAt: `${today}T02:42:06Z`, durationSec: 6, familyMessagesSent: 0, mode: "live", inbound: { kind: "elder", who: "Amma", seconds: 6 } });
  await repo.putCall({ elderId: elder.elderId, callId: "call_in_ravi", reason: "inbound", status: "completed", attempt: 1, startedAt: `${addDays(today, -1)}T13:05:00Z`, durationSec: 74, familyMessagesSent: 0, mode: "live", inbound: { kind: "family", who: "Ravi", seconds: 74, note: "Ravi asked how Amma's knee was; KaiseHo gave the update and connected him to her." } });

  // New automations on (scheduled calls still only run when ENABLE_DAILY_CALLS=true).
  for (const id of ["checkin_call", "voice_watch", "lab_due", "refill_autopilot", "fasting_guard", "hisaab", "parivaar_call", "kahani_call"] as AutomationId[]) {
    await autoOn(id, undefined, { checkin_call: "Amma checked in at 8:12 AM (missed call)", voice_watch: "Voice steady: 112 words/min, as usual", lab_due: "Card sent: HbA1c due", refill_autopilot: "All medicines have more than 5 days left", fasting_guard: "No fasts this week", hisaab: "Pay-day card: Sunita ₹5,000", parivaar_call: "Family call last Sunday: Amma, Ravi, Priya (24 min)", kahani_call: "Story call: Amma + Aarav (12 min)" }[id as string] ?? "Ready", 60 * 20,
      { checkin_call: { by: "10:00" }, refill_autopilot: { daysLeft: 5 }, parivaar_call: { day: 0, time: "19:00" }, kahani_call: { day: 6, time: "20:00", record: false } }[id as string] ?? {});
  }

  if (opts.inLaws) await seedInLaw(today, createdAt);
  emit("demo.reset", DEMO.familyId, { seeded: true, days: 14, inLaws: Boolean(opts.inLaws) }, elder.elderId);
}

/**
 * P2-12 multi-elder, multi-language: Ravi's mother-in-law on the same family account,
 * in Hindi, in Lucknow, with her own call time and medicines. Optional (demo seed with inLaws=true).
 */
async function seedInLaw(today: string, createdAt: string): Promise<void> {
  const repo = getRepo();
  const e: Elder = {
    elderId: "eld_nirmala", familyId: DEMO.familyId, name: "Nirmala", preferredName: "Mummy ji", gender: "female", age: 72,
    languages: ["hi"], primaryLanguage: "hi", phone: "+910000000004", city: "Lucknow", lat: 26.8467, lon: 80.9462, tz: "Asia/Kolkata",
    callTimeLocal: "07:30", callDays: [0, 1, 2, 3, 4, 5, 6], conditions: ["hypothyroidism"], status: "active",
    privacy: { shareMedicines: true, shareWellbeing: true, shareMemories: false }, createdAt,
  };
  await repo.putElder(e);
  await repo.putMedication({ elderId: e.elderId, medId: "med_thyroxine", name: "Thyroxine", dose: "50 mcg", slots: ["morning"], withFood: "before", startDate: "2026-01-01", stockCount: 40, refillThresholdDays: 5, active: true, addedBy: "family:mem_ravi" });
  const moods = [4, 4, 3, 4, 4];
  for (let i = 5; i >= 1; i--) {
    const date = addDays(today, -i);
    const callId = `call_${date.replace(/-/g, "")}_0730_n`;
    const m = moods[5 - i];
    await repo.putCall({ elderId: e.elderId, callId, reason: "daily", status: "completed", attempt: 1, startedAt: `${date}T02:00:00Z`, endedAt: `${date}T02:02:10Z`, durationSec: 130, familyMessagesSent: 0, mode: "live",
      summary: { family_en: `Mummy ji sounded ${m >= 4 ? "good" : "okay"} (mood ${m}/5). She took Thyroxine before breakfast.`, family_native: `मम्मी जी आज ${m >= 4 ? "अच्छी" : "ठीक"} थीं। थायरॉक्सिन ✓`, highlights: ["Thyroxine taken ✓"], flags: [], mood: m, source: "rules" } });
    await repo.putCheckIn({ elderId: e.elderId, callId, date, mood: m, sleep: "good", updatedAt: `${date}T02:03:00Z` });
    await repo.putMedLog({ elderId: e.elderId, sk: `${date}#med_thyroxine#morning`, date, medId: "med_thyroxine", medName: "Thyroxine 50 mcg", slot: "morning", status: "taken", callId, loggedAt: `${date}T02:01:00Z` });
  }
}
