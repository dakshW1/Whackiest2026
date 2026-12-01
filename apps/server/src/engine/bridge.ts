import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../env";

/**
 * The n8n event bridge (docs/n8n.md §6.1). Every automation event is also offered to the
 * family's n8n workflows: a signed POST to N8N_WEBHOOK_URL. Off (no network at all) until
 * N8N_WEBHOOK_URL and N8N_SECRET are set. Never blocks the caller: fire and forget, 4 s timeout,
 * two retries. Payloads are already filtered to each automation's "shares" allow-list.
 */
export interface BridgeEvent {
  v: 1;
  id: string; // idempotency key for n8n's "Remove Duplicates"
  type: string;
  ts: string;
  familyId: string;
  elderId: string;
  elderFirstName: string;
  tz: string;
  automations: string[];
  test?: boolean;
  data: Record<string, unknown>;
}

export const bridgeReady = () => Boolean(env.N8N_WEBHOOK_URL && env.N8N_SECRET);

export function signBridge(body: string, ts: number, secret = env.N8N_SECRET ?? ""): string {
  return `sha256=${createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex")}`;
}

/** What n8n's Crypto node does; exported so tests (and a future inbound callback) use the same check. */
export function verifyBridge(body: string, ts: number, signature: string, secret = env.N8N_SECRET ?? "", now = Date.now()): boolean {
  if (Math.abs(now / 1000 - ts) > 300) return false;
  const want = Buffer.from(signBridge(body, ts, secret));
  const got = Buffer.from(signature);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Tests read this instead of the network. */
export const bridgeLog: BridgeEvent[] = [];

export function sendBridgeEvent(evt: BridgeEvent): void {
  bridgeLog.push(evt);
  if (bridgeLog.length > 200) bridgeLog.shift();
  if (!bridgeReady() || process.env.VITEST) return;
  const body = JSON.stringify(evt);
  const attempt = async (n: number): Promise<void> => {
    const ts = Math.floor(Date.now() / 1000);
    try {
      const res = await fetch(env.N8N_WEBHOOK_URL!, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-EkCall-Timestamp": String(ts), "X-EkCall-Signature": signBridge(body, ts) },
        body, signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) throw new Error(`n8n ${res.status}`);
    } catch (err) {
      if (n < 2) setTimeout(() => void attempt(n + 1), n === 0 ? 60_000 : 300_000).unref?.();
      else console.warn("[bridge] dropped", evt.type, (err as Error).message);
    }
  };
  void attempt(0);
}
