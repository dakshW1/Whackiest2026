# Brownie Challenge 1: guide for judges

**Team SantaClaude · KaiseHo.** A simple walkthrough to read alongside the live demo.

## The challenge in one minute

The organisers asked for two tools:

1. **Smart commit messages.** Before a developer saves their work (a "commit"), a tool looks at what they changed, decides what *kind* of change it is, and writes the message for them, using the 9 wHACKiest keywords below. The developer can review, edit or approve it. It should also cope with changes that are unclear or mix several kinds of work.
2. **A README that writes itself.** A GitHub Action reads the project, works out what kind of project it is (AI, fintech, web app, developer tool…), and writes a README that fits it. It must not wipe out what the team wrote by hand, and it should run on its own after every push.

We built both, and we use them on this repository: every commit since then went through them.

## The 9 keywords

Every commit message starts with one of these words, then a colon, then a short description. For example: `whack: add festival greetings`.

| Keyword | Means | Example message | How our tool spots it |
|---|---|---|---|
| **whack** | A new feature | `whack: add festival greetings` | New code files, new functions, new API routes |
| **unbreak** | A bug fix | `unbreak: handle an empty festival name` | Small edits to existing code that add safety checks or error handling (`if (!x)`, `?.`, `catch`, words like "fix" or "bug") |
| **polish** | Look and feel (UI/UX) | `polish: restyle the health page` | Style files (CSS), screen components, images and fonts |
| **brainwave** | AI / machine learning | `brainwave: improve the call prompt` | Prompt files, AI folders, and code that calls AI models (Gemini, OpenAI, ElevenLabs…) |
| **experiment** | A try-out or prototype | `experiment: try a new voice` | Files in folders like `experiments/`, `playground/`, `prototype/` |
| **blueprint** | Structure and setup (refactoring) | `blueprint: move storage into its own module` | Moved or renamed files, config and deployment files, large reorganisations |
| **scribble** | Documentation | `scribble: document the setup` | `.md` files, `docs/`, READMEs |
| **tune** | Speed and performance | `tune: cache the daily summary` | Code that adds caching, batching or parallel work |
| **checkpoint** | Testing | `checkpoint: add tests for errands` | Test files (`.test.ts`, `tests/` folders) |

**In simple words:** the tool reads **which files** changed (a `.css` file suggests *polish*, a test file suggests *checkpoint*) and **what the changed lines say** (a new function suggests *whack*, a safety check suggests *unbreak*). Each clue adds points to a keyword, and the keyword with the most points wins.

## How it handles the tricky cases

- **Supporting files count less.** A new feature usually comes with its tests and notes. Those count for less, so a feature with tests is still a `whack`, not a `checkpoint`. A commit that is *only* tests is a `checkpoint`.
- **Close call.** If the top two keywords score almost the same (within 25% of each other), the tool says "close call" and names both, so the developer can choose.
- **Mixed change.** If the files clearly belong to different kinds of work (for example, a new screen *and* a big documentation page), the tool says "mixed change". It lists which files belong to which keyword and offers to **split** them into one commit per keyword.
- **Branch names give a hint.** On a branch called `fix/…`, it leans towards `unbreak`; on `feat/…`, towards `whack`.

## What happens during a normal commit

Three small checks run automatically (git "hooks"):

| When | What it does |
|---|---|
| 1. Just before the commit | Reads the changes and prints the keyword it chose and the suggested message |
| 2. When the message editor opens | Writes the suggested message in for you, with the scores underneath. Save to approve, or change it. If you typed your own message without a keyword, it adds the right keyword and keeps your words. |
| 3. After you save the message | Checks that the first line starts with a keyword. If it doesn't (for example "added stuff"), the commit is stopped and the tool shows the suggestion and the list of keywords. |

It never blocks work by mistake: if anything goes wrong inside the tool, the commit goes through as normal. `WHACK_SKIP=1` skips the checks once.

## How the message is written

The message is built from the code change itself, in four parts: **keyword + verb + what changed + where**. Take the demo message `whack: add festival greeting, is festival today and festivals in src`:

| Part | Where it comes from | In the example |
|---|---|---|
| **1. Keyword** | The points system above (which files changed, what the changed lines say) | A new code file with new functions → `whack` |
| **2. Verb** | A fixed verb for each keyword | whack → **add**. Also: unbreak → fix, polish → improve (restyle for style files), scribble → update (document for new docs), tune → speed up, checkpoint → add tests for, blueprint → refactor (restructure for moved files), brainwave → implement (refine for prompt files), experiment → prototype |
| **3. What** | Names found in the added lines: new functions, new API routes, new files. Code names become words (`festivalGreeting` → "festival greeting"). At most three. | **festival greeting**, **is festival today** (the two new functions), **festivals** (the new file) |
| **4. Where** | The folder most changed files sit in | **in src** (in our repo, `apps/dashboard/...` → "in dashboard") |

- **Generic file names are skipped**, like `index`, `utils` or `page`, and the folder name is used instead (`app/connect/page.tsx` → "connect page").
- **Long messages are cut** to 72 characters.
- **For a mixed change**, the other parts are listed under the message ("Also in this commit: …").
- **If you type your own message**, your words are kept and only the keyword is added.
- **No AI is needed.** It's plain rules, so it's fast, free, works offline, and every word can be traced back to the code. Optionally, Gemini can reword the description to read more naturally (`WHACK_AI=1`). The keyword is always chosen by the rules, and only file and function names are sent, never secrets.

**If a judge asks how the message is made:**
> "It's built from the actual change in four parts. The keyword comes from scoring the files and lines. Each keyword has a fixed verb. The subject is the names of the new functions or files it found, turned into plain words. And it adds where, the folder. In this message, 'festival greeting' and 'is festival today' are literally the two functions we wrote."

## Running the demo

In a terminal, in the project folder:

```
pnpm whack demo
```

It makes a temporary practice repository, makes real commits there with our real checks, and shows only the results. **Press Enter to go to the next step.** Your own project is not touched, and the practice folder is deleted at the end.

### Step 1 of 3: Commit messages that write themselves

**What you see:**
```
Staged        src/festivals.ts (new file, 2 new functions)
Detected      whack = New features (100% sure)
Message       whack: add festival greeting, is festival today and festivals in src  ✓ committed

Own words     "handle an empty festival name" → unbreak: handle an empty festival name (spotted a bug fix)
Bad message   "added stuff" → ✖ blocked (must be <prefix>: <description>)
```

**What it means:**
- We added a new file with two new functions. The tool called it a **new feature (`whack`)** and wrote the message.
- Then we wrote our own message, "handle an empty festival name", with no keyword. The code change was a safety check, so the tool recognised a **bug fix** and added `unbreak:`, keeping our words.
- Finally, someone tried the message "added stuff". It **was blocked**, because it doesn't start with a keyword.

**What to say:**
> "We added a feature and it wrote the message for us. When we use our own words it adds the right keyword; here it noticed a bug fix. And a vague message like 'added stuff' is not allowed."

### Step 2 of 3: Tricky changes

**What you see:**
```
Staged        components/FestivalBanner.tsx + docs/festivals.md
Detected      whack 48%  vs  scribble 46%  → mixed change
Split into    whack: add festival banner in components  ✓
              scribble: document festivals in docs  ✓
```

**What it means:**
- A new screen component and a documentation page were saved together.
- It's about half feature (`whack`) and half documentation (`scribble`), so the tool called it a **mixed change**.
- It **split it into two separate commits**, each with the right keyword.

**What to say:**
> "Real work is often mixed. The tool noticed this was half feature and half documentation, and split it into two clean commits."

### Step 3 of 3: A README written for this project

**What you see:**
```
Project type  AI / ML (MCP tools for AI agents, LLM / voice-AI keys, 6 agent definitions) + Web app, Developer tool
It writes     at-a-glance, models, data, evaluation, interfaces, tech-stack, structure, contributing
It keeps      features, getting-started (sections our team wrote by hand)
Runs on       every push · https://github.com/shouryez/Whackiest2026/actions/workflows/readme.yml
```

**What it means:**
- It read our real repository and decided KaiseHo is mainly an **AI project**, and also a web app. It shows the evidence: AI tools, voice-AI keys, agent files.
- Because it's an AI project, it writes sections an AI project needs: **Models and agents, Data and privacy, Evaluation**. A fintech project would get *Transactions* and *Security* instead, and a developer tool would get *Install* and *Commands*.
- It **keeps** sections the team wrote by hand. We already have our own "Run it" and "What's in the box" sections, so it doesn't generate *Getting started* or *Features* on top of them.
- It runs by itself on every push, as a **GitHub Action**.

**What to say:**
> "Part two reads the whole project, decides it's an AI project, and writes README sections that suit an AI project, while keeping what we wrote ourselves. It runs automatically on every push."

**Optional:** open the Action link to show the green runs. Then open the README on GitHub, press **Raw**, and search for `whackiest:auto`. The generated sections sit between these markers, and the tool only ever changes text inside them.

## How the README tool works, in plain words

1. **It reads the project:** our problem statement (`whackiest.json`), the package lists, the API routes, the AI agent files, the pages, the docs and the tests.
2. **It decides the project type**, with evidence, and picks the README sections and their order for that type.
3. **It fills the sections from facts it found:** the real tech stack, real routes, real folder structure and real test counts, not a generic template.
4. **It protects human writing.** It only edits between its own markers, and skips any topic a person already wrote about.
5. **It stays quiet when nothing changed.** If the project hasn't changed, the README stays exactly the same and no commit is made, so there's no bot noise.

## Quick answers

- **Is it just AI guessing?** No. The keyword comes from clear rules (files plus changed lines), so every decision can be explained. AI (Gemini) can *optionally* polish the wording of the description, but it never picks the keyword.
- **What if it picks the wrong keyword?** The developer changes it in the editor, or uses `pnpm whack` to choose another keyword from a list.
- **Does it work in other projects?** Yes. It has no dependencies (just Node), and any GitHub repository can use the README Action with one line.
- **Is it tested?** Yes, 25 automated tests (`pnpm test:tools`). They cover all 9 keywords, close calls, mixed changes, and AI, fintech, developer-tool and web-app projects.

## Where the code is

| Part | Files |
|---|---|
| Keyword detection and messages | `tools/whackiest/classify.mjs` |
| The three commit checks | `.githooks/` → `tools/whackiest/hook.mjs` |
| `pnpm whack` (commit, split, history, demo) | `tools/whackiest/cli.mjs`, `tools/whackiest/demo.mjs` |
| README generator and Action | `tools/whackiest/readme.mjs`, `tools/whackiest/action.yml`, `.github/workflows/readme.yml` |
| Tests | `tools/whackiest/test/` |

More detail: [`docs/brownie-challenge.md`](brownie-challenge.md) and [`tools/whackiest/README.md`](../tools/whackiest/README.md).
