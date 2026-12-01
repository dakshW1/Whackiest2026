import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { runTool, type ToolSpec } from "../control/tiers";
import {
  callingErrand, noteShopFact, recordAnswered, recordBooked, recordCallback, recordOptOut, recordUnavailable, recordVendorRequest, recordWrongNumber,
} from "../packs/kaiseho/errands";

/**
 * /mcp/errand: the errands agent's own door (the 4th door on the same server).
 * It can only resolve the ONE errand it is calling about (status "calling"), only with
 * these outcomes. There is no tool here that pays, takes a number, or touches anything else.
 */
const base = { elder_id: z.string().describe("elder_id from your instructions"), errand_id: z.string().describe("errand_id from your instructions") };
const localIso = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);

interface DoorTool<S extends z.ZodRawShape> { description: string; shape: S; spec: ToolSpec<z.infer<z.ZodObject<S>>> }
const t = <S extends z.ZodRawShape>(x: DoorTool<S>) => x;

export const ERRAND_DOOR_TOOLS = {
  confirm_order: t({
    description: "The shop agreed: record the delivery/visit time, price and booking number. Repeat it back to them first.",
    shape: {
      ...base,
      eta_text: z.string().min(2).max(80).describe("When, in words, e.g. 'Thursday 10 AM to 1 PM'"),
      eta_local_iso: localIso.optional().describe("Start of that window, local time, YYYY-MM-DDTHH:MM"),
      price: z.number().int().min(0).max(200000).optional().describe("Total price in rupees, if they said it"),
      reference: z.string().max(20).optional().describe("Their booking/order number, if any"),
      notes: z.string().max(160).optional(),
    },
    spec: {
      name: "confirm_order", tier: "T2",
      label: (a) => `🤖 Shop confirmed: ${a.eta_text}${a.price ? ` · ₹${a.price}` : ""}`,
      run: async (a, { elder }) => {
        const e = await recordBooked(elder, a.errand_id, { etaLocalIso: a.eta_local_iso, etaText: a.eta_text, price: a.price, reference: a.reference, notes: a.notes });
        return { ok: true, booked: e.outcome?.etaSpoken, say: "Thank them warmly and end the call." };
      },
    },
  }),
  answer_question: t({
    description: "For a question errand: record the shop's answer exactly.",
    shape: { ...base, answer: z.string().min(2).max(240) },
    spec: { name: "answer_question", tier: "T1", label: (a) => `🤖 Shop answered: ${a.answer.slice(0, 60)}`, run: async (a, { elder }) => { await recordAnswered(elder, a.errand_id, a.answer); return { ok: true, say: "Thank them and end the call." }; } },
  }),
  report_callback: t({
    description: "The shop asked you to call back later (or you couldn't get past an automated menu).",
    shape: { ...base, callback_local_iso: localIso.optional().describe("When they said to call back, local time YYYY-MM-DDTHH:MM"), reason: z.string().min(2).max(160) },
    spec: { name: "report_callback", tier: "T1", label: (a) => `🤖 Shop: call back later (${a.reason.slice(0, 50)})`, run: async (a, { elder }) => { await recordCallback(elder, a.errand_id, a.callback_local_iso, a.reason); return { ok: true, say: "Say you'll call back then, thank them, end the call." }; } },
  }),
  report_unavailable: t({
    description: "They don't have it / can't do it. If they offered a different brand or strength of medicine, put it in substitute_offered: you must NOT accept it.",
    shape: { ...base, reason: z.string().min(2).max(160), substitute_offered: z.string().max(80).optional() },
    spec: { name: "report_unavailable", tier: "T1", label: (a) => `🤖 Shop: not available${a.substitute_offered ? ` (offered ${a.substitute_offered})` : ""}`, run: async (a, { elder }) => { await recordUnavailable(elder, a.errand_id, a.reason, a.substitute_offered); return { ok: true, say: "Say the family will decide and call back if needed. Thank them, end the call." }; } },
  }),
  note_vendor_request: t({
    description: "The shop needs something: a prescription at delivery, advance payment (never agree: the family decides), an address check, or other.",
    shape: { ...base, request: z.enum(["prescription_needed", "advance_payment", "address_confirm", "other"]), detail: z.string().max(160).optional() },
    spec: {
      name: "note_vendor_request", tier: "T1", label: (a) => `🤖 Shop asked: ${a.request.replace(/_/g, " ")}`,
      run: async (a, { elder }) => {
        const e = await recordVendorRequest(elder, a.errand_id, a.request, a.detail);
        return e.status === "needs_family"
          ? { ok: true, say: "Do NOT confirm the order. Say the family will sort out payment with them directly, thank them, end the call." }
          : { ok: true, say: "Noted. Carry on with the order." };
      },
    },
  }),
  note_shop_fact: t({
    description: "Write down something useful about THIS shop for next time: the name of the person who answered, their hours or delivery area, a phone-menu path (e.g. 'press 2 for refill booking'), how long delivery takes. Not about the customer. Use it before your finishing tool; it doesn't end anything.",
    shape: {
      ...base,
      contact_name: z.string().max(30).optional().describe("The name of the person you spoke to, if they said it"),
      fact: z.string().max(120).optional().describe("One short fact about the shop, in English, e.g. 'Delivers only after 11 AM'"),
      ivr: z.string().max(120).optional().describe("The phone-menu keys that reached a person, e.g. 'press 1, then 2'"),
    },
    spec: {
      name: "note_shop_fact", tier: "T1",
      label: (a) => `🧠 Learned about the shop: ${[a.contact_name && `ask for ${a.contact_name}`, a.fact, a.ivr && `menu: ${a.ivr}`].filter(Boolean).join(" · ").slice(0, 80)}`,
      run: async (a, { elder }) => { await noteShopFact(elder, a.errand_id, { contactName: a.contact_name, fact: a.fact, ivr: a.ivr }); return { ok: true, say: "Noted. Carry on." }; },
    },
  }),
  report_wrong_number: t({
    description: "This isn't the shop.",
    shape: { ...base },
    spec: { name: "report_wrong_number", tier: "T1", label: () => "🤖 Wrong number", run: async (a, { elder }) => { await recordWrongNumber(elder, a.errand_id); return { ok: true, say: "Apologise for the trouble and end the call." }; } },
  }),
  report_opt_out: t({
    description: "They asked not to be called by an AI. KaiseHo will never call them again.",
    shape: { ...base },
    spec: { name: "report_opt_out", tier: "T1", label: () => "🤖 Shop opted out of AI calls", run: async (a, { elder }) => { await recordOptOut(elder, a.errand_id); return { ok: true, say: "Apologise, say they won't get AI calls again, thank them, end the call." }; } },
  }),
};

function build(): McpServer {
  const server = new McpServer({ name: "kaiseho-errand", version: "0.1.0" }, {
    instructions: "Tools for ONE errand call to a local shop on behalf of an elderly customer. Use exactly one finishing tool (confirm_order, answer_question, report_callback, report_unavailable, report_wrong_number or report_opt_out), once, before ending the call. note_vendor_request and note_shop_fact may be used before it.",
  });
  for (const tool of Object.values(ERRAND_DOOR_TOOLS)) {
    server.registerTool(tool.spec.name, { description: tool.description, inputSchema: tool.shape },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      async (args: any) => runTool(tool.spec as any, args, { actor: "errand-agent" }));
  }
  return server;
}

/** Scope check used by every door tool: the errand must be the one being called right now. */
export { callingErrand };

export async function handleErrandMcp(req: Request): Promise<Response> {
  const server = build();
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    void transport.close().catch(() => {});
    void server.close().catch(() => {});
  }
}
