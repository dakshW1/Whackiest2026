// whack demo: the whole Brownie Challenge 1 showcase in one command.
// Builds a throwaway git repo in a temp folder, installs the real hooks there, plays each scenario
// through real `git commit` calls, then reads this project for the README part. Nothing in your
// repository changes, and the temp folder is deleted at the end.
//   pnpm whack demo           press Enter between scenes (for presenting)
//   pnpm whack demo --auto    no pauses
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { buildReadme, gatherFacts } from "./readme.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const tty = process.stdout.isTTY;
const C = tty
  ? { b: (s) => `\x1b[1m${s}\x1b[0m`, d: (s) => `\x1b[2m${s}\x1b[0m`, o: (s) => `\x1b[38;5;208m${s}\x1b[0m`, c: (s) => `\x1b[36m${s}\x1b[0m` }
  : { b: (s) => s, d: (s) => s, o: (s) => s, c: (s) => s };

/** The "editor": shows what the developer sees, and can play a developer who rewrites the first line. */
const EDITOR = `import { readFileSync, writeFileSync } from "node:fs";
const f = process.argv[2];
let lines = readFileSync(f, "utf8").split("\\n");
if (process.env.DEMO_REWRITE) { lines[0] = process.env.DEMO_REWRITE; writeFileSync(f, lines.join("\\n")); }
const cut = lines.findIndex((l) => l.startsWith("# Please enter the commit message"));
const shown = (cut < 0 ? lines : lines.slice(0, cut)).filter((l, i, a) => !(l === "#" && i === a.length - 1));
while (shown.length && !shown.at(-1).trim()) shown.pop();
console.log("  ┌─ editor opens with ─────────────────────────────────────────────");
for (const l of shown) console.log("  │ " + l);
console.log("  └─ " + (process.env.DEMO_REWRITE ? "the developer replaces the first line with: " + process.env.DEMO_REWRITE : "the developer saves and closes: approved"));
`;

const FEATURE = `/** Festival greetings Saathi can use on the morning call. */
export function festivalGreeting(name: string, festival: string): string {
  return \`Happy \${festival}, \${name}! Did you make something sweet today?\`;
}

export function isFestivalToday(date: string, festivals: Record<string, string>): string | undefined {
  return festivals[date.slice(5)];
}
`;

async function pause(auto) {
  if (auto || !process.stdin.isTTY) return;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  await new Promise((r) => rl.question(C.d("\n  ⏎  Enter for the next scene "), r));
  rl.close();
}

function scene(n, title, say) {
  console.log(`\n${C.o("━".repeat(72))}\n${C.b(` ${n}. ${title}`)}\n${C.d(`    ${say}`)}\n`);
}

export async function runDemo(args = []) {
  const auto = args.includes("--auto");
  const dir = mkdtempSync(join(tmpdir(), "whackiest-demo-"));
  const editor = join(dir, ".demo-editor.mjs").replace(/\\/g, "/");
  const env = { ...process.env, GIT_EDITOR: `node "${editor}"`, WHACK_AI: "0" };
  delete env.WHACK_SKIP;
  const git = (a, extra = {}) => spawnSync("git", a, { cwd: dir, stdio: "inherit", env: { ...env, ...extra } });
  const quiet = (a, extra = {}) => spawnSync("git", a, { cwd: dir, encoding: "utf8", env: { ...env, ...extra } });
  const show = (cmd) => console.log(`  ${C.c("$")} ${C.b(cmd)}`);
  const write = (p, s) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), s); };

  try {
    // A fresh repository with the real hooks and tools, and nothing else.
    quiet(["init", "-q", "-b", "main"]);
    for (const [k, v] of [["user.name", "wHACKiest demo"], ["user.email", "demo@example.invalid"], ["core.autocrlf", "false"], ["core.hooksPath", ".githooks"], ["commit.gpgsign", "false"]]) quiet(["config", k, v]);
    cpSync(here, join(dir, "tools", "whackiest"), { recursive: true });
    cpSync(join(root, ".githooks"), join(dir, ".githooks"), { recursive: true });
    writeFileSync(editor, EDITOR);
    writeFileSync(join(dir, ".gitignore"), ".demo-editor.mjs\n");
    quiet(["add", "-A"]);
    quiet(["commit", "-q", "-m", "checkpoint: start the demo repository"], { WHACK_SKIP: "1" });

    console.log(`\n${C.b("wHACKiest · Brownie Challenge 1 demo")}`);
    console.log(C.d(`  A throwaway repo with our real git hooks (deleted at the end): ${dir}`));
    await pause(auto);

    scene(1, "A new feature: the commit message writes itself", "The hook reads the staged diff, picks the type, and writes the message into the editor for review.");
    write("apps/server/src/packs/kaiseho/festivals.ts", FEATURE);
    show("git add apps/server/src/packs/kaiseho/festivals.ts");
    quiet(["add", "-A"]);
    show("git commit");
    git(["commit"]);
    await pause(auto);

    scene(2, "A bug fix in my own words: the right prefix is added", "No prefix typed. It spots the guard clause, calls it a fix, and keeps the developer's words.");
    const f = join(dir, "apps/server/src/packs/kaiseho/festivals.ts");
    writeFileSync(f, readFileSync(f, "utf8").replace("  return `Happy", "  if (!festival?.trim()) return `Good morning, ${name}!`;\n  return `Happy"));
    quiet(["add", "-A"]);
    show('git commit -m "handle an empty festival name"');
    git(["commit", "-q", "-m", "handle an empty festival name"]);
    await pause(auto);

    scene(3, "A message that breaks the convention is blocked", "A developer deletes the suggestion and writes 'added stuff'. The commit-msg hook refuses it and shows the fix.");
    appendFileSync(f, 'export const DIWALI = "Diwali";\n');
    quiet(["add", "-A"]);
    show("git commit");
    git(["commit"], { DEMO_REWRITE: "added stuff" });
    quiet(["reset", "-q", "--hard"]);
    await pause(auto);

    scene(4, "A mixed change: flagged, then split into one commit per type", "A component and a doc page staged together. It sees both types, then [s]plit makes two clean commits.");
    write("apps/dashboard/components/FestivalBanner.tsx", 'export function FestivalBanner({ name }: { name: string }) {\n  return <div className="rounded-xl p-3">Happy festival, {name}!</div>;\n}\n');
    write("docs/festivals.md", "# Festivals\n\n" + Array.from({ length: 25 }, (_, i) => `- Note ${i + 1}: Saathi greets Amma warmly on festival mornings and asks what she cooked.`).join("\n") + "\n");
    quiet(["add", "-A"]);
    show("pnpm whack        (answers: s, y, y)");
    spawnSync(process.execPath, [join(dir, "tools/whackiest/cli.mjs")], { cwd: dir, input: "s\ny\ny\n", stdio: ["pipe", "inherit", "inherit"], env });
    console.log("");
    show("git log --oneline");
    git(["log", "--oneline", "-4"]);
    await pause(auto);

    scene(5, "It reads our real history", "The same classifier re-reading KaiseHo's own last commits.");
    show("pnpm whack history 6");
    spawnSync(process.execPath, [join(here, "cli.mjs"), "history", "6"], { cwd: root, stdio: "inherit", env });
    await pause(auto);

    scene(6, "Part 2: a README written for this project (the GitHub Action)", "It works out what the project is, shapes the README for that type, and never touches human-written sections.");
    const facts = gatherFacts(root);
    let before = "";
    try { before = readFileSync(join(root, "README.md"), "utf8"); } catch { /* no README yet */ }
    const { text, report } = await buildReadme(before, facts);
    console.log(`  ${C.b("Project type")}`);
    for (const c of facts.categories) console.log(`    ${C.o("▸")} ${c.id.padEnd(8)} ${C.d(c.why.join(", "))}`);
    console.log(`\n  ${C.b("Sections it writes")}   ${report.generated.join(", ")}`);
    console.log(`  ${C.b("Human sections kept")}  ${report.kept.join(", ") || "none"} ${C.d("(e.g. our own 'Run it' covers Getting started)")}`);
    const fresh = text === before.replace(/\r\n/g, "\n");
    console.log(`  ${C.b("README.md")}            ${fresh ? "already up to date, so the Action makes no commit" : "would be refreshed on the next push"}`);
    const remote = spawnSync("git", ["remote", "get-url", "origin"], { cwd: root, encoding: "utf8" }).stdout.trim().replace(/\.git$/, "").replace(/^git@github\.com:/, "https://github.com/");
    if (remote.startsWith("https://github.com/")) {
      console.log(`\n  ${C.b("Show next in the browser:")}`);
      console.log(`    Action runs  ${remote}/actions/workflows/readme.yml`);
      console.log(`    The README   ${remote}#readme   ${C.d("(press Raw to see the whackiest:auto markers)")}`);
    }
    console.log(`\n${C.o("━".repeat(72))}\n${C.b(" Done.")} ${C.d("Zero dependencies; any repo can use it with one `uses:` line.")}\n`);
  } finally {
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { console.log(C.d(`  (could not delete ${dir}; safe to remove by hand)`)); }
  }
}
