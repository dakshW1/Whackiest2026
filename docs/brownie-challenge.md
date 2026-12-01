# Brownie Challenge 1: Intelligent commits + a personalized README

**Team SantaClaude · KaiseHo.** The challenge has two parts:
1. **Pre-commit hooks** that understand staged changes, classify them with the wHACKiest convention and suggest a message you review.
2. **A GitHub Action** that writes and maintains a README specific to the project.

> **Judges:** start with the plain-language [guide for judges](brownie-challenge-guide.md). It explains each keyword and each demo step.

Both are built into this repository and run on every commit and push. The code is in [`tools/whackiest/`](../tools/whackiest/), and its how-to is in [`tools/whackiest/README.md`](../tools/whackiest/README.md).

## How the challenge's requirements are covered

| Requirement | How it's met | Where |
|---|---|---|
| Inspect staged changes before a commit | `pre-commit` reads `git diff --cached` (status, line counts, the patch) | `.githooks/pre-commit` → `hook.mjs` |
| Classify into the wHACKiest categories | File signals and diff signals, scored across all 9 prefixes | `classify.mjs` |
| Meaningful message from the actual changes | A verb chosen per type, plus the new functions, routes and files, plus the area (e.g. `whack: add footer in components`) | `suggestMessage()` |
| Review, edit and approve | `prepare-commit-msg` writes the suggestion and its reasoning into the editor; saving approves it and an empty message aborts. `pnpm whack` offers accept / edit / change type. | `hook.mjs`, `cli.mjs` |
| Ambiguous changes | Top two scores within 25% → "close call", with the runner-up named | `classify()` |
| Changes in several categories | Flagged as mixed, with the extra parts listed in the body and a split plan (`git add …` per type). `pnpm whack` → [s]plit makes one commit per type. | `classify()`, `cli.mjs` |
| Understand the project's purpose | Reads the problem statement (`whackiest.json`), manifests, routes, MCP tools, pages, agents, docs and tests | `readme.mjs` `gatherFacts()` |
| Category, technologies, features | Ranked categories with evidence; the tech stack from dependencies and service keys | `categorize()` |
| Structure adapts to the project type | AI/ML: models, data, evaluation. Fintech: transactions, security. Dev tool: install, commands. Web: API, setup. | `ORDER`, `SECTIONS` |
| No generic templates, existing docs kept | Writes only between its own markers; skips any topic a person already covers; byte-identical when nothing changed | `buildReadme()` |
| Runs automatically on relevant pushes | `.github/workflows/readme.yml`, filtered to code, manifest, doc and config changes | Action |
| Works across repositories | No dependencies; a reusable composite action (`uses: shouryez/Whackiest2026/tools/whackiest@main`); 25 tests across AI, fintech, dev-tool and web fixtures | `action.yml`, `test/` |

## Live demo (about 2 minutes): one command, three steps

```bash
pnpm whack demo
```

It makes a throwaway git repository in a temp folder with our real hooks, makes real commits there, and shows only the results. Press Enter between steps. Nothing in this repository changes, and the temp folder is deleted at the end, even on Ctrl+C. `--auto` runs it without pauses.

| Step | The challenge asked | What the screen shows |
|---|---|---|
| 1 · Commit messages that write themselves | Classify staged changes and write the message | A new feature file → `whack` and its message, committed. Your own words get the right prefix (`unbreak: handle an empty festival name`). "added stuff" is blocked. |
| 2 · Tricky changes | Handle ambiguous and multi-category changes | A component and a doc together → "whack 48% vs scribble 46%, mixed change" → split into a `whack` and a `scribble` commit |
| 3 · A README for this project | A GitHub Action that writes a fitting README on every push | Project type with evidence (AI / ML + web app), the sections it writes, the hand-written sections it keeps, and the Action link |

Afterwards, open the Action link it prints, and the README on GitHub (press **Raw** to show the `whackiest:auto` markers).

## Example outputs

### 1. A feature commit, suggested and approved in the editor

```
$ git add src/auth/googleLogin.ts test/googleLogin.test.ts
$ git commit
wHACKiest ▸ 2 files staged → whack (new features)
wHACKiest ▸ suggested: whack: add sign in with google, sign out and google login in auth
```
The editor opens already filled in:
```
whack: add sign in with google, sign out and google login in auth

# ------------------------ wHACKiest ------------------------
# Suggested type: whack (New features)
# Scores: whack 98% · checkpoint 2%
# Edit the first line if needed. Save to commit; an empty message aborts.
```
The test file rode along with the feature. It counts less, so the commit is still a `whack`.

### 2. A mixed change: flagged, then split into two commits

```
$ pnpm whack suggest
  ▸ scribble    ███████████ 45%
    whack       ██████████ 42%
    polish      ███ 13%
  close call: scribble vs whack
  mixed change: whack (1) + scribble (1)

  scribble: document setup in docs
  Also in this commit:
  - whack (new features): components/Navbar.tsx

  These changes span several types. Consider splitting them:
    git add components/Navbar.tsx   → whack
    git add docs/setup.md   → scribble

$ pnpm whack        # then [s]plit
  commit this part as whack? [Y/n] › y      [master 8863a39] whack: add footer in components
  commit this part as scribble? [Y/n] › y   [master ee1f92e] scribble: document faq in docs
```

### 3. The convention is enforced

```
$ git commit -m "handle missing user"
wHACKiest ▸ prefixed your message: "whack: handle missing user" (change it with git commit --amend)

$ git commit            # someone deletes the prefix in the editor and writes "added stuff"
✖ wHACKiest: the first line must be "<prefix>: <description>"
  got:       added stuff
  suggested: scribble: document setup in docs
  prefixes:  whack (new features), unbreak (bug fixes), polish (ui/ux improvements), …
```

### 4. It reads our real history

`pnpm whack history 10` re-classifies KaiseHo's own commits, made before the hooks existed:

| Commit | Classified as | Suggested message | What we had written |
|---|---|---|---|
| f43d52d | whack | whack: add style of, style guide and style overrides in server | Smarter agents: two real call styles, a shop agent… |
| b2dbc85 | polish *(mixed)* | polish: restyle icon and home page in dashboard | Aangan redesign: Amma's day as a scroll story… |
| 0d806ac | brainwave | brainwave: implement llm cooling down and llm in server | Fail fast when the AI quota is used up… |
| 083d03b | unbreak | unbreak: fix seed in server | Demo setting for the elder's call language |
| d21917d | polish *(mixed)* | polish: restyle elder page and home page in dashboard | Warm editorial redesign with light and dark mode |
| 9ce2955 | brainwave | brainwave: implement connect page in dashboard | Connect page: public MCP URL and setups for Claude |

### 5. The README, written for this project

On the first push, the Action read `whackiest.json` and the repo and decided: **AI / ML** (MCP tools, voice-AI keys, 6 agent definitions) · **Web application** (119 HTTP routes, 25 pages).

- **Added** to [`README.md`](../README.md): At a glance, Models and agents, Data and privacy, Evaluation, API and interfaces, Tech stack, Project structure, Commit convention.
- **Kept** our own "Run it" and "What's in the box" sections; it didn't generate Getting started or Features over them.
- **Result:** 118 lines added, 0 removed.
- **Next run** ([Actions tab](https://github.com/shouryez/Whackiest2026/actions/workflows/readme.yml)): it found nothing to change, so there was no bot commit and no noise.

## Try it

```bash
pnpm install                 # installs the hooks (core.hooksPath=.githooks)
git add -A && git commit     # see the suggestion in your editor
pnpm whack demo              # the 2-minute showcase in a throwaway repo
pnpm whack                   # interactive commit, with [s]plit for mixed changes
pnpm whack history 15        # re-read the last 15 commits
pnpm whack readme            # print the README the Action would write
pnpm test:tools              # 25 tests
```

Optional: with `WHACK_AI=1` and `GEMINI_API_KEY` set, Gemini rewords the commit description and adds a two-sentence overview to the README. The prefix is always decided by the rules. In the Action, add a `GEMINI_API_KEY` repository secret.
