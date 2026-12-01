// wHACKiest README generator: works out what a repository IS (from its hackathon problem
// statement, manifests, code and docs), picks a documentation shape for that kind of project,
// and writes only the sections it owns. Everything a human wrote is preserved.
//
// Ownership: generated sections live between
//   <!-- whackiest:auto <id> hash=<facts-hash> -->  …  <!-- /whackiest:auto -->
// A section a human already wrote (same or synonymous heading) is never generated over.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, extname, join, relative, sep } from "node:path";
import { aiEnabled, gemini } from "./ai.mjs";

const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "dist", "build", "out", "coverage", ".turbo", ".data", "cdk.out", "__pycache__", ".venv", "venv", "target", ".idea", ".vscode"]);
const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };
const json = (p) => { try { return JSON.parse(read(p)); } catch { return null; } };
const posix = (p) => p.split(sep).join("/");

/**
 * Every file of the project (bounded), as repo-relative posix paths. Inside a git repository this is
 * what git sees (tracked + untracked-but-not-ignored), so a local run and the GitHub Action agree.
 */
export function walk(root, limit = 6000) {
  try {
    const listed = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 32 * 1024 * 1024 })
      .split("\n").filter(Boolean).filter((p) => !p.split("/").some((seg) => SKIP_DIRS.has(seg)) && existsSync(join(root, p)));
    if (listed.length) return listed.slice(0, limit);
  } catch { /* not a git repository: walk the disk */ }
  const out = [];
  const go = (dir, depth) => {
    if (out.length >= limit || depth > 8) return;
    let entries = [];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith(".") && ![".github", ".githooks", ".env.example"].includes(e.name)) continue;
      if (SKIP_DIRS.has(e.name)) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) go(p, depth + 1); else out.push(posix(relative(root, p)));
    }
  };
  go(root, 0);
  return out;
}

// ---------------------------------------------------------------- facts

const TECH = [
  // [match on dependency name, display, group]
  [/^typescript$/, "TypeScript", "Language"], [/^next$/, "Next.js", "Frontend"], [/^react$/, "React", "Frontend"], [/^vue$/, "Vue", "Frontend"], [/^svelte$/, "Svelte", "Frontend"],
  [/^tailwindcss$/, "Tailwind CSS", "Frontend"], [/^(motion|framer-motion)$/, "Motion", "Frontend"], [/^recharts$/, "Recharts", "Frontend"], [/^lenis$/, "Lenis", "Frontend"], [/^lucide-react$/, "Lucide icons", "Frontend"],
  [/^hono$/, "Hono", "Backend"], [/^express$/, "Express", "Backend"], [/^fastify$/, "Fastify", "Backend"], [/^zod$/, "Zod", "Backend"], [/^(fastapi|flask|django)$/i, "Python web", "Backend"],
  [/^@modelcontextprotocol\/sdk$/, "Model Context Protocol (MCP)", "AI"], [/^openai$/, "OpenAI", "AI"], [/^@google\/generative-ai$/, "Gemini", "AI"], [/^langchain/, "LangChain", "AI"], [/^@aws-sdk\/client-bedrock/, "Amazon Bedrock", "AI"],
  [/^(torch|tensorflow|scikit-learn|transformers)$/i, "ML frameworks", "AI"],
  [/^@aws-sdk\/(client-dynamodb|lib-dynamodb)$/, "DynamoDB", "Data & cloud"], [/^@aws-sdk\/client-s3$/, "Amazon S3", "Data & cloud"], [/^@aws-sdk\/client-scheduler$/, "EventBridge Scheduler", "Data & cloud"], [/^aws-cdk-lib$/, "AWS CDK", "Data & cloud"],
  [/^(pg|postgres|prisma|@prisma\/client)$/, "PostgreSQL", "Data & cloud"], [/^(mongodb|mongoose)$/, "MongoDB", "Data & cloud"], [/^(redis|ioredis)$/, "Redis", "Data & cloud"],
  [/^(stripe|razorpay|plaid)$/, "Payments", "Payments"], [/^(ethers|web3|viem)$/, "Web3", "Payments"],
  [/^vitest$/, "Vitest", "Testing"], [/^jest$/, "Jest", "Testing"], [/^@playwright\/test$/, "Playwright", "Testing"], [/^pytest$/, "pytest", "Testing"],
];
const SERVICES = [
  [/^ELEVENLABS_/, "ElevenLabs voice agents", "AI"], [/^GEMINI_|^GOOGLE_API_KEY/, "Gemini", "AI"], [/^OPENAI_/, "OpenAI", "AI"], [/^TWILIO_/, "Twilio telephony", "Integrations"],
  [/^TELEGRAM_/, "Telegram bot", "Integrations"], [/^N8N_/, "n8n", "Integrations"], [/^STRIPE_|^RAZORPAY_/, "Payments", "Payments"], [/^AWS_|^DYNAMO/, "AWS", "Data & cloud"],
];

/** Collects everything the README can say about this repository. */
export function gatherFacts(root = process.cwd()) {
  const files = walk(root);
  const cfg = json(join(root, "whackiest.json")) ?? {};
  const rootPkg = json(join(root, "package.json")) ?? {};
  const pkgs = files.filter((f) => basename(f) === "package.json").map((f) => ({ dir: posix(f.replace(/\/?package\.json$/, "")) || ".", pkg: json(join(root, f)) ?? {} }));
  const deps = new Set(pkgs.flatMap(({ pkg }) => Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies })));
  for (const f of files.filter((f) => /(^|\/)requirements[^/]*\.txt$/.test(f))) for (const l of read(join(root, f)).split("\n")) { const m = l.match(/^([A-Za-z0-9_.-]+)/); if (m) deps.add(m[1].toLowerCase()); }
  const envFiles = files.filter((f) => /(^|\/)\.env\.example$|(^|\/)env\.example$/.test(f));
  const env = [];
  for (const f of envFiles) {
    let comment = "";
    for (const l of read(join(root, f)).split("\n")) {
      if (/^\s*#/.test(l)) { comment = l.replace(/^\s*#\s?/, "").trim(); continue; }
      const m = l.match(/^\s*([A-Z][A-Z0-9_]+)\s*=/);
      if (m && !env.some((e) => e.key === m[1])) env.push({ key: m[1], where: posix(f.replace(/\/?\.env\.example$/, "")) || ".", note: comment });
      if (!l.trim()) comment = "";
    }
  }
  const tech = new Map();
  for (const d of deps) for (const [re, name, group] of TECH) if (re.test(d)) tech.set(name, group);
  for (const e of env) for (const [re, name, group] of SERVICES) if (re.test(e.key)) tech.set(name, group);
  const exts = {};
  for (const f of files) { const e = extname(f).toLowerCase(); if (e) exts[e] = (exts[e] ?? 0) + 1; }
  if (exts[".py"]) tech.set("Python", "Language");
  if (exts[".go"]) tech.set("Go", "Language");
  if (exts[".rs"]) tech.set("Rust", "Language");
  if (rootPkg.engines?.node || pkgs.length) tech.set("Node.js", "Language");

  const src = files.filter((f) => /\.(m?[jt]sx?|py)$/.test(f) && !/(^|\/)(test|tests|__tests__)\//.test(f));
  const code = (f) => read(join(root, f));
  const routes = [], mcpTools = new Set(), mcpDoors = [];
  for (const f of src.slice(0, 1500)) {
    const t = code(f);
    for (const m of t.matchAll(/\b(?:app|api|router|\w+Routes)\.(get|post|put|patch|delete|all)\(\s*["'`]([^"'`]+)["'`]/g)) {
      const path = m[2];
      if (/^\/mcp\//.test(path)) { if (!mcpDoors.includes(path)) mcpDoors.push(path); continue; }
      routes.push({ method: m[1].toUpperCase(), path, file: f });
    }
    for (const m of t.matchAll(/(?:registerTool|server\.tool)\(\s*["'`]([a-z][\w-]+)["'`]|name:\s*["']([a-z][a-z0-9_]+)["'],\s*tier:/g)) mcpTools.add(m[1] ?? m[2]);
    for (const m of t.matchAll(/@app\.(get|post|put|delete)\(\s*["']([^"']+)/g)) routes.push({ method: m[1].toUpperCase(), path: m[2], file: f });
  }
  const pages = files.filter((f) => /(^|\/)app\/(.*\/)?page\.[jt]sx?$/.test(f)).map((f) => "/" + f.replace(/^.*?\bapp\//, "").replace(/\/?page\.[jt]sx?$/, "").replace(/\([^)]*\)\/?/g, "").replace(/\/$/, "")).map((p) => (p === "/" ? "/" : p)).sort();
  const docs = files.filter((f) => /\.md$/i.test(f) && !/^readme\.md$/i.test(f) && !/(^|\/)node_modules\//.test(f) && !/(^|\/)(CHANGELOG|LICENSE)/i.test(f)).map((f) => ({ path: f, title: (read(join(root, f)).match(/^#\s+(.+)$/m)?.[1] ?? basename(f, ".md")).replace(/[`*]/g, "").trim() }));
  const agents = docs.filter((d) => /(^|\/)agents?\//.test(d.path) || /prompt\.md$/.test(d.path)).map((d) => {
    const stem = basename(d.path).replace(/\.(prompt|config)\.md$/i, "").replace(/\.md$/i, "");
    const kind = /\.config\.md$/i.test(d.path) ? "setup" : "prompt";
    // "ElevenLabs agent: `x` (what it does)" → "what it does"; generic first headings ("Who you are") → "".
    const paren = d.title.match(/\(([^)]+)\)\s*$/)?.[1];
    let role = paren && !/^setup$/i.test(paren) ? paren : /^(who you are|system prompt|prompt|setup)$/i.test(d.title) || paren ? "" : d.title.replace(/^ElevenLabs agent:\s*/i, "");
    if (!role) {
      // Fall back to the file's first plain sentence ("You are Saathi from KaiseHo: a precise, kind AI helper.").
      const first = read(join(root, d.path)).split("\n").map((l) => l.trim()).find((l) => l && !/^(#|```|[-*|>]|<!--)/.test(l)) ?? "";
      role = first.replace(/[`*_[\]]/g, "").replace(/\(([^)]*)\)/g, "").split(/(?<=[.!?])\s/)[0].slice(0, 90).replace(/[.:]\s*$/, "");
    }
    return { ...d, name: stem, kind, role };
  });
  const tests = files.filter((f) => /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$/.test(f));
  const testCases = tests.slice(0, 400).reduce((n, f) => n + (code(f).match(/\b(it|test)\(\s*["'`]/g)?.length ?? 0), 0);
  const scripts = Object.entries(rootPkg.scripts ?? {}).filter(([k]) => !["prepare", "postinstall"].includes(k));
  const workflows = files.filter((f) => /^\.github\/workflows\/.+\.ya?ml$/.test(f));
  const problem = cfg.problemStatement ?? "";
  const text = `${problem} ${cfg.tagline ?? ""} ${rootPkg.description ?? ""}`.toLowerCase();
  const facts = {
    name: cfg.name ?? rootPkg.name ?? basename(root), tagline: cfg.tagline ?? rootPkg.description ?? "", track: cfg.track ?? "", problem, team: cfg.team ?? [],
    packages: pkgs.filter((p) => p.dir !== ".").map(({ dir, pkg }) => ({ dir, name: pkg.name ?? dir, description: pkg.description ?? cfg.packages?.[dir] ?? "", scripts: Object.keys(pkg.scripts ?? {}) })),
    tech: [...tech.entries()].map(([name, group]) => ({ name, group })), deps: [...deps], env, exts, fileCount: files.length,
    routes, pages, mcpDoors, mcpTools: [...mcpTools], docs, agents, tests: { files: tests.length, cases: testCases }, scripts, workflows,
    hasCommitHooks: files.some((f) => f.startsWith("tools/whackiest/")) || existsSync(join(root, ".githooks")),
    bins: pkgs.flatMap(({ pkg }) => (typeof pkg.bin === "string" ? [pkg.name] : Object.keys(pkg.bin ?? {}))),
    hasAction: files.some((f) => /(^|\/)action\.ya?ml$/.test(f)),
    topDirs: files.reduce((m, p) => { if (p.includes("/")) { const d = p.split("/")[0]; m[d] = (m[d] ?? 0) + 1; } return m; }, {}),
    packageManager: files.includes("pnpm-lock.yaml") ? "pnpm" : files.includes("yarn.lock") ? "yarn" : "npm",
    text,
  };
  facts.categories = categorize(facts, cfg.category);
  return facts;
}

// ---------------------------------------------------------------- what kind of project

const has = (facts, re) => facts.deps.some((d) => re.test(d));
/** Ranked project categories with the evidence for each (the README's shape depends on it). */
export function categorize(f, forced) {
  const c = { "ai-ml": [], "web-app": [], devtool: [], fintech: [], mobile: [], data: [] };
  const kw = (cat, re, why) => { if (re.test(f.text)) c[cat].push(why); };
  if (has(f, /^(openai|@anthropic-ai\/sdk|@google\/generative-ai|langchain|@langchain|ai|transformers|torch|tensorflow|scikit-learn|keras|@huggingface)/)) c["ai-ml"].push("AI/ML libraries");
  if (has(f, /^@modelcontextprotocol\//)) c["ai-ml"].push("MCP tools for AI agents");
  if (f.env.some((e) => /^(ELEVENLABS|GEMINI|OPENAI|ANTHROPIC|LLM)_/.test(e.key))) c["ai-ml"].push("LLM / voice-AI keys");
  if (f.agents.length) c["ai-ml"].push(`${f.agents.length} agent definitions`);
  if (f.exts[".ipynb"]) c["ai-ml"].push("notebooks");
  kw("ai-ml", /\b(ai|llm|agent|model|machine learning|ml|prediction|voice agent|nlp|vision)\b/, "problem statement mentions AI");
  if (has(f, /^(next|react|vue|svelte|@sveltejs|nuxt|astro)$/)) c["web-app"].push("web frontend");
  if (has(f, /^(hono|express|fastify|koa|fastapi|flask|django)$/) || f.routes.length) c["web-app"].push(`${f.routes.length} HTTP routes`);
  if (f.pages.length) c["web-app"].push(`${f.pages.length} pages`);
  if (f.bins.length) c.devtool.push("ships a CLI");
  if (f.hasAction) c.devtool.push("GitHub Action");
  kw("devtool", /\b(cli|developer|devtool|sdk|plugin|extension|git hook|pre-commit|github action|vs ?code)\b/, "problem statement is about developer workflow");
  if (has(f, /^(stripe|razorpay|plaid|ethers|web3|viem)$/)) c.fintech.push("payments libraries");
  kw("fintech", /\b(payment|upi|wallet|transaction|ledger|banking|loan|credit|kyc|invoice|fintech|trading)\b/, "financial use case");
  if (has(f, /^(react-native|expo|@capacitor)/) || existsSync("pubspec.yaml")) c.mobile.push("mobile framework");
  if (has(f, /^(pandas|numpy|polars|dbt|airflow|pyspark)$/)) c.data.push("data stack");
  const weight = { "ai-ml": 1.2, "web-app": 1, devtool: 1.1, fintech: 1.3, mobile: 1.1, data: 1 };
  const ranked = Object.entries(c).map(([id, why]) => ({ id, why, score: why.length * weight[id] })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  if (forced) { const i = ranked.findIndex((r) => r.id === forced); const [x] = i >= 0 ? ranked.splice(i, 1) : [{ id: forced, why: ["set in whackiest.json"], score: 99 }]; ranked.unshift(x); }
  return ranked.length ? ranked : [{ id: "web-app", why: ["default"], score: 0 }];
}
/** Supporting libraries: listed in the stack table, left out of the one-line summary. */
const MINOR = new Set(["Lenis", "Lucide icons", "Motion", "Recharts", "Zod", "Node.js", "n8n"]);
const STORES = new Set(["DynamoDB", "Amazon S3", "PostgreSQL", "MongoDB", "Redis"]);
const CAT_LABEL = { "ai-ml": "AI / ML", "web-app": "Web application", devtool: "Developer tool", fintech: "Fintech", mobile: "Mobile app", data: "Data project" };

// ---------------------------------------------------------------- sections

const list = (xs) => xs.filter(Boolean).map((x) => `- ${x}`).join("\n");
const code = (s) => `\`${s}\``;
const groupBy = (xs, k) => xs.reduce((m, x) => ((m[k(x)] ??= []).push(x), m), {});

/** Section catalogue: which sections exist for which kind of project, and how to write them. */
export const SECTIONS = [
  { id: "at-a-glance", title: "At a glance", synonyms: ["at a glance", "overview", "summary"], for: () => true,
    render: (f) => {
      const cats = f.categories.filter((c) => c.score >= f.categories[0].score * 0.5).slice(0, 3).map((c, i) => `${i === 0 ? "**" : ""}${CAT_LABEL[c.id] ?? c.id}${i === 0 ? "**" : ""} (${c.why.slice(0, 2).join(", ")})`).join(" · ");
      const rows = [
        f.track && ["Hackathon track", f.track],
        ["Project type", cats],
        ["Stack", f.tech.filter((t) => ["Language", "Frontend", "Backend", "AI", "Integrations"].includes(t.group) && !MINOR.has(t.name)).map((t) => t.name).slice(0, 9).join(", ")],
        f.mcpDoors.length && ["MCP endpoints", `${f.mcpDoors.map(code).join(", ")}${f.mcpTools.length ? ` · ${f.mcpTools.length} tools` : ""}`],
        f.pages.length && ["App pages", `${f.pages.length} (${f.pages.slice(0, 6).map(code).join(", ")}${f.pages.length > 6 ? ", …" : ""})`],
        f.tests.files && ["Tests", `${f.tests.cases} test cases in ${f.tests.files} files`],
        ["Size", `${f.fileCount} files · ${f.packages.length || 1} package${f.packages.length === 1 ? "" : "s"}`],
      ].filter(Boolean);
      return [f.problem && `> **Problem.** ${f.problem}`, "", "| | |", "|---|---|", ...rows.map(([a, b]) => `| ${a} | ${b} |`)].join("\n");
    } },
  { id: "features", title: "Features", synonyms: ["features", "what's in the box", "what it does", "highlights", "key features"], for: () => true,
    render: (f) => list([
      ...f.docs.filter((d) => /^docs\//.test(d.path)).slice(0, 8).map((d) => `**${d.title}**: [${d.path}](${d.path})`),
      f.mcpTools.length && `**${f.mcpTools.length} MCP tools** an AI assistant can call`,
      f.pages.length && `**${f.pages.length} app pages**`,
    ]) },
  { id: "models", title: "Models and agents", synonyms: ["models", "agents", "models and agents", "the agents", "ai"], for: (f) => cat(f, "ai-ml"),
    render: (f) => {
      const ai = f.tech.filter((t) => t.group === "AI").map((t) => t.name);
      const llmKeys = f.env.filter((e) => /^(LLM|GEMINI|OPENAI|ANTHROPIC|ELEVENLABS)_/.test(e.key) && !/_(ID|SECRET|BASE|TOKEN)$/.test(e.key)).map((e) => e.key);
      return [
        ai.length && `Built on ${ai.join(", ")}.`, "",
        f.agents.length && "| Agent | What it does | Definition |\n|---|---|---|\n" + f.agents.map((a) => `| ${code(a.name)} | ${a.role} | [${a.kind}](${a.path}) |`).join("\n"),
        "",
        llmKeys.length && `Model and voice settings come from ${llmKeys.slice(0, 6).map(code).join(", ")}${llmKeys.length > 6 ? " and more" : ""} (see the env examples).`,
      ].filter((x) => x !== false && x !== 0).join("\n");
    } },
  { id: "data", title: "Data and privacy", synonyms: ["data", "datasets", "data and privacy", "privacy"], for: (f) => cat(f, "ai-ml") || cat(f, "fintech"),
    render: (f) => {
      const stores = f.tech.filter((t) => STORES.has(t.name)).map((t) => t.name);
      const seeds = f.scripts.filter(([k]) => /seed|fixture|dataset|eval/.test(k)).map(([k, v]) => `${code(`npm run ${k}`)}: ${code(v)}`);
      const privacy = f.docs.filter((d) => /privacy|security|trust|dpdp|gdpr/i.test(`${d.title} ${d.path}`));
      return list([stores.length && `Storage: ${stores.join(", ")}`, ...seeds, ...privacy.map((d) => `[${d.title}](${d.path})`)]) || "No persistent datasets: data is created at runtime.";
    } },
  { id: "evaluation", title: "Evaluation", synonyms: ["evaluation", "evaluation metrics", "metrics", "benchmarks", "testing", "tests"], for: (f) => cat(f, "ai-ml"),
    render: (f) => list([
      f.tests.files && `**${f.tests.cases} automated test cases** in ${f.tests.files} files${f.tech.some((t) => t.name === "Vitest") ? " (Vitest)" : ""}`,
      ...f.scripts.filter(([k]) => /eval|bench|test/.test(k)).map(([k, v]) => `${code(`pnpm ${k}`)}: ${code(v)}`),
    ]) },
  { id: "transactions", title: "Transaction workflow", synonyms: ["transaction workflow", "transactions", "payment flow"], for: (f) => primary(f) === "fintech",
    render: (f) => list(f.routes.filter((r) => /pay|order|transfer|invoice|wallet|checkout|refund/i.test(r.path)).slice(0, 12).map((r) => `${code(`${r.method} ${r.path}`)}`)) || "Describe the money flow here." },
  { id: "security", title: "Security considerations", synonyms: ["security", "security considerations", "compliance"], for: (f) => primary(f) === "fintech",
    render: (f) => list([f.env.some((e) => /SECRET|KEY|TOKEN/.test(e.key)) && "Secrets are read from environment variables (never committed).", ...f.docs.filter((d) => /security|threat|compliance/i.test(d.title)).map((d) => `[${d.title}](${d.path})`)]) },
  { id: "interfaces", title: "API and interfaces", synonyms: ["api", "api and interfaces", "endpoints", "interfaces", "routes"], for: (f) => cat(f, "web-app") || cat(f, "devtool"),
    render: (f) => {
      const groups = groupBy(f.routes.filter((r) => r.path.length > 1), (r) => r.path.split("/")[1] || "/");
      const lines = Object.entries(groups).sort((a, b) => b[1].length - a[1].length).slice(0, 10).map(([g, rs]) => `| ${code(`/${g}`)} | ${rs.length} | ${[...new Set(rs.map((r) => r.method))].join(", ")} |`);
      return [
        f.mcpDoors.length && `**MCP doors:** ${f.mcpDoors.map(code).join(", ")}${f.mcpTools.length ? ` (${f.mcpTools.length} tools in total)` : ""}`,
        "",
        lines.length && "| HTTP route group | Routes | Methods |\n|---|---|---|\n" + lines.join("\n"),
        "",
        f.pages.length && `**Pages:** ${f.pages.map(code).join(" · ")}`,
      ].filter((x) => x !== false && x !== 0).join("\n");
    } },
  { id: "commands", title: "Commands", synonyms: ["commands", "usage", "cli", "scripts"], for: (f) => primary(f) === "devtool" || f.bins.length > 0,
    render: (f) => "| Command | Runs |\n|---|---|\n" + f.scripts.map(([k, v]) => `| ${code(`npm run ${k}`)} | ${code(v.replace(/\|/g, "\\|"))} |`).join("\n") },
  { id: "getting-started", title: "Getting started", synonyms: ["getting started", "run it", "installation", "setup", "quick start", "quickstart", "install"], for: () => true,
    render: (f) => {
      const pm = f.packageManager;
      const dev = f.scripts.find(([k]) => k === "dev") ? `${pm} ${pm === "npm" ? "run " : ""}dev` : f.scripts[0] ? `${pm} run ${f.scripts[0][0]}` : "";
      const envs = [...new Set(f.env.map((e) => e.where))];
      return ["```bash", `${pm} install`, ...envs.map((w) => `cp ${w === "." ? "" : `${w}/`}.env.example ${w === "." ? "" : `${w}/`}.env`), dev, "```"].filter(Boolean).join("\n");
    } },
  { id: "tech-stack", title: "Tech stack", synonyms: ["tech stack", "stack", "built with", "technologies"], for: () => true,
    render: (f) => {
      const g = groupBy(f.tech, (t) => t.group);
      return "| Layer | Technologies |\n|---|---|\n" + ["Language", "Frontend", "Backend", "AI", "Integrations", "Data & cloud", "Payments", "Testing"].filter((k) => g[k]).map((k) => `| ${k} | ${g[k].map((t) => t.name).join(", ")} |`).join("\n");
    } },
  { id: "structure", title: "Project structure", synonyms: ["project structure", "structure", "repository layout", "layout", "folder structure"], for: () => true,
    render: (f) => {
      const rows = f.packages.map((p) => `| ${code(p.dir)} | ${p.description || p.name}${p.scripts.includes("test") ? " · has tests" : ""} |`);
      const pkgRoots = new Set(f.packages.map((p) => p.dir.split("/")[0]));
      const DESCRIBE = {
        docs: () => `${f.docs.filter((d) => d.path.startsWith("docs/")).length} design documents`,
        agent: () => `${f.agents.length} agent prompts and setup notes`, agents: () => `${f.agents.length} agent definitions`,
        scripts: () => `${f.topDirs.scripts ?? 0} setup and demo scripts`, tools: () => "developer tooling (wHACKiest commit hooks and README generator)",
        ".github": () => `${f.workflows.length} GitHub Actions workflow${f.workflows.length === 1 ? "" : "s"}`, ".githooks": () => "git hooks (commit classification)",
        test: () => "tests", tests: () => "tests", src: () => "source code", notebooks: () => "notebooks", data: () => "datasets",
      };
      for (const t of Object.keys(f.topDirs).sort()) if (!pkgRoots.has(t) && DESCRIBE[t]) rows.push(`| ${code(t)} | ${DESCRIBE[t]()} |`);
      return "| Path | What's there |\n|---|---|\n" + rows.join("\n");
    } },
  { id: "contributing", title: "Commit convention", synonyms: ["commit convention", "contributing", "commits"], for: (f) => f.hasCommitHooks,
    render: () => [
      "Commits follow the **wHACKiest convention** (`<prefix>: <description>`), suggested automatically by our git hooks from the staged changes:",
      "",
      "| Prefix | Purpose | | Prefix | Purpose |", "|---|---|---|---|---|",
      "| `whack` | New features | | `blueprint` | Architecture and refactoring |",
      "| `unbreak` | Bug fixes | | `scribble` | Documentation |",
      "| `polish` | UI/UX improvements | | `tune` | Performance improvements |",
      "| `brainwave` | AI/ML implementations | | `checkpoint` | Testing and validation |",
      "| `experiment` | Experiments and prototypes | | | |",
      "",
      "`pnpm whack` commits interactively (accept, edit, change type, or split a mixed change). See [`tools/whackiest/README.md`](tools/whackiest/README.md).",
    ].join("\n") },
];
const primary = (f) => f.categories[0]?.id;
const cat = (f, id) => f.categories.some((c, i) => c.id === id && (i === 0 || c.score >= f.categories[0].score * 0.5));

/** Section order per project type (the documentation adapts to what the project is). */
const ORDER = {
  "ai-ml": ["at-a-glance", "features", "models", "data", "evaluation", "interfaces", "getting-started", "tech-stack", "structure", "contributing"],
  "web-app": ["at-a-glance", "features", "interfaces", "getting-started", "tech-stack", "structure", "contributing"],
  devtool: ["at-a-glance", "getting-started", "commands", "interfaces", "features", "tech-stack", "structure", "contributing"],
  fintech: ["at-a-glance", "features", "transactions", "security", "interfaces", "data", "getting-started", "tech-stack", "structure", "contributing"],
  mobile: ["at-a-glance", "features", "getting-started", "tech-stack", "structure", "contributing"],
  data: ["at-a-glance", "data", "evaluation", "getting-started", "tech-stack", "structure", "contributing"],
};
export function plan(f) {
  const order = ORDER[primary(f)] ?? ORDER["web-app"];
  const extra = SECTIONS.filter((s) => !order.includes(s.id) && s.for(f)).map((s) => s.id);
  return [...order, ...extra].map((id) => SECTIONS.find((s) => s.id === id)).filter((s) => s && s.for(f));
}

// ---------------------------------------------------------------- merging into the README

const START = /<!-- whackiest:auto ([\w-]+)(?: hash=(\w+))? -->/;
const norm = (h) => h.toLowerCase().replace(/[^a-z0-9' ]/g, " ").replace(/\s+/g, " ").trim();
const hashOf = (s) => createHash("sha1").update(s).digest("hex").slice(0, 10);

/** Splits a README into the preamble, human sections and generated blocks, keeping order. */
export function parseReadme(md) {
  const parts = [];
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  let cur = { kind: "pre", lines: [] };
  const flush = () => { if (cur.lines.length || cur.kind !== "pre") parts.push(cur); };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const m = l.match(START);
    if (m) {
      flush();
      const block = { kind: "auto", id: m[1], hash: m[2], lines: [l] };
      while (++i < lines.length && !lines[i].startsWith("<!-- /whackiest:auto")) block.lines.push(lines[i]);
      block.lines.push("<!-- /whackiest:auto -->");
      parts.push(block);
      cur = { kind: "gap", lines: [] };
      continue;
    }
    if (/^## /.test(l)) { flush(); cur = { kind: "human", heading: l.slice(3).trim(), lines: [l] }; continue; }
    cur.lines.push(l);
  }
  flush();
  return parts;
}

async function renderSection(s, f, previous) {
  let body = s.render(f).trim();
  const hash = hashOf(`${s.id}:${body}`);
  if (previous?.hash === hash) return previous.lines.join("\n"); // unchanged facts: keep the text exactly
  if (s.id === "at-a-glance" && aiEnabled()) {
    const blurb = await gemini(`In two plain sentences, say what this project does and for whom. No marketing words.\nName: ${f.name}\nTagline: ${f.tagline}\nProblem: ${f.problem}\nType: ${f.categories.map((c) => c.id).join(", ")}\nTech: ${f.tech.map((t) => t.name).join(", ")}`, { maxTokens: 160 }).catch(() => "");
    if (blurb) body = `${blurb}\n\n${body}`;
  }
  return [`<!-- whackiest:auto ${s.id} hash=${hash} -->`, `## ${s.title}`, "", body, "<!-- /whackiest:auto -->"].join("\n");
}

const TAIL = /^(team|license|licence|acknowledg|credits|contributors|authors|plan|roadmap)/i;

/** The updated README text, plus a report of what was generated, kept and skipped. */
export async function buildReadme(existing, f) {
  const sections = plan(f);
  const report = { generated: [], kept: [], skipped: [] };
  if (!existing.trim()) {
    const head = [`# ${f.name}`, f.tagline && `\n**${f.tagline}**`].filter(Boolean).join("\n");
    const body = [];
    for (const s of sections) { body.push(await renderSection(s, f)); report.generated.push(s.id); }
    if (f.team.length) body.push(["## Team", "", ...f.team.map((t) => `- ${t}`)].join("\n"));
    return { text: `${[head, ...body].join("\n\n")}\n`, report };
  }
  const parts = parseReadme(existing);
  // Any heading a human wrote (##, ### or ####) counts: "### What's in the box" covers "Features".
  const humanHeadings = parts.filter((p) => p.kind !== "auto").flatMap((p) => p.lines.filter((l) => /^#{2,4} /.test(l)).map((l) => norm(l.replace(/^#+ /, ""))));
  const coveredByHuman = (s) => humanHeadings.some((h) => s.synonyms.some((syn) => h === syn || h.startsWith(`${syn} `) || h.startsWith(syn)));
  const wanted = sections.filter((s) => { if (coveredByHuman(s)) { report.kept.push(s.id); return false; } return true; });
  const wantedIds = new Set(wanted.map((s) => s.id));
  // Refresh blocks in place; drop blocks that no longer apply.
  const out = [];
  for (const p of parts) {
    if (p.kind === "auto") {
      if (!wantedIds.has(p.id)) { report.skipped.push(p.id); continue; }
      out.push({ ...p, text: await renderSection(SECTIONS.find((s) => s.id === p.id), f, p) });
      wantedIds.delete(p.id); report.generated.push(p.id);
    } else out.push({ ...p, text: p.lines.join("\n") });
  }
  // New blocks: "at a glance" right after the introduction, the rest before the closing sections.
  const fresh = wanted.filter((s) => wantedIds.has(s.id));
  const glance = fresh.find((s) => s.id === "at-a-glance");
  if (glance) {
    const i = out.findIndex((p) => p.kind !== "pre");
    out.splice(i < 0 ? out.length : i, 0, { kind: "auto", text: await renderSection(glance, f) });
    report.generated.push(glance.id);
  }
  const rest = fresh.filter((s) => s.id !== "at-a-glance");
  if (rest.length) {
    let at = out.findIndex((p) => p.kind === "human" && TAIL.test(norm(p.heading)));
    if (at < 0) at = out.length;
    const blocks = [];
    for (const s of rest) { blocks.push({ kind: "auto", text: await renderSection(s, f) }); report.generated.push(s.id); }
    out.splice(at, 0, ...blocks);
  }
  const text = out.map((p) => p.text.replace(/\n+$/, "")).filter((t) => t.length).join("\n\n").replace(/\n{3,}/g, "\n\n");
  return { text: `${text}\n`, report };
}
