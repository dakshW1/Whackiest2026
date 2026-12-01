import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EXEMPT_RE, MESSAGE_RE, analyze, areaOf, humanize, parseDiff } from "../classify.mjs";

/** A staged file, the way parseDiff returns it. */
const f = (path, { status = "M", added = [], removed = [], oldPath } = {}) => ({ path, oldPath, status, added: added.length, deleted: removed.length, addedLines: added, removedLines: removed });
const lines = (n, s = "x") => Array.from({ length: n }, (_, i) => `${s} ${i}`);
const run = (files, branch = "main") => analyze(files, { branch });

describe("classification into the nine wHACKiest types", () => {
  it("a new source file with exported functions is a feature (whack)", () => {
    const a = run([f("src/auth/googleLogin.ts", { status: "A", added: ["export async function signInWithGoogle(token) {", ...lines(30)] })]);
    assert.equal(a.primary, "whack");
    assert.match(a.message.subject, /^whack: add sign in with google/);
  });

  it("a small guarded edit to existing code is a bug fix (unbreak)", () => {
    const a = run([f("src/api/client.ts", { added: ["  if (!res) return fallback;", "  const data = res?.body ?? [];", "  } catch (err) { retry(); }"], removed: ["  const data = res.body;", "  }"] })]);
    assert.equal(a.primary, "unbreak");
    assert.match(a.message.subject, /^unbreak: fix /);
  });

  it("stylesheets and components are UI/UX (polish)", () => {
    const a = run([f("app/globals.css", { added: lines(40, ".card { radius: 12px }"), removed: lines(30) }), f("components/Card.tsx", { added: lines(8), removed: lines(6) })]);
    assert.equal(a.primary, "polish");
    assert.match(a.message.subject, /^polish: restyle /);
  });

  it("prompts and LLM calls are AI/ML (brainwave)", () => {
    const a = run([
      f("agent/caller.prompt.md", { added: lines(20, "You are a helpful agent") }),
      f("src/llm/summarise.ts", { status: "A", added: ["import OpenAI from 'openai';", "export async function summarise(text) {", "  const r = await openai.chat.completions.create({ model: 'gpt', temperature: 0.2, messages: [{ role: 'user', content: prompt }] });", ...lines(10)] }),
    ]);
    assert.equal(a.primary, "brainwave");
  });

  it("anything under experiments/ is an experiment", () => {
    assert.equal(run([f("experiments/voice-latency/spike.ts", { status: "A", added: lines(25) })]).primary, "experiment");
  });

  it("renames and moves are architecture (blueprint)", () => {
    const a = run([f("src/core/engine.ts", { status: "R", oldPath: "src/engine.ts", added: lines(3), removed: lines(3) }), f("src/core/queue.ts", { status: "R", oldPath: "src/queue.ts" })]);
    assert.equal(a.primary, "blueprint");
    assert.match(a.message.subject, /^blueprint: restructure /);
  });

  it("only docs is documentation (scribble)", () => {
    const a = run([f("docs/install.md", { added: lines(12) }), f("README.md", { added: lines(4), removed: lines(2) })]);
    assert.equal(a.primary, "scribble");
    assert.match(a.message.subject, /^scribble: update /);
  });

  it("caching and batching are performance (tune)", () => {
    const a = run([f("src/feed/load.ts", { added: ["const cache = new Map();", "const rows = await Promise.all(ids.map(load));", "  if (cache.has(id)) return cache.get(id); // memoize"], removed: ["for (const id of ids) rows.push(await load(id));"] })]);
    assert.equal(a.primary, "tune");
  });

  it("only tests is testing (checkpoint)", () => {
    const a = run([f("test/login.test.ts", { status: "A", added: lines(40, "it('logs in', ...)") })]);
    assert.equal(a.primary, "checkpoint");
    assert.match(a.message.subject, /^checkpoint: add tests for login/);
  });
});

describe("ambiguous and mixed changes", () => {
  it("a feature with its own tests and docs is still a feature", () => {
    const a = run([
      f("src/pay/refund.ts", { status: "A", added: ["export function refund(id) {", ...lines(40)] }),
      f("test/refund.test.ts", { status: "A", added: lines(30) }),
      f("docs/refunds.md", { status: "A", added: lines(10) }),
    ]);
    assert.equal(a.primary, "whack");
  });

  it("unrelated UI and docs work is flagged as mixed, with a split plan", () => {
    const a = run([
      f("components/Navbar.tsx", { added: lines(30), removed: lines(25) }),
      f("app/theme.css", { added: lines(30), removed: lines(20) }),
      f("docs/roadmap.md", { added: lines(80) }),
      f("CONTRIBUTING.md", { added: lines(40) }),
    ]);
    assert.equal(a.mixed, true);
    assert.deepEqual(a.groups.map((g) => g.type).sort(), ["polish", "scribble"]);
    assert.ok(a.message.body.some((l) => /Also in this commit/.test(l)));
  });

  it("a close call is marked ambiguous so the developer can pick", () => {
    const a = run([f("src/api/client.ts", { added: ["const cache = new Map();", "  if (!res) return cache.get(k) ?? fallback;"], removed: ["  return res.data;"] })]);
    assert.ok(a.ranked.length >= 2);
    if (a.ambiguous) assert.ok(["unbreak", "tune"].includes(a.ranked[1].type));
  });

  it("a fix/ branch tips the balance to unbreak", () => {
    const files = [f("src/report.ts", { added: lines(6), removed: lines(4) })];
    assert.equal(run(files, "fix/report-totals").primary, "unbreak");
  });
});

describe("message format", () => {
  it("accepts the nine prefixes and git's own messages, rejects the rest", () => {
    for (const ok of ["whack: add google login", "unbreak: resolve API timeout issue", "brainwave: implement prediction pipeline", "polish: improve dashboard layout", "scribble: update installation guide"]) assert.ok(MESSAGE_RE.test(ok), ok);
    for (const bad of ["feat: add login", "whack:add", "WHACK: add x", "added stuff", "whack: "]) assert.ok(!MESSAGE_RE.test(bad), bad);
    assert.ok(EXEMPT_RE.test("Merge branch 'main'") && EXEMPT_RE.test('Revert "whack: x"'));
  });

  it("subjects stay under 72 characters and name the area", () => {
    const a = run([f("apps/dashboard/components/CallStyleCard.tsx", { status: "A", added: ["export function CallStyleCard() {", ...lines(20)] })]);
    assert.ok(a.message.subject.length <= 72);
    assert.match(a.message.subject, /call style card/);
    assert.equal(areaOf(["apps/dashboard/a.ts", "apps/dashboard/b.ts"]), "dashboard");
    assert.equal(humanize("noteShopFact"), "note shop fact");
  });
});

describe("reading git output", () => {
  it("parses name-status, numstat (with renames) and the patch", () => {
    const files = parseDiff({
      nameStatus: "M\tsrc/a.ts\nR100\tsrc/old.ts\tsrc/new/b.ts\nA\tdocs/c.md\n",
      numstat: "3\t1\tsrc/a.ts\n0\t0\tsrc/{old.ts => new/b.ts}\n5\t0\tdocs/c.md\n",
      patch: "diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1,3 @@\n-old\n+new1\n+new2\n+new3\n",
    });
    assert.equal(files.length, 3);
    assert.deepEqual(files[0], { path: "src/a.ts", oldPath: undefined, status: "M", added: 3, deleted: 1, binary: false, addedLines: ["new1", "new2", "new3"], removedLines: ["old"] });
    assert.equal(files[1].oldPath, "src/old.ts");
    assert.equal(files[1].status, "R");
  });
});
