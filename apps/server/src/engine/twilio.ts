import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../env";
import { isPlaceholderPhone } from "./calls";
import { getBlob, putBlob } from "./storage";

/**
 * Twilio Programmable Voice, used directly (not through ElevenLabs) for the family line:
 * bridges (Amma ↔ Ravi), group calls (the Sunday family call, Dadi ki Kahani), the emergency
 * "ring everyone, press 1" race and taking over a live call. Deterministic, cheap, no LLM.
 * "simulated" whenever Twilio isn't configured, the number is a placeholder, or in tests.
 */
export const twilioReady = () => Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_PHONE_NUMBER) && !process.env.VITEST;

const api = (path: string) => `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}${path}`;
const auth = () => `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64")}`;

async function post(path: string, form: Record<string, string>): Promise<Record<string, unknown>> {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(form)) body.append(k, v);
  const res = await fetch(api(path), { method: "POST", headers: { Authorization: auth(), "Content-Type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(10000) });
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(`twilio ${res.status}: ${String(j.message ?? "").slice(0, 160)}`);
  return j;
}

export type CallResult = { status: "calling" | "simulated" | "failed"; sid?: string; error?: string };

/** Places a call that runs the given TwiML. statusCallback gets ringing/answered/completed. */
export async function createCall(opts: { to?: string; twiml: string; statusCallback?: string; timeoutSec?: number }): Promise<CallResult> {
  if (!twilioReady() || isPlaceholderPhone(opts.to)) return { status: "simulated", sid: `SIM${randomBytes(8).toString("hex")}` };
  try {
    const form: Record<string, string> = { To: opts.to!, From: env.TWILIO_PHONE_NUMBER!, Twiml: opts.twiml, Timeout: String(opts.timeoutSec ?? 30) };
    if (opts.statusCallback) { form.StatusCallback = opts.statusCallback; form.StatusCallbackMethod = "POST"; }
    const body = new URLSearchParams(form);
    if (opts.statusCallback) for (const e of ["initiated", "ringing", "answered", "completed"]) body.append("StatusCallbackEvent", e);
    const res = await fetch(api("/Calls.json"), { method: "POST", headers: { Authorization: auth(), "Content-Type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(10000) });
    const j = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
    if (!res.ok) return { status: "failed", error: String(j.message ?? res.status).slice(0, 160) };
    return { status: "calling", sid: j.sid };
  } catch (err) {
    return { status: "failed", error: (err as Error).message.slice(0, 160) };
  }
}

/** Replaces what a live call is doing (e.g. move Amma's AI call into a conference with Ravi). */
export async function redirectCall(sid: string, twiml: string): Promise<boolean> {
  if (!twilioReady() || sid.startsWith("SIM")) return true;
  try { await post(`/Calls/${sid}.json`, { Twiml: twiml }); return true; } catch (err) { console.warn("[twilio] redirect", (err as Error).message); return false; }
}

export async function hangup(sid?: string): Promise<void> {
  if (!sid || !twilioReady() || sid.startsWith("SIM")) return;
  await post(`/Calls/${sid}.json`, { Status: "completed" }).catch((err) => console.warn("[twilio] hangup", (err as Error).message));
}

/** Starts recording a conference (story calls), when the family switched it on and both agreed. */
export async function fetchRecording(url: string): Promise<Buffer | null> {
  if (!twilioReady()) return null;
  try {
    const res = await fetch(`${url}.mp3`, { headers: { Authorization: auth() }, signal: AbortSignal.timeout(30000) });
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  } catch { return null; }
}

// ---------------------------------------------------------------- webhook signature

/** X-Twilio-Signature: base64(HMAC-SHA1(authToken, url + sorted(key+value))). */
export function twilioSignature(url: string, params: Record<string, string>, token = env.TWILIO_AUTH_TOKEN ?? ""): string {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  return createHmac("sha1", token).update(Buffer.from(data, "utf-8")).digest("base64");
}
export function validTwilioSignature(url: string, params: Record<string, string>, signature: string | undefined, token = env.TWILIO_AUTH_TOKEN ?? ""): boolean {
  if (!token || !signature) return false;
  const a = Buffer.from(twilioSignature(url, params, token)), b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------------------------------------------------------------- TwiML

const x = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** One spoken line: an ElevenLabs clip when we have it (same KaiseHo voice), else Twilio's Indian-English voice. */
export function speak(line: { text: string; clipUrl?: string; lang?: string }): string {
  if (line.clipUrl) return `<Play>${x(line.clipUrl)}</Play>`;
  const hindi = line.lang === "hi";
  return `<Say voice="${hindi ? "Polly.Aditi" : "Polly.Raveena"}" language="${hindi ? "hi-IN" : "en-IN"}">${x(line.text)}</Say>`;
}

export function conferenceTwiml(opts: { name: string; intro?: string; endOnExit?: boolean; startOnEnter?: boolean; statusCallback?: string; record?: boolean; recordingCallback?: string; muted?: boolean; waitText?: string }): string {
  const attrs = [
    `startConferenceOnEnter="${opts.startOnEnter === false ? "false" : "true"}"`,
    `endConferenceOnExit="${opts.endOnExit ? "true" : "false"}"`,
    `beep="false"`,
    opts.muted ? `muted="true"` : "",
    opts.statusCallback ? `statusCallback="${x(opts.statusCallback)}" statusCallbackEvent="start end join leave" statusCallbackMethod="POST"` : "",
    opts.record ? `record="record-from-start"${opts.recordingCallback ? ` recordingStatusCallback="${x(opts.recordingCallback)}"` : ""}` : "",
    `waitUrl=""`,
  ].filter(Boolean).join(" ");
  return `<Response>${opts.intro ?? ""}<Dial timeLimit="3600"><Conference ${attrs}>${x(opts.name)}</Conference></Dial></Response>`;
}

/** "Press 1 / press 2" menu that posts the digit to our action URL, repeated once. */
export function gatherTwiml(opts: { prompt: string; action: string; repeat?: boolean }): string {
  const g = `<Gather numDigits="1" timeout="8" action="${x(opts.action)}" method="POST">${opts.prompt}</Gather>`;
  return `<Response><Pause length="1"/>${g}${opts.repeat === false ? "" : g}<Say voice="Polly.Raveena" language="en-IN">No key pressed. Goodbye.</Say></Response>`;
}

export const twimlSay = (inner: string) => `<Response>${inner}</Response>`;

// ---------------------------------------------------------------- KaiseHo voice clips (ElevenLabs TTS, cached)

const clipCache = new Map<string, string>();

/** A short line in KaiseHo's voice, stored once and served from /media/clips (public, unguessable name). */
export async function clip(text: string): Promise<string | undefined> {
  if (!env.ELEVENLABS_API_KEY || !env.ELEVENLABS_DIGEST_VOICE_ID || process.env.VITEST) return undefined;
  const key = createHmac("sha256", env.INTERNAL_TOKEN).update(text).digest("hex").slice(0, 24);
  if (clipCache.has(key)) return clipCache.get(key);
  try {
    if (!(await getBlob(`clips/${key}.mp3`))) {
      const res = await fetch(`${env.ELEVENLABS_API_BASE}/v1/text-to-speech/${env.ELEVENLABS_DIGEST_VOICE_ID}?output_format=mp3_22050_32`, {
        method: "POST", headers: { "xi-api-key": env.ELEVENLABS_API_KEY, "Content-Type": "application/json", Accept: "audio/mpeg" },
        body: JSON.stringify({ text: text.slice(0, 600), model_id: "eleven_flash_v2_5" }), signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) return undefined;
      await putBlob(`clips/${key}.mp3`, Buffer.from(await res.arrayBuffer()), "audio/mpeg");
    }
    const url = `${env.PUBLIC_BASE_URL}/media/clips/${key}.mp3`;
    clipCache.set(key, url);
    return url;
  } catch { return undefined; }
}

export async function readClip(file: string): Promise<Buffer | null> {
  return /^[a-f0-9]{24}\.mp3$/.test(file) ? getBlob(`clips/${file}`) : null;
}

/** speak() with a clip when available. */
export async function line(text: string, lang?: string): Promise<string> {
  return speak({ text, clipUrl: await clip(text), lang });
}

export const maskPhone = (p?: string) => (p ? `${p.slice(0, 3)}••••${p.slice(-4)}` : "—");
