import { env } from "../env";
import { isPlaceholderPhone } from "./calls";

/**
 * Plain SMS through Twilio's REST API (no SDK). Used by automations that reach someone outside
 * the family app (the neighbour). "simulated" when Twilio isn't configured or the number is a
 * placeholder, so demos and tests never text a real person by accident.
 * Trial accounts can only text verified numbers and prefix "Sent from your Twilio trial account".
 */
export type SmsResult = { status: "sent" | "simulated" | "failed"; sid?: string; error?: string };

export function smsReady(): boolean {
  return Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_PHONE_NUMBER);
}

export async function sendSms(to: string | undefined, body: string): Promise<SmsResult> {
  if (!smsReady() || isPlaceholderPhone(to) || process.env.VITEST) return { status: "simulated" };
  try {
    const auth = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64");
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ To: to!, From: env.TWILIO_PHONE_NUMBER!, Body: body.slice(0, 320) }),
      signal: AbortSignal.timeout(8000),
    });
    const j = (await res.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
    if (!res.ok) return { status: "failed", error: `${j.code ?? res.status}: ${(j.message ?? "").slice(0, 120)}` };
    return { status: "sent", sid: j.sid };
  } catch (err) {
    return { status: "failed", error: (err as Error).message.slice(0, 120) };
  }
}
