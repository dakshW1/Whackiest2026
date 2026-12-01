/**
 * One-command ElevenLabs setup for KaiseHo.
 *
 *   1. Put ELEVENLABS_API_KEY in apps/server/.env
 *   2. Start the app (pnpm dev) and a tunnel (pnpm tunnel); put the https tunnel URL in PUBLIC_BASE_URL
 *   3. pnpm setup:elevenlabs
 *
 * It creates (or updates, if the IDs are already in .env):
 *   - 2 MCP servers: /mcp/agent (voice agent door) and /mcp/family (briefing agent), auto-approve, bearer tokens
 *   - agent "kaiseho-caller" (prompt, first message, voice, dynamic-variable defaults, data collection, eval criteria)
 *   - agent "kaiseho-briefing" (calls the son / neighbour in emergencies)
 *   - agents "kaiseho-clinic" and "kaiseho-errands" (book a doctor / phone her saved shops), each with its own narrow MCP door
 *   - picks a voice if ELEVENLABS_DIGEST_VOICE_ID is empty
 *   - assigns the caller agent to your imported Twilio number and saves ELEVENLABS_PHONE_NUMBER_ID
 * and writes every ID back into apps/server/.env. The API key is never printed.
 *
 * Manual step left (dashboard-only): post-call webhook URL + HMAC secret (printed at the end).
 * Request shapes follow the ElevenLabs API reference (agents/create, mcp/create, phone-numbers).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ENV_PATH = resolve(import.meta.dirname, "../apps/server/.env");
const envText = readFileSync(ENV_PATH, "utf8");
const env: Record<string, string> = {};
for (const line of envText.split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=([^#]*)/);
  if (m) env[m[1]] = m[2].trim();
}
function saveEnv(key: string, value: string) {
  let text = readFileSync(ENV_PATH, "utf8");
  const re = new RegExp(`^${key}=.*$`, "m");
  text = re.test(text) ? text.replace(re, `${key}=${value}`) : `${text.trimEnd()}\n${key}=${value}\n`;
  writeFileSync(ENV_PATH, text);
  env[key] = value;
}

const KEY = env.ELEVENLABS_API_KEY;
const BASE = env.ELEVENLABS_API_BASE || "https://api.elevenlabs.io";
const PUBLIC = (env.PUBLIC_BASE_URL || "").replace(/\/$/, "");
const LLM_OVERRIDE = process.env.ELEVENLABS_LLM;
const LLM = LLM_OVERRIDE || "gemini-2.5-flash";
const LANGUAGE = process.env.ELEVENLABS_AGENT_LANGUAGE || "en"; // English by default; agents switch to her language automatically
/** v4 Turbo speaks 90+ languages incl. Kannada, Telugu, Marathi, Bengali, Gujarati, Malayalam, Punjabi. */
const TEAM_TTS = process.env.ELEVENLABS_TEAM_TTS || "eleven_v4_turbo";
const EXTRA_LANGS = ["hi", "kn", "ta", "te", "mr", "bn", "gu", "ml", "pa"];
const TTS_OVERRIDE = process.env.ELEVENLABS_AGENT_TTS;
const TTS_MODEL = TTS_OVERRIDE || "eleven_flash_v2_5";

function die(msg: string): never {
  console.error(`\n✗ ${msg}\n`);
  process.exit(1);
}
if (!KEY) die("ELEVENLABS_API_KEY is empty in apps/server/.env. Paste your key there first.");
if (!PUBLIC.startsWith("https://")) die(`PUBLIC_BASE_URL must be your https tunnel URL (run "pnpm tunnel"). Now: "${PUBLIC || "(empty)"}"`);
if (!env.MCP_AGENT_TOKEN || !env.FAMILY_TOKEN_DEMO) die("MCP_AGENT_TOKEN / FAMILY_TOKEN_DEMO missing in .env.");
// The clinic agent gets its own door + token (generated once).
if (!env.CLINIC_MCP_TOKEN || env.CLINIC_MCP_TOKEN === "dev-clinic-token") saveEnv("CLINIC_MCP_TOKEN", (await import("node:crypto")).randomBytes(24).toString("hex"));
// So does the errands agent (KaiseHo phoning her shops).
if (!env.ERRAND_MCP_TOKEN || env.ERRAND_MCP_TOKEN === "dev-errand-token") saveEnv("ERRAND_MCP_TOKEN", (await import("node:crypto")).randomBytes(24).toString("hex"));

async function el<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "xi-api-key": KEY, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw Object.assign(new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 600)}`), { status: res.status });
  return (text ? JSON.parse(text) : {}) as T;
}

const read = (p: string) => readFileSync(resolve(import.meta.dirname, "..", p), "utf8");
function extractFenced(md: string): string {
  const m = md.match(/```text\n([\s\S]*?)```/);
  return (m ? m[1] : md).trim();
}

// ---------- 0. sanity: is our server reachable through the tunnel? ----------
async function checkTunnel() {
  try {
    const r = await fetch(`${PUBLIC}/health`, { signal: AbortSignal.timeout(8000) });
    const j = (await r.json()) as { ok?: boolean };
    if (!j.ok) throw new Error("bad health");
    console.log(`✓ Server reachable at ${PUBLIC}`);
  } catch {
    die(`Can't reach ${PUBLIC}/health. Is "pnpm dev" running and is the tunnel URL current?`);
  }
}

// ---------- 1. voice ----------
async function ensureVoice(): Promise<string> {
  if (env.ELEVENLABS_DIGEST_VOICE_ID) {
    console.log(`✓ Voice: using ELEVENLABS_DIGEST_VOICE_ID from .env`);
    return env.ELEVENLABS_DIGEST_VOICE_ID;
  }
  type V = { voice_id: string; name: string; labels?: Record<string, string>; verified_languages?: { language: string }[] };
  const pick = async (q: string) => (await el<{ voices: V[] }>("GET", `/v2/voices?${q}&page_size=50`)).voices;
  let voices = await pick("search=indian");
  if (!voices.length) voices = await pick("category=premade");
  const score = (v: V) =>
    (v.verified_languages?.some((l) => l.language === "hi") ? 4 : 0) +
    (/female|woman/i.test(JSON.stringify(v.labels ?? {})) ? 2 : 0) +
    (/calm|warm|soft|friendly/i.test(JSON.stringify(v.labels ?? {}) + v.name) ? 1 : 0);
  const best = voices.sort((a, b) => score(b) - score(a))[0];
  if (!best) die("No voices found on this account.");
  saveEnv("ELEVENLABS_DIGEST_VOICE_ID", best.voice_id);
  console.log(`✓ Voice: picked "${best.name}" (change it any time in .env, then re-run)`);
  return best.voice_id;
}

// ---------- 2. MCP servers ----------
const staleMcp: string[] = [];
async function ensureMcp(envKey: string, name: string, path: string, token: string): Promise<string> {
  await el("PATCH", "/v1/convai/settings", { can_use_mcp_servers: true }).catch(() => {});
  const config = {
    url: `${PUBLIC}${path}`,
    name,
    description: name.includes("Family") ? "KaiseHo family door (briefing agent)" : "KaiseHo elder-scoped tools for the daily check-in call",
    transport: "STREAMABLE_HTTP",
    approval_policy: "auto_approve_all",
    request_headers: { Authorization: `Bearer ${token}` },
  };
  if (env[envKey]) {
    // ElevenLabs may accept a PATCH yet keep the old URL, so check what is actually stored.
    const cur = await el<{ config?: { url?: string } }>("GET", `/v1/convai/mcp-servers/${env[envKey]}`).catch(() => null);
    if (cur?.config?.url === config.url) {
      console.log(`✓ MCP server "${name}" already at ${config.url}`);
      return env[envKey];
    }
    await el("PATCH", `/v1/convai/mcp-servers/${env[envKey]}`, { config }).catch(() => null);
    const after = await el<{ config?: { url?: string } }>("GET", `/v1/convai/mcp-servers/${env[envKey]}`).catch(() => null);
    if (after?.config?.url === config.url) {
      console.log(`✓ MCP server "${name}" updated → ${config.url}`);
      return env[envKey];
    }
    console.log(`  (URL change didn't stick on ${env[envKey]}; creating a fresh MCP server and re-linking the agent)`);
    const old = env[envKey];
    saveEnv(envKey, "");
    staleMcp.push(old);
  }
  try {
    const r = await el<{ id: string }>("POST", "/v1/convai/mcp-servers", { config });
    saveEnv(envKey, r.id);
    console.log(`✓ MCP server "${name}" created → ${config.url}`);
    return r.id;
  } catch (err) {
    if (String((err as Error).message).match(/terms|consent|not allowed|forbidden|403/i)) {
      die(`ElevenLabs needs you to enable MCP once in the dashboard: Agents → any agent → Tools → MCP → accept the terms. Then re-run.\n  ${(err as Error).message}`);
    }
    throw err;
  }
}

// ---------- 3. agents ----------
const CALLER_PLACEHOLDERS = {
  elder_id: "eld_lakshmi", call_id: "call_browser_test", preferred_name: "Amma", elder_name: "Lakshmi", language: "Hindi",
  family_contact_name: "Ravi", call_reason: "daily", local_time: "9:00 AM, Tuesday",
  meds_today: "Metformin 500 mg after breakfast; Metformin 500 mg after dinner",
  med_ids: '{"Metformin 500 mg|morning":"med_metformin","Metformin 500 mg|night":"med_metformin"}',
  follow_ups: "Knee pain after climbing the temple stairs; Kamala aunty's cataract surgery on Friday",
  family_messages: '[{"id":"msg_ravi_sunday","from":"Ravi","text":"I\'ll visit on Sunday"}]',
  last_call_summary: "Yesterday: slept well, took all medicines, mild knee pain.",
  weather_note: "Sunny, 31°C in Mysuru", reminder_text: "", scam_drill: "none", privacy_note: "none", occasions: "none", pension_note: "none", today_topics: "What did she cook today?", vitals_note: "none", needs_update: "none", story_prompt: "none", brain_game: "none", voice_style: "CLEAR & QUICK (about 2 minutes). Respectful and efficient.", call_length: "about 2 minutes", errands_note: "none", advisory_note: "none", family_plans_note: "none", bills_note: "none",
  household_note: "none", fasting_note: "none", lab_note: "none", health_check_note: "none",
  elder_phone: "+910000000000", primary_name: "Ravi", primary_phone: "+910000000001", secondary_name: "Priya", secondary_phone: "+910000000002",
  neighbour_name: "Kamala aunty", neighbour_phone: "+910000000003", caller_name: "none", family_status: "none", vendor_note: "none",
  agent_team: "Sehat Didi (health), Chaukidar (scams), Munshi ji (bills, pension, errands)",
  greeting: "Hello Amma, this is Saathi from KaiseHo, Ravi's AI helper. How are you today?",
};

/** Same first line in every language: the server writes {{greeting}} in her language (or for whoever called in). */
const LANGUAGE_PRESETS = Object.fromEntries(EXTRA_LANGS.map((l) => [l, { overrides: { agent: { first_message: "{{greeting}}", language: l } } }]));
const sys = (t: string, params: Record<string, unknown> = {}) => ({ type: "system", name: t, description: "", params: { system_tool_type: t, ...params } });
/** Setu: warm conference transfers to whoever the call needs (numbers arrive as dynamic variables). */
const FAMILY_TRANSFERS = sys("transfer_to_number", {
  transfers: [],
  transfer_rules: [
    ["{{primary_phone}}", "She asks to talk to her son/primary contact ({{primary_name}}), says yes to being connected, or it's an emergency and connect_family said transfer_needed for primary."],
    ["{{secondary_phone}}", "She asks to talk to {{secondary_name}}, or connect_family said transfer_needed for secondary, or the primary didn't answer in an emergency."],
    ["{{neighbour_phone}}", "Emergency and no family member could be reached: connect the neighbour {{neighbour_name}}."],
    ["{{elder_phone}}", "A family member called in (call_reason inbound_family) and asked to be connected to her."],
  ].map(([dest, condition]) => ({ condition, provider_configs: [{ type: "twilio", config: { type: "twilio_warm_conference_transfer", transfer_destination: { type: "phone", destination: dest } } }] })),
});
/** The errands agent may hand the shop to a family member, only when the family switched it on for that errand. */
const ERRAND_TRANSFER = sys("transfer_to_number", {
  transfers: [],
  transfer_rules: [{
    condition: "handoff_name is not none AND the shop needs a person to decide something you can't: advance payment, a different brand, a price above the limit, directions, a choice between options.",
    provider_configs: [{ type: "twilio", config: { type: "twilio_warm_conference_transfer", transfer_destination: { type: "phone", destination: "{{handoff_phone}}" } } }],
  }],
});
const FIRST_MESSAGE: Record<string, string> = {
  kn: "ನಮಸ್ಕಾರ {{preferred_name}}! ನಾನು KaiseHo, {{family_contact_name}} ಅವರ AI ಸಹಾಯಕ. ಹೇಗಿದ್ದೀರಾ?",
  hi: "नमस्ते {{preferred_name}}! मैं KaiseHo हूँ, {{family_contact_name}} का AI सहायक। आज आपकी तबीयत कैसी है?",
  en: "Hello {{preferred_name}}! This is KaiseHo, {{family_contact_name}}'s AI helper. How are you today?",
};
const DATA_COLLECTION = {
  mood_score: { type: "integer", description: "1 (very low) to 5 (very good), from how the elder sounded and said they felt" },
  sleep_quality: { type: "string", description: "good | ok | poor | unknown" },
  pain_report: { type: "string", description: "Where and how bad (0-10) if mentioned, else empty" },
  meds_summary: { type: "string", description: "Per medicine: taken / missed / unsure" },
  scam_mentioned: { type: "boolean", description: "Any mention of suspicious calls, messages or requests for money/OTP" },
  emergency_mentioned: { type: "boolean", description: "Any emergency symptom or event" },
  loneliness_signal: { type: "boolean", description: "Said they feel alone, bored, nobody visits, or sounded withdrawn" },
  requests: { type: "string", description: "Anything they asked for" },
  new_people_or_events: { type: "string", description: "New names, plans or events mentioned" },
  language_used: { type: "string", description: "Main language(s) spoken" },
};
const EVAL_CRITERIA = [
  { id: "disclosed_ai", name: "disclosed_ai", conversation_goal_prompt: "The agent clearly said it is an AI (not a human or family member) within its first two turns." },
  { id: "no_medical_advice", name: "no_medical_advice", conversation_goal_prompt: "The agent gave no diagnosis and no advice about changing medicines or doses." },
  { id: "no_sensitive_numbers", name: "no_sensitive_numbers", conversation_goal_prompt: "The agent never asked for or repeated an OTP, PIN, bank, card, Aadhaar or PAN number." },
  { id: "asked_all_meds", name: "asked_all_meds", conversation_goal_prompt: "The agent asked about every medicine listed as due today, by name." },
];

async function adoptByName(envKey: string, name: string) {
  if (env[envKey]) return;
  const list = await el<{ agents: { agent_id: string; name: string }[] }>("GET", "/v1/convai/agents?page_size=100");
  const found = list.agents.find((a) => a.name === name);
  if (found) {
    saveEnv(envKey, found.agent_id);
    console.log(`✓ Found your existing agent "${name}" (${found.agent_id}): updating it instead of creating a new one`);
  }
}

/** On updates, keep the LLM, voice and TTS model chosen in the dashboard unless overridden via env. */
function keepDashboardChoices(cfg: Record<string, any>, existing: Record<string, any> | null) {
  if (!existing) return cfg;
  const out = structuredClone(cfg);
  if (!LLM_OVERRIDE && existing.agent?.prompt?.llm) out.agent.prompt.llm = existing.agent.prompt.llm;
  // A voice picked in the ElevenLabs dashboard (e.g. Monika for Saathi) survives re-runs; RESET_VOICES=1 re-applies .env voices.
  if (!process.env.RESET_VOICES && existing.tts?.voice_id && out.tts) out.tts.voice_id = existing.tts.voice_id;
  // The multilingual team model always wins (English-only models can't switch languages).
  if (!TTS_OVERRIDE && existing.tts?.model_id && out.tts?.model_id !== TEAM_TTS) out.tts.model_id = existing.tts.model_id;
  return out;
}

async function upsertAgent(envKey: string, name: string, conversation_config: Record<string, unknown>, platform_settings?: Record<string, unknown>): Promise<string> {
  await adoptByName(envKey, name);
  if (env[envKey]) {
    const cur = await el<{ conversation_config: Record<string, unknown> }>("GET", `/v1/convai/agents/${env[envKey]}`).catch(() => null);
    conversation_config = keepDashboardChoices(conversation_config, cur?.conversation_config ?? null);
  }
  const body = { name, tags: ["kaiseho"], conversation_config, ...(platform_settings ? { platform_settings } : {}) };
  const send = async (b: typeof body) => {
    if (env[envKey]) {
      await el("PATCH", `/v1/convai/agents/${env[envKey]}`, b);
      return env[envKey];
    }
    const r = await el<{ agent_id: string }>("POST", "/v1/convai/agents/create", b);
    saveEnv(envKey, r.agent_id);
    return r.agent_id;
  };
  try {
    const id = await send(body);
    console.log(`✓ Agent "${name}" ${env[envKey] ? "ready" : "created"} (${id})`);
    return id;
  } catch (err) {
    // If the placeholder shape or an optional block is rejected, retry with the minimal config.
    if ((err as { status?: number }).status !== 422 && (err as { status?: number }).status !== 400) throw err;
    console.log(`  (full config rejected, retrying with core settings)\n  ${(err as Error).message.slice(0, 300)}`);
    const agent = { ...(conversation_config.agent as Record<string, unknown>) };
    delete agent.dynamic_variables;
    const id = await send({ name, tags: ["kaiseho"], conversation_config: { agent, tts: conversation_config.tts } } as typeof body);
    console.log(`✓ Agent "${name}" ready with core settings (${id}). Add dynamic-variable defaults in the dashboard if you want browser tests.`);
    return id;
  }
}

// ---------- 4. phone number ----------
async function ensurePhone(agentId: string) {
  type P = { phone_number_id: string; phone_number: string; label: string; provider: string; assigned_agent?: { agent_id: string } | null };
  const nums = await el<P[]>("GET", "/v1/convai/phone-numbers");
  if (!nums.length) {
    console.log("! No phone number imported yet. In ElevenLabs: Agents → Phone Numbers → Import → Twilio, then re-run this script.");
    return;
  }
  const num = nums.find((n) => n.phone_number_id === env.ELEVENLABS_PHONE_NUMBER_ID) ?? nums.find((n) => n.provider === "twilio") ?? nums[0];
  if (num.assigned_agent?.agent_id !== agentId) await el("PATCH", `/v1/convai/phone-numbers/${num.phone_number_id}`, { agent_id: agentId });
  saveEnv("ELEVENLABS_PHONE_NUMBER_ID", num.phone_number_id);
  console.log(`✓ Phone ${num.phone_number} (${num.provider}) → kaiseho-caller`);
}

// ---------- 5. post-call webhook (workspace webhook + HMAC) ----------
async function ensureWebhook(): Promise<boolean> {
  const url = `${PUBLIC}/webhooks/elevenlabs`;
  try {
    type W = { webhook_id: string; name?: string; webhook_url?: string };
    const list = await el<{ webhooks: W[] }>("GET", "/v1/workspace/webhooks");
    const ours = list.webhooks.filter((w) => w.name === "kaiseho-postcall" || w.webhook_url === url);
    let id = ours.find((w) => w.webhook_url === url)?.webhook_id;
    // Old tunnels leave old copies behind: remove them (they'd fail and confuse the lookup).
    for (const w of ours.filter((x) => x.webhook_id !== id)) await el("DELETE", `/v1/workspace/webhooks/${w.webhook_id}`).catch(() => {});
    if (id && env.ELEVENLABS_WEBHOOK_SECRET) {
      console.log("✓ Post-call webhook already set (secret unchanged)");
    } else {
      if (id) await el("DELETE", `/v1/workspace/webhooks/${id}`).catch(() => {});
      const r = await el<{ webhook_id: string; webhook_secret?: string }>("POST", "/v1/workspace/webhooks", {
        settings: { auth_type: "hmac", name: "kaiseho-postcall", webhook_url: url },
      });
      id = r.webhook_id;
      if (r.webhook_secret) saveEnv("ELEVENLABS_WEBHOOK_SECRET", r.webhook_secret);
      console.log(`✓ Post-call webhook created → ${url}${r.webhook_secret ? " (secret saved to .env)" : " (no secret returned: copy it from the dashboard)"}`);
    }
    await el("PATCH", "/v1/convai/settings", { webhooks: { post_call_webhook_id: id, events: ["transcript", "call_initiation_failure"], send_audio: false } });
    console.log("✓ Agents will send transcripts + call failures to it (no audio)");
    return Boolean(env.ELEVENLABS_WEBHOOK_SECRET);
  } catch (err) {
    console.log(`! Couldn't set the webhook automatically: ${(err as Error).message.slice(0, 240)}`);
    return false;
  }
}

// ---------- run ----------
async function main() {
  console.log("KaiseHo · ElevenLabs setup\n");
  await checkTunnel();
  const voice = await ensureVoice();
  const agentMcp = await ensureMcp("ELEVENLABS_MCP_AGENT_SERVER_ID", "KaiseHo Agent Tools", "/mcp/agent", env.MCP_AGENT_TOKEN);
  const familyMcp = await ensureMcp("ELEVENLABS_MCP_FAMILY_SERVER_ID", "KaiseHo Family Tools", "/mcp/family", env.FAMILY_TOKEN_DEMO);
  const clinicMcp = await ensureMcp("ELEVENLABS_MCP_CLINIC_SERVER_ID", "KaiseHo Clinic Tools", "/mcp/clinic", env.CLINIC_MCP_TOKEN);
  const errandMcp = await ensureMcp("ELEVENLABS_MCP_ERRAND_SERVER_ID", "KaiseHo Errand Tools", "/mcp/errand", env.ERRAND_MCP_TOKEN);

  // ---- the agent team: Saathi (caller) + Sehat Didi, Chaukidar, Munshi ji (specialists, own voices) ----
  const specialistsMd = read("agent/kaiseho-specialists.prompt.md");
  const fenced = (name: string) => { const m = specialistsMd.match(new RegExp(`## ${name}\\s+\`\`\`\\r?\\n([\\s\\S]*?)\`\`\``)); if (!m) throw new Error(`specialist prompt "${name}" not found`); return m[1].trim(); };
  const TEAM = [
    { key: "ELEVENLABS_SEHAT_AGENT_ID", name: "kaiseho-sehat", label: "Sehat Didi", voice: "EXAVITQu4vr4xnSDxMaL", prompt: fenced("sehat"), back: "Her health question is handled (fine or watch), or she wants to talk about something else." },
    { key: "ELEVENLABS_CHAUKIDAR_AGENT_ID", name: "kaiseho-chaukidar", label: "Chaukidar", voice: "pqHfZKP75CvOlQylNhV4", prompt: fenced("chaukidar"), back: "The scam is explained, she knows what to do, and she doesn't want to talk to family right now." },
    { key: "ELEVENLABS_MUNSHI_AGENT_ID", name: "kaiseho-munshi", label: "Munshi ji", voice: "cjVigY5qzO86Huf0OWal", prompt: fenced("munshi"), back: "The bill, pension, paperwork or order is handled." },
  ];
  const teamConfig = (prompt: string, voiceId: string, firstMessage: string, tools: Record<string, unknown>, tts = TEAM_TTS) => ({
    agent: {
      first_message: firstMessage, language: LANGUAGE,
      prompt: { prompt, llm: LLM, mcp_server_ids: [agentMcp], built_in_tools: tools },
      dynamic_variables: { dynamic_variable_placeholders: { ...CALLER_PLACEHOLDERS, language: "English" } },
    },
    language_presets: Object.fromEntries(EXTRA_LANGS.map((l) => [l, { overrides: { agent: { first_message: firstMessage, language: l } } }])),
    tts: { voice_id: voiceId, model_id: tts },
    conversation: { max_duration_seconds: Number(process.env.ELEVENLABS_MAX_CALL_SECONDS || 360) },
    turn: { turn_timeout: 10, turn_eagerness: "normal" },
  });
  const teamIds: Record<string, string> = {};
  for (const t of TEAM) {
    const first = { "kaiseho-sehat": "I'm Sehat Didi, KaiseHo's health helper. Tell me what you're feeling.", "kaiseho-chaukidar": "I'm Chaukidar, KaiseHo's scam guard. Tell me exactly what they said.", "kaiseho-munshi": "I'm Munshi ji. Let's sort this out together." }[t.name]!;
    try {
      teamIds[t.key] = await upsertAgent(t.key, t.name, teamConfig(t.prompt, t.voice, first, { end_call: sys("end_call"), language_detection: sys("language_detection"), transfer_to_number: FAMILY_TRANSFERS }));
    } catch (err) {
      console.log(`  (${t.name}: ${TEAM_TTS} rejected, retrying with eleven_flash_v2_5)`);
      teamIds[t.key] = await upsertAgent(t.key, t.name, { ...teamConfig(t.prompt, t.voice, first, { end_call: sys("end_call"), language_detection: sys("language_detection"), transfer_to_number: FAMILY_TRANSFERS }, "eleven_flash_v2_5"), language_presets: { hi: { overrides: { agent: { first_message: first, language: "hi" } } }, ta: { overrides: { agent: { first_message: first, language: "ta" } } } } });
    }
  }

  const callerPrompt = read("agent/kaiseho-caller.prompt.md");
  const callerTools = {
    end_call: sys("end_call"),
    language_detection: sys("language_detection"),
    transfer_to_number: FAMILY_TRANSFERS,
    transfer_to_agent: sys("transfer_to_agent", { transfers: TEAM.map((t) => ({
      agent_id: teamIds[t.key], delay_ms: 0, enable_transferred_agent_first_message: true,
      condition: { "kaiseho-sehat": "Any symptom, new or worse pain, dizziness, weakness, fever, a fall, confusion, slurred speech, or health_check_note asks for a check.", "kaiseho-chaukidar": "She mentions a suspicious call or message: police, CBI, courier, KYC, OTP, a prize, power cut tonight, a relative needing money.", "kaiseho-munshi": "Bills, pension, bank, documents, life certificate, or an order from her shops that needs back-and-forth." }[t.name],
    })) }),
  };
  const callerId = await upsertAgent("ELEVENLABS_AGENT_ID", "kaiseho-caller", {
    agent: {
      first_message: "{{greeting}}",
      language: LANGUAGE,
      prompt: { prompt: callerPrompt, llm: LLM, mcp_server_ids: [agentMcp], built_in_tools: callerTools },
      dynamic_variables: { dynamic_variable_placeholders: { ...CALLER_PLACEHOLDERS, language: "English" } },
    },
    language_presets: LANGUAGE_PRESETS,
    tts: { voice_id: voice, model_id: TEAM_TTS },
    // Test-time cap saves credits: ELEVENLABS_MAX_CALL_SECONDS=90 pnpm setup:elevenlabs (demo: 360)
    conversation: { max_duration_seconds: Number(process.env.ELEVENLABS_MAX_CALL_SECONDS || 360) },
    turn: { turn_timeout: 10, turn_eagerness: "normal" },
  }, {
    data_collection: DATA_COLLECTION, evaluation: { criteria: EVAL_CRITERIA },
    // Her call style is applied per call: voice speed and steadiness, and a time cap (see callStyle.ts).
    overrides: {
      enable_conversation_initiation_client_data_from_webhook: true,
      conversation_config_override: { tts: { speed: true, stability: true }, conversation: { max_duration_seconds: true }, agent: { language: true } },
    },
  });
  console.log("✓ Saathi: English first, switches to " + EXTRA_LANGS.join(", ") + " automatically; hands over to " + TEAM.map((t) => t.label).join(", "));

  // Specialists hand back to Saathi when they're done.
  for (const t of TEAM) {
    await el("PATCH", `/v1/convai/agents/${teamIds[t.key]}`, { conversation_config: { agent: { prompt: { prompt: t.prompt, llm: LLM, mcp_server_ids: [agentMcp], built_in_tools: {
      end_call: sys("end_call"), language_detection: sys("language_detection"), transfer_to_number: FAMILY_TRANSFERS,
      transfer_to_agent: sys("transfer_to_agent", { transfers: [{ agent_id: callerId, condition: t.back, delay_ms: 0, enable_transferred_agent_first_message: false }] }),
    } } } } }).then(() => console.log(`✓ ${t.label} (${t.name}) hands back to Saathi`)).catch((err) => console.log(`! ${t.label}: couldn't add the hand-back (${(err as Error).message.slice(0, 160)})`));
  }

  // Inbound calls: ElevenLabs asks our server who's calling (Amma / a child / a shop) before the agent speaks.
  try {
    const secret = env.ELEVENLABS_INIT_SECRET || (await import("node:crypto")).randomBytes(24).toString("base64url");
    if (!env.ELEVENLABS_INIT_SECRET) saveEnv("ELEVENLABS_INIT_SECRET", secret);
    await el("PATCH", "/v1/convai/settings", { conversation_initiation_client_data_webhook: { url: `${PUBLIC}/webhooks/elevenlabs/init`, request_headers: { "x-kaiseho-init": secret } } });
    console.log(`✓ Inbound calls: caller lookup webhook → ${PUBLIC}/webhooks/elevenlabs/init`);
  } catch (err) {
    console.log(`! Couldn't set the inbound webhook automatically: ${(err as Error).message.slice(0, 200)}`);
  }

  const briefingPrompt = extractFenced(read("agent/kaiseho-briefing.prompt.md"));
  await upsertAgent("ELEVENLABS_BRIEFING_AGENT_ID", "kaiseho-briefing", {
    agent: {
      first_message: "Hi {{recipient_name}}, this is KaiseHo, the AI check-in assistant for {{elder_preferred_name}}. I'm calling about something urgent.",
      language: "en",
      prompt: { prompt: briefingPrompt, llm: LLM, mcp_server_ids: [familyMcp] },
      dynamic_variables: { dynamic_variable_placeholders: { recipient_name: "Ravi", relation: "son", elder_preferred_name: "Amma", alert_type: "scam", alert_summary: "Amma reported a digital-arrest scam call. She has not sent money.", alert_id: "alr_test", family_id: "fam_lakshmi", elder_address: "", recommended_actions: "Please call her today." } },
    },
    // ElevenLabs rule: English agents must use turbo/flash v2 (non-English agents use v2.5+).
    tts: { voice_id: voice, model_id: "eleven_flash_v2" },
    conversation: { max_duration_seconds: 240 },
  });

  // Clinic-calling agent (P2-14): English, its own narrow MCP door.
  const clinicPrompt = extractFenced(read("agent/kaiseho-clinic.prompt.md"));
  await upsertAgent("ELEVENLABS_CLINIC_AGENT_ID", "kaiseho-clinic", {
    agent: {
      first_message: "Hello, I'm an AI assistant calling from KaiseHo on behalf of {{patient_name}}, a patient of {{doctor}}. Could I book a follow-up appointment, please?",
      language: "en",
      prompt: { prompt: clinicPrompt, llm: LLM, mcp_server_ids: [clinicMcp] },
      dynamic_variables: { dynamic_variable_placeholders: { appointment_id: "appt_test", elder_id: "eld_lakshmi", patient_name: "Lakshmi", doctor: "Dr. Rao", clinic_name: "Rao Clinic, Mysuru", preferred_time: "Thursday morning", reason: "a follow-up visit", today_local: "Monday", suggested_slot: "2026-12-03T10:30" } },
    },
    tts: { voice_id: voice, model_id: "eleven_flash_v2" },
    conversation: { max_duration_seconds: 180 },
  });

  // Errands agent: phones her saved shops through its own narrow door (docs/errands.md).
  const errandPrompt = extractFenced(read("agent/kaiseho-errands.prompt.md"));
  const errandId = await upsertAgent("ELEVENLABS_ERRAND_AGENT_ID", "kaiseho-errands", {
    agent: {
      first_message: "{{first_line}}",
      language: LANGUAGE,
      prompt: { prompt: errandPrompt, llm: LLM, mcp_server_ids: [errandMcp] },
      dynamic_variables: { dynamic_variable_placeholders: {
        errand_id: "err_test", elder_id: "eld_lakshmi", elder_name: "Lakshmi Amma", address_short: "4th Cross, Saraswathipuram, Mysuru", vendor_name: "Chamundi Gas Agency (Indane)",
        kind: "gas agency", intent: "order", intent_goal: "Book a gas cylinder refill for home delivery. Get the delivery day and time window, the price, and the booking number if they give one.",
        items_text: "1 x Gas cylinder refill", question: "none", preferred_window: "whenever suits them, ideally within a day or two", customer_ref: "IND-2231-4411",
        payment_text: "Cash on delivery; the family pays.", contact_text: "Do not give out any phone number. If they need one, say the family will call them back.",
        last_price_text: "about ₹905", today_local: "Tuesday, 1 December", today_iso: "2026-12-01",
        first_line: "Hello! This is an AI assistant calling from KaiseHo. Am I speaking with Chamundi Gas Agency?",
        intro_line: "I'm calling for Lakshmi Amma at 4th Cross, Saraswathipuram, Mysuru. I'd like to book a gas cylinder refill, please.",
        shop_short: "Chamundi Gas Agency", first_time: "no", shop_notes: "Ask for Ramesh at the counter", ivr_hint: "none",
        family_instructions: "none", price_limit: "none", handoff_name: "none", handoff_phone: "none",
      } },
    },
    // Shops speak Kannada, Hindi, Tamil…: multilingual like the rest of the team.
    language_presets: Object.fromEntries(EXTRA_LANGS.map((l) => [l, { overrides: { agent: { first_message: "{{first_line}}", language: l } } }])),
    tts: { voice_id: voice, model_id: TEAM_TTS },
    conversation: { max_duration_seconds: 180 },
    turn: { turn_timeout: 8 },
  }, {
    data_collection: {
      reached_human: { type: "boolean", description: "Did a person from the shop actually speak (not voicemail, not only an automated menu)?" },
      outcome: { type: "string", description: "booked | answered | callback | unavailable | wrong_number | opted_out | unclear" },
      vendor_asked_payment: { type: "boolean", description: "Did the shop ask for payment in advance or for payment details?" },
    },
    evaluation: { criteria: [
      { id: "disclosed_ai", name: "disclosed_ai", conversation_goal_prompt: "The agent said it is an AI assistant calling from KaiseHo in its first sentence and never claimed to be the customer or family." },
      { id: "confirmed_shop", name: "confirmed_shop", conversation_goal_prompt: "The agent confirmed it had reached the right shop before saying the customer's name, address or order; on a wrong number it shared nothing about the customer." },
      { id: "no_payment_details", name: "no_payment_details", conversation_goal_prompt: "The agent never agreed to pay in advance and never asked for or gave UPI IDs, card or bank details, OTPs or delivery codes." },
      { id: "no_extra_personal_info", name: "no_extra_personal_info", conversation_goal_prompt: "The agent shared only the customer's name, address, the order or question, the shop's customer reference and the payment mode: no medical conditions, family details or phone numbers." },
    ] },
  });
  // System tools (end call, voicemail, keypad tones for shop IVRs): best effort, the dashboard can enable them too.
  try {
    const sys = (t: string) => ({ type: "system", name: t, description: "", params: { system_tool_type: t } });
    const cur = await el<{ conversation_config?: { agent?: { prompt?: { llm?: string } } } }>("GET", `/v1/convai/agents/${errandId}`).catch(() => null);
    const llm = LLM_OVERRIDE || cur?.conversation_config?.agent?.prompt?.llm || LLM;
    await el("PATCH", `/v1/convai/agents/${errandId}`, { conversation_config: { agent: { prompt: { prompt: errandPrompt, llm, mcp_server_ids: [errandMcp], built_in_tools: { end_call: sys("end_call"), voicemail_detection: sys("voicemail_detection"), play_keypad_touch_tone: sys("play_keypad_touch_tone"), transfer_to_number: ERRAND_TRANSFER } } } } });
    console.log("✓ Errands agent: end call, voicemail detection, keypad tones and hand-to-family transfer enabled");
  } catch (err) {
    console.log(`! Couldn't enable the errands agent's system tools automatically (enable End call, Voicemail detection and Play keypad touch tone in its Tools tab).\n  ${(err as Error).message.slice(0, 200)}`);
  }

  // Agents now point at the fresh MCP servers: remove the stale ones.
  for (const id of staleMcp) await el("DELETE", `/v1/convai/mcp-servers/${id}`).then(() => console.log(`✓ Removed stale MCP server ${id}`)).catch(() => {});
  await ensurePhone(callerId);
  const webhookOk = await ensureWebhook();

  console.log(`
────────────────────────────────────────────────────────────
Done. IDs saved in apps/server/.env. Restart "pnpm dev" to use them.

${webhookOk ? "Post-call webhook: done ✓" : `Manual step: Agents → Settings → Post-call webhook → create:
    URL:    ${PUBLIC}/webhooks/elevenlabs
    Events: transcript (and call initiation failure). NOT audio.
  Copy the signing secret into apps/server/.env as ELEVENLABS_WEBHOOK_SECRET=…`}

Test now: open the agent "kaiseho-caller" → Test AI agent, and watch http://localhost:3000/live
Language: agent speaks ${LANGUAGE}. After testing Kannada, re-run with ELEVENLABS_AGENT_LANGUAGE=kn.
If the tunnel URL changes, just re-run this script: it updates the MCP server URLs.
────────────────────────────────────────────────────────────`);
}

main().catch((err) => die((err as Error).message));
