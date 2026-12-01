import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { z } from "zod";
import { env } from "../env";

/**
 * One interface for every LLM job (plan.md Section 14): strict-JSON in, zod-validated out.
 * Providers: "anthropic" (Messages API) now; "bedrock" in Phase 4. With LLM_PROVIDER=none,
 * callers fall back to deterministic rules, so the demo never depends on an API key.
 * On a parse failure we retry once, then return null (callers degrade gracefully).
 */
/** Circuit breaker: when the provider says the quota is used up, skip AI for a while so rules answer instantly. */
let coolUntil = 0;
export function llmCoolingDown(): boolean { return Date.now() < coolUntil; }
function tripBreaker(err: Error): void {
  if (/LLM 429/.test(err.message) && /quota|RESOURCE_EXHAUSTED|rate/i.test(err.message)) {
    coolUntil = Date.now() + 10 * 60_000;
    console.warn("[llm] quota exhausted: using rules for the next 10 minutes");
  }
}

export function llmEnabled(): boolean {
  if (llmCoolingDown()) return false;
  if (env.LLM_PROVIDER === "anthropic") return Boolean(env.ANTHROPIC_API_KEY);
  if (env.LLM_PROVIDER === "bedrock") return Boolean(env.BEDROCK_MODEL_ID);
  if (env.LLM_PROVIDER === "gemini") return Boolean(env.GEMINI_API_KEY);
  return false;
}

let bedrock: BedrockRuntimeClient | undefined;
/** AWS Bedrock (Converse API): the model runs inside AWS, so call data stays in our cloud account. */
async function callBedrock(system: string, user: string, timeoutMs: number): Promise<string> {
  bedrock ??= new BedrockRuntimeClient({ region: env.AWS_REGION });
  const r = await bedrock.send(
    new ConverseCommand({
      modelId: env.BEDROCK_MODEL_ID!,
      system: [{ text: system }],
      messages: [{ role: "user", content: [{ text: user }] }],
      inferenceConfig: { maxTokens: 1500, temperature: 0.2 },
    }),
    { abortSignal: AbortSignal.timeout(timeoutMs) },
  );
  return (r.output?.message?.content ?? []).map((c) => ("text" in c ? c.text : "")).join("");
}

/** Google Gemini (generateContent). JSON mode keeps replies machine-readable. */
/**
 * Busy, rate-limited or missing models (503/429/500/404) fall through to the next one.
 * Free-tier quotas are counted per model ("GenerateRequestsPerDayPerProjectPerModel"), so when one model's
 * daily quota is spent, the next model usually still works. A spent model is skipped until Google's retryDelay.
 */
const GEMINI_FALLBACKS = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-3-flash-preview"];
const spentUntil = new Map<string, number>();
/** Models whose quota is used up right now (for the health check and logs). */
export function geminiSpentModels(): string[] { return [...spentUntil].filter(([, t]) => t > Date.now()).map(([m]) => m); }
async function callGemini(system: string, user: string, timeoutMs: number, image?: ImageInput, model?: string): Promise<string> {
  const models = [...new Set([model ?? env.LLM_MODEL ?? GEMINI_FALLBACKS[0], ...GEMINI_FALLBACKS])].filter((m) => (spentUntil.get(m) ?? 0) <= Date.now());
  const deadline = Date.now() + timeoutMs;
  let lastErr: Error = new Error("LLM 429: quota used up on every Gemini model");
  let quotaOnly = true;
  for (const m of models) {
    const left = deadline - Date.now();
    if (left < 300) break;
    try {
      return await callGeminiModel(m, system, user, left, image);
    } catch (err) {
      lastErr = err as Error;
      const quota = /LLM 429/.test(lastErr.message) && /quota|RESOURCE_EXHAUSTED/i.test(lastErr.message);
      if (!quota) quotaOnly = false;
      if (!/LLM (503|429|500|404)/.test(lastErr.message)) throw lastErr;
      console.warn(`[llm] ${m} ${quota ? "quota used up" : "unavailable"}, trying the next model`);
    }
  }
  if (quotaOnly) tripBreaker(lastErr); // every model is out of quota: let the rules answer for a while
  throw lastErr;
}

async function callGeminiModel(m: string, system: string, user: string, timeoutMs: number, image?: ImageInput): Promise<string> {
  const parts: Record<string, unknown>[] = image ? [{ inline_data: { mime_type: image.mediaType, data: image.base64 } }, { text: user }] : [{ text: user }];
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": env.GEMINI_API_KEY!, "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts }],
      generationConfig: { responseMimeType: "application/json", temperature: image ? 0 : 0.2, maxOutputTokens: 4096 },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const text = await res.text();
    if (res.status === 429 && /quota|RESOURCE_EXHAUSTED/i.test(text)) {
      // Daily quota: skip this model until Google says it resets (fallback 10 min for per-minute limits).
      const secs = Number(text.match(/"retryDelay":s*"(d+)(?:.d+)?s"/)?.[1] ?? 600);
      spentUntil.set(m, Date.now() + Math.max(60, secs) * 1000);
    }
    throw new Error(`LLM ${res.status} (${m}): ${text.slice(0, 200)}`);
  }
  const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return (body.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
}

async function callAnthropic(system: string, user: string, timeoutMs: number): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": env.ANTHROPIC_API_KEY!,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: env.LLM_MODEL ?? "claude-haiku-5-5",
      max_tokens: 1500,
      system,
      messages: [{ role: "user", content: user }],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { content: { type: string; text?: string }[] };
  return body.content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
}

/** Some models write null for "not present"; our schemas treat missing as optional. */
function stripNulls(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripNulls);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null).map(([k, x]) => [k, stripNulls(x)]));
  return v;
}

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("no JSON object in reply");
  return JSON.parse(text.slice(start, end + 1));
}

export async function llmJson<T>(opts: {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  timeoutMs?: number;
}): Promise<T | null> {
  if (!llmEnabled()) return null;
  const system = `${opts.system}\nReply with ONE JSON object only. No prose, no code fences.`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const call = env.LLM_PROVIDER === "bedrock" ? callBedrock : env.LLM_PROVIDER === "gemini" ? callGemini : callAnthropic;
      const text = await call(system, opts.user, opts.timeoutMs ?? 20000);
      const parsed = opts.schema.safeParse(stripNulls(extractJson(text)));
      if (parsed.success) return parsed.data;
      console.warn("[llm] schema mismatch", parsed.error.issues.slice(0, 3));
    } catch (err) {
      console.warn("[llm]", (err as Error).message);
      if ((err as Error).name === "TimeoutError") return null;
    }
  }
  return null;
}

// ---------- audio (grandchildren's voice notes) ----------
/** Speech → text with Gemini (audio inline). Null when the provider isn't Gemini or the call fails. */
export async function llmTranscribe(audio: { mimeType: string; base64: string }, hint = ""): Promise<string | null> {
  if (env.LLM_PROVIDER !== "gemini" || !env.GEMINI_API_KEY || llmCoolingDown()) return null;
  try {
    const out = await callGemini(
      "Transcribe this short family voice message exactly as spoken. If it is in Hindi or Kannada, transcribe in that script and add an English translation after ' / '. Reply with JSON {\"text\": string}.",
      hint || "Transcribe.", 30000, { mediaType: audio.mimeType as ImageInput["mediaType"], base64: audio.base64 },
    );
    const parsed = extractJson(out) as { text?: string } | null;
    return parsed?.text?.trim() || null;
  } catch (err) {
    console.warn("[llm audio]", (err as Error).message);
    return null;
  }
}

// ---------- vision (prescription photos, plan.md P2-2) ----------
export type ImageInput = { mediaType: "image/jpeg" | "image/png" | "image/webp"; base64: string };

async function visionAnthropic(system: string, user: string, img: ImageInput, timeoutMs: number): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: env.LLM_VISION_MODEL ?? env.LLM_MODEL ?? "claude-sonnet-5-5",
      max_tokens: 2000,
      system,
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: img.mediaType, data: img.base64 } },
        { type: "text", text: user },
      ] }],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { content: { type: string; text?: string }[] };
  return body.content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
}

async function visionBedrock(system: string, user: string, img: ImageInput, timeoutMs: number): Promise<string> {
  bedrock ??= new BedrockRuntimeClient({ region: env.AWS_REGION });
  const format = img.mediaType.split("/")[1] as "jpeg" | "png" | "webp";
  const r = await bedrock.send(
    new ConverseCommand({
      modelId: env.LLM_VISION_MODEL ?? env.BEDROCK_MODEL_ID!,
      system: [{ text: system }],
      messages: [{ role: "user", content: [{ image: { format, source: { bytes: Buffer.from(img.base64, "base64") } } }, { text: user }] }],
      inferenceConfig: { maxTokens: 2000, temperature: 0 },
    }),
    { abortSignal: AbortSignal.timeout(timeoutMs) },
  );
  return (r.output?.message?.content ?? []).map((c) => ("text" in c ? c.text : "")).join("");
}

/** Image + instructions → zod-validated JSON. Returns null when no LLM is configured or the reply is unusable. */
export async function llmVisionJson<T>(opts: { system: string; user: string; image: ImageInput; schema: z.ZodType<T>; timeoutMs?: number }): Promise<T | null> {
  if (!llmEnabled()) return null;
  const system = `${opts.system}\nReply with ONE JSON object only. No prose, no code fences.`;
  const call = env.LLM_PROVIDER === "bedrock" ? visionBedrock : env.LLM_PROVIDER === "gemini"
    ? (s: string, u: string, img: ImageInput, t: number) => callGemini(s, u, t, img, env.LLM_VISION_MODEL)
    : visionAnthropic;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const parsed = opts.schema.safeParse(stripNulls(extractJson(await call(system, opts.user, opts.image, opts.timeoutMs ?? 45000))));
      if (parsed.success) return parsed.data;
      console.warn("[llm vision] schema mismatch", parsed.error.issues.slice(0, 3));
    } catch (err) {
      console.warn("[llm vision]", (err as Error).message);
      if ((err as Error).name === "TimeoutError") return null;
    }
  }
  return null;
}
