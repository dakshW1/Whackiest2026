import { z } from "zod";

const bool = z
  .string()
  .optional()
  .transform((v) => v === "true" || v === "1");

const EnvSchema = z.object({
  PORT: z.coerce.number().default(8787),
  PUBLIC_BASE_URL: z.string().default("http://localhost:8787"),
  DASHBOARD_URL: z.string().default("http://localhost:3000"),
  /** sqlite = one file on disk (default; survives restarts) · memory = lost on restart (tests) · dynamo = AWS. */
  DATA_STORE: z.enum(["sqlite", "memory", "dynamo"]).default(process.env.VITEST ? "memory" : "sqlite"),
  /** SQLite file. Default: <DATA_DIR>/kaiseho.db */
  DB_PATH: z.string().optional(),
  DEMO_MODE: bool.default("true"),
  INTERNAL_TOKEN: z.string().default("dev-internal-token"),
  MCP_AGENT_TOKEN: z.string().default("dev-agent-token"),
  FAMILY_TOKEN_DEMO: z.string().default("dev-family-token"),

  ELEVENLABS_API_KEY: z.string().optional(),
  ELEVENLABS_AGENT_ID: z.string().optional(),
  ELEVENLABS_PHONE_NUMBER_ID: z.string().optional(),
  ELEVENLABS_WEBHOOK_SECRET: z.string().optional(),
  ELEVENLABS_API_BASE: z.string().default("https://api.elevenlabs.io"),

  ELEVENLABS_BRIEFING_AGENT_ID: z.string().optional(),
  /** Clinic-calling agent (P2-14) and its own MCP door token. */
  ELEVENLABS_CLINIC_AGENT_ID: z.string().optional(),
  CLINIC_MCP_TOKEN: z.string().default("dev-clinic-token"),
  /** Demo: a teammate's phone plays the clinic receptionist. */
  DEMO_CLINIC_PHONE: z.string().optional(),
  /** Errands agent (KaiseHo phones her saved shops) and its own MCP door token. */
  ELEVENLABS_ERRAND_AGENT_ID: z.string().optional(),
  ERRAND_MCP_TOKEN: z.string().default("dev-errand-token"),
  /** Demo: a teammate's phone plays the gas agency. */
  DEMO_VENDOR_PHONE: z.string().optional(),
  /** Twilio (SMS for the neighbour automation; calls go through ElevenLabs). */
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_PHONE_NUMBER: z.string().optional(),
  /** Secret header ElevenLabs sends on the inbound-call webhook (set by setup:elevenlabs). */
  ELEVENLABS_INIT_SECRET: z.string().optional(),
  /** Specialist agents (agent team): set by setup:elevenlabs. */
  ELEVENLABS_SEHAT_AGENT_ID: z.string().optional(),
  ELEVENLABS_CHAUKIDAR_AGENT_ID: z.string().optional(),
  ELEVENLABS_MUNSHI_AGENT_ID: z.string().optional(),
  /** Demo: teammates' phones for the family roles. */
  DEMO_RAVI_PHONE: z.string().optional(),
  DEMO_PRIYA_PHONE: z.string().optional(),
  DEMO_GRANDCHILD_PHONE: z.string().optional(),
  /** Demo: a teammate's phone plays the neighbour (gets the "please knock once" SMS). */
  DEMO_NEIGHBOUR_PHONE: z.string().optional(),

  /** n8n (docs/n8n.md). All optional: automations run built in until these are set. */
  N8N_WEBHOOK_URL: z.string().optional(),
  N8N_SECRET: z.string().optional(),
  N8N_FAMILY_TOKEN: z.string().optional(),
  N8N_MCP_URL: z.string().optional(),
  N8N_MCP_TOKEN: z.string().optional(),
  N8N_API_URL: z.string().optional(),
  N8N_API_KEY: z.string().optional(),
  /** Vision model for prescription photos (defaults to LLM_MODEL). */
  LLM_VISION_MODEL: z.string().optional(),
  ELEVENLABS_DIGEST_VOICE_ID: z.string().optional(),
  ELEVENLABS_TTS_MODEL: z.string().default("eleven_multilingual_v2"),
  /** Digest MP3 via ElevenLabs TTS costs credits (~800 chars each). Off = browser voice on the dashboard. */
  DIGEST_AUDIO: bool.default("false"),
  /** Local files (digest MP3s) until S3 in Phase 4. */
  DATA_DIR: z.string().default(".data"),
  /** Smartwatch sync (Life Dashboard app → POST /webhooks/health): the app sends "Authorization: Bearer <token>". Unset = off. */
  HEALTH_SYNC_TOKEN: z.string().optional(),
  /** Optional: the app's HMAC signing secret (X-Signature: sha256=…). */
  HEALTH_SYNC_SECRET: z.string().optional(),
  /** Whose watch it is. */
  HEALTH_SYNC_ELDER: z.string().default("eld_lakshmi"),
  /** Weekly digest time (elder's local time). */
  DIGEST_DAY: z.coerce.number().int().min(0).max(6).default(0),
  DIGEST_TIME: z.string().default("20:00"),

  /** LLM for the post-call insight pass, starters and scam layer 2. "none" = deterministic rules only. */
  LLM_PROVIDER: z.enum(["none", "anthropic", "bedrock", "gemini", "openai"]).default("none"),
  GEMINI_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),

  /** Local scheduler (setTimeout/interval) for daily calls, reminders, callbacks, retries. Off in demo by default. */
  ENABLE_DAILY_CALLS: bool.default("false"),

  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_WEBHOOK_SECRET: z.string().default("dev-telegram-secret"),
  /** Phase 0 shortcut: chat id that receives the primary child's alerts until /start linking exists (Phase 2). */
  TELEGRAM_DEMO_CHAT_ID: z.string().optional(),

  // ---------- AWS (Phase 4) ----------
  AWS_REGION: z.string().default("ap-south-1"),
  /** Single DynamoDB table (see plan.md Section 11 · Phase 4 note). */
  DDB_TABLE: z.string().default("kaiseho_main"),
  /** Local testing only: point the SDK at dynalite / DynamoDB Local. */
  DDB_ENDPOINT: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  /** local = setTimeout timers (default); eventbridge = EventBridge Scheduler → Lambda job runner. */
  SCHEDULER: z.enum(["local", "eventbridge"]).default("local"),
  SCHEDULER_GROUP: z.string().default("kaiseho"),
  SCHEDULER_ROLE_ARN: z.string().optional(),
  JOB_RUNNER_LAMBDA_ARN: z.string().optional(),
  BEDROCK_MODEL_ID: z.string().optional(),

  TRANSCRIPT_RETENTION_HOURS: z.coerce.number().default(24),
  RETRY_MINUTES: z.coerce.number().default(15),
  TIMEZONE_DEFAULT: z.string().default("Asia/Kolkata"),
});

export type Env = z.infer<typeof EnvSchema>;

// Empty strings in .env mean "unset".
const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ""));
export const env: Env = EnvSchema.parse(raw);
