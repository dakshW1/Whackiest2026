import { escapeHtml as esc } from "../../engine/notify/telegram";

/**
 * KaiseHo's Telegram design kit. Every message has the same shape, so a busy child can read it
 * in two seconds on a phone:
 *
 *   🩺 Title in bold
 *   subtitle · who · when            (italic, grey)
 *   ───────────────
 *   label   value                    (rows)
 *   ❝ a quote, when there is one ❞   (blockquote)
 *   one short note on what to do     (italic)
 *
 * Everything passed as plain text is escaped here; pass `raw` html only for trusted fragments.
 */
export const DIV = "───────────────";

export interface CardInput {
  icon: string;
  title: string;
  sub?: string;
  /** Pre-rendered html lines (use rows(), section(), bullets()). */
  body?: string | string[];
  quote?: string;
  /** Collapsed by default (Telegram expandable quote), for long details. */
  details?: string;
  note?: string;
  /** Loud = urgent/emergency banner line above the title. */
  banner?: string;
}

export function card(c: CardInput): string {
  const L: string[] = [];
  if (c.banner) L.push(`<b>${esc(c.banner)}</b>`);
  L.push(`${c.icon} <b>${esc(c.title)}</b>`);
  if (c.sub) L.push(`<i>${esc(c.sub)}</i>`);
  const body = Array.isArray(c.body) ? c.body.filter(Boolean).join("\n") : c.body;
  if (body) L.push(DIV, body);
  if (c.quote) L.push(`<blockquote>${esc(c.quote.trim())}</blockquote>`);
  if (c.details) L.push(`<blockquote expandable>${esc(c.details.trim())}</blockquote>`);
  if (c.note) L.push(`<i>${esc(c.note)}</i>`);
  return L.join("\n");
}

/** Label/value rows: "<b>Mood</b>  ●●●●○ good". Values are escaped. */
export function rows(pairs: [string, string | undefined | null][]): string {
  return pairs.filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => `<b>${esc(k)}</b>  ${esc(String(v))}`).join("\n");
}

export function bullets(items: string[], mark = "•"): string {
  return items.filter(Boolean).map((t) => `${mark} ${esc(t)}`).join("\n");
}

export function section(title: string, lines: string[]): string {
  const xs = lines.filter(Boolean);
  return xs.length ? `\n<b>${esc(title)}</b>\n${xs.join("\n")}` : "";
}

export const STATUS_DOT: Record<string, string> = {
  queued: "⚪", ringing: "🟡", answered: "🟢", joined: "🟢", pressed1: "🟢", pressed2: "🟢",
  declined: "🔴", no_answer: "🔴", busy: "🔴", failed: "🔴", left: "⚪", completed: "⚪", cancelled: "⚪",
};
export const statusDot = (s: string) => STATUS_DOT[s] ?? "⚪";

export const dots = (n: number, of = 5) => "●".repeat(Math.max(0, Math.min(of, n))) + "○".repeat(Math.max(0, of - n));
export const rupees = (n?: number) => (n === undefined || n === null ? "" : `₹${Math.round(n).toLocaleString("en-IN")}`);

/** The persistent menu under the chat box: the six things families do every day. */
export function mainMenu(n: string) {
  return {
    keyboard: [
      [{ text: "☀️ Today" }, { text: `📞 Call ${n}` }, { text: "🤝 Connect me" }],
      [{ text: "🛒 List" }, { text: "🧾 Bills" }, { text: "🧹 Hisaab" }],
      [{ text: "👨‍👩‍👧 Family call" }, { text: "⚙️ Automations" }, { text: "❓ Help" }],
    ],
    resize_keyboard: true,
    is_persistent: true,
    input_field_placeholder: `Message for ${n}, or forward a bill…`,
  };
}

/** Reply-keyboard text → command. */
export function menuCommand(text: string): string | undefined {
  const t = text.trim();
  if (t === "☀️ Today") return "today";
  if (/^📞 Call /.test(t)) return "call";
  if (t === "🤝 Connect me") return "connect";
  if (t === "🛒 List") return "needs";
  if (t === "🧾 Bills") return "bills";
  if (t === "🧹 Hisaab") return "hisaab";
  if (t === "👨‍👩‍👧 Family call") return "familycall";
  if (t === "⚙️ Automations") return "auto";
  if (t === "❓ Help") return "help";
  return undefined;
}
