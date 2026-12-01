import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { buildReadme, categorize, gatherFacts, plan } from "../readme.mjs";

/** A throwaway repository on disk with the given files. */
function repo(files) {
  const root = mkdtempSync(join(tmpdir(), "whack-"));
  for (const [p, content] of Object.entries(files)) {
    mkdirSync(join(root, p, ".."), { recursive: true });
    writeFileSync(join(root, p), typeof content === "string" ? content : JSON.stringify(content));
  }
  return root;
}
const ids = (f) => plan(f).map((s) => s.id);

describe("understanding what the project is", () => {
  it("an AI project gets models, data and evaluation sections", () => {
    const f = gatherFacts(repo({
      "package.json": { name: "predictor", description: "Predicts crop yield with an ML model", dependencies: { openai: "1", "@modelcontextprotocol/sdk": "1" }, scripts: { eval: "node eval.js", test: "vitest" } },
      "agents/forecaster.prompt.md": "# Forecaster agent\nYou are...",
      "src/train.py": "import torch\n",
      "test/model.test.ts": "it('scores', () => {})\nit('ranks', () => {})",
      ".env.example": "# the model\nOPENAI_API_KEY=\n",
    }));
    assert.equal(f.categories[0].id, "ai-ml");
    assert.deepEqual(ids(f).slice(0, 5), ["at-a-glance", "features", "models", "data", "evaluation"]);
    assert.equal(f.tests.cases, 2);
  });

  it("a fintech project focuses on transactions and security", () => {
    const f = gatherFacts(repo({
      "package.json": { name: "paysplit", description: "Split UPI payments and settle a shared ledger", dependencies: { express: "4", razorpay: "2" } },
      "src/routes.js": "app.post('/pay/upi', h)\napp.post('/refund', h)\napp.get('/ledger', h)",
    }));
    assert.equal(f.categories[0].id, "fintech");
    assert.ok(ids(f).includes("transactions") && ids(f).includes("security"));
  });

  it("a developer tool leads with installation and commands", () => {
    const f = gatherFacts(repo({ "package.json": { name: "lintfox", description: "A CLI developer tool with git hooks", bin: { lintfox: "cli.js" }, scripts: { build: "tsc" } }, "cli.js": "" }));
    assert.equal(f.categories[0].id, "devtool");
    assert.deepEqual(ids(f).slice(0, 3), ["at-a-glance", "getting-started", "commands"]);
  });

  it("a plain web app documents features, API and setup", () => {
    const f = gatherFacts(repo({ "package.json": { name: "notes", dependencies: { next: "15", react: "19" } }, "app/page.tsx": "", "app/settings/page.tsx": "" }));
    assert.equal(f.categories[0].id, "web-app");
    assert.deepEqual(f.pages, ["/", "/settings"]);
    assert.ok(ids(f).includes("interfaces") && !ids(f).includes("models"));
  });

  it("whackiest.json can pin the category and supply the problem statement", () => {
    const f = gatherFacts(repo({ "package.json": { name: "x" }, "whackiest.json": { category: "fintech", problemStatement: "Small shops lose track of credit." } }));
    assert.equal(categorize(f, "fintech")[0].id, "fintech");
    assert.equal(f.problem, "Small shops lose track of credit.");
  });
});

describe("writing the README without losing what people wrote", () => {
  const root = repo({ "package.json": { name: "voicebot", description: "A voice agent", dependencies: { hono: "4", "@modelcontextprotocol/sdk": "1", vitest: "1" }, scripts: { dev: "tsx src/index.ts", "eval:intent": "tsx eval.ts" } }, "src/index.ts": "app.get('/health', h)\napp.all('/mcp/agent', h)", "agent/bot.prompt.md": "# Bot\n" });
  const f = gatherFacts(root);
  const human = "# Voicebot\n\nOur hand-written intro.\n\n## Run it\nnpm start, our way.\n\n## Team\n- Asha\n";

  it("keeps human sections, skips ones they already cover, and places new ones sensibly", async () => {
    const { text, report } = await buildReadme(human, f);
    assert.ok(text.startsWith("# Voicebot\n\nOur hand-written intro."));
    assert.ok(text.includes("## Run it\nnpm start, our way."));
    assert.ok(report.kept.includes("getting-started")); // "Run it" covers it
    assert.ok(text.indexOf("## At a glance") < text.indexOf("## Run it")); // right after the intro
    assert.ok(text.indexOf("## Tech stack") < text.indexOf("## Team")); // before the closing sections
    assert.ok(text.trimEnd().endsWith("- Asha"));
    assert.match(text, /<!-- whackiest:auto models hash=\w+ -->/);
  });

  it("is idempotent: a second run changes nothing", async () => {
    const once = (await buildReadme(human, f)).text;
    const twice = (await buildReadme(once, f)).text;
    assert.equal(twice, once);
  });

  it("refreshes only its own blocks when the project changes", async () => {
    const once = (await buildReadme(human, f)).text;
    const edited = once.replace("our way.", "our way, with a tweak.");
    const changed = gatherFacts(repo({ "package.json": { name: "voicebot", dependencies: { hono: "4", "@modelcontextprotocol/sdk": "1", vitest: "1", next: "15" } }, "src/index.ts": "app.get('/health', h)", "agent/bot.prompt.md": "# Bot\n" }));
    const next = (await buildReadme(edited, changed)).text;
    assert.ok(next.includes("our way, with a tweak.")); // the human edit survives
    assert.match(next, /Next\.js/); // the stack block picked up the new dependency
  });

  it("writes a complete, project-shaped README when there is none", async () => {
    const { text } = await buildReadme("", f);
    assert.match(text, /^# voicebot/);
    for (const h of ["At a glance", "Models and agents", "Evaluation", "Getting started", "Tech stack"]) assert.ok(text.includes(`## ${h}`), h);
  });
});
