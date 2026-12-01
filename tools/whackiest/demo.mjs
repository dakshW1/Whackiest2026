// whack demo: Brownie Challenge 1 in three steps, for presenting.
// Builds a throwaway git repo in a temp folder with our real hooks, makes real commits there, and
// prints only the results. Nothing in your repository changes; the temp folder is deleted at the end.
//   pnpm whack demo           press Enter between steps
//   pnpm whack demo --auto    no pauses
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { TYPES, analyze } from "./classify.mjs";
import { buildReadme, gatherFacts } from "./readme.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const tty = process.stdout.isTTY;
const paint = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const C = { b: paint("1"), d: paint("2"), o: paint("38;5;208"), g: paint("32"), r: paint("31") };
const pct = (x) => `${Math.round(x * 100)}%`;

/** Stand-in for the editor: accepts the suggestion, or plays a developer who types their own first line. */
const EDITOR = `import { readFileSync, writeFileSync } from "node:fs";
if (process.env.DEMO_REWRITE) {
  const lines = readFileSync(process.argv[2], "utf8").split("\\n");
  lines[0] = process.env.DEMO_REWRITE;
  writeFileSync(process.argv[2], lines.join("\\n"));
}
`;

const FEATURE = `/** Festival greetings Saathi can use on the morning call. */
export function festivalGreeting(name: string, festival: string): string {
  return \`Happy \${festival}, \${name}! Did you make something sweet today?\`;
}

export function isFestivalToday(date: string, festivals: Record<string, string>): string | undefined {
  return festivals[date.slice(5)];
}
`;

let cleanup = () => {};
async function pause(auto) {
  if (auto || !process.stdin.isTTY) return;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  rl.on("SIGINT", () => { rl.close(); cleanup(); console.log(""); process.exit(130); }); // Ctrl+C still deletes the temp repo
  await new Promise((r) => rl.question(C.d("\n   Press Enter for the next step "), r));
  rl.close();
}

function header(n, title, asked, happening) {
  console.log(`\n${C.o("━".repeat(70))}`);
  console.log(C.b(` STEP ${n} of 3 · ${title}`));
  console.log(`${C.d("   The challenge asked:")} ${asked}`);
  console.log(`${C.d("   What happens:")}        ${happening}\n`);
}
const row = (label, value) => console.log(`   ${C.d(label.padEnd(14))}${value}`);

export async function runDemo(args = []) {
  const auto = args.includes("--auto");
  const home = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "whackiest-demo-"));
  const editor = join(dir, ".demo-editor.mjs").replace(/\\/g, "/");
  const env = { ...process.env, GIT_EDITOR: `node "${editor}"`, WHACK_AI: "0" };
  delete env.WHACK_SKIP;
  const git = (a, extra = {}) => spawnSync("git", a, { cwd: dir, encoding: "utf8", env: { ...env, ...extra } });
  const lastSubjects = (n) => git(["log", `-${n}`, "--format=%s"]).stdout.trim().split("\n").reverse();
  const write = (p, s) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), s); };
  cleanup = () => {
    process.chdir(home);
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { console.log(C.d(`  (could not delete ${dir}; safe to remove by hand)`)); }
  };
  process.once("SIGINT", () => { cleanup(); process.exit(130); });

  try {
    // A fresh repository with the real hooks and tools in it.
    git(["init", "-q", "-b", "main"]);
    for (const [k, v] of [["user.name", "wHACKiest demo"], ["user.email", "demo@example.invalid"], ["core.autocrlf", "false"], ["core.hooksPath", ".githooks"], ["commit.gpgsign", "false"]]) git(["config", k, v]);
    cpSync(here, join(dir, "tools", "whackiest"), { recursive: true });
    cpSync(join(root, ".githooks"), join(dir, ".githooks"), { recursive: true });
    writeFileSync(editor, EDITOR);
    writeFileSync(join(dir, ".gitignore"), ".demo-editor.mjs\n");
    git(["add", "-A"]);
    git(["commit", "-q", "-m", "checkpoint: start the demo repository"], { WHACK_SKIP: "1" });
    process.chdir(dir); // analyze() reads the staged changes of the current repository

    console.log(`\n${C.b(" wHACKiest · Brownie Challenge 1")}  ${C.d("3 steps · real git hooks in a throwaway repo")}`);
    await pause(auto);

    // ---------- STEP 1 ----------
    header(1, "Commit messages that write themselves",
      "classify staged changes and write the commit message",
      "we add a new feature file and run git commit");
    write("src/festivals.ts", FEATURE);
    git(["add", "-A"]);
    let a = analyze();
    row("Staged", "src/festivals.ts (new file, 2 new functions)");
    row("Detected", `${C.o(a.primary)} = ${TYPES[a.primary]} ${C.d(`(${pct(a.ranked[0].share)} sure)`)}`);
    git(["commit"]);
    row("Message", `${C.b(lastSubjects(1)[0])}  ${C.g("✓ committed")}`);
    console.log(C.d("\n   The developer can edit this message before saving. Two more checks:"));

    const f = join(dir, "src/festivals.ts");
    writeFileSync(f, readFileSync(f, "utf8").replace("  return `Happy", "  if (!festival?.trim()) return `Good morning, ${name}!`;\n  return `Happy"));
    git(["add", "-A"]);
    git(["commit", "-q", "-m", "handle an empty festival name"]);
    row("Own words", `"handle an empty festival name" → ${C.b(lastSubjects(1)[0])} ${C.d("(spotted a bug fix)")}`);

    appendFileSync(f, 'export const DIWALI = "Diwali";\n');
    git(["add", "-A"]);
    const bad = git(["commit"], { DEMO_REWRITE: "added stuff" });
    row("Bad message", `"added stuff" → ${bad.status !== 0 ? C.r("✖ blocked") : "accepted?"} ${C.d("(must be <prefix>: <description>)")}`);
    git(["reset", "-q", "--hard"]);
    await pause(auto);

    // ---------- STEP 2 ----------
    header(2, "Tricky changes: mixed or unclear",
      "handle changes that are ambiguous or belong to several categories",
      "we stage a UI component and a docs page together");
    write("components/FestivalBanner.tsx", 'export function FestivalBanner({ name }: { name: string }) {\n  return <div className="rounded-xl p-3">Happy festival, {name}!</div>;\n}\n');
    write("docs/festivals.md", "# Festivals\n\n" + Array.from({ length: 25 }, (_, i) => `- Note ${i + 1}: Saathi greets Amma warmly on festival mornings and asks what she cooked.`).join("\n") + "\n");
    git(["add", "-A"]);
    a = analyze();
    row("Staged", "components/FestivalBanner.tsx + docs/festivals.md");
    row("Detected", `${a.ranked.slice(0, 2).map((r) => `${C.o(r.type)} ${pct(r.share)}`).join("  vs  ")}  ${C.d(a.mixed ? "→ mixed change" : a.ambiguous ? "→ close call" : "")}`);
    spawnSync(process.execPath, [join(dir, "tools/whackiest/cli.mjs")], { cwd: dir, input: "s\ny\ny\n", encoding: "utf8", env });
    const [one, two] = lastSubjects(2);
    row("Split into", `${C.b(one)}  ${C.g("✓")}`);
    row("", `${C.b(two)}  ${C.g("✓")}`);
    console.log(C.d("\n   One clean commit per type instead of one confusing commit."));
    await pause(auto);

    // ---------- STEP 3 ----------
    header(3, "A README written for this project",
      "a GitHub Action that writes a README to fit the project, on every push",
      "the same generator the Action runs reads the KaiseHo repository");
    const facts = gatherFacts(root);
    let before = "";
    try { before = readFileSync(join(root, "README.md"), "utf8"); } catch { /* no README yet */ }
    const { report } = await buildReadme(before, facts);
    const names = { "ai-ml": "AI / ML", "web-app": "Web app", devtool: "Developer tool", fintech: "Fintech" };
    const [top, ...rest] = facts.categories;
    row("Project type", `${C.o(names[top.id] ?? top.id)} ${C.d(`(${top.why.slice(0, 3).join(", ")})`)}${rest.length ? ` + ${rest.map((c) => names[c.id] ?? c.id).join(", ")}` : ""}`);
    row("It writes", report.generated.join(", "));
    row("It keeps", `${report.kept.join(", ") || "none"} ${C.d("(sections our team wrote by hand)")}`);
    const remote = spawnSync("git", ["remote", "get-url", "origin"], { cwd: root, encoding: "utf8" }).stdout.trim().replace(/\.git$/, "").replace(/^git@github\.com:/, "https://github.com/");
    if (remote.startsWith("https://github.com/")) row("Runs on", `every push · ${remote}/actions/workflows/readme.yml`);
    console.log(`\n${C.o("━".repeat(70))}\n${C.b(" Done.")} ${C.d("Zero dependencies; works in any repo.")}\n`);
  } finally {
    cleanup();
  }
}
