import { afterAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { env } from "../src/env";
import { geminiSpentModels, llmCoolingDown, llmVisionJson } from "../src/engine/llm";

/**
 * Gemini's free tier counts quota per model ("GenerateRequestsPerDayPerProjectPerModel"). When one model's daily
 * quota is spent, the next model must still be tried, and the spent one skipped until Google's retryDelay.
 */
const saved = { provider: env.LLM_PROVIDER, key: env.GEMINI_API_KEY, model: env.LLM_MODEL };
const e = env as { LLM_PROVIDER?: string; GEMINI_API_KEY?: string; LLM_MODEL?: string };
e.LLM_PROVIDER = "gemini"; e.GEMINI_API_KEY = "test-key"; e.LLM_MODEL = "gemini-2.5-flash";
afterAll(() => { e.LLM_PROVIDER = saved.provider; e.GEMINI_API_KEY = saved.key; e.LLM_MODEL = saved.model; vi.unstubAllGlobals(); });

const quota429 = () => new Response(JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "You exceeded your current quota", details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier", quotaValue: "20" }] }, { retryDelay: "51415s" }] } }), { status: 429 });
const answer = (json: object) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(json) }] } }] }), { status: 200 });

describe("Gemini per-model quota fallback", () => {
  it("a spent model falls through to the next one, and is skipped afterwards", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const model = decodeURIComponent(String(url).match(/models\/([^:]+):/)![1]);
      calls.push(model);
      return model === "gemini-2.5-flash" ? quota429() : answer({ medicines: ["Metformin"] });
    }));
    const img = { mediaType: "image/png" as const, base64: "AAAA" };
    const schema = z.object({ medicines: z.array(z.string()) });

    expect(await llmVisionJson({ system: "s", user: "u", image: img, schema })).toEqual({ medicines: ["Metformin"] });
    expect(calls).toEqual(["gemini-2.5-flash", "gemini-2.5-flash-lite"]);
    expect(geminiSpentModels()).toContain("gemini-2.5-flash");
    expect(llmCoolingDown()).toBe(false); // one model out of quota is not "AI is down"

    calls.length = 0;
    await llmVisionJson({ system: "s", user: "u", image: img, schema });
    expect(calls).toEqual(["gemini-2.5-flash-lite"]); // the spent model isn't asked again
  });
});
