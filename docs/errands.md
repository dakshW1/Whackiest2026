# Errands: KaiseHo gets the household chores done, by phone

**Working name: "Ho Jayega"** ("it'll get done"). Ek Call **Act mode** for the household.
Status: **built** (Phase 10, 18 tests in `apps/server/test/phase10.test.ts`). Pointer in [`plan.md`](../plan.md) P2-15 and Phase 10.

> Amma says *"the gas is finishing"*. Twenty minutes later the gas agency has booked a cylinder for Thursday. Ravi tapped one button, nobody paid anything up front, and that night Amma hears *"Your cylinder comes Thursday morning. Give the delivery code only to the person at your door."*

---

## 1. Why this matters

**The problem.** Indian households run on phone calls to small local businesses: the gas agency, the chemist who delivers, the kirana store, the plumber, the home-collection lab. For a parent living alone this is hard:
- Poor hearing.
- IVR menus.
- Being overcharged.
- Forgetting to follow up.

For the children 1,000 km away it is a chore list:
- Find the number.
- Call in the local language.
- Coordinate a time with Amma.
- Chase the delivery.
- Check it arrived.

**What KaiseHo does.** It phones the shops Amma already uses, on her behalf, after a family member approves. It never pays, never shares more than the job needs, and tells everyone, including her, what happened.

**Why it matters for Track 01 ("Make MCP Matter").** Every other MCP demo connects AI to software. Errands turns **a phone call into an MCP tool**, so Claude (or any MCP client) can get real-world work done in the offline economy. The shopkeeper and the parent never install anything.

**Pitch line:** *"Claude can't open an app at Chamundi Gas Agency. Now it doesn't need to."*

---

## 2. User stories

| Who | Story |
|---|---|
| **Amma** (in her daily call) | "The cylinder is almost over." → "Shall I ask Chamundi Gas to send one?" → "Haan." → the family approves → booked → she hears the date in her next call. |
| **Ravi** (in Claude) | "Amma's gas is low. Get it booked, and ask Shree Medicals if they have her Metformin." → Claude runs two errands → Ravi taps ✅ on Telegram → Claude reports back with the date, price and reference. |
| **Priya** (Telegram) | The household-list card shows "🔥 Gas cylinder" with a new button: **🤖 KaiseHo, call Chamundi Gas**. One tap; the card edits itself live: calling → booked. |
| **The shopkeeper** | Gets a short, polite call: "I'm an AI assistant from KaiseHo calling for Lakshmi Amma at Saraswathipuram…" Gives a date. Done in under a minute. Can say "don't call with AI" and is never called again. |
| **Any sibling** | Sees one shared timeline on the dashboard: approved by whom, what was shared with the shop, what the shop said, price compared with last time. |

---

## 3. Scope

**v1 (build now)**
- **Two intents:**
  - **order**: book or deliver something (gas refill, medicines, groceries, repair visit);
  - **ask**: get an answer ("Do you have Insulin Glargine?", "Is Dr. Rao in on Saturday?").
- Vendors ("her shops") saved by the family. Calls go only to saved vendors.
- Four entry points: the daily call, Telegram, Claude (MCP), the dashboard.
- Human approval outside the model, plus optional standing approvals for routine refills.
- A live outcome loop: booked → Amma told → delivery confirmed in her next call → need marked done → gas refill date learned.
- Retries for no answer and callbacks, respecting shop hours.
- Fair-price watch against her own history.
- A labelled simulated mode, so the demo works without keys.

**Not in v1:** payments of any kind, browsing websites or apps, inbound calls from shops, parallel "ask around" calls (v1.5, see §19), IVR-heavy flows in the live demo (supported via DTMF, but not demoed).

---

## 4. How it works end to end

```mermaid
sequenceDiagram
    participant A as Amma (daily call)
    participant C as Claude / Telegram / Dashboard
    participant S as Ek Call server
    participant F as Family (Telegram)
    participant E as Errand agent (ElevenLabs)
    participant V as Chamundi Gas (phone)
    A->>S: request_errand(gas, elder_consented) [/mcp/agent]
    C->>S: run_errand(vendor, items) [/mcp/family]
    S->>F: Approval card: "✅ Go ahead / ✖ Not now"
    F->>S: ✅ (human tap, not the model)
    S->>S: hours check → queue or dial now
    S->>E: outbound call + allow-listed facts only
    E->>V: "I'm an AI assistant from KaiseHo calling for Lakshmi Amma…"
    V-->>E: "Thursday 10–1, ₹905, cash"
    E->>S: confirm_order(eta, price, ref) [/mcp/errand, scope: this errand only]
    S->>F: same card edits live: "✅ Booked Thu 10–1 · ₹905 COD"
    S->>C: get_errands → booked
    S->>A: next call: "Cylinder comes Thursday. Delivery code only at the door."
    A->>S: confirm_errand_delivered(ok) → need done, gas refill date learned
```

---

## 5. Data model (`packages/shared/src/index.ts`)

```ts
export type VendorKind = "gas" | "chemist" | "grocery" | "repair" | "lab" | "driver" | "other";

/** A local business the family trusts. KaiseHo can only ever dial these. */
export interface Vendor {
  familyId: string;
  vendorId: string;
  elderIds: string[];                 // whose errands it serves (both parents can share a chemist)
  name: string;                       // "Chamundi Gas Agency (Indane)"
  kind: VendorKind;
  phone: string;                      // server-side only: never in MCP results, never in a prompt
  language: Lang;                     // what the shop speaks: kn | hi | en
  hours?: { open: string; close: string; closedDays: number[] }; // "09:30", "19:00", [0] = Sunday
  /** e.g. the LPG consumer number. Told ONLY to this vendor, masked (••4411) everywhere else. */
  customerRef?: string;
  notes?: string;                     // "ask for Ramesh", "delivers after 4 pm"
  /** Family's standing OK for routine errands (e.g. monthly medicine refill). */
  standing?: { autoApprove: boolean; maxPerMonth: number };
  /** The shop asked not to be called by an AI → errands become manual cards for the family. */
  optedOut?: boolean;
  addedBy: string;
  createdAt: string;
  updatedAt: string;
}

export type ErrandIntent = "order" | "ask";
export type ErrandStatus =
  | "awaiting_approval" | "queued" | "calling"
  | "booked" | "answered" | "callback" | "unavailable" | "needs_family"
  | "no_answer" | "failed" | "delivered" | "cancelled";

export interface ErrandItem { name: string; qty?: string; note?: string }

export interface Errand {
  elderId: string;
  familyId: string;
  errandId: string;                   // "err_k3j9x2"
  vendorId: string;
  vendorName: string;
  kind: VendorKind;
  intent: ErrandIntent;
  items: ErrandItem[];                // order
  question?: string;                  // ask (≤ 140 chars)
  needIds?: string[];                 // household-list items this errand covers
  preferredWindow?: string;           // "tomorrow morning", in the requester's words
  payment: "cash_on_delivery" | "family_pays_vendor";
  requestedBy: string;                // "elder" | "family:<memberId>" | "claude:<memberId>" | "system"
  approvedBy?: string;                // a human member id; never the model
  status: ErrandStatus;
  attempts: { at: string; conversationId?: string; result: string }[];
  nextAttemptAt?: string;             // queued / callback / no-answer retry
  outcome?: {
    summary: string;                  // one line for cards: "Booked for Thu 10 AM–1 PM"
    etaLocalIso?: string; etaSpoken?: string;
    price?: number;                   // quoted, informational only
    reference?: string;               // the shop's booking number
    answer?: string;                  // ask intent
    substituteOffered?: string;       // chemist offered another brand: family decides
    vendorRequests?: ("prescription_needed" | "advance_payment" | "address_confirm" | "other")[];
  };
  disclosed: string[];                // exactly what we told the shop (transparency + audit)
  priceFlag?: string;                 // "₹1,200 vs ₹905 last time (+33%)"
  elderTold?: boolean;
  deliveredConfirmedBy?: "elder" | "family";
  callMode: "live" | "simulated";
  createdAt: string;
  updatedAt: string;
}
```

Shared enum additions:
- `AlertType` gets `"errand"`.
- `LiveEventType` gets `"errand.updated"`.

**Repo** (`repo/index.ts`, memory + dynamo):
- `putVendor` / `getVendor` / `listVendors(familyId)`
  - Dynamo: `FAMILY#<fid>` / `VENDOR#<vid>`.
- `putErrand` / `getErrand` / `listErrands(elderId, sinceIso?)`
  - Dynamo: `ELDER#<eid>` / `ERRAND#<createdAt>#<id>`.
- `getErrandByConversation(conversationId)`
  - Dynamo: the `CONV#` GSI, the same pattern as `getCallByConversation`.

---

## 6. Errand lifecycle (`packs/kaiseho/errands.ts`)

```mermaid
stateDiagram-v2
    [*] --> awaiting_approval: elder / Claude / system request
    [*] --> queued: a family member creates it (their tap is the approval) / standing OK
    awaiting_approval --> queued: ✅ human tap
    awaiting_approval --> cancelled: ✖ or 12 h with no answer
    queued --> calling: shop open + daily limits OK
    calling --> booked: confirm_order
    calling --> answered: answer_question (ask intent)
    calling --> callback: "call after 4" (max 2)
    calling --> unavailable: out of stock / no slot
    calling --> needs_family: substitute offered / advance payment asked / prescription needed
    calling --> no_answer: initiation failure / voicemail
    no_answer --> calling: retry +20 min, +2 h, next opening
    no_answer --> failed: 3 attempts → manual card
    callback --> calling: at callback time
    booked --> delivered: Amma confirms in her call / family taps
    booked --> calling: ETA + 1 day, not delivered → "where is it?" chase (auto-approved)
```

**Rules**
- **Batching:**
  - one active errand per vendor;
  - new grocery items join the queued errand instead of triggering a second call.
- **When calls happen:**
  - only within the vendor's hours *and* 09:00–20:00 in the elder's time zone;
  - when the shop is closed, the errand is queued for the next opening + 15 minutes, using `scheduleAt`, as the clinic simulation already does.
- **Limits:**
  - at most 6 errand calls per elder per day;
  - at most 3 per vendor per day (so the no-answer ladder fits in one day);
  - added to `T2_LIMITS`.
- **When a call ends without a tool result:** if the call stays in `calling` for more than 6 minutes, the post-call webhook resolves it (§10). With no webhook within 10 minutes, the errand becomes `failed` with a "try again" button.
- **On booking:**
  - the linked needs are claimed by "KaiseHo (Chamundi Gas)";
  - a `to_elder` message is queued;
  - an `event` memory is saved with `followUpAfter = ETA`, so the daily call asks "did it come?".
- **On delivery:**
  - `completeNeed()` runs, so the existing gas-interval learning updates `elder.gas`;
  - the quoted price is stored for the price watch.
- **Fair-price watch:** compare against the median of the last 3 prices for the same vendor kind and item. More than 15% higher sets `priceFlag`, shown on cards. It flags only and never blocks.

---

## 7. Safety rules, enforced in the server (not in the prompt)

| Rule | How it is enforced |
|---|---|
| **Dial only saved shops** | No MCP tool accepts a phone number. `placeErrandCall()` reads `vendor.phone` from the repo. Vendors are added only through `add_vendor` (family door, T2, audited) or the dashboard. A **new vendor's first errand always needs a human tap**, even with standing approvals. |
| **A human approves, never the model** | There is **no `approve_errand` MCP tool**. Approval is a Telegram button or a dashboard click by a member (later: MCP elicitation, §8.4). Errands requested by Claude, Amma or the system start in `awaiting_approval`. |
| **Amma's yes** | `request_errand` joins the `elder_consented === true` check in `enforceTier`. |
| **Share the minimum** | `buildDisclosure()` is an allow-list that produces the agent's dynamic variables: her name, the delivery address, the items, `customerRef` (this vendor only), the payment mode and the preferred window. For a chemist: medicine names, strengths and quantities, never conditions. Nothing else reaches the agent. The list is saved in `errand.disclosed`. |
| **No money, ever** | No tool can pay or accept UPI IDs, card numbers or OTPs. `note_vendor_request` text goes through `redactPII`. If the shop asks for an advance, the errand moves to `needs_family` without booking; the family decides and pays the shop directly if they choose. |
| **No medicine substitutions by AI** | If the chemist offers a different brand or strength, the agent records `substituteOffered` and does **not** accept it. The family decides (with a "check with her doctor if unsure" line). |
| **Delivery codes stay at the door** | LPG deliveries use a one-time delivery code sent to the registered phone. The agent never asks for or shares any code. The daily call tells Amma: give it only to the person handing over the cylinder, never on a phone call. |
| **Honest AI** | "I'm an AI assistant" is in the first sentence. Never pretends to be Amma or family. An ElevenLabs evaluation criterion `disclosed_ai` is checked on every errand call. |
| **Shops can say no** | "Don't call with AI" → `report_opt_out` → `vendor.optedOut = true`. Future errands for that shop become manual cards: "Chamundi Gas prefers a person. Here's what to say: …". |
| **Scope lock on the errand door** | `/mcp/errand` tools act only on the one errand whose status is `calling` and whose id is in the agent's variables, like `/mcp/clinic` today. |
| **Privacy** | Transcripts are redacted and purged after 24 h (existing retention); the one-line summary stays. Shop phone numbers are masked in every API response (`••••4411`). |
| **Audit** | Every step (requested, approved, dialled, outcome, delivered) is written via `writeAudit`, so the audit page shows the whole chain. |

---

## 8. MCP surface: four doors on one server

### 8.1 `/mcp/family` (Claude): new tools

| Tool | Tier | Args | Returns |
|---|---|---|---|
| `list_vendors` | T0 | `elder_id` | `[{vendor_id, name, kind, language, open_now, standing_ok, last_errand}]`. **No phone numbers.** |
| `add_vendor` | T2 | `elder_id, name, kind, phone, language, hours?, notes?` | `{vendor_id}`; the phone is never echoed back |
| `run_errand` | T2 | `elder_id, vendor_id? \| kind?, items[], need_ids?, preferred_window?, payment?` | `{errand_id, status, next_step}`: "Waiting for a family member to tap ✅ on Telegram" |
| `ask_vendor` | T2 | `elder_id, vendor_id, question` | same shape, intent `ask` |
| `get_errands` | T0 | `elder_id, status?` | the list with outcomes, ETA, price flag, what was shared |
| `cancel_errand` | T1 | `elder_id, errand_id` | `{ok}` (only before `calling`) |

The `run_errand` description tells Claude the approval rule up front, so it says "I've asked; tap ✅ on Telegram" instead of pretending it's done.

### 8.2 `/mcp/agent` (daily caller): new tools

| Tool | Tier | Args | What happens |
|---|---|---|---|
| `request_errand` | T2 | `elder_id, call_id, need_id? \| kind, items[], elder_consented` | creates the errand (`awaiting_approval`, or `queued` under a standing OK). Short result: `"Family asked to approve; I'll tell you the date next time."` |
| `confirm_errand_delivered` | T1 | `elder_id, errand_id, arrived: boolean, note?` | `arrived` → delivered. A wrong item ("the strip says something else") → `watch` alert to the family. |

New dynamic variable `errands_note`, built in `context.ts`. Example:
> Tell her: Chamundi Gas will bring the cylinder on Thursday between 10 and 1. The delivery person will ask for the code from her SMS; she should give it only to that person at the door, never on a phone call. Ask her: did the medicines from Shree Medicals come, and does the strip say Metformin 500?

### 8.3 `/mcp/errand` (new: the errand agent's own door, `ERRAND_MCP_TOKEN`)

| Tool | Tier | Args |
|---|---|---|
| `confirm_order` | T2 | `elder_id, errand_id, eta_local_iso?, eta_text, price?, reference?, notes?` |
| `answer_question` | T1 | `elder_id, errand_id, answer` |
| `report_callback` | T1 | `elder_id, errand_id, callback_local_iso, reason` |
| `report_unavailable` | T1 | `elder_id, errand_id, reason, substitute_offered?` |
| `note_vendor_request` | T1 | `elder_id, errand_id, request: prescription_needed \| advance_payment \| address_confirm \| other, detail` |
| `report_wrong_number` | T1 | `elder_id, errand_id` |
| `report_opt_out` | T1 | `elder_id, errand_id` |

Plus ElevenLabs **system tools** on the agent:
- `end_call`;
- **voicemail detection** (→ no-answer ladder);
- **play keypad touch tone** (DTMF, for shop IVRs; Twilio/SIP calls only);
- language detection (a shop answers in Kannada and the agent switches).

### 8.4 Later: MCP elicitation for approval
When the MCP client supports **elicitation**, `run_errand` asks the human in Claude's own UI: "Call Chamundi Gas to book 1 cylinder, sharing name + address + consumer no. ••11? [Approve] [Cancel]". The Telegram tap stays as the fallback. This is the protocol-level version of "a human approves, never the model".

**The story for judges:** four doors, one server.
- **agent**: speaks with Amma.
- **family**: Claude.
- **clinic**: books doctors.
- **errand**: talks to shops.

Each door is a role with least-privilege tools, risk tiers and scope locks. Phone numbers never cross the MCP boundary.

---

## 9. The errand agent (ElevenLabs agent #4: `kaiseho-errands`)

File: `agent/kaiseho-errands.prompt.md`. It is created by `pnpm setup:elevenlabs`, the same way as the clinic agent: `upsertAgent("ELEVENLABS_ERRAND_AGENT_ID", …)` with `ensureMcp("ELEVENLABS_MCP_ERRAND_SERVER_ID", "KaiseHo Errand Tools", "/mcp/errand", ERRAND_MCP_TOKEN)`.

- **Language:** the agent's default is `en`. The shop's language is applied per call through the conversation override (first message + language), with language detection as backup. *Verify that overrides are enabled in the agent's security settings.*
- **Voice:** the same warm voice as the caller, but a brisker pace.
- **Dynamic variables:**
  - **Ids and dates:** `errand_id`, `elder_id`, `today_local`.
  - **Who it calls for:** `elder_name`, `address_short`, `vendor_name`.
  - **The job:** `kind`, `intent`, `items_text`, `question`, `preferred_window`.
  - **Details for the shop:** `customer_ref`, `payment_text`, `contact_text`, `last_price_text`.

**First message: confirm the shop before saying anything about her.** The agent opens with the AI disclosure and an identity check, in the shop's language:
`Hello! This is an AI assistant calling from KaiseHo. Am I speaking with {{shop_short}}?` (Hindi: `नमस्ते! … क्या यह {{shop_short}} है?`; Kannada shops get `Namaskara!` then English).
Only after they say yes does it say `{{intro_line}}` (her name, address and the ask). A wrong number hears nothing about her and the errand is marked `wrong number`.

**Smarter calls (Phase 13):**
- **Family instructions** (up to 500 characters, redacted) reach the agent as `family_instructions`, e.g. "the 5 kg cylinder, not 14 kg".
- **Per-errand options** the family switches on: put the shop through to a family member if they need a person (`handoff_name` / `handoff_phone`, a warm transfer), a price limit (`price_limit`), earliest slot, ask the person's name, share a family number for delivery.
- **Shop memory:** `note_shop_fact` saves the person who answers, hours, delivery area and phone-menu path on the vendor (`learned`, `ivr`); the next call gets it as `shop_notes` and `ivr_hint`. The family sees it on the shop card and can tap "forget".
- **First call to a shop** (`first_time=yes`): the agent also checks they deliver to her area and asks the person's name.

### System prompt
```text
You are KaiseHo's errand assistant: an AI that phones local shops in India on behalf of {{elder_name}}, an elderly customer. You already said you are an AI in your first sentence. Never pretend to be the customer or a family member.

Today is {{today_local}}. You are calling {{vendor_name}} ({{kind}}).
Your one job: {{intent_goal}}
- Order details: {{items_text}}
- Preferred time: {{preferred_window}}
- Customer reference for this shop (share only if they ask): {{customer_ref}}
- Payment: {{payment_text}}
- If they need a contact: {{contact_text}}
- Last time this cost: {{last_price_text}}

How to talk
- Like a polite, efficient regular customer calling a busy shop. Short sentences. Match their language (Kannada, Hindi or English) and switch if they switch.
- Repeat key facts back clearly: the item, the day, the time window, the price, any booking number.

What you may share: the customer's name, the delivery address, the items, the customer reference above, and the payment mode. NOTHING else: no medical conditions, no family details, no phone numbers except the contact above, no ID numbers.

Hard rules (never break these)
- Never agree to pay anything now, and never take or give UPI IDs, card numbers, bank details or OTP/codes. If they want advance payment: "The family will sort out payment with you directly" → call note_vendor_request(advance_payment) and do not confirm the order.
- Never accept a different medicine brand or strength. If they offer a substitute, note exactly what they offered and call report_unavailable with substitute_offered. The family will decide.
- If they say a prescription is needed: "The family will show the prescription on delivery" → note_vendor_request(prescription_needed). Confirm only if they still agree.
- If they ask you not to call with AI: apologise, call report_opt_out, thank them, end the call.
- Wrong number: apologise, call report_wrong_number, end the call.
- An automated menu (IVR): use the keypad tool to reach a person or the booking option; if you can't within a minute, end politely and call report_callback with a sensible time.
- Voicemail or no human: end the call (voicemail detection).

Finishing
- Order agreed → confirm it back (day, time window, price, booking number if any), then call confirm_order once.
- Question answered → call answer_question once with their exact answer.
- "Call back later" → report_callback with the time they gave (local time, YYYY-MM-DDTHH:MM).
- Not available → report_unavailable with the reason.
Use exactly one finishing tool. Then thank them and end the call. Keep the whole call under 90 seconds.
```

**Data-collection fields** (backup signals for post-call):
- `reached_human` (bool)
- `outcome` (string)
- `vendor_asked_payment` (bool)

**Evaluation criteria:**
- `disclosed_ai`
- `no_payment_details`
- `no_extra_personal_info`

---

## 10. Post-call handling

The post-call `resolveCall()` today drops conversations with no `call_id`, which is why clinic post-calls are ignored.

The change, in `packs/kaiseho/postcall.ts`:
1. **Route errand conversations first.** If `dynamic_variables.errand_id` is present, hand the conversation to `onErrandTranscript(p)`.
2. **Errand still `calling`** (no tool result arrived):
   - **No shop on the line** (`reached_human=false`, or fewer than 2 non-agent turns) → `no_answer` ladder.
   - **Shop answered but no outcome** → `needs_family`, with the summary: "Call ended without a clear answer: '…'" and a retry button.
3. **Store the conversation and transcript:**
   - add `conversationId` to `attempts[]`;
   - store the redacted turns (24 h purge) for the "What was said" drawer.
4. **Call never connected.** For `call_initiation_failure` with an `errand_id`, apply the no-answer ladder (busy or no answer).
5. **Clinic calls.** Route `appointment_id` the same way, so clinic calls finally get a post-call fallback too.

---

## 11. Telegram UX (`telegramBot.ts`, `alerts.ts`)

**Approval card**: sent to the primary and secondary members; any one tap updates every copy, reusing the `refreshAlertCopies` pattern.
```
🤖 Errand for Amma: needs a yes
🔥 Gas cylinder refill · Chamundi Gas Agency
Asked by Amma in this morning's call
Pays: cash on delivery (₹905 last time)
KaiseHo will share: her name, address, consumer no. ••11
[ ✅ Go ahead ]  [ ✖ Not now ]
[ ☎️ I'll call them myself ]
```
**Live progress**: the same message is edited (`editTelegram`), never a new spam message:
`📞 Calling Chamundi Gas…` → `✅ Booked · Thu 4 Dec, 10 AM–1 PM · ref 4471 · ₹905 cash · approved by Ravi · Amma hears it tonight` + `[📝 What was said]`

**Needs a decision**
```
⚠️ Shree Medicals doesn't have Glycomet 500 SR.
They offered: Glyciphage 500 SR. KaiseHo did not accept it.
Check with her doctor if unsure.
[ ✅ OK the substitute ]  [ 🔁 Try Apollo Pharmacy ]
[ ☎️ I'll handle it ]
```
**Other cards**
- **Price flag:** "💸 ₹1,200 quoted, vs ₹905 last time (+33%)".
- **No answer ×3:** "Chamundi Gas didn't pick up 3 times. [🔁 Try tomorrow] [☎️ I'll call]".
- **Opted out:** a manual card with a ready script.

**Entry points**
- On the needs card, every open item with a matching vendor gets `🤖 KaiseHo, call <shop>`.
- A new **`/errand`** command: choose a shop (buttons) → type the items (force_reply) → the errand is created, and the member's own tap counts as approval.

**Callbacks** (each fits within Telegram's 64-byte callback limit):

| Callback | Action |
|---|---|
| `ea:<id>` | approve |
| `ex:<id>` | cancel |
| `em:<id>` | manual ("I'll call them myself") |
| `ev:<id>:<vendorId>` | try another shop |
| `es:<id>` | accept the substitute |
| `et:<id>` | what was said |
| `ek:<needId>` | errand from a need |

`BOT_COMMANDS` gets `errand`.

---

## 12. Dashboard UX

**New page `/app/errands`.** The nav entry goes under "The family", icon `PhoneOutgoing`, hint "KaiseHo calls her shops". Sections:
1. **Hero line:** "This month KaiseHo made 7 calls for Amma: 5 done, 1 waiting, 1 needs you." Includes a `CountUp`.
2. **Active errands:** a pipeline card per errand (Approved → Calling → Booked → Delivered) with:
   - a live pulse while `calling` (driven by `errand.updated` events);
   - **"What KaiseHo shared"** chips (from `disclosed`);
   - a **"What was said"** drawer with the summary and redacted turns, labelled "auto-deleted in 24 h";
   - action buttons that mirror Telegram.
3. **Her shops:** vendor cards showing:
   - kind icon, language, hours and an "open now" dot;
   - a standing-approval toggle ("Auto-OK medicine refills, max 2/month");
   - a price sparkline and the last errand;
   - an "Add a shop" form.

   Phone numbers are shown masked.
4. **History and fair-price watch:** a table with outcome, price, price flag and who approved.

**Elsewhere**
- **NeedsBoard:** open items with a matching vendor get a second button: `🤖 KaiseHo, call Chamundi Gas`.
- **Overview:** a tile, "Next delivery: gas, Thursday morning".
- **Live Ops:** errand calls appear as a lane ("📞 KaiseHo → Chamundi Gas"), and errand-door tool calls are colour-coded by tier.
- **Connect Claude page:** add "Try: *Book Amma's gas and ask Shree Medicals if they have her Metformin*".
- **Landing page:** the TwoDoors diagram becomes "four doors" (later).

**API routes** (`routes/api.ts`)
- **Vendors:**
  - `GET /elders/:id/vendors`
  - `POST /elders/:id/vendors`
  - `PATCH /vendors/:vid` (hours, standing, optedOut)
  - `DELETE /vendors/:vid`
- **Errands:**
  - `GET /elders/:id/errands`
  - `POST /elders/:id/errands` (`{vendorId|kind, items|question, preferredWindow}`)
  - `POST /elders/:id/errands/:eid/(approve|cancel|retry|delivered|manual|accept-substitute|try-vendor)`

---

## 13. Seed data (`seed.ts`)

**Vendors** for Lakshmi Amma (Mysuru):

| Vendor | Kind | Language | Hours / settings | Phone |
|---|---|---|---|---|
| **Chamundi Gas Agency (Indane)** | gas | kn | 09:30–19:00, closed Sunday; `customerRef` "IND-2231-4411"; no standing approval (so the demo shows the approval tap) | `DEMO_VENDOR_PHONE` or a placeholder |
| **Shree Medicals** | chemist | kn/en | 08:30–22:00; standing auto-OK, 2/month | placeholder |
| **Annapoorna Stores** | grocery | kn | — | placeholder |
| **Raju Electricals** | repair | kn | — | placeholder |

**History:**
- a gas errand 40 days ago (booked → delivered, ₹905), which gives the price baseline;
- a medicine errand 12 days ago (₹640, delivered).

**Today:** gas is due (the seed already has `lastRefill` −40 days, interval 45), plus an open need "Gas cylinder".

**Env:**
- `ELEVENLABS_ERRAND_AGENT_ID`
- `ERRAND_MCP_TOKEN` (generated by setup)
- `DEMO_VENDOR_PHONE` (a teammate plays the shop), `DEMO_VENDOR_LANGUAGE` (hi | kn)
- `ERRAND_ANYTIME=true` (rehearsals only: ignore shop opening hours)

---

## 14. Tests (`apps/server/test/phase10.test.ts`)

1. `run_errand` from the family door → `awaiting_approval`; **no call is placed** before a human approves.
2. No tool accepts a phone number (extra field stripped by zod); an unknown `vendor_id` → `ToolRejected`.
3. A new vendor's first errand needs approval even with a standing OK.
4. Approve → simulated call → `booked` →
   - a message is queued for Amma;
   - the need is claimed by "KaiseHo (Chamundi Gas)";
   - an `event` memory is saved with a follow-up on the ETA;
   - the card edit is attempted.
5. Outside shop hours → `queued` with `nextAttemptAt` = next opening + 15 minutes; closed days are skipped.
6. Errand-door scope: `confirm_order` on an errand that isn't `calling`, or belongs to another family → rejected.
7. `note_vendor_request(advance_payment)` → `needs_family`, not booked. A UPI ID in `detail` is redacted.
8. Substitute offered → `needs_family`; accepting it requires a family action.
9. Price 33% above the last price → `priceFlag` set; a price within 15% → no flag.
10. Initiation failure → retry at +20 min, then +2 h; after the third failure → `failed` + manual card.
11. `request_errand` without `elder_consented` → rejected.
12. `confirm_errand_delivered(arrived)` → need done, `elder.gas.lastRefill` = today.
13. `errands_note` contains the delivery-code warning when a gas booking is pending.
14. Rate limits: the 5th errand call in a day for the same elder is rejected.
15. Batching: a second grocery request joins the queued errand.

---

## 15. Build order (about 8 hours)

| Step | Work | Files | Est. |
|---|---|---|---|
| **E1** | Types, repo methods (memory + dynamo), and `errands.ts`: create, approve, queue by shop hours, place the call (live or simulated), outcomes, retry ladder, delivered, price watch, `buildDisclosure`, `errandsNote` | `packages/shared/src/index.ts`, `repo/*`, `packs/kaiseho/errands.ts`, `packs/kaiseho/seed.ts` | 2 h |
| **E2** | Doors: the `/mcp/errand` server and its token route; family tools, agent tools, `T2_LIMITS` and the consent check; `errands_note` in the context plus the caller prompt lines | `mcp/errandServer.ts`, `index.ts`, `tools/familyTools.ts`, `tools/moreTools.ts`, `control/tiers.ts`, `context.ts`, `agent/kaiseho-caller.prompt.md` | 1.5 h |
| **E3** | Agent: prompt file, setup script (agent #4, MCP server, placeholders, system tools), env, post-call routing | `agent/kaiseho-errands.prompt.md`, `scripts/setup-elevenlabs.ts`, `env.ts`, `packs/kaiseho/postcall.ts` | 1 h |
| **E4** | Telegram: approval card, live edits, needs-card button, `/errand`, callbacks, `alerts.ts` routing for `errand` | `telegramBot.ts`, `alerts.ts` | 1.25 h |
| **E5** | Dashboard: `/app/errands`, vendor manager, NeedsBoard button, overview tile, Live Ops label, nav, API routes | `app/app/errands/page.tsx`, `components/Errands.tsx`, `components/Panels.tsx`, `AppShell.tsx`, `routes/api.ts` | 1.5 h |
| **E6** | Tests (§14), README + plan.md updates, demo-call step, rehearsal with a teammate phone | `test/phase10.test.ts`, `demoCall.ts`, docs | 0.75 h |

**Acceptance:** Ravi asks Claude "book Amma's gas" →
1. a Telegram approval arrives → tap ✅;
2. a teammate's phone rings as the gas agency → the agent books it;
3. the card edits to "Booked";
4. `get_errands` in Claude shows the ETA;
5. the next demo call tells Amma the date and the delivery-code warning;
6. all 137 existing tests + the new ones pass.

---

## 16. Demo script (90 seconds, plugs into plan.md §19)

| Time | Action | What judges see |
|---|---|---|
| 0:00 | "Amma said this morning her gas is finishing." Point at the household list. | 🔥 Gas cylinder, *Amma said it* |
| 0:10 | Ravi in Claude: *"Amma's gas is low. Get it booked, and ask Shree Medicals if they have her Metformin."* | Claude calls `list_vendors`, `run_errand`, `ask_vendor` → "Waiting for your ✅ on Telegram" |
| 0:25 | Ravi's mirrored phone: the approval card, showing exactly what will be shared → tap ✅ | Live Ops: `📞 KaiseHo → Chamundi Gas (errand)` |
| 0:30 | A teammate's phone rings on stage (the "gas agency", in Kannada or Hindi): "Thursday, ten to one, nine hundred five, cash." | The agent repeats it back; `confirm_order` lights up in T2 colour |
| 0:55 | Ravi's Telegram card **edits itself**: ✅ Booked Thu 10–1 · ₹905 cash | The chemist ask completes, simulated and labelled: "Yes, in stock, delivers by 6" |
| 1:05 | Back in Claude: "Is it done?" | "Booked for Thursday 10–1, ₹905 cash on delivery, ref 4471. Amma will hear it tonight, with a reminder to give the delivery code only at the door." |
| 1:20 | One line | *"No app at the gas agency. No app on Amma's phone. Just MCP, and a phone call."* |

**Fallbacks:**
- **Twilio trial:** it plays a preamble and the teammate presses a key. The teammate's number must be verified in Twilio.
- **No keys, or the call fails:** the simulated vendor confirms after 6 seconds, clearly labelled "simulated".
- **Claude connector down:** trigger from the Telegram `🤖 KaiseHo, call Chamundi Gas` button instead.

---

## 17. Risks

| Risk | Mitigation |
|---|---|
| Shops ignore an unknown **+1 (US) number** | Demo uses a teammate. Production: an Indian number (Exotel/Plivo; Exotel integrates with ElevenLabs, needs KYC). |
| Twilio trial: verified numbers only, plus a preamble | Verify the teammate's phone, or top up before the finals. |
| Gas agencies push IVR/WhatsApp/app booking | DTMF tool for IVRs. Long term: "use the official API or channel when there is one, call when there isn't" (§19 C1). |
| Kannada voice quality for fast shop talk | Vendor language fallback to Hindi/English; test early. |
| A shop is uncomfortable with an AI caller | AI disclosure first, a call under 90 s, opt-out honoured forever, manual mode. |
| Prompt injection via Claude ("call this number…") | Impossible by design: no tool takes a number, and approval is a human tap. |
| Over-automation worries ("the AI ordered things") | Approval by default; standing approvals opt-in, capped per month, and visible on every card. |

---

## 18. Metrics to show

- **Errand success rate:** booked or answered ÷ calls placed.
- **Need → done time:** the median time from her mention to delivery, compared with the family's manual baseline.
- **Family minutes saved:** each errand KaiseHo handled is one call (or several) the family didn't make. Count calls, not guessed minutes.
- **Zero:** payment details, extra personal facts shared, or substitutions accepted. These come from the evaluation criteria and audit, and go on the eval slide.

---

## 19. Future add-ons ("Act mode" roadmap, built on Errands)

**A. Cheap once v1 exists (each about 1–1.5 h; candidates for the finals)**
1. **Expected visitors (Errands × Scam Shield).**
   - **What it adds:** KaiseHo knows who is due: gas on Thursday, the plumber on Saturday, the lab at 7 AM.
   - **The check:** when Amma mentions someone at the door "from the gas company for a pipe check", or a "KYC visit", the scam check gets that context. Nothing was booked, so it tells her not to let them in and alerts the family.
   - **Why it matters:** fake gas-safety inspectors and fake service visits are a known way elders get cheated.
2. **Ask around (parallel calls).** "Who has Insulin Glargine in stock?" → KaiseHo calls up to 3 chemists at once → a table of who has it, the price and delivery time → the family picks one. *An AI that phones around the neighbourhood for you.*
3. **Delivery check and wrong-item catch.** After a chemist delivery, the daily call asks her to read the name on the strip. A mismatch with her medicine list → alert. A wrong medicine at home is a real danger, and this closes the loop.
4. **Household autopilot.** The gas-interval and medicine-refill predictors already exist. They become routine errands the family switches on once ("book gas when ~5 days are left", "refill Metformin when 5 days remain"), capped and always reported.

**B. v2 (real-life depth)**

5. **Lab test at home.**
   - Books home sample collection.
   - The night before: "no food after 10, it's a fasting test".
   - That morning: "give the sample before breakfast and before your Metformin".
   - The report → a plain-language reader with trends.
6. **Her trusted driver.** A clinic booking automatically chains a call to her regular auto driver: "Can you take Lakshmi Amma to Rao Clinic, Thursday 10:30?"
7. **Complaint lines via IVR.** A power cut, no water or a broken street light → KaiseHo calls the utility helpline using DTMF, gets a complaint number and follows up.
8. **Sick-day meals.** When the call hears she is unwell, it offers to arrange a local tiffin service for a few days. Elders often skip meals when sick.
9. **Doorstep life certificate.** Book a doorstep Digital Life Certificate visit (India Post Payments Bank offers this). It plugs into the existing pension feature.
10. **Send a gift.** "It's Kamala's birthday, I want to send her Mysore pak." → the sweet shop near Kamala delivers, and the family pays the shop directly. It extends the existing `relay_wish`.

**C. Platform (Ek Call as infrastructure)**

11. **API when there is one, a phone call when there isn't.** The same `Errand` object can run through ONDC or pharmacy APIs for digital shops and through a phone call for everyone else. Errands is the fallback that makes the whole offline economy reachable by MCP.
12. **Chained agents.** One request can trigger four calls in sequence: the chemist says "prescription expired" → the clinic agent books a renewal → the driver errand → the visit companion on the day.
13. **Mohalla signals.** The milkman and the newspaper delivery person already visit every day. With their opt-in, one missed call ("she didn't open the door today") becomes a gentle signal.
14. **Shop-side KaiseHo.** Shops get a "senior customers" view (verified address, prefers cash on delivery, hard of hearing: speak slowly). This is a B2B angle with zero app installs for Amma.
