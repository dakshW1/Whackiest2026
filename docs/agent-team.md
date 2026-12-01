# Agent team, family line and household (Phase 12)

> Status: **built** (`apps/server/test/phase13.test.ts`, 24 workflow tests). Live on ElevenLabs via `pnpm setup:elevenlabs`; family line on Twilio Programmable Voice.

## 1. The agent team (ElevenLabs, one call, several voices)

| Agent | ElevenLabs name | Voice | Does | Hands to |
|---|---|---|---|---|
| **Saathi** | `kaiseho-caller` | Neeraj (warm Hindi) | The daily call: precise, ~90 s, task-first. Also answers every call to the KaiseHo number. | Sehat Didi / Chaukidar / Munshi ji (`transfer_to_agent`), family (`transfer_to_number`) |
| **Sehat Didi** | `kaiseho-sehat` | Sarah (calm) | Symptom check + stroke check (smile · both arms · repeat a sentence). `log_symptom_check` decides: emergency / doctor soon / watch / fine. | back to Saathi; family on red flags |
| **Chaukidar** | `kaiseho-chaukidar` | Bill (wise) | Scam calls: names the trick, checks what was shared, tells the family, offers to connect her son. | back to Saathi |
| **Munshi ji** | `kaiseho-munshi` | Eric (trustworthy) | Bills, pension, paperwork, shop orders, household help. | back to Saathi |
| Dukaan agent | `kaiseho-errands` | Neeraj | Phones her saved shops (gas, chemist, kirana, lab). | — |
| Clinic agent | `kaiseho-clinic` | Neeraj | Books Dr. Rao. | — |
| Briefing agent | `kaiseho-briefing` | Neeraj | Fallback emergency briefing when Twilio voice isn't set up. | — |

**Languages.** Every agent starts in English and switches automatically (`language_detection`) to Hindi, Kannada, Tamil, Telugu, Marathi, Bengali, Gujarati, Malayalam or Punjabi (language presets + `eleven_v4_turbo`). The first line is `{{greeting}}`, written by the server in her language (or for whoever called in). The language carries over on a handoff.

**Precise by default.** `voice_style` = PRECISE: one question at a time, no filler, ~90 seconds. Families can switch her to WARM.

## 2. Family line (Setu): real phone calls, no AI in the middle

Twilio Programmable Voice conferences (`engine/twilio.ts`, `packs/kaiseho/familyLine.ts`), with KaiseHo voice clips (ElevenLabs TTS, cached) as the intros:

| Flow | What happens |
|---|---|
| **Connect me** | Ravi's phone rings first; Amma is dialled the moment he joins; one call. Telegram/dashboard/Claude `connect_me_to_elder`. |
| **Join her live call** | Her AI call (Twilio `callSid`) is redirected into a conference; Ravi's phone rings with a briefing. Dashboard banner, Telegram, Claude `join_live_call`, and Saathi's `connect_family` tool when *she* asks for her son. |
| **Emergency ring-all** | `raise_emergency` / a red-flag Sehat check rings Ravi, Priya and the neighbour **at once**, each with a 15-second briefing: press **1** = I'm going (first wins, others are hung up and told), press **2** = put me through to her now (her live call is moved into the bridge). Telegram "🏃 I'm going" works too. |
| **Sunday family call** | Amma + the children, a 20-second update from the Sunday brief, then KaiseHo leaves. Automation `parivaar_call`. |
| **Dadi ki Kahani** | Amma + the grandchild, one story question (waiting ask or typed), KaiseHo stays quiet; optional recording → Gemini transcript → story book. Automation `kahani_call`. |

Every leg (ringing / on the call / pressed 1 / hung up) updates live on the dashboard (`/app/line`) and in one Telegram card per sibling. Webhooks `/twilio/{status,conf,gather,rec}` are verified with `X-Twilio-Signature`. Without Twilio, legs are simulated and the flow still plays out.

## 3. Calls *to* KaiseHo (inbound)

ElevenLabs calls `/webhooks/elevenlabs/init` (secret header) before Saathi speaks; we return every dynamic variable:

- **Amma** → her helpline ("book the gas", "tell Ravi to call"); any call from her, even a missed one, counts as today's check-in (`checkin_call` automation skips the 10 AM call).
- **Ravi / Priya** → a 20-second status and "shall I connect you to her?" (transfer to `{{elder_phone}}`).
- **One of her shops** → the errand they're calling about; `vendor_callback_update` records it.
- **Anyone else** → takes a message, shares nothing about her.

## 4. Household (Ghar ka hisaab) and care plus

- **Hisaab**: maid/cook/driver (monthly pay, paid leaves), milk/newspaper (per unit). Only absences/extras are logged (by voice `log_household`, Telegram, dashboard). Pay-day card with the exact amount and ✅ Paid; 3 absences in a row → family alert.
- **Lab tests at home**: HbA1c / lipids / thyroid due → "Book home collection" → the Dukaan agent phones her lab → her call says when to stop eating and who to let in.
- **Fasting guard**: "kal Ekadashi ka vrat hai" (`log_fast`) → family told; her call repeats her doctor's written plan word for word. KaiseHo never changes a dose.
- **Voice watch**: much slower speech / longer pauses than her own last 7 calls → family alert, next call starts with Sehat Didi.
- **Medicine autopilot**: ≤ 5 days left → chemist order (waits for a family tap unless routine refills are allowed).

## 5. Automations: now 16

New: `checkin_call`, `voice_watch`, `lab_due`, `refill_autopilot`, `fasting_guard`, `hisaab`, `parivaar_call`, `kahani_call`. Scheduled outgoing calls only run with `ENABLE_DAILY_CALLS=true`; "Try it" always works.

## 6. Telegram 3.0

One card layout everywhere (`tgui.ts`): bold title, grey subtitle, divider, aligned rows, quote, one-line note; loud banner for urgent/emergency. A persistent menu under the chat box (Today · Call Amma · Connect me · List · Bills · Hisaab · Family call · Automations · Help). New commands: `/connect`, `/familycall`, `/kahani`, `/hisaab`, `/lab`, `/fast`, `/agents`, `/bills`.

## 7. Demo script (3 minutes)

1. **Saathi** calls Amma in English; she answers in Hindi → Saathi switches.
2. Amma: "my left hand feels weak" → "I'll get Sehat Didi" (new voice) → stroke check → red flag.
3. **Every phone rings**: Ravi, Priya, Kamala aunty, each with a 15-second briefing. Priya presses **1** → the others stop, Telegram shows "🏃 Priya is going". Ravi presses **2** → he's talking to Amma.
4. Dashboard `/app/line`: every leg live. Later, **Dadi ki Kahani**: Amma + Aarav, KaiseHo asks one question and goes quiet.

## 8. Demo numbers (in `apps/server/.env`, never in the repo)

`DEMO_ELDER_PHONE` (Amma), `DEMO_RAVI_PHONE`, `DEMO_PRIYA_PHONE`, `DEMO_NEIGHBOUR_PHONE`, `DEMO_VENDOR_PHONE`, `DEMO_CLINIC_PHONE`, `DEMO_GRANDCHILD_PHONE`: teammates' Twilio-verified phones. Twilio Trial plays "press any key" on every leg.
