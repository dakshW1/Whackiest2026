#!/usr/bin/env node
// whack: the wHACKiest developer CLI.
//   whack                 interactive commit: review the suggestion, accept / edit / change type / split
//   whack suggest         print the classification and the suggested message for what's staged
//   whack history [n]     re-classify the last n commits (shows how the classifier reads real history)
//   whack readme [--write|--check]   generate or update the README (the GitHub Action runs --write)
//   whack install         install the git hooks (core.hooksPath=.githooks); runs on `pnpm install`
//   whack demo [--auto]   the Brownie Challenge showcase in a throwaway repo (nothing in yours changes)
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { MESSAGE_RE, PREFIXES, TYPES, analyze, classify, commitChanges, explain, stagedChanges, suggestMessage } from "./classify.mjs";
import { refine } from "./ai.mjs";
import { buildReadme, gatherFacts } from "./readme.mjs";

const [cmd = "commit", ...args] = process.argv.slice(2);
const git = (a) => execFileSync("git", a, { encoding: "utf8" });
const C = process.stdout.isTTY ? { b: (s) => `\x1b[1m${s}\x1b[0m`, d: (s) => `\x1b[2m${s}\x1b[0m`, o: (s) => `\x1b[38;5;208m${s}\x1b[0m`, g: (s) => `\x1b[32m${s}\x1b[0m` } : { b: (s) => s, d: (s) => s, o: (s) => s, g: (s) => s };

function printAnalysis(a) {
  console.log(`\n${C.b("wHACKiest")} ${C.d(`· ${a.fileCount} staged file${a.fileCount === 1 ? "" : "s"}`)}`);
  for (const r of a.ranked.slice(0, 4)) console.log(`  ${r.type === a.primary ? C.o("▸") : " "} ${r.type.padEnd(11)} ${"█".repeat(Math.max(1, Math.round(r.share * 24)))} ${Math.round(r.share * 100)}%`);
  if (a.ambiguous) console.log(C.d(`  close call: ${a.ranked[0].type} vs ${a.ranked[1].type}`));
  if (a.mixed) console.log(C.d(`  mixed change: ${a.groups.map((g) => `${g.type} (${g.files.length})`).join(" + ")}`));
  console.log(`\n  ${C.b(a.message.subject)}`);
  for (const l of a.message.body) console.log(`  ${C.d(l)}`);
}

function commit(subject, body = []) {
  const msg = [subject, ...(body.length ? ["", ...body] : [])].join("\n");
  const r = spawnSync("git", ["commit", "-F", "-"], { input: msg, stdio: ["pipe", "inherit", "inherit"], env: { ...process.env, WHACK_CONFIRMED: "1" } });
  return r.status === 0;
}

async function interactive() {
  let a = analyze();
  if (!a.fileCount) { console.log("Nothing staged. `git add` your changes first."); return; }
  a.message.subject = await refine(a);
  // A line queue instead of rl.question: works the same when answers are typed or piped in.
  const rl = createInterface({ input: process.stdin, terminal: false });
  const queue = [], waiting = [];
  let closed = false;
  rl.on("line", (l) => (waiting.length ? waiting.shift()(l) : queue.push(l)));
  rl.on("close", () => { closed = true; while (waiting.length) waiting.shift()("q"); });
  const next = () => (queue.length ? Promise.resolve(queue.shift()) : closed ? Promise.resolve("q") : new Promise((r) => waiting.push(r)));
  // Piped answers aren't echoed by a terminal, so print them (keeps `whack demo` and scripted runs readable).
  const ask = (prompt) => { process.stdout.write(prompt); return process.stdin.isTTY ? next() : next().then((a) => (process.stdout.write(`${a}
`), a)); };
  try {
    for (;;) {
      printAnalysis(a);
      const choice = (await ask(`\n  ${C.g("[a]")}ccept  ${C.g("[e]")}dit  ${C.g("[t]")}ype  ${C.g("[s]")}plit  ${C.g("[q]")}uit › `)).trim().toLowerCase();
      if (choice === "" || choice === "a") { if (commit(a.message.subject, a.message.body)) console.log(C.g("\n  ✓ committed")); return; }
      if (choice === "q") return;
      if (!["e", "t", "s"].includes(choice)) { console.log(C.d("  choose a, e, t, s or q")); continue; }
      if (choice === "e") {
        const desc = (await ask(`  description (${a.primary}: …) › `)).trim();
        if (desc) a.message.subject = `${a.primary}: ${desc.replace(new RegExp(`^(${PREFIXES.join("|")}):\\s*`), "")}`;
        continue;
      }
      if (choice === "t") {
        console.log(PREFIXES.map((p, i) => `   ${i + 1}. ${p.padEnd(11)} ${C.d(TYPES[p])}`).join("\n"));
        const n = Number((await ask("  type number › ")).trim());
        const p = PREFIXES[n - 1];
        if (p) { a.primary = p; a.message.subject = a.message.subject.replace(/^\w+:/, `${p}:`); }
        continue;
      }
      if (choice === "s") {
        if (!a.mixed) { console.log(C.d("  Nothing to split: these changes are one type.")); continue; }
        // Only safe when no file is partly staged (otherwise re-staging would pull in extra hunks).
        const partly = git(["diff", "--name-only"]).split("\n").filter(Boolean);
        const staged = a.files.map((f) => f.path);
        if (staged.some((p) => partly.includes(p))) { console.log(C.d("  Some files are only partly staged; split them by hand with `git add -p`.")); continue; }
        git(["reset", "-q"]);
        // Lockfiles and other files that belong to no group ride along with the first commit; renames bring their old path.
        const inGroups = new Set(a.groups.flatMap((g) => g.files));
        const loose = staged.filter((p) => !inGroups.has(p));
        const withOld = (ps) => ps.flatMap((p) => [p, a.files.find((f) => f.path === p)?.oldPath].filter(Boolean));
        for (const [i, g] of a.groups.entries()) {
          execFileSync("git", ["add", "-A", "--", ...withOld([...g.files, ...(i === 0 ? loose : [])])]);
          const sub = analyze(stagedChanges());
          sub.message.subject = sub.message.subject.replace(/^\w+:/, `${g.type}:`);
          printAnalysis(sub);
          const ok = (await ask(`  commit this part as ${C.o(g.type)}? [Y/n] › `)).trim().toLowerCase();
          if (ok === "n") { git(["reset", "-q"]); console.log(C.d("  left unstaged")); continue; }
          commit(sub.message.subject, sub.message.body);
        }
        return;
      }
    }
  } finally { rl.close(); }
}

function history(n = 15) {
  const shas = git(["log", `-${n}`, "--format=%h%x09%s"]).trim().split("\n").filter(Boolean);
  console.log(`\n${C.b("wHACKiest")} re-reads your last ${shas.length} commits:\n`);
  console.log(`  ${"commit".padEnd(8)} ${"would be".padEnd(11)} ${"suggested message".padEnd(62)} original`);
  for (const line of shas) {
    const [sha, subject] = line.split("\t");
    const files = commitChanges(sha);
    if (!files.length) continue;
    const r = classify(files);
    const m = suggestMessage(files, r);
    console.log(`  ${C.d(sha.padEnd(8))} ${C.o(r.primary.padEnd(11))} ${m.subject.slice(0, 62).padEnd(62)} ${C.d(subject.slice(0, 48))}${r.mixed ? C.d("  [mixed]") : ""}`);
  }
  console.log("");
}

async function readme() {
  const write = args.includes("--write"), check = args.includes("--check");
  const facts = gatherFacts(process.cwd());
  const before = existsSync("README.md") ? readFileSync("README.md", "utf8") : "";
  const { text, report } = await buildReadme(before, facts);
  const changed = text !== before.replace(/\r\n/g, "\n");
  console.error(`wHACKiest README · project type: ${facts.categories.map((c) => `${c.id} (${c.why.join(", ")})`).join(" · ")}`);
  console.error(`  generated: ${report.generated.join(", ") || "none"} · kept your sections: ${report.kept.join(", ") || "none"}${report.skipped.length ? ` · removed: ${report.skipped.join(", ")}` : ""}`);
  if (write) { if (changed) writeFileSync("README.md", text); console.error(changed ? "  README.md updated" : "  README.md already up to date"); return; }
  if (check) { if (changed) { console.error("  README.md is out of date: run `pnpm whack readme --write`"); process.exit(1); } return; }
  process.stdout.write(text);
}

function install() {
  if (process.env.CI) return;
  try { git(["rev-parse", "--git-dir"]); } catch { return; }
  git(["config", "core.hooksPath", ".githooks"]);
  for (const h of ["pre-commit", "prepare-commit-msg", "commit-msg"]) if (existsSync(`.githooks/${h}`)) try { chmodSync(`.githooks/${h}`, 0o755); } catch { /* windows */ }
  console.log("wHACKiest hooks installed (core.hooksPath=.githooks). Bypass once with WHACK_SKIP=1.");
}

const run = { commit: interactive, suggest: () => { const a = analyze(); if (!a.fileCount) return console.log("Nothing staged."); printAnalysis(a); console.log(""); for (const l of explain(a)) console.log(C.d(`  ${l}`)); }, history: () => history(Number(args[0]) || 15), readme, install, demo: () => import("./demo.mjs").then((m) => m.runDemo(args)), check: () => { const m = args.join(" "); process.exit(MESSAGE_RE.test(m) ? 0 : 1); } }[cmd];
if (!run) { console.log("usage: whack [commit|suggest|history [n]|readme [--write|--check]|install|demo [--auto]]"); process.exit(1); }
await run();
