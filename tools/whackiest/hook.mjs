#!/usr/bin/env node
// Git hook entry points (installed by `whack install`, which sets core.hooksPath=.githooks):
//   pre-commit          inspect the staged changes, print the classification, cache it
//   prepare-commit-msg  write the suggested "<prefix>: <description>" into the commit message,
//                       with the reasoning as comments, so the developer reviews, edits, approves
//   commit-msg          enforce the wHACKiest format on whatever the developer finally wrote
// Set WHACK_SKIP=1 (or use --no-verify) to bypass for a single commit.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { EXEMPT_RE, MESSAGE_RE, PREFIXES, TYPES, analyze, explain } from "./classify.mjs";
import { refine } from "./ai.mjs";

const [mode, msgFile, source] = process.argv.slice(2);
const out = (s) => process.stderr.write(`${s}\n`);
const gitDir = () => execFileSync("git", ["rev-parse", "--git-dir"], { encoding: "utf8" }).trim();
const cachePath = () => join(gitDir(), "whackiest", "last.json");

async function cachedOrFresh() {
  try {
    const c = JSON.parse(readFileSync(cachePath(), "utf8"));
    if (Date.now() - c.at < 10 * 60_000) return c.analysis;
  } catch { /* none yet */ }
  return analyze();
}

async function main() {
  if (process.env.WHACK_SKIP === "1") return;

  if (mode === "pre-commit") {
    const a = analyze();
    if (!a.fileCount) return;
    const subject = await refine(a).catch(() => a.message.subject);
    a.message.subject = subject;
    mkdirSync(join(gitDir(), "whackiest"), { recursive: true });
    writeFileSync(cachePath(), JSON.stringify({ at: Date.now(), analysis: a }));
    out(`wHACKiest ▸ ${a.fileCount} file${a.fileCount === 1 ? "" : "s"} staged → ${a.primary} (${TYPES[a.primary].toLowerCase()})${a.ambiguous ? `, close to ${a.ranked[1].type}` : ""}`);
    out(`wHACKiest ▸ suggested: ${a.message.subject}`);
    if (a.mixed) out(`wHACKiest ▸ mixed change (${a.groups.map((g) => g.type).join(" + ")}): consider splitting it (\`pnpm whack\` → [s]plit)`);
    return;
  }

  if (mode === "prepare-commit-msg") {
    // merge / squash / amend (-c/-C/--amend) messages are git's or already written: leave them.
    if (source === "merge" || source === "squash" || source === "commit") return;
    const current = readFileSync(msgFile, "utf8");
    const a = await cachedOrFresh();
    if (!a.fileCount) return;
    const firstLine = current.split("\n").find((l) => l.trim() && !l.startsWith("#")) ?? "";
    if (source === "message") {
      // `git commit -m "..."`: keep the developer's words, add the prefix if it's missing.
      if (!firstLine || MESSAGE_RE.test(firstLine) || EXEMPT_RE.test(firstLine)) return;
      const bare = firstLine.replace(/^(\w+)(\(.+?\))?!?:\s*/, ""); // drop a foreign prefix like "feat:"
      const fixed = `${a.primary}: ${bare.charAt(0).toLowerCase()}${bare.slice(1)}`;
      writeFileSync(msgFile, current.replace(firstLine, fixed));
      out(`wHACKiest ▸ prefixed your message: "${fixed}" (change it with git commit --amend)`);
      return;
    }
    // Plain `git commit` (or a template): the suggestion goes in, the editor opens for review.
    if (firstLine && MESSAGE_RE.test(firstLine)) return;
    const { subject, body } = a.message;
    const comments = explain(a).map((l) => `# ${l}`);
    writeFileSync(msgFile, [subject, "", ...body, ...(body.length ? [""] : []), ...comments, "#", current.trimStart()].join("\n"));
    return;
  }

  if (mode === "commit-msg") {
    const text = readFileSync(msgFile, "utf8");
    const first = text.split("\n").find((l) => l.trim() && !l.startsWith("#")) ?? "";
    if (MESSAGE_RE.test(first) || EXEMPT_RE.test(first)) return;
    const a = await cachedOrFresh().catch(() => null);
    out("");
    out(`✖ wHACKiest: the first line must be "<prefix>: <description>"`);
    out(`  got:       ${first || "(empty)"}`);
    if (a?.fileCount) out(`  suggested: ${a.message.subject}`);
    out(`  prefixes:  ${PREFIXES.map((p) => `${p} (${TYPES[p].toLowerCase()})`).join(", ")}`);
    out("  Run `pnpm whack` for an interactive commit, or set WHACK_SKIP=1 to bypass once.");
    process.exit(1);
  }
}

// A hook must never break a commit because of its own bug: only commit-msg may refuse, on purpose.
main().catch((e) => { out(`wHACKiest ▸ skipped (${String(e.message).split("\n")[0]})`); });
