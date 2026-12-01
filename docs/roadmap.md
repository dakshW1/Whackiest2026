# KaiseHo roadmap: from a daily call to the family's care operating system

> Where KaiseHo goes after the hackathon, in priority order. Every idea starts from a real
> household problem in India, reuses what is already built (the agent team, the four MCP doors,
> errands, Setu, automations, the control layer), and keeps the same rules: she consents first,
> a person approves anything that costs money or reaches outside, KaiseHo never pays, never
> diagnoses, and never pretends to be a person.

## 0. Where we are (Phase 13, built)

| Area | What exists today |
|---|---|
| **The call** | Saathi calls daily in 10 languages, with two styles she picks by voice. **Clear & quick** is about 2 minutes: a faster voice, no fillers, every question still asked. **Warm & unhurried** is about 5 minutes: a slower voice, pauses, follows her stories. |
| **The team** | Saathi hands over to specialists mid-call: **Sehat Didi** (health and the stroke check), **Chaukidar** (scams) and **Munshi ji** (bills and paperwork). |
| **The shops** | The errands agent confirms it reached the right shop before saying anything about her, then follows the family's instructions (up to 500 characters). It obeys a price limit, can put the shop through to a family member, and remembers each shop (who answers, hours, phone-menu path). Amma can also ask Saathi to put her through to a shop herself. |
| **The family** | Telegram cards with one-tap approvals, the dashboard, and Claude through MCP. Setu covers family calls, joining her live call, and an emergency ring-all where press 1 means "I'm going". |
| **Automations** | 16 that run by themselves: heat watch, BP watch, doctor brief, bills, family calendar, Sunday brief, neighbour check, refills, lab tests, hisaab, and more. |

The product is already wide. The next phases make it **deep** in three ways:
1. It notices what a family would miss.
2. It does the boring work end to end.
3. It becomes something people can buy: a family, a hospital, an insurer or an employer.

---

## 1. The ten biggest bets (ranked)

Ranked by **(real pain × how often it happens) ÷ effort**, with a demo moment for each.

### 1. Badlav: multi-signal early warning (P0, M)

- **The problem.** Families learn about a decline weeks late. A UTI shows up as "she was a bit confused". Dehydration in May looks like tiredness. Depression looks like "she didn't want to talk". Early memory loss looks like "she asked the same thing twice".
- **What it does.** Today's change detection looks at one metric at a time. This combines everything KaiseHo already hears into **named patterns**, each with a confidence and a "worth asking the doctor" line:
  - *Possible infection or dehydration:* new confusion, plus drinking less water, plus fever or a burning sensation mentioned, plus a hot day.
  - *Low mood:* three or more days alone, plus a lower mood, plus skipped meals, plus a slower voice.
  - *Memory change:* worse three-word recall over four weeks, plus repeated questions in calls, plus longer pauses before replies.
  - *After a fall:* new pain, plus she "rested all day", plus she missed her walk.
- **How.** Badlav runs in the post-call brain:
  - **Inputs:** wellbeing dimensions, the voice watch (words per minute and reply gap), mind-gym scores and the weather.
  - **New features from the transcript:** repeated questions, "I forgot" phrases, and how often she says "kya?" (a hearing proxy).
  - **Engine:** a small rules engine with per-pattern weights. It is explainable: every flag lists the evidence.
  - **Output:** a Telegram card ("3 signs together this week; here's what we heard"), a line in the doctor brief, and an optional Sehat Didi check in the next call.
- **Guardrails.** It never names a disease or says "diagnosis". It always says "worth asking Dr. Rao", and it shows the evidence.
- **Demo.** Replay seven seeded days and watch the "possible dehydration" card appear on day 4, with the heat advisory as evidence.

### 2. WhatsApp family group + voice notes both ways (Awaaz) (P0, M)

- **The problem.** Indian families live on WhatsApp, and Telegram is a hurdle. And she would love to *hear* her grandson, not a summary.
- **What it does.**
  - The same cards and buttons in the family's WhatsApp group, through the WhatsApp Business Cloud API (template messages plus reply buttons).
  - **Awaaz:** a grandchild sends a voice note, and Saathi plays it in her next call ("Aarav sent you a message, shall I play it?"). She replies by voice and the reply goes back to the group as audio with a transcript. These are real human voices, never cloned.
- **How.**
  - A WhatsApp adapter next to `engine/notify/telegram.ts`, with an `/whatsapp/webhook` route for incoming messages.
  - Voice notes are stored for 7 days.
  - A new agent tool, `play_family_voice_note`, uses ElevenLabs client audio (or Twilio `<Play>` in a bridge).
- **Guardrails.** She chooses who can send her voice notes. A voice note is never played to anyone else.
- **Demo.** Priya records "Amma, happy anniversary" on WhatsApp, the next call plays it, and Amma's laugh comes back to the group.

### 3. Hospital Mode and the post-discharge program (P0 for B2B, L)

- **The problem.** The scariest weeks are around a hospital stay: who's with her, what the doctor said, the new medicines, insurance paperwork, the follow-up visit. Readmission within 30 days is common and expensive.
- **What it does.**
  - **In hospital:** a sibling rota for staying with her, a daily update call *to the attendant family member*, and a cashless-claim checklist (pre-authorisation, ID, policy number, kept masked).
  - **At discharge:** a photo of the discharge summary becomes the new medicine schedule (the prescription reader exists). It diffs old against new medicines ("Telmisartan stopped, Amlodipine added: confirm with the doctor"), books the follow-up through the clinic agent, and books a home nurse or physio as an errand.
  - **14-day follow-up:** short, focused calls on warning signs (breathlessness, swelling, wound pain, fever). Red flags go to Sehat Didi, then ring-all. The hospital gets a weekly adherence sheet.
- **Sells to.** Hospitals (readmission reduction, NABH patient-experience scores), insurers (fewer claims) and families.
- **Demo.** A discharge summary photo turns into a medicine diff card, the follow-up is booked at Rao Clinic, and day-3's call catches "ankles swelling", which goes to Sehat Didi and then Priya.

### 4. Medicine safety net (P0, M)

- **The problem.** Five or more medicines from two or three doctors, paper prescriptions, duplicate strips, and no one checking.
- **What it does.**
  - **Pill book:** the family photographs every strip once, and KaiseHo builds the list with doses and timings.
  - **Duplicate and clash flags:** two BP medicines from two doctors, the same salt under two brand names, or a common risky pairing. These are shown to the family as "please confirm with the doctor", never changed by KaiseHo.
  - **Generic option:** the Jan Aushadhi equivalent and its price, shown to the family only, and used only if the doctor agrees.
  - **Sunday pill-box call:** Saathi talks her through filling the weekly organiser, slot by slot.
- **How.** Extends `prescription.ts` and `health.ts`. A curated salt list grows over time. The interaction check is a small, cited table, not an LLM guess.
- **Demo.** Two strips with the same salt raise a single card: "Ask Dr. Rao: is she meant to take both?"

### 5. Local Circle (Mohalla) + low-tech SOS (P1, M)

- **The problem.** When Ravi is 140 km away, the person who can actually reach her in 5 minutes is the neighbour, the society guard or the pharmacy boy.
- **What it does.**
  - **A verified local circle:** neighbours, the society security desk, the local doctor and a trusted auto driver, each with a role, hours and consent.
  - **In an emergency,** ring-all includes the nearest available person, and the first one to press 1 is tracked ("Kamala aunty: at her door in 2 min").
  - **Low-tech SOS:** three missed calls in a row to the KaiseHo number means help, and one missed call means "I'm fine". A ₹400 SOS pendant or a feature phone's SOS key that sends an SMS or a missed call triggers the same flow. No smartphone, no app.
  - **Society integration where an API exists** (gate apps like MyGate or NoBrokerHood): the maid's and cook's gate entries fill the hisaab attendance automatically, and a visitor "for Lakshmi Amma" can be approved by Ravi on Telegram.
- **Demo.** Amma presses the pendant three times. Kamala aunty's phone rings and she presses 1, and the dashboard shows "on her way".

### 6. Munshi ji v2: the paperwork calendar (P1, S–M)

- **The problem.** Senior citizens in India have a yearly cycle of deadlines that families forget until a pension stops or TDS gets cut:
  - **Jeevan Pramaan** life certificate (November, exists).
  - **Form 15H in April**, so the bank doesn't deduct TDS on FD interest.
  - FD maturity and renewal.
  - Health-insurance renewal, and **Ayushman Vay Vandana** enrolment (free cover for everyone 70+).
  - Property tax and the society maintenance cycle.
  - Income-tax returns where needed.
- **What it does.**
  - A calendar per parent, built from a 10-question setup and from bills she mentions in calls.
  - The family gets a card 30, 7 and 1 days before each deadline, with the exact document list.
  - She hears a gentle reminder only if she handles it herself.
  - Munshi ji walks her through a visit to the bank: what to carry and what to say.
- **Guardrails.** No account numbers in calls. Documents live in a masked vault the family controls, and nothing is read aloud.
- **Demo.** "15 March: Form 15H due at Canara Bank by 15 April. Carry PAN and the FD receipt. Priya, will you handle it?"

### 7. Chaupal: elder-to-elder group calls (P1, M; crazy but needed)

- **The problem.** The biggest risk factor no app treats: loneliness. Many elders have stories and time, but no one to share them with.
- **What it does.**
  - A weekly 20-minute conference call of 4–6 elders who chose to join, matched by language, city and interests (old Kannada film songs, recipes, cricket, bhajans). Saathi hosts with a topic and gently gives everyone a turn, then steps back.
  - Optional: one evening a week, a 10-minute bhajan or news-in-her-language segment at the start of the call.
- **How.** The Setu conference bridge already exists. Add a matching table, consent per elder, and a host prompt for the agent.
- **Guardrails.** First names only and no phone numbers shared. Anyone can leave by pressing 9. Families see attendance, not content.
- **Sells to.** Retirement communities, NGOs, CSR programs.
- **Demo.** Four elders, one question ("Your first cinema ticket price?"), and laughter.

### 8. Adaptive Saathi (P1, S)

- **The problem.** A fixed style doesn't fit every day: she's chatty on Sundays, rushed on temple days, and hard of hearing on a noisy line.
- **What it does.** Saathi learns from her behaviour:
  - Many "kya?" or "phir se bolo" this week → the next call is 8% slower and louder, with shorter sentences.
  - Short answers and "I'm busy" → a clear-mode call today.
  - Long stories → warm mode on weekends.
  - It never overrides a style she chose by voice, and the family sees "Saathi adapted: slower this week".
- **How.** Per-call overrides already exist (speaking speed and stability). Add a small per-elder preference model in the post-call brain.
- **Demo.** Two calls with "kya?" → the third call's speed is 0.92, and the dashboard says why.

### 9. Shop agent v3: compare, standing orders, reliability (P1, M)

- **What it does.**
  - **Compare:** "Ask two chemists for Insulin Glargine" calls both (approved together) and the family picks.
  - **Standing orders:** a monthly kirana list predicted from history ("atta every 3 weeks"), with one tap to order it all.
  - **Shop reliability:** on-time rate, price fairness and politeness, learned from outcomes and "did it come?" checks. The best shop is suggested first.
  - **Delivery tracking:** if the delivery window passes, a follow-up call to the shop runs automatically (exists) and the result goes to Amma.
- **Demo.** "Shree Medicals ₹640 by 6 PM vs City Pharma ₹610 tomorrow". Ravi taps one.

### 10. Legacy: her voice, kept with consent (P2, S–M; emotional and unique)

- **What it does.**
  - **Yaadon ka podcast:** a monthly 10-minute audio episode for the grandchildren, made from her story-book chapters and (with her consent) her own recorded clips from Kahani calls.
  - **Time capsule:** she records a message for a grandchild's wedding or 18th birthday, and KaiseHo keeps it sealed until that date.
  - **Family recipe book** from her own voice ("Bisi bele bath, the way Ajji made it").
- **Guardrails.** It is always her real voice and never synthesised. She can delete anything. The family owns the export.

---

## 2. Quick wins (a day or less each)

| Quick win | What it does |
|---|---|
| **Shubh Ratri safety check** | An optional 30-second evening call: night medicine, door locked, **gas knob off**, phone on charge. |
| **"Kya?" detector** | Counts repeat requests per call and shows the family a "hearing" trend that feeds Adaptive Saathi. |
| **Sibling cost split** | The hisaab total split between siblings. "Priya paid ₹4,833 for Sunita; Ravi owes ₹2,416", with a UPI request link from family to family. KaiseHo never holds money. |
| **Shraddh and anniversary sensitivity** | On the late husband's remembrance day, the family is nudged to call and Saathi is gentle with no games. |
| **Delivery-code warning** | When a delivery is booked, she is told: "Don't share any code with anyone who calls; give it only at the door". |
| **Emergency info card upgrade** | Her blood group, allergies and current medicines as a lock-screen image on each child's phone. |
| **Call-quality replay** | One-tap "hear how it went": 20 seconds of highlights, deleted after 24 hours like the transcript. |
| **Festival-aware calls** | The Panchang calendar adds the Ekadashi fasting plan (exists) and festival greetings in her language. |

---

## 3. Where the extra intelligence comes from

| Source | What it adds | Privacy note |
|---|---|---|
| Her voice (already captured) | Speech rate, pauses, repeated questions, hearing proxy, cough mentions | Features only, raw audio never kept |
| Call metadata (Twilio) | Answer speed, missed-call patterns, time of answering | Already in the call log |
| Weather + AQI + Panchang | Heat or pollution risk, fasting days, festivals | Public data |
| Shops (errands history) | Prices, reliability, restock cycles | Family-owned |
| Gate apps / smart meters (where available, opt-in) | Maid attendance; "kettle not used by 10 AM" activity signal | Opt-in per source |
| Discharge summaries, lab reports (photos) | Medicine changes, trends (HbA1c, creatinine) | Read once, fields kept, image deleted |
| BBPS bill fetch (via a partner) | Exact electricity, water and gas dues | Amounts only, no account numbers shown |
| Government schemes | Ayushman Vay Vandana eligibility (70+), pension calendars | Eligibility hints only |

---

## 4. Phases

| Phase | Theme | Builds | Exit demo |
|---|---|---|---|
| **13** ✅ | Smarter agents | Call styles with per-call overrides; shop identity check; family instructions and options; shop memory; connect her to a shop | Clear vs warm call on the same day; a wrong number hears nothing |
| **14** | Reach the family where they are | WhatsApp adapter, Awaaz voice notes, Adaptive Saathi, Shubh Ratri | A grandchild's voice note plays in her call |
| **15** | Health intelligence | Badlav patterns, medicine safety net, lab-report reader, doctor-in-the-loop weekly brief (doctor replies are relayed word for word) | "Possible dehydration" card with evidence |
| **16** | Hospital Mode | Admission rota, discharge diff, 14-day follow-up program, hospital dashboard | Discharge photo → new schedule → day-3 red flag |
| **17** | Local Circle | Neighbour network, low-tech SOS, gate-app attendance | Pendant → neighbour presses 1 |
| **18** | Paperwork + money | Munshi v2 calendar, masked document vault, sibling split, BBPS dues | Form 15H card with the document list |
| **19** | Belonging | Chaupal group calls, Legacy podcast, time capsule | Four elders on one call |
| **20** | Business | Care-manager tier, marketplace (nurse, physio, attendant, lab), DPDP consent manager, B2B dashboards | A hospital admin views 40 discharged patients' adherence |

---

## 5. How it sells

- **Family plans.**
  - **Saathi** at ₹299/month: the daily call and family cards.
  - **Saathi Plus** at ₹799: errands, health, family line, WhatsApp.
  - **Care** at ₹2,499: a human care coordinator in her city, Local Circle, Hospital Mode.
  - NRI pricing in USD.
- **Hospitals.** A post-discharge follow-up program priced per patient for 30 days. The value is fewer readmissions and better patient-experience scores.
- **Insurers.** Adherence and early warning for senior policies. The value is fewer and smaller claims.
- **Employers.** "Parent care" as an employee benefit for IT and finance teams whose parents live in tier-2 cities.
- **Retirement communities and NGOs.** Chaupal and daily check-ins for residents, with a staff dashboard.
- **Ek Call as a platform.** The same engine powers YojanaCall (welfare schemes by phone), KhataBol (shop credit book), and post-discharge calls for any hospital.

---

## 6. Non-negotiables as we grow

- **Consent first,** and she can say "stop" to anything by voice.
- **A person approves** anything that costs money or calls someone new. The model can ask but never approve.
- **No money tools,** ever. Family pays family or the shop directly.
- **She is the data principal** under the DPDP Act 2023. The family acts with her consent. Transcripts are deleted in 24 hours, and data stays in India.
- **Never a diagnosis,** never a dose change, never a cloned voice, and always "I'm an AI helper".
