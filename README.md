# KaiseHo, powered by Ek Call

**wHACKiest 2026 · Track 01: Make MCP Matter · Team SantaClaude (M S Ramaiah Institute of Technology) · Team ID 6e091a28**

> *"One call a day. Peace of mind for the whole family."*

KaiseHo makes a short (2–3 minute), consented AI check-in call to elderly parents every day, in their own language (Kannada / Hindi / English), on any phone, including keypad phones. It checks on medicines, mood and health, remembers what matters, catches scam calls, escalates emergencies, and tells the children (who live in other cities) **when to call and what to ask**.

It runs on **Ek Call**, a phone-native MCP agent engine: **one MCP server, two doors.**
- `/mcp/agent`: the ElevenLabs voice agent calling Amma uses it during the call.
- `/mcp/family`: the child asks Claude *"How was Amma this week?"* through the same server.

Safety rules (risk tiers, PII redaction, audit) are enforced **in the server, not in the prompt**. No tool can touch money, OTPs or IDs.

<!-- whackiest:auto at-a-glance hash=07650fc4aa -->
## At a glance

> **Problem.** Elderly parents in India often live alone while their children work in other cities. Weekly calls hide skipped medicines, worsening pain, loneliness and phone scams, and most elder-care apps need a smartphone they don't use. KaiseHo makes one consented AI phone call a day on any phone, in the parent's language, and turns it into MCP tools the family's AI assistant and dashboard can use.

| | |
|---|---|
| Hackathon track | Track 01 · Make MCP Matter |
| Project type | **AI / ML** (MCP tools for AI agents, LLM / voice-AI keys) · Web application (web frontend, 119 HTTP routes) |
| Stack | Next.js, React, Tailwind CSS, TypeScript, Amazon Bedrock, Model Context Protocol (MCP), Hono, ElevenLabs voice agents, Twilio telephony |
| MCP endpoints | `/mcp/agent`, `/mcp/clinic`, `/mcp/errand`, `/mcp/family` · 113 tools |
| App pages | 25 (`/`, `/alerts`, `/app`, `/app/alerts`, `/app/audit`, `/app/automations`, …) |
| Tests | 253 test cases in 24 files |
| Size | 246 files · 4 packages |
<!-- /whackiest:auto -->

## Pitch deck
- [`docs/pitch/KaiseHo_SantaClaude_wHACKiest2026.pptx`](docs/pitch/KaiseHo_SantaClaude_wHACKiest2026.pptx): the official template, filled in, with 2 extra slides (Prototype Showcase, Control & Evaluation)
- `docs/pitch/mockups/`: HTML prototype screens (Live Ops, Telegram alert, Claude via MCP, family dashboard); `docs/pitch/screens/` has them as PNGs

## Architecture
```mermaid
flowchart LR
    PH["Amma's phone (any phone)"] <--> TW["Twilio"] <--> AG["ElevenLabs KaiseHo agent"]
    AG -- "MCP tool calls" --> SRV["Ek Call Server (Node/TS): /mcp/agent + /mcp/family, control layer"]
    SCH["EventBridge Scheduler"] --> LMB["Lambda start-call"] --> SRV
    SRV -- "outbound call + context" --> AG
    PCW["Post-call webhook"] --> SRV
    SRV <--> DDB[("DynamoDB")]
    SRV <--> BR["Bedrock LLM"]
    SRV --> TG["Telegram alerts"]
    SRV --> DASH["Dashboard / Live Ops"]
    CL["Claude (MCP client)"] -- MCP --> SRV
    SRV -- urgent --> BA["Briefing agent"] --> SON["Son's phone"]
```

## Run it (2 minutes)
Needs Node 22.13+ (for the built-in SQLite) and pnpm.
```bash
pnpm i
cp apps/server/.env.example apps/server/.env          # optional: add Telegram / ElevenLabs keys
cp apps/dashboard/.env.example apps/dashboard/.env.local
pnpm dev                 # server :8787 (seeds Lakshmi Amma's demo family) + dashboard :3000
pnpm simulate            # plays a scripted check-in call through the real MCP endpoint
```
Open http://localhost:3000 to watch tool calls, the scam check and alerts arrive live.
Everything is saved in `apps/server/.data/kaiseho.db`, a SQLite file (git-ignored), so readings, calls and errands survive a restart. The demo family is loaded only when the database is empty; **Reset** in Live Ops wipes it and reloads the demo. Set `DATA_STORE=memory` to keep nothing on disk.
Without a `.env`, the dev tokens are `dev-agent-token`, `dev-family-token` and `dev-internal-token`. If you set your own `FAMILY_TOKEN_DEMO`, put the same value in the dashboard's `NEXT_PUBLIC_FAMILY_TOKEN`.

**Talk to it for real (ElevenLabs browser call):** `pnpm tunnel`, then follow [`agent/kaiseho-caller.config.md`](agent/kaiseho-caller.config.md). It covers the prompt, the MCP server URL and token, and the dynamic-variable defaults.

**Telegram alerts:** create a bot with @BotFather, set `TELEGRAM_BOT_TOKEN`, and set `TELEGRAM_DEMO_CHAT_ID` to your chat id. Scam alerts and Amma's messages then reach your phone.

| Command | What it does |
|---|---|
| `pnpm test` | Unit tests: PII redaction (en/hi/kn), scam rules, risk-tier enforcement, privacy filtering |
| `pnpm eval:scam` | Scam Shield eval on 40 cases (20 scams across 9 patterns in 3 languages + 20 legit look-alikes) |
| `pnpm seed` | Re-seed the demo family on a running server |
| `pnpm ask-family` | Ask the family MCP door the demo questions (weekly summary, starters, add medicine, message) |
| `pnpm tunnel` | Public HTTPS URL for ElevenLabs (cloudflared) |
| `pnpm setup:elevenlabs` | Creates/updates both agents, MCP servers, webhook, phone assignment |
| `pnpm setup:twilio` | Number, India geo-permissions, caller-ID verification, ElevenLabs import |
| `pnpm --filter @kaiseho/infra run deploy` | AWS stack (ap-south-1). Then `secrets:push` |

### What's in the box
**Landing page** (http://localhost:3000): the story of KaiseHo with scroll-driven animation, including a live call on a phone, a pinned "how it works" walkthrough, a live Scam Shield meter, the MCP "two doors" diagram and a features bento. Midnight Marigold design language, light and dark.

**Family app** (http://localhost:3000/app), a multi-page app with a sidebar, a parent switcher, a ⌘K command palette and an alerts drawer:
- **Overview:** her day in one sentence, wellbeing index, today's tiles (mood, sleep, medicines, next call), latest check-in, conversation starters, AI insight cards, the household list, the latest story and the mind gym.
- **Wellbeing:** six-dimension constellation, 30-day index river, patterns, voice vitality, mind gym trends.
- **Health:** home readings, medicines, adherence, refills, appointments, prescription photo, emergency health card QR, doctor brief.
- **Calls:** call style (clear assistant or warm companion), schedule and away mode, every check-in with redacted transcripts, weekly audio digest.
- **Family:** shared household list board, messages, call rota, grandchildren's voice notes, "what she hears", family circle with Telegram link codes.
- **Story book** (Yaadein): her life stories as chapters, ask her a question, waiting questions.
- **Life admin:** reminder calls, occasions and festivals, pension life certificate.
- **Errands** (Ho Jayega): KaiseHo phones her saved shops (gas agency, chemist, kirana, repairs).
  - **Live errand cards** that show every step and what was shared with the shop.
  - **Her shops**, with opening hours and an auto-OK for routine refills.
  - **A fair-price history** of past orders.
- **Automations** (apne aap): eight switches the family turns on, each showing exactly what it shares, each with a safe "Try it":
  - **Heat and storm watch:** a 6 AM forecast check; on a 41°C day she's told in her call to stay in from 12 to 4, and the family gets a one-tap ORS order.
  - **BP watch:** high 3 times in 3 days → one calm card with "📞 Book Dr. Rao" (nothing is booked without a tap).
  - **Doctor brief before visits:** at 6 PM the evening before, a private expiring link to forward to the doctor on WhatsApp; she's reminded to keep her strips ready.
  - **Family calendar:** doctor visits, deliveries and family visits in Google/Apple Calendar (subscribe once, no OAuth), plus "Add to Google Calendar" on every booking card.
  - **Bills and pension:** forward a bill SMS or photo; due-date reminders with ✅ Paid, pension credits logged, delivery messages close errands, fake KYC/power-cut messages flagged and she's warned.
  - **Sunday family brief:** how she was, what's coming, and the decisions that need an owner, each with "I'll take it".
  - **Neighbour check:** missed 2 calls and nobody said "I'm on it" in 30 min → the neighbour gets an SMS to knock once.
  - **Health sheet:** a Google Sheet that fills itself via `=IMPORTDATA(...)`.
  - **Who's coming:** family plans she hears once, so KaiseHo can answer "Ravi kab aayega?".
- **Family line** (Setu): one tap and KaiseHo rings you, then her, and joins you on one call; join the call KaiseHo is having with her; ring the whole family at once; Dadi ki Kahani story calls with the grandchildren; the agent team and calls to the KaiseHo number.
- **Household** (Ghar): maid/milk/newspaper hisaab from her own words with exact pay-day amounts, lab tests booked at home, fasting days with her doctor's plan, Sehat Didi's health checks.
- **Alerts & safety, Privacy & trust, Audit log, Connect Claude.**
- **Live Ops** (`/live`): a projector view. Shows the live conversation interleaved with MCP tool calls colour-coded by risk tier, alert fan-out, and demo controls.

**Errands, phone calls as an MCP tool.** Ravi tells Claude *"Amma's gas is low, get it booked"*. Then:
1. Claude calls `run_errand`.
2. A family member taps ✅ on Telegram. The model can ask; only a human approves.
3. The 4th agent, `kaiseho-errands`, phones her saved gas agency. It works through its own door, `/mcp/errand`: 7 tools that can only resolve the one errand being called.
4. The Telegram card edits itself live: "Calling…" → "✅ Booked Thu 10–1 · ₹905 cash".
5. Amma hears the date in her next call, with a reminder to give the delivery code only at her door.

Rules enforced in the server:
- No tool takes a phone number.
- It never pays and never keeps payment IDs.
- It never accepts a medicine substitute.
- It shares only an allow-list of facts.
- It respects shop hours and retries when no one answers.
- If a shop opts out of AI calls, it is never called again.

Spec: [`docs/errands.md`](docs/errands.md).

**The agent team, multilingual.** Saathi (the daily call, precise, ~90 s) hands the live call to Sehat Didi (symptoms and a phone stroke check), Chaukidar (scams) or Munshi ji (bills, pension, errands), each with its own voice, and back. Everyone starts in English and switches automatically to Hindi, Kannada, Tamil, Telugu, Marathi, Bengali, Gujarati, Malayalam or Punjabi. In an emergency every family phone rings at once with a 15-second briefing: press 1 if you're going (first wins), press 2 to be put through to her. Calls *to* KaiseHo's number are answered for her (her helpline; a missed call = "main theek hoon"), her children (status + "connect me"), and her shops (callbacks). Spec: [`docs/agent-team.md`](docs/agent-team.md).

**Automations, built in today and n8n-ready.** All eight run inside the server now (Open-Meteo, Twilio SMS, Telegram, calendar and sheet feeds, Gemini reading). Every automation event is already offered, HMAC-signed, to an n8n webhook once `N8N_WEBHOOK_URL` is set, and n8n gets its own `/mcp/family` token that can only read and log (never approve, call or change switches). Spec: [`docs/n8n.md`](docs/n8n.md).

**Telegram bot:** a clean card after every call. One-tap buttons update every sibling's copy ("✅ Ravi is on it"). Commands: `/today`, `/tell`, `/needs`, `/meds`, `/call`, `/remind tomorrow 9am eye drops`, `/story`, `/stories`, `/errand`, `/bill`, `/plan Ravi visiting Saturday 6pm`, `/brief`, `/auto`, `/connect`, `/familycall`, `/kahani`, `/hisaab`, `/lab`, `/fast`, `/agents`, `/away`, `/digest`, plus a persistent menu under the chat box. Plain text and voice notes become messages for her next call; a forwarded bill SMS or a photo of a bill is read and tracked.

**Server:**
- **`/mcp/agent`** (the agent team, 32 tools, incl. `log_symptom_check`, `connect_family`, `log_household`, `log_fast`, `vendor_callback_update`, incl. `log_vital`, `add_need`, `save_life_story`, `log_brain_game`, `request_errand`, `confirm_errand_delivered`, `note_bill`, `get_family_plans`): `log_medication`, `log_wellbeing`, `save_memory`, `check_scam`, `send_family_message`, `get_today_context`, `recall_memory`, `mark_message_delivered`, `set_reminder`, `request_callback`, `update_call_preferences`, `record_consent`, `raise_emergency`, `log_scam_drill`, `request_appointment`, `get_shared_with_family`, `keep_private`, `log_life_certificate`, `relay_wish`
- **`/mcp/family`** (Claude, 70 tools, incl. the family line (`connect_me_to_elder`, `join_live_call`, `start_family_call`, `start_story_call`), household (`get_hisaab`, `add_household_service`), care plus (`get_lab_tests`, `book_lab_test`, `set_fasting_plan`, `get_health_checks`), incl. wellbeing + AI suggestions, readings, needs, call rota, health card, story book, mind gym, call style, errands: `list_vendors`, `add_vendor`, `run_errand`, `ask_vendor`, `get_errands`, `cancel_errand`, and automations: `get_automations`, `set_automation`, `try_automation`, `read_bill`, `get_bills`, `mark_bill_paid`, `add_family_plan`, `get_family_plans`, `get_family_brief`, `set_day_advisory`, `get_calendar_links`): weekly summary, trends, status, alerts + ack, conversation starters, audit log, call history, add/update/remove medication, leave a message, call now, set schedule, doctor brief, refills, book/get appointments, reminders (get/set/cancel), occasions (get/add), pension life certificate (status/mark), and "what she hears" (the read-back). Try it with `pnpm ask-family`.
- **Call engine:** a context builder pushes dynamic variables (meds, follow-ups, messages, last summary, live weather). Outbound calls go through ElevenLabs + Twilio, with a labelled *simulated* mode when no keys are set. There is also a no-answer ladder and a local scheduler for reminders, callbacks, retries and daily calls.
- **Post-call brain:** HMAC-verified webhook, then redacted transcript turns purged after 24 h, then the insight pass (LLM via `LLM_PROVIDER`, or deterministic rules), then memories, quality checks, flag alerts, and nudges + starters. When Amma mentions a family call, it counts toward the metric.
- **Safety:** risk tiers T0–T3 enforced in code. The emergency cascade alerts all family, places briefing calls to the son and the neighbour, and repeats until acknowledged. Scam Shield, PII redaction (en/hi/kn), and an audit of every call.
- **Weekly audio digest:** Sunday 8 PM. A warm 60-second script (LLM or rules) goes through ElevenLabs TTS to an MP3, then to Telegram audio and the dashboard player. Without a voice key, the dashboard reads it aloud in the browser.
- **Onboarding + consent first:** `/onboard` adds a parent with status `pending_consent`. Daily calls are blocked until the welcome call records a yes (`record_consent`), which also sets the sharing choices and the call time.
- **Scam Shield layer 2:** an LLM classifier with a 1.5 s hard timeout. The final score is max(rules, LLM), +0.1 when both agree; it falls back to rules automatically.
- **Telegram:** `/start <code>` linking and inline buttons (Acknowledge, Call Amma now, I called her). Set the webhook with `POST /internal/telegram/set-webhook`.

<!-- whackiest:auto models hash=544c0dee78 -->
## Models and agents

Built on Amazon Bedrock, Model Context Protocol (MCP), ElevenLabs voice agents, Gemini.

| Agent | What it does | Definition |
|---|---|---|
| `kaiseho-briefing` | calls the child or the neighbour | [prompt](agent/kaiseho-briefing.prompt.md) |
| `kaiseho-caller` | The system prompt is in kaiseho-caller.prompt.md | [setup](agent/kaiseho-caller.config.md) |
| `kaiseho-caller` | You are Saathi from KaiseHo: a precise, kind AI helper | [prompt](agent/kaiseho-caller.prompt.md) |
| `kaiseho-clinic` | calls a clinic to book an appointment | [prompt](agent/kaiseho-clinic.prompt.md) |
| `kaiseho-errands` | phones her saved shops | [prompt](agent/kaiseho-errands.prompt.md) |
| `kaiseho-specialists` | KaiseHo specialist agents | [prompt](agent/kaiseho-specialists.prompt.md) |

Model and voice settings come from `ELEVENLABS_API_KEY`, `ELEVENLABS_TTS_MODEL`, `LLM_PROVIDER`, `LLM_MODEL`, `LLM_VISION_MODEL`, `ANTHROPIC_API_KEY` and more (see the env examples).
<!-- /whackiest:auto -->

<!-- whackiest:auto data hash=dad21ddec4 -->
## Data and privacy

- Storage: DynamoDB, Amazon S3
- `npm run seed`: `tsx scripts/seed-demo.ts`
- `npm run eval:scam`: `tsx scripts/eval-scam.ts`
<!-- /whackiest:auto -->

<!-- whackiest:auto evaluation hash=e01d0c0753 -->
## Evaluation

- **253 automated test cases** in 24 files (Vitest)
- `pnpm eval:scam`: `tsx scripts/eval-scam.ts`
- `pnpm test`: `pnpm --filter @kaiseho/server test`
- `pnpm test:tools`: `node --test "tools/whackiest/test/*.test.mjs"`
<!-- /whackiest:auto -->

<!-- whackiest:auto interfaces hash=736d451e6e -->
## API and interfaces

**MCP doors:** `/mcp/agent`, `/mcp/clinic`, `/mcp/errand`, `/mcp/family` (113 tools in total)

| HTTP route group | Routes | Methods |
|---|---|---|
| `/elders` | 84 | GET, POST, DELETE, PATCH, PUT |
| `/internal` | 5 | POST |
| `/media` | 3 | GET |
| `/family` | 3 | GET, POST |
| `/health` | 2 | GET |
| `/feeds` | 2 | GET |
| `/webhooks` | 2 | POST |
| `/card` | 2 | GET |
| `/alerts` | 2 | POST, GET |
| `/live` | 2 | GET |

**Pages:** `/` · `/alerts` · `/app` · `/app/alerts` · `/app/audit` · `/app/automations` · `/app/calls` · `/app/connect` · `/app/errands` · `/app/family` · `/app/health` · `/app/home` · `/app/life` · `/app/line` · `/app/onboard` · `/app/privacy` · `/app/stories` · `/app/wellbeing` · `/audit` · `/connect` · `/elder/[id]` · `/elder/[id]/brief` · `/live` · `/onboard` · `/privacy`
<!-- /whackiest:auto -->

<!-- whackiest:auto tech-stack hash=3a48be1e7f -->
## Tech stack

| Layer | Technologies |
|---|---|
| Language | TypeScript, Python, Node.js |
| Frontend | Lenis, Lucide icons, Motion, Next.js, React, Recharts, Tailwind CSS |
| Backend | Hono, Zod |
| AI | Amazon Bedrock, Model Context Protocol (MCP), ElevenLabs voice agents, Gemini |
| Integrations | Twilio telephony, Telegram bot, n8n |
| Data & cloud | DynamoDB, Amazon S3, EventBridge Scheduler, AWS CDK, AWS |
| Testing | Vitest |
<!-- /whackiest:auto -->

<!-- whackiest:auto structure hash=d0604fde03 -->
## Project structure

| Path | What's there |
|---|---|
| `apps/dashboard` | Family app and landing page (Next.js) |
| `apps/server` | Ek Call server: MCP doors, call engine, post-call brain, control layer · has tests |
| `infra` | AWS CDK stack for KaiseHo / Ek Call (ap-south-1) |
| `packages/shared` | Shared types |
| `.githooks` | git hooks (commit classification) |
| `.github` | 1 GitHub Actions workflow |
| `agent` | 6 agent prompts and setup notes |
| `docs` | 10 design documents |
| `scripts` | 8 setup and demo scripts |
| `tools` | developer tooling (wHACKiest commit hooks and README generator) |
<!-- /whackiest:auto -->

<!-- whackiest:auto contributing hash=d2e05d9be1 -->
## Commit convention

Commits follow the **wHACKiest convention** (`<prefix>: <description>`), suggested automatically by our git hooks from the staged changes:

| Prefix | Purpose | | Prefix | Purpose |
|---|---|---|---|---|
| `whack` | New features | | `blueprint` | Architecture and refactoring |
| `unbreak` | Bug fixes | | `scribble` | Documentation |
| `polish` | UI/UX improvements | | `tune` | Performance improvements |
| `brainwave` | AI/ML implementations | | `checkpoint` | Testing and validation |
| `experiment` | Experiments and prototypes | | | |

`pnpm whack` commits interactively (accept, edit, change type, or split a mixed change). See [`tools/whackiest/README.md`](tools/whackiest/README.md).
<!-- /whackiest:auto -->

## Plan
[`plan.md`](plan.md) is the single source of truth: features (P0–P3), MCP tool specs, data model, build phases, demo script.

## Build status
- [x] Pitch deck (ideation round)
- [x] Phase 0: Submission MVP (monorepo, MemoryRepo, `/mcp/agent` 5 tools, control layer, scam rules, Telegram, live dashboard)
- [x] Phase 1: Call engine + post-call brain (live phone calls need ElevenLabs/Twilio keys)
- [x] Phase 2: Family MCP door + full dashboard redesign
- [x] Phase 3: emergency cascade + briefing agent, no-answer ladder, Live Ops, weekly audio digest, onboarding + consent call, Scam Shield LLM layer 2
- [x] Phase 4: AWS hardening: DynamoDB single table, EventBridge Scheduler → Lambda job runner, S3, Bedrock, Secrets Manager, EC2 + CloudFront, CloudWatch (see [docs/aws-runbook.md](docs/aws-runbook.md))
- [x] Phase 5 (P2 polish): refill prediction, change detection ("worth discussing with her doctor"), printable doctor brief, weekly scam "vaccine" drills (+ `get_doctor_brief` / `get_refills` for Claude)
- [x] Remaining P2 extras: "What did you tell Ravi?" read-back + "keep it private" (P2-13), pension life-certificate reminder with checklist (P2-9), occasions and relayed birthday wishes with a regional festival calendar (P2-10), family-visible reminder and callback calls (P2-11), multiple parents in different languages on one family (P2-12)
- [x] Final round, features: human-like calls (no rating questions; what she ate, who she met, whether she went out, one good moment), a 0-100 Wellbeing Index vs her own usual with explainable patterns (sleep → mood, company → mood, calls → next-day mood, pain trend, weekday misses, alone streaks, voice vitality) and Gemini suggestion cards; home readings by voice (sugar, BP, SpO2) against her targets with an emergency path; critical-dose follow-up calls; emergency health card (QR); shared household needs list with "I'll handle it" and LPG cylinder tracking; sibling call rota; grandchildren's voice notes (Gemini transcription)
- [x] Errands (Ho Jayega): KaiseHo phones her saved shops through a 4th MCP door ([docs/errands.md](docs/errands.md)). Covers:
  - human approval and allow-listed disclosure;
  - no payments, shop hours and retries;
  - delivery confirmed in her call;
  - a fair-price watch and an "expected visitors" scam check.
- [x] Agent team + family line (Phase 12, [docs/agent-team.md](docs/agent-team.md)): Saathi, Sehat Didi, Chaukidar, Munshi ji on ElevenLabs with handoffs and 10 languages; Twilio conference bridges (connect, join live call, family call, Dadi ki Kahani, emergency ring-all with press 1/2); inbound calls for Amma, family and shops; Ghar ka hisaab, lab tests at home, fasting guard, voice watch, medicine autopilot; Telegram 3.0 with a persistent menu.
- [x] Automations (Phase 11, [docs/n8n.md](docs/n8n.md)): heat and storm watch, BP watch, doctor brief with an expiring share link, family calendar feed, bills and pension reader (SMS, email or photo), Sunday family brief with owners, neighbour SMS check, self-filling health sheet, and family plans in her call. Built in today; n8n event bridge (HMAC) and a read-and-log-only n8n door ready for later.
- [x] Prescription photo → schedule (vision LLM + deterministic Indian Rx shorthand, family confirms every line, photo never stored) and the clinic-calling agent (third ElevenLabs agent, own `/mcp/clinic` door, books on the elder's consent, tells her in the next call)

## Team SantaClaude
| Member | USN |
|---|---|
| Shourya Chouhan (Lead) | 1MS25CS185 |
| Shreya Singh Chouhan | 1MS25CS187 |
| Daksh Bhatt | 1MS25CI037 |
| Devansh Jain | 1MS25CS050 |
