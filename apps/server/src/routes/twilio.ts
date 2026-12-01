import { Hono, type Context } from "hono";
import { env } from "../env";
import { llmTranscribe } from "../engine/llm";
import { fetchRecording, readClip, twimlSay, validTwilioSignature } from "../engine/twilio";
import { putBlob } from "../engine/storage";
import { onCallStatus, onConferenceEvent, onGather } from "../packs/kaiseho/familyLine";
import { getRepo } from "../repo";

/**
 * Twilio webhooks for the family line. Every request is checked against X-Twilio-Signature
 * (HMAC-SHA1 with our auth token over the public URL + sorted form params).
 */
export const twilioRoutes = new Hono();

async function form(c: Context): Promise<Record<string, string> | null> {
  const params = Object.fromEntries(Object.entries(await c.req.parseBody()).map(([k, v]) => [k, String(v)]));
  const u = new URL(c.req.url);
  const url = `${env.PUBLIC_BASE_URL}${u.pathname}${u.search}`;
  if (!validTwilioSignature(url, params, c.req.header("x-twilio-signature"))) return null;
  return params;
}
const xml = (c: Context, body: string) => c.body(body, 200, { "Content-Type": "text/xml" });

twilioRoutes.post("/status", async (c) => {
  const p = await form(c);
  if (!p) return c.text("forbidden", 403);
  await onCallStatus(c.req.query("b") ?? "", c.req.query("l") ?? "", p);
  return c.text("ok");
});

twilioRoutes.post("/conf", async (c) => {
  const p = await form(c);
  if (!p) return c.text("forbidden", 403);
  await onConferenceEvent(c.req.query("b") ?? "", p);
  return c.text("ok");
});

twilioRoutes.post("/gather", async (c) => {
  const p = await form(c);
  if (!p) return c.text("forbidden", 403);
  return xml(c, await onGather(c.req.query("b") ?? "", c.req.query("l") ?? "", p.Digits ?? ""));
});

/** Story calls with recording on: the audio becomes a chapter in her story book (transcribed by Gemini). */
twilioRoutes.post("/rec", async (c) => {
  const p = await form(c);
  if (!p) return c.text("forbidden", 403);
  if (p.RecordingStatus !== "completed" || !p.RecordingUrl) return c.text("ok");
  const repo = getRepo();
  const b = await repo.getBridge(c.req.query("b") ?? "");
  if (!b) return c.text("ok");
  void (async () => {
    const mp3 = await fetchRecording(p.RecordingUrl);
    if (!mp3) return;
    const key = `stories/${b.bridgeId}.mp3`;
    await putBlob(key, mp3, "audio/mpeg");
    b.recordingUrl = key;
    await repo.putBridge(b);
    const elder = await repo.getElder(b.elderId);
    const text = await llmTranscribe({ mimeType: "audio/mpeg", base64: mp3.toString("base64") }, `A grandmother telling her grandchild a story. Question: ${b.storyQuestion ?? ""}`);
    if (elder && text && text.length > 60) {
      const { saveStory } = await import("../packs/kaiseho/stories");
      const s = await saveStory(elder, { title: (b.storyQuestion ?? "A story for the grandchildren").slice(0, 60), story: text.slice(0, 2500), share_with_family: true }).catch(() => null);
      if (s && "storyId" in s) { b.storyId = String(s.storyId); await repo.putBridge(b); }
    }
  })().catch((err) => console.warn("[story recording]", (err as Error).message));
  return c.text("ok");
});

/** "A message from Amma" call: press 1 → put through to her. */
twilioRoutes.post("/relay", async (c) => {
  const p = await form(c);
  if (!p) return c.text("forbidden", 403);
  if (p.Digits !== "1") return xml(c, twimlSay("<Hangup/>"));
  const { relayConnect } = await import("../packs/kaiseho/familyLine");
  return xml(c, await relayConnect(c.req.query("e") ?? "", c.req.query("m") ?? "", p.CallSid ?? ""));
});

/** Fallback for any TwiML URL we didn't expect. */
twilioRoutes.all("/noop", (c) => xml(c, twimlSay("<Hangup/>")));

export async function clipRoute(c: Context) {
  const buf = await readClip(c.req.param("file") ?? "");
  return buf ? c.body(new Uint8Array(buf), 200, { "Content-Type": "audio/mpeg", "Cache-Control": "public, max-age=86400" }) : c.text("not found", 404);
}
