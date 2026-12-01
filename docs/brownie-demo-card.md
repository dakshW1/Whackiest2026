# Brownie Challenge 1: demo card

*Keep this open while presenting. About 3 minutes.*

## Before you start

1. Open the project in **VS Code**, then open the terminal: **Ctrl + `**
2. Make the text bigger: click in the terminal and press **Ctrl + =** two or three times.
3. Keep these open in the browser:
   - GitHub Actions: https://github.com/shouryez/Whackiest2026/actions/workflows/readme.yml
   - README: https://github.com/shouryez/Whackiest2026#readme

## 1. Introduce it (15 seconds)

> "Brownie Challenge 1 asked for two things. First: when a developer commits, the tool reads the change, picks the right wHACKiest keyword, like **whack** for a feature or **unbreak** for a bug fix, and writes the commit message. Second: a README that writes itself for the project. Let me run it."

Type this and press **Enter**:

```
pnpm whack demo
```

> "This makes a temporary practice repo with our real git hooks, so these are real commits. Our own project isn't touched."

Press **Enter** to start.

## 2. Step 1 of 3: commit messages that write themselves

**On screen:** `Detected whack = New features` · `Message whack: add festival greeting…` · `Own words → unbreak: …` · `"added stuff" → ✖ blocked`

> "We added a new file with two functions. It detected a **new feature**, so `whack`, and wrote the message itself: 'festival greeting' and 'is festival today' are the names of the two functions we wrote. When I write my own message, it keeps my words and adds the keyword. Here it saw a safety check and knew it was a **bug fix**, so `unbreak`. And a vague message like 'added stuff' gets **blocked**."

Press **Enter**.

## 3. Step 2 of 3: tricky changes

**On screen:** `whack 48% vs scribble 46% → mixed change` · `Split into` two commits

> "Real work is often mixed. Here a screen component and a docs page were saved together. It saw it's half feature and half documentation, so **mixed**, and **split it into two clean commits**, each with the right keyword."

Press **Enter**.

## 4. Step 3 of 3: a README for this project

**On screen:** `Project type AI / ML (…)` · `It writes …` · `It keeps …` · `Runs on every push`

> "Part two is a GitHub Action. It read our whole project and decided it's an **AI project**, and showed why: AI tools, voice-AI keys, agent files. So it writes sections an AI project needs: models, data, evaluation. A fintech project would get transactions and security instead. And it **keeps the sections we wrote ourselves**. It runs by itself on every push."

**Optional (30 seconds):**
- Open the **Actions** tab and show the green runs.
- Open the **README**, press **Raw**, and press **Ctrl + F** for `whackiest:auto`.

> "It only edits between these markers. Everything else is ours."

## 5. Close (10 seconds)

> "No dependencies, 25 automated tests, and any repo can use it. Every commit in our project since then was written this way."

---

## The 9 keywords

| Keyword | Means | Keyword | Means |
|---|---|---|---|
| **whack** | new feature | **blueprint** | structure / refactor |
| **unbreak** | bug fix | **scribble** | documentation |
| **polish** | look and feel (UI) | **tune** | speed / performance |
| **brainwave** | AI / ML | **checkpoint** | tests |
| **experiment** | try-out / prototype | | |

## If the judges ask

**How does it pick the keyword?**
> "Points. Each changed file and line gives clues: a CSS file points to *polish*, a test file to *checkpoint*, a new function to *whack*, a safety check like `if (!x)` to *unbreak*. The keyword with the most points wins. Tests and docs that come with a feature count less, so a feature with its tests is still a feature."

**How does it write the message?**
> "Four parts from the real change: **keyword + verb + what + where**. Each keyword has a verb ('add' for whack, 'fix' for unbreak). The 'what' is the names of new functions or files, turned into words. The 'where' is the folder. So every word comes from our code."

**Is it AI?**
> "No, it's rules: fast, free and explainable. Optionally Gemini can reword the description, but the keyword is always chosen by our rules."

**What if it's wrong?**
> "The developer can edit the message before saving, or run `pnpm whack` to choose another keyword."

**What if it's unclear?**
> "If two keywords score close, it says 'close call' and shows both. If the files belong to different kinds of work, it says 'mixed change' and offers to split them."

**Does the README tool overwrite our writing?**
> "Never. It only changes text between its own markers, skips topics we already wrote about, and makes no commit if nothing changed."

---

## What runs behind each Enter

`pnpm whack demo` only runs normal git commands; our hooks do the rest. These are the real commands, in order (from `tools/whackiest/demo.mjs`). A judge can type them in any repo with our hooks and get the same results.

**Setup (before Step 1), in a new temp folder:**
```
git init -b main
git config core.hooksPath .githooks          # switch on our 3 hooks
# copy tools/whackiest/ and .githooks/ in
git add -A
WHACK_SKIP=1 git commit -m "checkpoint: start the demo repository"
```

**Step 1: commit messages that write themselves**
```
# create src/festivals.ts (a new file with 2 new functions)
git add -A
git commit
```
→ `pre-commit` reads the change: **whack**.
→ `prepare-commit-msg` writes the suggested message into the editor.
→ The message is saved as-is, and `commit-msg` checks it.

```
# add a safety check: if (!festival?.trim()) …
git add -A
git commit -m "handle an empty festival name"
```
→ The keyword is added for you: **unbreak: handle an empty festival name**.

```
# add one more line to the file
git add -A
git commit        # in the editor, the first line is replaced with "added stuff"
```
→ `commit-msg` **blocks** it, because it has no keyword.

```
git reset --hard  # throw that attempt away
```

**Step 2: tricky changes**
```
# create components/FestivalBanner.tsx and docs/festivals.md
git add -A
pnpm whack        # answers: s (split), y, y
```
Behind `[s]plit`, `pnpm whack` runs:
```
git reset
git add components/FestivalBanner.tsx   →  git commit   (whack: add festival banner in components)
git add docs/festivals.md               →  git commit   (scribble: document festivals in docs)
```

**Step 3: a README for this project**
```
pnpm whack readme --check    # reads our real repo; changes nothing
```
On GitHub, the Action (`.github/workflows/readme.yml`) runs this on every push:
```
node tools/whackiest/cli.mjs readme --write
git commit -m "scribble: refresh README from the project's contents"   # only if README.md changed
git push
```

**At the end:** the temp folder is deleted. Nothing was committed or pushed to our repository.

## Try it by hand in our repo

```
git add <file>
git commit            # see the suggestion in the editor
pnpm whack suggest    # show the keyword and message without committing
pnpm whack            # accept / edit / change keyword / split
```

---

**If something goes wrong:**
- **It gets stuck:** press **Ctrl + C** and run `pnpm whack demo` again. It cleans up after itself.
- **`pnpm whack demo` says "usage"** instead of starting: run `git checkout main` and `git pull`, then try again.

More detail: [guide for judges](brownie-challenge-guide.md)
