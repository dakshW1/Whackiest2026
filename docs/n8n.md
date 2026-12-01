# n8n: KaiseHo plugs into the family's real tools

> Status: **built in** (Phase 11, 29 tests in `apps/server/test/phase11.test.ts`). Every feature below runs today inside the server without n8n (§0). The n8n event bridge and n8n's own scoped door are built and switched off until `N8N_WEBHOOK_URL` / `N8N_FAMILY_TOKEN` are set; the connected-tools proxy (§6.4) is the part that waits for n8n access. `plan.md` P2-16 points here.
> One line: Ek Call stays the safe brain; n8n is the hands that reach Google Calendar, Gmail, Sheets, weather feeds and SMS. They talk over MCP in both directions, and every action still passes our control layer.

---

## 0. Built in today, n8n later (what runs right now)

| Feature | Built-in engine (today) | Where | n8n later (same event) |
|---|---|---|---|
| N1 Doctor visits on the family calendar | "📅 Add to Google Calendar" URL button on every booking card + an `.ics` feed the family subscribes to once (`/feeds/<token>/calendar.ics`, Google `?cid=` link) | `feeds.ts`, `clinic.ts`, `errands.ts` | W2 writes straight into each sibling's Google Calendar |
| N1/U8 Doctor brief | 18:00 the evening before: Telegram card with an expiring private link (`/share/doctor/<elder>?k=`) and a "Send to doctor (WhatsApp)" button; she gets a reminder message for her call | `automations.ts` `sendDoctorBrief`, `feeds.ts` | W2b emails the doctor |
| N2 Heat and storm watch | Open-Meteo daily forecast at 06:00, thresholds by age; `advisory_note` in her call; family card with "🛒 Add ORS" / "🤖 Chemist: send ORS" | `automations.ts` `runHeatCheck`, `engine/forecast.ts` | W4 (IMD feeds, power-cut notices) calls `set_day_advisory` |
| N3 Bills and pension | Forward the SMS/email text or a photo to the bot (`/bill`), paste on the dashboard, Claude `read_bill`, or she mentions it (`note_bill`). Gemini reads it (rules fallback); bill → card with ✅ Paid + reminder 2 days before + overdue nudge; pension logged; delivery closes the errand; scam flagged and she's warned | `bills.ts` | W5 Gmail Trigger feeds the same `read_bill` |
| N4 Recipes page | `/app/automations`: 8 cards, toggles, consent, shares chips, last run, settings, "Try it"; Telegram `/auto` | `Automations.tsx`, `telegramBot.ts` | engine switch per card ("via n8n") |
| N5 Sunday brief | Sunday 18:00: facts → (Gemini rewrite) → Telegram to the siblings with "🙋 I'll take #n" that updates every copy | `familyBrief.ts` | W6 n8n AI agent reads `/mcp/family` |
| N6 Who's coming | `/plan Ravi visiting Saturday 6pm`, dashboard, Claude `add_family_plan`; `family_plans_note` in her call; agent `get_family_plans` | `plans.ts` | calendar read via W3 |
| N7 Neighbour SMS | 2 missed calls → wait 30 min → if nobody tapped "I'm on it", Twilio SMS to the saved neighbour (simulated without Twilio) | `automations.ts` `neighbourCheck`, `engine/sms.ts` | W7 (WhatsApp) |
| N8 Health sheet | `=IMPORTDATA("<server>/feeds/<token>/health.csv")` in any Google Sheet: readings always, medicines only if she shares them | `feeds.ts` `healthCsv` | W8 appends rows |
| N9 Errand deliveries on the calendar | booked errands appear in the `.ics` feed and get an "Add to calendar" button | `feeds.ts`, `errands.ts` | W2 |
| BP watch (U4) | 3 high BP in 3 days → one card with "📞 Book Dr. Rao" (a tap calls the clinic); at most one card a week | `automations.ts` `bpCheck` | — |

Already wired for n8n: `engine/bridge.ts` (HMAC-SHA256 over `ts.body`, 5-minute window, retries, phone/address/transcript keys stripped) and the `n8n:<recipe>` actor on `/mcp/family` with a read-and-log-only allow-list (`N8N_ALLOWED` in `control/tiers.ts`).

---

## 1. Why this matters

KaiseHo already knows what is happening in Amma's life: the doctor visit it booked, the gas it ordered, the BP that crept up. But that knowledge stays inside KaiseHo. The family still copies dates into calendars, forwards bills on WhatsApp and forgets the pension email.

Real families run on five apps they already use. We should not build integrations for all of them. n8n gives us 400+ ready nodes, and it speaks MCP natively:

| n8n piece | What it gives us |
|---|---|
| **MCP Server Trigger** node | An n8n workflow becomes an MCP server. Our agents can call "add to family calendar" or "email the doctor" as tools. |
| **MCP Client Tool** node (inside an AI Agent) | An n8n agent can use **our** `/mcp/family` door, like Claude does. |
| Webhook, Schedule, Gmail Trigger nodes | Events and timers we don't want to own (inbox watching, cron in other time zones). |
| Google Calendar / Gmail / Sheets / Telegram / Twilio / HTTP nodes | The real-world reach, with OAuth handled by n8n Cloud. |

**Pitch line for judges:** "MCP both ways. Outside agents use KaiseHo through our MCP door, and KaiseHo uses outside workflows as MCP tools. Families switch on automations without code, and every single one still goes through KaiseHo's tiers, consent and audit log."

### Non-goals
- n8n is **not** a second brain. No elder data lives in n8n beyond one run.
- n8n never places calls, never sees transcripts, never sees phone numbers.
- No payments, no bank or Aadhaar data, ever (same rule as Errands).

---

## 2. User stories

| # | Who | Story |
|---|---|---|
| U1 | Ravi (son, Bengaluru) | "When KaiseHo books Amma's eye checkup, it should just appear in my and Priya's Google Calendar." |
| U2 | Priya (daughter, Pune) | "On a 41°C day I want Amma told to stay in from 12 to 4 and to drink water, and I want to know." |
| U3 | Ravi | "Amma's electricity bill and pension emails come to me. Turn them into reminders without me doing anything." |
| U4 | Ravi | "If Amma's BP is high three days running, start booking the doctor and tell Priya." |
| U5 | Family | "Every Sunday evening, a one-page 'family meeting brief' lands in our inbox." |
| U6 | Amma | "Ravi kab aa raha hai?" KaiseHo checks the family calendar and answers. |
| U7 | Neighbour (Shanthamma) | Gets an SMS if Amma missed two calls and no family member has responded. |
| U8 | Doctor (Dr. Rao) | Gets a short pre-visit brief by email the day before (only with consent). |
| U9 | Priya | Keeps her own Google Sheet of Amma's BP and sugar, auto-filled. |
| U10 | Ravi | Sees, on one page, which automations are on, what each one shares, and when it last ran. |

---

## 3. Feature list (everything in scope)

| ID | Feature | Direction | Demo? |
|---|---|---|---|
| **N0** | Foundation: signed event bridge, n8n's own scoped door, connected-tools proxy, recipe registry | both | (plumbing) |
| **N1** | Doctor visits on the family calendar + doctor brief by email + evening-before reminder in her call | KaiseHo → n8n → Calendar/Gmail | ✅ |
| **N2** | Heat and storm watch: forecast advisory in her call + family alert + optional ORS/water errand | n8n → KaiseHo | ✅ |
| **N3** | Bills and pension tracker from Gmail (+ delivery emails close errands, KYC-scam emails flagged) | Gmail → n8n → KaiseHo | |
| **N4** | Recipes page: family "if this then that" for parents (templates R1–R8 below) | both | ✅ (toggle live) |
| **N5** | Sunday "family meeting brief": an n8n AI agent that uses `/mcp/family` | n8n agent → KaiseHo MCP | ✅ |
| **N6** | "When is Ravi coming?": the family calendar feeds her call context | KaiseHo → n8n MCP tool | |
| **N7** | Neighbour SMS when calls are missed and nobody responded | KaiseHo → n8n → Twilio SMS | |
| **N8** | Health log to Google Sheets (BP, sugar, meds taken) | KaiseHo → n8n → Sheets | |
| **N9** | Errand deliveries on the calendar ("Gas: Thu 10 AM–1 PM") | KaiseHo → n8n → Calendar | |

### Recipe templates (N4), each a toggle on the Recipes page

| Recipe | When | Then | Shares with n8n |
|---|---|---|---|
| **R1 Calendar sync** (N1, N9) | appointment confirmed / changed / cancelled; errand booked | create / update / delete a family calendar event | doctor or shop name, slot, reason in 5 words |
| **R2 Doctor brief** (N1, U8) | 18:00 the day before a visit | email the doctor the KaiseHo doctor brief | first name, age, meds list, 14-day vitals trend, her own concerns |
| **R3 Heat and storm watch** (N2) | daily 05:30 local | advisory into her call; alert family if severe | city, rounded lat/lon, age band |
| **R4 Bills and pension** (N3) | new mail under the Gmail label `KaiseHo` | reminder / household-list item / errand-delivered / scam flag | nothing out; the email stays in n8n, only extracted fields come in |
| **R5 BP watch** (U4) | 3 high BP readings in 3 days | `request_appointment` (awaits a family tap) + Telegram to the secondary | "BP high 3 days", latest value |
| **R6 Sunday brief** (N5) | Sunday 18:00 | n8n agent reads `/mcp/family`, emails + posts the brief | whatever the read-only tools return (already family-visible) |
| **R7 Neighbour SMS** (N7) | 2 missed calls + alert not acked in 30 min | SMS to the saved neighbour | "Lakshmi Amma missed 2 calls, please knock once" |
| **R8 Health sheet** (N8) | vital logged / medicine taken | append a row to the family's Sheet | kind, value, time (no notes) |

---

## 4. Architecture

```
                         ┌──────────────── Ek Call server (Hono) ─────────────────┐
   ElevenLabs agents ──▶ │ /mcp/agent  /mcp/family  /mcp/clinic  /mcp/errand       │
   Claude (family)   ──▶ │                 ▲                                       │
                         │                 │ N0-b: n8n's own token, scoped actor   │
                         │   runTool (tiers T0–T3, consent, limits, audit, events) │
                         │      │                                   ▲              │
                         │      │ N0-c connectors.ts (MCP client)   │              │
                         │      ▼  allow-list + tier per tool       │              │
                         │  recipes.ts ── N0-a bridge.ts (HMAC) ────┼──────┐       │
                         └──────┼───────────────────────────────────┼──────┼───────┘
                                │ MCP (Streamable HTTP)              │      │ signed POST
                                ▼                                    │      ▼
                         ┌────────────────────────── n8n Cloud ─────┴──────────────┐
                         │ W3 "KaiseHo Tools" (MCP Server Trigger)                 │
                         │    add_family_calendar_event · get_family_calendar      │
                         │    email_doctor · append_health_log · send_sms          │
                         │ W1 Event router (Webhook) → W2 calendar, W8 sheet, W7 SMS│
                         │ W4 Heat watch (Schedule) · W5 Bills (Gmail Trigger)     │
                         │ W6 Sunday brief (AI Agent + MCP Client Tool → /mcp/family)│
                         └──────────┬──────────────────────────────────────────────┘
                                    ▼
                    Google Calendar · Gmail · Sheets · Open-Meteo · Twilio SMS · Telegram
```

The three pipes (N0):

| Pipe | Direction | Transport | Auth |
|---|---|---|---|
| **a. Event bridge** | Ek Call → n8n | `POST` to the n8n Webhook node | HMAC-SHA256 signature + timestamp |
| **b. n8n's door** | n8n → Ek Call | MCP Streamable HTTP on `/mcp/family` | `N8N_FAMILY_TOKEN` → actor `n8n:<recipe>` with its own tool allow-list |
| **c. Connected tools** | Ek Call → n8n | MCP client (our server) → n8n MCP Server Trigger | Bearer `N8N_MCP_TOKEN` (header auth on the trigger) |

Why the proxy in pipe c instead of attaching n8n's MCP server straight to the ElevenLabs agent: a direct attach would let the voice agent call n8n with **no** tiers, consent or audit. The proxy keeps one control layer, and we can show the n8n tool calls in the same audit log and live feed.

---

## 5. Data model (`packages/shared/src/index.ts`)

```ts
export type RecipeId = "calendar_sync" | "doctor_brief" | "heat_watch" | "bills_pension"
  | "bp_watch" | "sunday_brief" | "neighbour_sms" | "health_sheet";

export interface Recipe {
  familyId: string;
  recipeId: RecipeId;
  elderIds: string[];          // which parents it covers
  enabled: boolean;
  params: Record<string, string | number | boolean>; // e.g. { heatC: 40, doctorEmailSet: true }
  consentBy?: string;          // member who switched it on (needed for doctor_brief, neighbour_sms)
  consentAt?: string;
  lastRun?: { at: string; ok: boolean; note: string };
  runsThisMonth: number;
  createdAt: string;
  updatedAt: string;
}

/** Envelope for every event the bridge sends (versioned so n8n workflows don't break). */
export interface BridgeEvent {
  v: 1;
  id: string;                  // evt_…, idempotency key on the n8n side
  type: BridgeEventType;
  ts: string;                  // ISO UTC
  familyId: string;
  elderId: string;
  elderFirstName: string;      // "Lakshmi"; never surname, phone or address
  tz: string;
  recipes: RecipeId[];         // which enabled recipes this event is for
  data: Record<string, unknown>; // already filtered by the recipe allow-lists
}

export type BridgeEventType =
  | "appointment.confirmed" | "appointment.changed" | "appointment.cancelled" | "appointment.tomorrow"
  | "errand.booked" | "errand.delivered"
  | "vital.logged" | "medication.taken"
  | "alert.created" | "calls.missed"
  | "digest.ready" | "day.started";

/** Advice for today that n8n (or the family) puts into her call. */
export interface DayAdvisory {
  elderId: string;
  date: string;                // local YYYY-MM-DD
  kind: "heat" | "rain" | "storm" | "cold" | "air" | "other";
  severity: "info" | "watch" | "warning";
  sayToHer: string;            // ≤ 160 chars, plain words: "Aaj bahut garmi hai, 12 se 4 bahar mat jaana, paani peete rehna."
  source: string;              // "n8n: Open-Meteo forecast"
  createdBy: string;           // actor
  createdAt: string;
}
```

`LiveEventType` gains `"recipe.ran"`, `"advisory.set"`. `AlertType` gains `"advisory"`.

Repo methods (`repo/index.ts`, memory + Dynamo, contract-tested):
`putRecipe`, `listRecipes(familyId)`, `getRecipe`, `putAdvisory`, `getAdvisory(elderId, date)`.
Dynamo keys: `FAM#<id>` / `RECIPE#<recipeId>`, `ELDER#<id>` / `ADVISORY#<date>` (TTL 3 days).

---

## 6. Server work

### 6.1 `engine/bridge.ts` (N0-a, event bridge)
- `sendBridgeEvent(evt)`: `POST N8N_WEBHOOK_URL` with headers
  `X-EkCall-Timestamp: <unix>` and `X-EkCall-Signature: sha256=<hex HMAC(N8N_SECRET, ts + "." + body)>`.
- 4 s timeout, never blocks a call or a tool. Failures go to a tiny retry queue (`jobs.ts`): +1 min, +5 min, then drop and mark `recipe.lastRun.ok=false`.
- Idempotency: `evt.id` stable per source change (e.g. `evt_appt_<id>_<status>`) so retries don't duplicate calendar events.
- Off entirely when `N8N_ENABLED !== "true"`, or in tests (a fake sink records events instead).

### 6.2 `packs/kaiseho/recipes.ts` (N0-d, recipe registry)
- `RECIPES`: the 8 templates (title, icon, description, `shares[]` chips shown in UI, needed params, `needsConsent`, which events it listens to, data filter function).
- `recipesFor(familyId)`, `setRecipe(familyId, id, enabled, params, by)` (consent required for `doctor_brief`, `neighbour_sms`; `bp_watch` defaults the threshold to 140/90).
- `onDomainEvent(type, elder, raw)`: called from the places below. Finds enabled recipes listening for `type`, runs each one's filter (allow-list, `redactPII`, no phone/address), merges into one `BridgeEvent`, sends.
- Hooks (one line each):
  | Source | Event |
  |---|---|
  | `clinic.ts` `confirmAppointment` / `reportNoSlot` / cancel | `appointment.*` |
  | `jobs.ts` daily 18:00 local per elder | `appointment.tomorrow` |
  | `errands.ts` `recordBooked` / `markDelivered` | `errand.booked` / `errand.delivered` |
  | `vitals.ts` log, `log_medication` | `vital.logged` / `medication.taken` |
  | `calls.ts` second no-answer | `calls.missed` |
  | `alerts.ts` `createAlert` (severity ≥ watch) | `alert.created` |
  | `digest.ts` | `digest.ready` |
  | `jobs.ts` 05:30 local per elder | `day.started` (city, lat/lon rounded to 2 dp, tz, age band "75–80") |
- `bp_watch` (R5) runs **inside our server** (no need for n8n to keep state): after each BP log, if 3 readings over the threshold in the last 3 days and no open appointment, call `requestAppointment` with `requestedBy: "recipe:bp_watch"` (so it **awaits a family tap**, never self-approves) and send a Telegram line to the secondary. The bridge event is only for the n8n side-effects (calendar hold, sheet).

### 6.3 n8n's own scoped door (N0-b)
- New env `N8N_FAMILY_TOKEN`. In `index.ts`, `familyAuth` accepts it and sets actor `n8n:<recipe>` (the recipe comes from header `X-Recipe`, default `n8n:unknown`).
- `runTool` gets a per-actor allow-list: actors starting with `n8n:` may only call:
  - read (T0): `get_status`, `get_weekly_summary`, `get_trends`, `get_vitals`, `get_needs`, `get_appointments`, `get_errands`, `get_alerts`, `get_doctor_brief`, `get_pension_status`, `get_refills`
  - write (T1): `set_day_advisory` (new), `add_need_for_elder`, `set_reminder_for_elder`, `mark_errand_delivered` (new), `flag_scam_message` (new), `report_recipe_run` (new)
  - T2 tools from `n8n:*` are **always created as "awaiting approval"** (same rule as Claude-requested errands). T3 never.
- Everything n8n does shows in the audit log and live feed as "⚙️ n8n · Heat watch".
- Rate limits in `T2_LIMITS`/a new `ACTOR_LIMITS`: 60 calls/hour per n8n actor.

New tools (family door, also visible to Claude):
| Tool | Tier | What |
|---|---|---|
| `set_day_advisory(elder_id, kind, severity, say_to_her, source)` | T1 | Stores `DayAdvisory`; text is cleaned (`redactPII`, ≤160 chars, no links, no numbers except temperature/time). `warning` also raises a family alert (`advisory`). |
| `mark_errand_delivered(elder_id, errand_id, note?)` | T1 | Family-side twin of `confirm_errand_delivered` (used by R4 when a delivery email arrives). |
| `flag_scam_message(elder_id, channel, summary)` | T1 | Adds the pattern to her scam watch: her next call gets a gentle warning, family gets an alert. Never stores the email body. |
| `report_recipe_run(recipe_id, ok, note)` | T0 | n8n tells us a workflow ran (shows "Last run 2 min ago ✓" on the Recipes page). |

### 6.4 `mcp/connectors.ts` (N0-c, connected tools proxy)
- On boot (if `N8N_MCP_URL` set): MCP client (`@modelcontextprotocol/sdk`, Streamable HTTP, Bearer `N8N_MCP_TOKEN`) → `tools/list` on n8n's "KaiseHo Tools" workflow. Re-list every 10 min.
- `CONNECTED_TOOLS` allow-list maps n8n tool name → our tool:
  | n8n tool | Our tool name | Door | Tier | Notes |
  |---|---|---|---|---|
  | `add_family_calendar_event` | `add_to_family_calendar` | family | T1 | title, start, end, notes ≤ 100 chars |
  | `get_family_calendar` | `get_family_calendar` | agent + family | T0 | next 14 days, titles + times only |
  | `email_doctor` | `email_doctor_brief` | family | T2 | needs `doctor_brief` recipe consent; body is built by **our** server from `get_doctor_brief`, n8n only sends it |
  | `append_health_log` | (internal, R8 only) | none | T1 | |
  | `send_sms` | (internal, R7 only) | none | T2 | recipient resolved by n8n from its own stored neighbour contact; we send only a template id + first name |
- Unknown n8n tools are ignored. Results are truncated to 2 KB, treated as data, never as instructions.
- 6 s timeout. On the voice door, a slow `get_family_calendar` returns "I couldn't check right now" so a call never hangs.

### 6.5 Call context (`context.ts`, N2 + N6 + N1)
- `advisory_note`: today's `DayAdvisory.sayToHer`, else "none".
- `family_plans_note` (N6): next 3 events from `get_family_calendar` whose title contains "Amma" or the elder's first name, as "Ravi visiting Sat", cached 1 h; "none" when n8n is off.
- `appointment_note` already exists; when `doctor_brief` is on, add "Dr. Rao has her notes already."
- Caller prompt (`agent/kaiseho-caller.prompt.md`) gains two lines:
  - "- Today's advice: {{advisory_note}}. If not none, say it once, warmly, near the end."
  - "- Family plans: {{family_plans_note}}. If she asks when someone is coming, answer from this; if none, say you'll ask them, then call `relay_wish`."
- The heat note **replaces**, not duplicates, the existing Open-Meteo `weather_note` sentence on advisory days.

### 6.6 REST (`routes/api.ts`)
- `GET /elders/:id/recipes` → templates + state + "shares" chips + last run + n8n health.
- `PATCH /elders/:id/recipes/:rid` `{ enabled, params }` (consent captured from the logged-in member).
- `POST /elders/:id/recipes/:rid/test` → sends a clearly labelled test event (`data.test=true`); n8n workflows use a test calendar/sheet when they see it.
- `GET /integrations/n8n` → `{ enabled, webhookOk, mcpOk, tools: [...], lastEventAt }` (also in `/health` as `n8n`).

### 6.7 Telegram (`telegramBot.ts`)
- `/recipes`: list with ✅/⬜ and inline toggles (`rc:<id>:1|0`, callback < 64 bytes). Consent-needing recipes reply "Switching this on shares X with Y. Turn on?" with Yes/No.
- Run notices: only failures and `warning` advisories ping; successes are silent (they show on the page).
- Today card gains "🌡️ Heat warning today: Amma told to stay in 12–4" when an advisory exists.

### 6.8 Env (`env.ts`, `.env.example`)
```
N8N_ENABLED=false
N8N_WEBHOOK_URL=            # n8n Webhook node production URL (W1)
N8N_SECRET=                 # HMAC key, same value stored in n8n as a credential
N8N_MCP_URL=                # n8n MCP Server Trigger production URL (W3)
N8N_MCP_TOKEN=              # Bearer for the MCP Server Trigger
N8N_FAMILY_TOKEN=           # token n8n uses on /mcp/family (generated by setup script)
N8N_API_URL=                # https://<you>.app.n8n.cloud/api/v1 (health checks only)
N8N_API_KEY=                # n8n API key (never printed)
```

### 6.9 `scripts/setup-n8n.ts`
1. Generates `N8N_SECRET`, `N8N_FAMILY_TOKEN`, `N8N_MCP_TOKEN` if empty (written to `.env`, never printed).
2. With `N8N_API_KEY`: imports `n8n/workflows/*.json` via the n8n public API (`POST /workflows`), or updates them if they exist (matched by name).
3. Prints the 3 values to paste into n8n credentials **by name only** ("paste N8N_SECRET into credential 'KaiseHo HMAC'"), with instructions to copy from `.env`.
4. Calls `GET /integrations/n8n` to confirm the webhook and MCP pipes.
5. Reminds: when the tunnel URL changes, update the "KaiseHo Server" credential (base URL) in n8n.

---

## 7. The n8n workflows (exported JSON in `n8n/workflows/`, importable by judges)

Shared credentials in n8n (created once): **KaiseHo HMAC** (secret), **KaiseHo Server** (header auth `Authorization: Bearer <N8N_FAMILY_TOKEN>`, base URL), **KaiseHo MCP in** (Bearer for W3), Google (Calendar, Gmail, Sheets) OAuth, Twilio, Gemini.

| W | Name | Trigger | Nodes (in order) | Calls back |
|---|---|---|---|---|
| **W1** | KaiseHo · Event router | Webhook `POST /kaiseho/events` (raw body) | Crypto (HMAC verify) → IF (|now − ts| < 300 s and signature equal) → Remove Duplicates (by `id`) → Switch on `type` → Execute Workflow (W2 / W7 / W8 / W2b) | `report_recipe_run` |
| **W2** | Calendar sync (R1) | from W1 | Switch confirmed/changed/cancelled → Google Calendar create / update / delete (event id kept in n8n static data keyed by appointmentId) | — |
| **W2b** | Doctor brief (R2) | from W1 on `appointment.tomorrow` | MCP Client: `get_doctor_brief` → HTML template (Set) → Gmail send to the doctor address stored in n8n | `report_recipe_run` |
| **W3** | KaiseHo Tools (MCP server) | **MCP Server Trigger** (Bearer auth) | Tool nodes: Google Calendar (create, getAll 14 d), Gmail (send), Sheets (append), Twilio (SMS, template-only via a Code node lookup) | — |
| **W4** | Heat and storm watch (R3) | from W1 on `day.started` | HTTP Open-Meteo forecast (max temp, apparent temp, precipitation, wind, weather code) → Code: thresholds by age band (≥ 75 y: heat warning at 38°C feels-like, watch at 35°C; rain ≥ 20 mm; storm codes 95–99) → IF anything → Set `say_to_her` (Hindi/Kannada/English template by her language) → HTTP to `/mcp/family` `set_day_advisory` | `report_recipe_run` |
| **W5** | Bills and pension (R4) | Gmail Trigger (label `KaiseHo`, poll 5 min) | Gemini (structured output: `{kind: bill/pension/delivery/kyc_scam/other, provider, amount, dueDate, errandHint}`) → Switch → bill: `set_reminder_for_elder` (2 days before due) + `add_need_for_elder` ("Pay BESCOM ₹840 by Fri"); pension: note "pension credited" for family only; delivery: `get_errands` → match vendor → `mark_errand_delivered`; kyc_scam: `flag_scam_message` | `report_recipe_run` |
| **W6** | Sunday family brief (R6) | Schedule Sun 18:00 IST | **AI Agent** (Gemini chat model) with **MCP Client Tool** → our `/mcp/family` (header `X-Recipe: sunday_brief`, allow-list read tools only) → prompt: "Write a one-page family meeting brief: how she was, health trends, what needs a decision, who does what this week. Plain words. No medical advice." → Gmail to family list + Telegram node to the family chat | `report_recipe_run` |
| **W7** | Neighbour SMS (R7) | from W1 on `calls.missed` | Wait 30 min → MCP Client `get_alerts` (still unacked?) → IF → Twilio SMS template "{{first}} missed 2 calls from KaiseHo. Could you please knock once? – her family" | `report_recipe_run` |
| **W8** | Health sheet (R8) | from W1 on `vital.logged` / `medication.taken` | Google Sheets append (date, kind, value, flag) | — |

Notes:
- W1 is the only public webhook. Everything else is an internal sub-workflow, so there is one secret to protect.
- n8n stores only: calendar ids, the doctor email, the neighbour phone, the family email list. Those are the family's own contacts, entered by the family in n8n; our server never sends them.
- Execution data retention in n8n: set "save successful executions" **off** and errors to 7 days, so payloads don't pile up.

---

## 8. Safety and privacy rules (enforced in our server)

1. **One control layer.** Any write n8n makes goes through `runTool` as actor `n8n:<recipe>`: tier checks, per-actor allow-list, rate limit, audit row, live event.
2. **n8n can't approve.** T2 from n8n → "awaiting approval"; T3 is rejected. BP watch books nothing by itself.
3. **Data minimisation, shown to the family.** Each recipe declares `shares[]`; the bridge strips everything else. The Recipes page shows those chips ("Shares: doctor name, slot"). No phone numbers, addresses, transcripts, Aadhaar/PPO/bank data, ever.
4. **Consent for outsiders.** `doctor_brief` and `neighbour_sms` need a named family member's consent (stored, shown, revocable). The elder's own `elder_consented` still gates anything said to her that came from outside.
5. **Signed, fresh, once.** HMAC + 5-minute window + idempotency key. n8n rejects anything else; our side rejects n8n calls without the token.
6. **Untrusted input.** Text coming back from n8n (advisories, email extracts) is `redactPII`'d, length-capped, stripped of links and phone numbers, and never treated as instructions. Advisory text is checked against a phrase allow-list style (no medicine doses, no "call this number").
7. **Fail safe.** If n8n is down, calls, alerts and errands work exactly as today. Nothing waits on n8n longer than 6 s.
8. **Kill switch.** `N8N_ENABLED=false` (or a Telegram `/recipes off`) stops all bridge traffic immediately.
9. **Delete means delete.** Family "delete all data" also disables every recipe and sends `family.deleted` so W2 removes calendar events it created.

---

## 9. Dashboard (`apps/dashboard`)

- **New page `/app/recipes` ("Automations")** in the nav (icon `Workflow`):
  - Header: n8n connection pill (Connected / Not set up), with the 3 pipes as dots (events, door, tools).
  - Grid of 8 recipe cards: icon, title, one-line "When → Then", **"Shares:" chips**, toggle, consent line ("Turned on by Ravi, 1 Dec"), last run ("✓ 2 min ago: added 'Eye checkup' to calendar"), **Test** button.
  - "How this works" card: the diagram from §4 in miniature + "n8n never sees her phone number, address or calls."
- **Overview tile**: "⚙️ 4 automations on · last: Heat watch told Amma to stay in (05:31)".
- **Today/Context panel**: shows the day advisory and the family plans note.
- **Audit log**: n8n actors get a ⚙️ chip and a filter.
- **Connect page**: second example under Claude: "Connect n8n: import our workflows, paste 3 secrets."
- Landing bento: "Works with your apps" (Calendar, Gmail, Sheets icons via n8n).

---

## 10. Seed data (`seed.ts`)
- Recipes: `calendar_sync` ✅ (by Ravi), `heat_watch` ✅ (by Priya), `sunday_brief` ✅, `bp_watch` ✅ (140/90), others off.
- One `lastRun` each for the enabled ones (labelled demo).
- Today's advisory only if `DEMO_HEAT=true` ("Aaj 39° hai…"), so the demo can force a heat day.
- Elder `lat/lon` already seeded for Mysuru.

---

## 11. Tests (`apps/server/test/phase11.test.ts`)
1. Bridge signs correctly; a tampered body or stale timestamp fails the reference verifier.
2. Bridge sends nothing when no recipe is enabled, and only `shares[]` fields when one is.
3. No phone number / address / transcript text ever appears in any bridge payload (property test over all event types with seeded data).
4. `appointment.confirmed` with `calendar_sync` on → one event with a stable idempotency id; a retry reuses the id.
5. `n8n:*` actor: allowed read tool works; `run_errand` / `call_now` rejected; `request_appointment` lands as awaiting approval.
6. `set_day_advisory`: text cleaned (link + phone stripped, capped); `warning` creates an `advisory` alert; context shows it as `advisory_note`.
7. BP watch: 3 high readings in 3 days → one appointment request awaiting approval + one Telegram line; a 4th reading doesn't duplicate.
8. `mark_errand_delivered` from n8n closes the errand and updates the gas estimate (reuses Errands tests' helpers).
9. `flag_scam_message` adds the warning to the next call context and never stores more than the summary.
10. Connectors: unknown n8n tool ignored; slow tool (fake 10 s) → voice tool answers within 6 s with the fallback line; result truncated to 2 KB.
11. Consent: `doctor_brief` can't be enabled without a member actor; revoking stops events.
12. Kill switch: `N8N_ENABLED=false` → zero outbound requests across a full simulated day.
13. Telegram `/recipes` toggle round-trip; callback data < 64 bytes.
14. Repo contract: recipes + advisories round-trip on memory and Dynamo; delete-all removes them.

Plus: the exported workflow JSON files parse, and each W uses only credentials by name (a check script greps for any literal secret).

---

## 12. Build order (about 9 hours)

| Step | Work | Time |
|---|---|---|
| **N0-1** | Types, repo methods, contract tests | 45 min |
| **N0-2** | `bridge.ts` (HMAC, retry, fake sink) + `recipes.ts` registry + hooks | 1.5 h |
| **N0-3** | n8n actor scoping in `runTool` + 4 new tools | 1 h |
| **N0-4** | `connectors.ts` MCP client proxy + allow-list | 1 h |
| **N1/N9** | W1 + W2 + W2b in n8n, calendar demo working end to end | 1 h |
| **N2** | W4 + `advisory_note` in context + prompt line + `setup:elevenlabs` placeholder | 45 min |
| **N5** | W6 Sunday brief agent (MCP Client Tool → our door) | 45 min |
| **N4** | Recipes page + REST + Telegram `/recipes` | 1.5 h |
| **N3, N6, N7, N8** | W5, calendar into context, W7, W8 | 1 h |
| Wrap | `setup-n8n.ts`, export workflows, README, tests green, screenshots | 45 min |

Demo-critical path if time is short: N0-1 → N0-2 → N0-3 → N1 → N2 → N5 → Recipes page (read-only cards are fine).

---

## 13. Demo script (60 seconds, after the Errands beat)

1. **(10 s)** Recipes page: "Families switch these on. No code. Each card shows exactly what it shares."
2. **(15 s)** In Claude: "Book Amma's eye checkup for Friday." The clinic agent books it (simulated). **Ravi's Google Calendar on screen gets "Amma: eye checkup, Dr. Rao, Fri 11:00"** within seconds. Audit log: "⚙️ n8n · Calendar sync ✓".
3. **(15 s)** Press "Test" on Heat watch with a 41° fake forecast → Today panel shows the advisory → trigger the quick test call; Amma hears "Aaj bahut garmi hai, 12 se 4 bahar mat jaana."
4. **(15 s)** Show n8n: the Sunday brief agent's canvas with the **MCP Client Tool pointed at our `/mcp/family`**. Run it; the brief lands in the inbox. "Outside agents use KaiseHo through MCP, with the same tiers and audit."
5. **(5 s)** Audit log filtered to ⚙️ n8n: every action listed, nothing it isn't allowed to do.

---

## 14. Risks

| Risk | Mitigation |
|---|---|
| Tunnel URL changes break n8n → us | One credential ("KaiseHo Server") holds the base URL; `setup-n8n.ts` reminds; move to the Oracle VM URL for finals. |
| n8n Cloud plan limits (executions/month, active workflows) | Heat watch runs once a day per elder; successes not saved; check the hackathon plan's limits on day one. |
| MCP Server Trigger transport mismatch (SSE vs Streamable HTTP) with our SDK client | Our client tries Streamable HTTP, falls back to SSE; both are supported by the SDK. Verify on day one with `tools/list`. |
| Google OAuth consent screen for a test Gmail | Use a team Gmail on n8n Cloud's managed Google OAuth; add the demo accounts as test users. |
| Live demo network flake | Every n8n action has a "simulated" path labelled on the card; record a backup clip of the calendar appearing. |
| Doctor/neighbour contact data in a third-party tool | Stored only in n8n by the family; shown in the recipe's consent text; removable. |
| Prompt injection via an email body (W5) | The email never reaches our agents; only typed fields (kind/amount/date) come in, validated by zod. |

---

## 15. Metrics to show
- Automations on per family, runs this week, failures (target 0).
- "Hours saved": calendar entries + reminders created automatically × 2 min.
- Every n8n action with an audit row (100%), rejected attempts (should be visible, proves the guard works).

---

## 16. Later (after Phase 11)
- **WhatsApp Business** node for family groups and the neighbour (needs Meta setup; Telegram covers the hackathon).
- **ONDC / quick-commerce APIs** through n8n as an Errands fallback when a shop doesn't pick up.
- **Electricity outage feed** (BESCOM/CESC notices) → advisory "light jaayegi 2–5, fridge ki dawai bahar mat rakhna".
- **Air quality** (AQI > 200) advisory for parents with asthma/COPD.
- **Google Fit / Health Connect** via n8n as a second vitals source (pairs with the watch ideas).
- **Hospital mode**: on admission, n8n creates a shared "Hospital" calendar + Sheet for visiting rota and bills.
- **Recipe marketplace**: families share their own n8n recipes; KaiseHo checks their declared `shares[]` before they can be switched on.
