// Optional AI polish for the commit subject and the README overview. Off unless WHACK_AI=1 and a
// GEMINI_API_KEY is set. The deterministic classifier always decides the TYPE; the model may only
// reword the description. Only file paths, function names and a few changed lines are sent,
// after stripping anything that looks like a secret.
const KEY = () => process.env.GEMINI_API_KEY;
const MODEL = () => process.env.WHACK_AI_MODEL || "gemini-2.5-flash";
const SECRET = /(api[_-]?key|token|secret|password|passwd|bearer|sk-[a-z0-9]|AIza[0-9A-Za-z_-]{10,})\S*/gi;

export const aiEnabled = () => process.env.WHACK_AI === "1" && Boolean(KEY());

export async function gemini(prompt, { maxTokens = 120, timeoutMs = 6000 } = {}) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL()}:generateContent?key=${KEY()}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens } }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`gemini ${res.status}`);
  const j = await res.json();
  return (j.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
}

/** A better description for the subject line, keeping the classifier's prefix. */
export async function refine(a) {
  if (!aiEnabled()) return a.message.subject;
  const [prefix] = a.message.subject.split(":");
  const facts = a.files.slice(0, 20).map((f) => `${f.status} ${f.path} (+${f.added} -${f.deleted})${f.why.length ? ` [${f.why.slice(0, 2).join("; ")}]` : ""}`).join("\n").replace(SECRET, "[redacted]");
  const text = await gemini(
    `Write the description part of a git commit subject, imperative mood, lowercase, no trailing period, at most 60 characters. ` +
    `The commit type is "${prefix}". Reply with the description only.\nDraft: ${a.message.subject.slice(prefix.length + 2)}\nChanged files:\n${facts}`,
  );
  const desc = text.split("\n")[0].replace(/^["'`]|["'`.]$/g, "").replace(new RegExp(`^${prefix}:\\s*`), "").trim();
  return desc && desc.length <= 72 ? `${prefix}: ${desc.charAt(0).toLowerCase()}${desc.slice(1)}` : a.message.subject;
}
