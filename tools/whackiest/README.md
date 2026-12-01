# wHACKiest dev tools: commit classification + personalized README

Our answer to **wHACKiest Brownie Challenge 1**. Two zero-dependency Node tools (Node 18+), plus a GitHub Action. Copy `tools/whackiest/` and `.githooks/` into any repository to use them.

| Part | Where | What it does |
|---|---|---|
| Commit classification | `.githooks/*` → `hook.mjs` + `classify.mjs` | Reads the staged diff, scores it against the 9 wHACKiest types, writes `<prefix>: <description>` for you to review |
| Interactive commits | `pnpm whack` → `cli.mjs` | Accept, edit, change the type, or **split** a mixed change into one commit per type |
| README generator | `.github/workflows/readme.yml` → `action.yml` + `readme.mjs` | Works out what the project is and updates only the README sections it owns |

## 1. Commit classification (git hooks)

Run `pnpm install` once, or `pnpm whack install`. This sets `core.hooksPath=.githooks`.

```
$ git add src/auth/googleLogin.ts test/googleLogin.test.ts
$ git commit
wHACKiest ▸ 2 files staged → whack (new features)
wHACKiest ▸ suggested: whack: add sign in with google, sign out and google login in auth
```

The editor then opens with the suggestion already written. The reasoning sits under it as comments:

```
whack: add sign in with google, sign out and google login in auth

# ------------------------ wHACKiest ------------------------
# Suggested type: whack (New features)
# Scores: whack 98% · checkpoint 2%
# Prefixes: whack, unbreak, polish, brainwave, experiment, blueprint, scribble, tune, checkpoint
# Edit the first line if needed. Save to commit; an empty message aborts.
```

For a close call or a mixed change, the comments also name the runner-up and give the exact `git add` commands to split it. See [`docs/brownie-challenge.md`](../../docs/brownie-challenge.md) for real outputs.

Saving approves the message, any edit is kept, and an empty message aborts the commit.

### The three hooks

| Hook | Job |
|---|---|
| `pre-commit` | Inspects the staged changes, prints the type and the suggestion, and caches the analysis. It never blocks a commit. |
| `prepare-commit-msg` | Writes the suggestion into the message for review. With `git commit -m "add x"` it adds a missing prefix (`whack: add x`) and keeps your words. A foreign prefix like `feat:` is replaced. Merge, squash and amend messages are left alone. |
| `commit-msg` | Enforces `<prefix>: <description>`. If the message doesn't fit, it rejects the commit, shows the suggestion and lists the prefixes. |

### How it decides
- **File signals:**

  | Files | Type |
  |---|---|
  | Docs and READMEs | `scribble` |
  | Test files | `checkpoint` |
  | Stylesheets, components, assets | `polish` |
  | Prompts, model and agent code | `brainwave` |
  | `experiments/`, `playground/`, `prototype/` | `experiment` |
  | Renames, moves, config and infra | `blueprint` |

- **Diff signals:**

  | What changed | Type |
  |---|---|
  | New exports, routes and source files | `whack` |
  | Small balanced edits with guards (`?.`, `??`, `if (!…)`, `catch`, "fix") | `unbreak` |
  | Caching, memoising, batching, `Promise.all` | `tune` |
  | LLM and ML calls | `brainwave` |

- **Branch names** add a hint: `fix/…` leans `unbreak`, `feat/…` leans `whack`.
- **Supporting files count less.** A feature that ships with its tests and docs is still a `whack`. A change that is *only* tests is a `checkpoint`.
- **Ambiguous** (the top two scores are within 25%): the runner-up is shown so you can switch.
- **Mixed** (two or more types that each own distinct files): the message body lists the extra parts. The comments give the exact `git add` commands to split them, and `pnpm whack` → **[s]plit** does it for you, one commit per type.
- **Optional AI wording:** with `WHACK_AI=1` and `GEMINI_API_KEY` set, Gemini rewords the description. The type is always decided by the rules above. Only paths, function names and a few changed lines are sent, with secrets stripped.

### The `whack` CLI

| Command | What it does |
|---|---|
| `pnpm whack` | Interactive commit: [a]ccept, [e]dit, [t]ype, [s]plit, [q]uit |
| `pnpm whack suggest` | Show the classification and the message without committing |
| `pnpm whack history 20` | Re-classify the last 20 commits. Handy to see how it reads real history. |
| `pnpm whack demo` | The whole showcase in a throwaway repo, one scene per Enter (`--auto` for no pauses). Your repository is not touched. |
| `WHACK_SKIP=1 git commit …` | Bypass the hooks once |

## 2. Personalized README (GitHub Action)

`.github/workflows/readme.yml` runs on every push to `main` that touches code, manifests, docs, agents or `whackiest.json`. It runs `node tools/whackiest/cli.mjs readme --write` and commits `README.md` only if it changed.

**What it reads:**
- `whackiest.json`: the problem statement, track, team and an optional pinned category.
- Every `package.json` and `requirements*.txt`.
- `.env.example` files, HTTP routes, MCP doors and tools, Next.js pages, docs, agent prompts, tests and npm scripts.

**What kind of project it is.** It ranks categories with evidence, for example: *AI / ML (MCP tools for AI agents, LLM / voice-AI keys) · Web application (119 HTTP routes)*. The README's shape follows the category:

| Project type | Sections |
|---|---|
| AI / ML | At a glance, Features, **Models and agents, Data and privacy, Evaluation**, API, Getting started, Tech stack, Structure |
| Fintech | At a glance, Features, **Transaction workflow, Security considerations**, API, Data, Getting started, … |
| Developer tool | At a glance, **Getting started, Commands**, API, Features, … |
| Web application | At a glance, Features, **API and interfaces, Getting started**, Tech stack, Structure |

**What people wrote stays.**
- Generated sections live between `<!-- whackiest:auto <id> hash=… -->` and `<!-- /whackiest:auto -->`, and only those are rewritten.
- If a person already wrote a section that covers a topic, that section wins and the generated one is skipped. "Run it" covers Getting started; "What's in the box" covers Features.
- New sections go after the introduction ("At a glance") and before closing sections like Plan or Team.
- When the facts haven't changed, the text stays byte-for-byte the same, so there are no noisy commits.

**Use it in another repository:**
```yaml
- uses: actions/checkout@v4
- uses: shouryez/Whackiest2026/tools/whackiest@main
  with:
    gemini-api-key: ${{ secrets.GEMINI_API_KEY }}   # optional
```

**Run it locally:**
- `pnpm whack readme` prints the result.
- `--write` updates `README.md`.
- `--check` fails if `README.md` is out of date, which is useful in CI.

## Tests

`pnpm test:tools` runs 25 tests (`node:test`, no dependencies):
- the 9 types;
- ambiguous and mixed changes;
- branch hints;
- the message format;
- git diff parsing;
- AI, fintech, devtool and web project detection;
- section preservation;
- idempotence;
- a full README from nothing.
