// wHACKiest commit classifier: reads staged changes, scores them against the nine wHACKiest
// commit types, and writes a "<prefix>: <description>" message from what actually changed.
// No dependencies; works in any git repository (Node 18+).
import { execFileSync } from "node:child_process";

export const TYPES = {
  whack: "New features",
  unbreak: "Bug fixes",
  polish: "UI/UX improvements",
  brainwave: "AI/ML implementations",
  experiment: "Experiments and prototypes",
  blueprint: "Architecture and refactoring",
  scribble: "Documentation",
  tune: "Performance improvements",
  checkpoint: "Testing and validation",
};
export const PREFIXES = Object.keys(TYPES);
export const MESSAGE_RE = new RegExp(`^(${PREFIXES.join("|")}): \\S.{2,}`);
/** Messages git (or the developer) writes that are exempt from the convention. */
export const EXEMPT_RE = /^(Merge |Revert "|fixup! |squash! |amend! )/;

const git = (args, opts = {}) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"], ...opts });

// ---------------------------------------------------------------- reading changes

/** Parses `git diff` output (numstat + unified patch) into per-file changes. */
export function parseDiff({ nameStatus, numstat, patch }) {
  const files = new Map();
  for (const line of nameStatus.split("\n").filter(Boolean)) {
    const [st, a, b] = line.split("\t");
    const path = b ?? a;
    files.set(path, { path, oldPath: b ? a : undefined, status: st[0], added: 0, deleted: 0, addedLines: [], removedLines: [] });
  }
  for (const line of numstat.split("\n").filter(Boolean)) {
    const [add, del, ...rest] = line.split("\t");
    let p = rest.join("\t");
    const m = p.match(/^(.*)\{(.*) => (.*)\}(.*)$/); // renames: dir/{old => new}/x
    if (m) p = `${m[1]}${m[3]}${m[4]}`.replace(/\/\//g, "/");
    else if (p.includes(" => ")) p = p.split(" => ")[1];
    const f = files.get(p);
    if (f) { f.added = add === "-" ? 0 : Number(add); f.deleted = del === "-" ? 0 : Number(del); f.binary = add === "-"; }
  }
  let cur;
  for (const line of patch.split("\n")) {
    if (line.startsWith("+++ ")) { const p = line.slice(4).replace(/^b\//, ""); cur = files.get(p); continue; }
    if (line.startsWith("--- ") || line.startsWith("diff --git")) continue;
    if (!cur) continue;
    if (line.startsWith("+") && cur.addedLines.length < 400) cur.addedLines.push(line.slice(1));
    else if (line.startsWith("-") && cur.removedLines.length < 400) cur.removedLines.push(line.slice(1));
  }
  return [...files.values()];
}

/** The staged changes of the current repository. */
export function stagedChanges() {
  const args = ["diff", "--cached", "-M", "--no-color"];
  return parseDiff({
    nameStatus: git([...args, "--name-status"]),
    numstat: git([...args, "--numstat"]),
    patch: git([...args, "-U0", "--no-ext-diff"]).slice(0, 2_000_000),
  });
}

/** The changes of one existing commit (used by `whack history`). */
export function commitChanges(sha) {
  const args = ["show", "-M", "--no-color", "--format=", sha];
  return parseDiff({ nameStatus: git([...args, "--name-status"]), numstat: git([...args, "--numstat"]), patch: git([...args, "-U0"]).slice(0, 2_000_000) });
}

export function currentBranch() {
  try { return git(["rev-parse", "--abbrev-ref", "HEAD"]).trim(); } catch { return ""; }
}

// ---------------------------------------------------------------- signals

const RX = {
  doc: /(\.(md|mdx|rst|adoc|txt)$)|(^|\/)(docs?|documentation|wiki)\/|(^|\/)(README|CHANGELOG|CONTRIBUTING|LICENSE|CODE_OF_CONDUCT)(\.|$)/i,
  prompt: /(\.prompt\.(md|txt)$)|(^|\/)prompts?\//i,
  test: /(^|\/)(test|tests|__tests__|spec|specs|e2e|cypress|playwright)\/|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$|(^|\/)conftest\.py$/i,
  style: /\.(css|scss|sass|less|styl)$|(^|\/)tailwind\.config|(^|\/)(theme|styles?)\//i,
  ui: /(^|\/)(components?|ui|views?|layouts?|pages|screens|widgets)\/|(^|\/)app\/.*(page|layout)\.[jt]sx?$|\.(tsx|jsx|vue|svelte|astro)$/i,
  asset: /\.(svg|png|jpe?g|gif|webp|ico|woff2?|ttf)$/i,
  ai: /(^|\/)(llm|ai|ml|models?|agents?|prompts?|embeddings?|rag|inference|training|datasets?|notebooks?|nlp|vision)(\/|[._-])|\.ipynb$|(^|\/)(requirements\.txt|environment\.ya?ml)$/i,
  experiment: /(^|\/)(experiments?|playground|sandbox|prototypes?|poc|spikes?|scratch|labs?)(\/|[._-])/i,
  config: /(^|\/)(package\.json|pnpm-workspace\.yaml|tsconfig[^/]*\.json|vite\.config|next\.config|webpack\.config|babel\.config|eslint|\.prettierrc|Dockerfile|docker-compose|Makefile|Cargo\.toml|go\.mod|pyproject\.toml|setup\.cfg)|(^|\/)(infra|deploy|\.github\/workflows|helm|k8s|terraform)\//i,
  lock: /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|poetry\.lock|Cargo\.lock|go\.sum)$/i,
};
const KW = {
  ai: /\b(openai|anthropic|claude|gemini|generativeai|langchain|llama|ollama|mistral|transformers|torch|tensorflow|keras|sklearn|scikit|huggingface|embedding|embeddings|vector|tokenizer|prompt|temperature|top_p|inference|fine-?tune|elevenlabs|whisper|llm|model_id|classifier|dataset|epoch)\b/i,
  perf: /\b(cache[ds]?|caching|memo(i[sz]e)?|useMemo|useCallback|debounce|throttle|lazy|prefetch|preload|batch(ed|ing)?|index(es|ed)?|concurrency|Promise\.all|worker|pool|perf(ormance)?|optimi[sz]e[ds]?|latency|throughput|faster|O\(n\)|virtuali[sz]e)\b/i,
  fix: /\b(fix(e[sd])?|bug|issue|regression|null|undefined|NaN|guard|edge[- ]case|off[- ]by[- ]one|race|crash(es)?|leak|broken|wrong|incorrect|fallback|retry|timeout|sanitize|escape)\b|\?\.|\?\?|if \(!|catch\s*\(|except\s|\|\| \[\]/,
  feature: /^\s*(export\s+(default\s+)?(async\s+)?(function|const|class|interface|type)\s+\w+|(app|router|api|server)\.(get|post|put|patch|delete|route|all)\(|def [a-z_]\w*\(|func \w+\(|pub fn \w+|@app\.(get|post|route))/,
  experiment: /\b(experiment(al)?|prototype|poc|spike|try(ing)? out|playground|draft)\b/i,
  refactor: /\b(refactor|rename|extract(ed)?|split|move[ds]?|restructur|decouple|abstraction|interface|module|layer)\b/i,
};

const churn = (f) => Math.max(1, f.added + f.deleted);
const isCode = (p) => /\.(m?[jt]sx?|py|go|rs|java|kt|rb|php|cs|swift|c|cc|cpp|h|vue|svelte)$/i.test(p);
const count = (lines, re) => lines.reduce((n, l) => n + (re.test(l) ? 1 : 0), 0);

/** Points per type for one file, and the reasons behind them. */
export function scoreFile(f) {
  const s = Object.fromEntries(PREFIXES.map((p) => [p, 0]));
  const why = [];
  const c = churn(f);
  const p = f.path;
  const add = (type, pts, reason) => { if (pts > 0) { s[type] += pts; if (reason) why.push(`${type}: ${reason}`); } };
  if (RX.lock.test(p)) { add("blueprint", 0.2, "lockfile"); return { s, why, kind: "lock" }; }

  if (RX.prompt.test(p)) { add("brainwave", c * 1.2, "prompt file"); return { s, why, kind: "ai" }; }
  if (RX.test.test(p)) { add("checkpoint", c * 1.2, "test file"); return { s, why, kind: "test" }; }
  if (RX.doc.test(p)) { add("scribble", c * 1.2, "documentation"); return { s, why, kind: "doc" }; }
  if (RX.experiment.test(p)) add("experiment", c * 1.2, "experiment/prototype path");
  if (RX.asset.test(p)) add("polish", c * 0.8 + 4, "image/font asset");
  if (RX.style.test(p)) add("polish", c * 1.1, "stylesheet/theme");
  else if (RX.ui.test(p)) add("polish", c * 0.45, "UI component");
  if (RX.ai.test(p)) add("brainwave", c * 0.7, "AI/ML path");
  if (RX.config.test(p)) add("blueprint", c * 0.6, "config/infra");
  if (f.status === "R") add("blueprint", 6 + c * 0.4, `moved from ${f.oldPath}`);

  const A = f.addedLines, R = f.removedLines;
  const ai = count(A, KW.ai), perf = count(A, KW.perf), fix = count(A, KW.fix), feat = count(A, KW.feature), exp = count(A, KW.experiment), ref = count([...A, ...R], KW.refactor);
  if (ai) add("brainwave", ai * 2.2, `${ai} AI/LLM lines`);
  if (perf) add("tune", perf * 2.4, `${perf} performance lines`);
  if (exp) add("experiment", exp * 2, `${exp} experiment markers`);
  if (isCode(p)) {
    if (f.status === "A") add("whack", c * 0.9 + 6, "new source file");
    else if (f.status === "D") add("blueprint", 4 + c * 0.3, "deleted source file");
    if (feat) add("whack", feat * 3, `${feat} new functions/routes/exports`);
    // Small, balanced edits to existing code with guards/fixes read as bug fixes.
    if (f.status === "M") {
      const balanced = f.deleted > 0 && f.added / Math.max(1, f.deleted) < 3;
      if (fix) add("unbreak", fix * (balanced ? 2.6 : 1.4), `${fix} fix/guard lines`);
      if (balanced && c <= 40 && !feat) add("unbreak", 3, "small change to existing code");
      if (f.added > f.deleted * 3 && f.added >= 15) add("whack", f.added * 0.25, "mostly additions");
      if (ref && f.deleted >= 10 && f.added / Math.max(1, f.deleted) < 1.6) add("blueprint", ref * 1.5 + c * 0.15, "restructuring");
      else if (f.deleted >= 30 && f.added >= 30 && f.added / f.deleted < 1.3 && f.added / f.deleted > 0.7 && !fix) add("blueprint", c * 0.2, "large balanced rewrite");
    }
  }
  return { s, why, kind: isCode(p) ? "code" : "other" };
}

// ---------------------------------------------------------------- classification

/**
 * Classifies a set of file changes. Tests and docs that accompany code count less (a feature
 * with its tests is still a feature); a change that is only tests or only docs is exactly that.
 */
export function classify(files, { branch = "" } = {}) {
  const per = files.map((f) => ({ f, ...scoreFile(f) }));
  const hasCode = per.some((x) => x.kind === "code");
  const totals = Object.fromEntries(PREFIXES.map((p) => [p, 0]));
  const byType = Object.fromEntries(PREFIXES.map((p) => [p, []]));
  for (const x of per) {
    const damp = hasCode && (x.kind === "test" || x.kind === "doc") ? 0.35 : 1;
    const best = PREFIXES.reduce((a, b) => (x.s[b] > x.s[a] ? b : a), PREFIXES[0]);
    for (const p of PREFIXES) totals[p] += x.s[p] * damp;
    if (x.s[best] > 0) byType[best].push(x.f.path);
  }
  // The branch name is a strong hint when it follows common conventions.
  const hint = branch.match(/^(feat|feature|fix|bugfix|hotfix|docs?|perf|refactor|test|exp|experiment|ui|style|ai|ml)[/-]/i)?.[1]?.toLowerCase();
  const HINT = { feat: "whack", feature: "whack", fix: "unbreak", bugfix: "unbreak", hotfix: "unbreak", doc: "scribble", docs: "scribble", perf: "tune", refactor: "blueprint", test: "checkpoint", exp: "experiment", experiment: "experiment", ui: "polish", style: "polish", ai: "brainwave", ml: "brainwave" };
  if (hint && HINT[hint]) totals[HINT[hint]] = totals[HINT[hint]] * 1.25 + 8;

  const sum = Object.values(totals).reduce((a, b) => a + b, 0) || 1;
  const ranked = PREFIXES.map((p) => ({ type: p, score: totals[p], share: totals[p] / sum })).sort((a, b) => b.score - a.score);
  const [top, second] = ranked;
  const primary = top.score > 0 ? top.type : "whack";
  const ambiguous = Boolean(second && second.score > 0 && second.score >= top.score * 0.75);
  // Mixed = two or more types, each owning distinct files and a real share of the change.
  const groups = PREFIXES.filter((p) => byType[p].length && totals[p] / sum >= 0.2).map((p) => ({ type: p, files: byType[p] }));
  const mixed = groups.length >= 2;
  return { primary, ranked: ranked.filter((r) => r.score > 0), ambiguous, mixed, groups, files: per.map((x) => ({ path: x.f.path, oldPath: x.f.oldPath, status: x.f.status, added: x.f.added, deleted: x.f.deleted, why: x.why })), hint: hint ? HINT[hint] : undefined };
}

// ---------------------------------------------------------------- the message

const VERB = { whack: "add", unbreak: "fix", polish: "improve", brainwave: "implement", experiment: "prototype", blueprint: "refactor", scribble: "update", tune: "speed up", checkpoint: "add tests for" };
const GENERIC = new Set(["index", "main", "utils", "util", "helpers", "helper", "types", "mod", "lib", "src", "app", "page", "layout", "styles", "style", "globals", "config", "test", "tests", "spec", "readme", "default"]);

export function humanize(id) {
  return id
    .replace(/\.(test|spec)$/i, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .trim()
    .toLowerCase();
}
const base = (p) => p.split("/").pop().replace(/\.[^.]+$/, "").replace(/\.(test|spec|prompt)$/i, "");
/** A readable name for a file: "app/app/connect/page.tsx" → "connect page", "src/auth/index.ts" → "auth". */
const nameOf = (p) => {
  const b = base(p);
  if (!GENERIC.has(b.toLowerCase())) return humanize(b);
  if (b === "page" && /(^|\/)app\/page\.[jt]sx?$/.test(p)) return "home page";
  const dirs = p.split("/").slice(0, -1).reverse().filter((d) => !GENERIC.has(d.toLowerCase()) && !/^[[(]/.test(d) && !["apps", "packages", "components", "pages"].includes(d));
  if (!dirs[0]) return "";
  return ["page", "layout", "route"].includes(b) ? `${humanize(dirs[0])} ${b}` : humanize(dirs[0]);
};
/** "apps/dashboard/..." → "dashboard", "packages/shared/..." → "shared", "src/auth/..." → "auth". */
export function areaOf(paths) {
  const tally = new Map();
  for (const p of paths) {
    const seg = p.split("/");
    const a = ["apps", "packages", "services", "libs", "modules", "src", "tools"].includes(seg[0]) && seg.length > 2 ? seg[1] : seg.length > 1 ? seg[0] : "";
    if (a && !a.startsWith(".")) tally.set(a, (tally.get(a) ?? 0) + 1);
  }
  const [best] = [...tally.entries()].sort((a, b) => b[1] - a[1]);
  return best && best[1] >= paths.length * 0.6 ? best[0] : "";
}

/** What was built or touched, in a few words, from the diff itself. */
export function subjects(files, type) {
  const out = [];
  const push = (s) => { s = s.trim(); if (s && !GENERIC.has(s) && !out.includes(s) && s.length <= 40) out.push(s); };
  const relevant = files.filter((f) => type === "scribble" || type === "checkpoint" ? true : !RX.lock.test(f.path));
  if (type === "whack" || type === "brainwave" || type === "experiment") {
    for (const f of relevant) for (const l of f.addedLines) {
      const m = l.match(/export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class)\s+([A-Za-z_]\w*)/) ?? l.match(/^\s*(?:def|func|pub fn)\s+([A-Za-z_]\w*)/) ?? l.match(/(?:app|router|api)\.(?:get|post|put|patch|delete)\(\s*["'`]([^"'`]+)/);
      // Constants (N8N_ALLOWED) and one-letter names make poor subjects.
      if (m && (m[1].startsWith("/") || (!/^[A-Z0-9_]+$/.test(m[1]) && m[1].length > 2))) push(m[1].startsWith("/") ? `${m[1]} route` : humanize(m[1]));
      if (out.length >= 3) break;
    }
  }
  if (type === "unbreak") {
    for (const f of relevant) for (const l of f.addedLines) {
      const m = l.match(/(?:function|const)\s+([A-Za-z_]\w*)/);
      if (m) push(`${humanize(m[1])}`);
      if (out.length >= 2) break;
    }
  }
  const byChurn = [...relevant].sort((a, b) => churn(b) - churn(a));
  for (const f of byChurn.filter((f) => f.status === "A")) push(nameOf(f.path));
  for (const f of byChurn) push(nameOf(f.path));
  return out.slice(0, 3);
}

/** Builds the suggested commit (subject + body) for a classification. */
export function suggestMessage(files, result) {
  const type = result.primary;
  const rel = files.filter((f) => (result.groups.find((g) => g.type === type)?.files ?? files.map((x) => x.path)).includes(f.path));
  const area = areaOf((rel.length ? rel : files).map((f) => f.path));
  const raw = subjects(rel.length ? rel : files, type);
  const subs = raw.filter((x) => x !== area).length ? raw.filter((x) => x !== area) : raw; // "in dashboard" already says it
  let verb = VERB[type];
  if (type === "blueprint" && files.some((f) => f.status === "R")) verb = "restructure";
  if (type === "scribble" && files.every((f) => f.status === "A")) verb = "document";
  if (type === "brainwave" && files.some((f) => RX.prompt.test(f.path))) verb = "refine";
  if (type === "polish" && files.some((f) => RX.style.test(f.path))) verb = "restyle";
  let what = subs.length > 1 ? `${subs.slice(0, -1).join(", ")} and ${subs.at(-1)}` : subs[0] ?? "changes";
  if (type === "brainwave" && verb === "refine" && !/prompt/.test(what)) what = `${what} prompt`;
  let subject = `${type}: ${verb} ${what}${area && !what.includes(area) ? ` in ${area}` : ""}`;
  if (subject.length > 72) subject = `${type}: ${verb} ${subs[0] ?? "changes"}${area ? ` in ${area}` : ""}`.slice(0, 72);
  const body = [];
  if (result.mixed) {
    body.push("Also in this commit:");
    for (const g of result.groups.filter((g) => g.type !== type)) body.push(`- ${g.type} (${TYPES[g.type].toLowerCase()}): ${g.files.slice(0, 4).join(", ")}${g.files.length > 4 ? ` +${g.files.length - 4}` : ""}`);
  }
  return { subject, body };
}

/** One call: classify + message, for staged changes or a given file list. */
export function analyze(files = stagedChanges(), opts = {}) {
  const result = classify(files, { branch: opts.branch ?? currentBranch() });
  return { ...result, message: suggestMessage(files, result), fileCount: files.length };
}

/** The commented explanation shown under the suggestion in the commit editor. */
export function explain(a) {
  const pct = (x) => `${Math.round(x * 100)}%`;
  const lines = [
    "------------------------ wHACKiest ------------------------",
    `Suggested type: ${a.primary} (${TYPES[a.primary]})`,
    `Scores: ${a.ranked.slice(0, 4).map((r) => `${r.type} ${pct(r.share)}`).join(" · ") || "no signal"}`,
  ];
  if (a.hint) lines.push(`Branch name suggests: ${a.hint}`);
  if (a.ambiguous) lines.push(`Close call between ${a.ranked[0].type} and ${a.ranked[1].type}: change the prefix if ${a.ranked[1].type} fits better.`);
  if (a.mixed) {
    lines.push("These changes span several types. Consider splitting them:");
    for (const g of a.groups) lines.push(`  git add ${g.files.slice(0, 6).join(" ")}${g.files.length > 6 ? " …" : ""}   → ${g.type}`);
    lines.push("  (or run `pnpm whack` and choose [s]plit)");
  }
  lines.push(`Prefixes: ${PREFIXES.join(", ")}`);
  lines.push("Edit the first line if needed. Save to commit; an empty message aborts.");
  return lines;
}
