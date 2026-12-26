---
name: websiap-orchestrator
description: Run many websiap projects from one session. Brief the user on what every usecase needs, hand work to one visible Claude worker per project in its own Herdr tab (hc), on the CCS profile and model the user picks, then check the results. Use only when the user asks for the orchestrator, for a status across projects, or to delegate work to project workers.
---

# Orchestrate the projects

The user talks to this session only. You brief, delegate, and verify; workers do the work. Do not edit a project yourself, and never act as the orchestrator when your own task came from one (a worker does not start workers).

## Before you start

- Work from the starter's main checkout. `echo $HC_TERMINAL_ID` must print an address: it is where workers report. When it is empty, or `hc` is missing, you can still brief; ask the user to open the session in Herdr before you delegate.
- `hc --skill` is the manual of the installed version. Trust it over this file. `hc` is not the older `herdr` command.
- `hc ls` shows live terminals, the user's own sessions included. Nothing about the workers is kept in this session: `hc ls`, each HANDOFF, and git are enough to start over.

## Brief

```sh
git fetch --all --quiet
.agents/skills/websiap-orchestrator/brief.sh             # every usecase worktree
.agents/skills/websiap-orchestrator/brief.sh <folder>... # some, or projects in their own repository
hc ls
```

Answer with a short list, most useful first, in three groups:

1. **Needs the user**: a decision, a push, a release, a deploy, a test on a real device, an account or key.
2. **Can start now**: a next step in the plan that waits for nobody.
3. **Running**: workers and sessions, with their status.

A handoff can be out of date. When commits are newer than it, or it does not say what is next, check git and the project's PLAN before you repeat what it says. A `usecase/*` branch without a worktree is not in the briefing: name it only when asked (`git branch -r`).

## Delegate

One worker per project, at most three working at once (more only when the user asks: tests and dev servers are heavy). Agree with the user on which tasks to start, unless they already named them.

1. **Look for a session first.** When `hc ls` shows an agent in that worktree, do not start a second one: two agents in one working tree overwrite each other. Send the task there if it is your worker; if it is the user's own session, ask first.
2. **Check the worktree.** Uncommitted changes belong to somebody: ask before a worker builds on them. No worktree: `git worktree add ../websiap-starterkit-<project> usecase/<project>`.
3. **Pick the profile.** The CCS profile is `personal` unless the user names another, for one task or for all of them. `ccs auth list` lists them. A worker does not inherit your account, so always start it through `ccs <profile>`; without CCS on the computer, use plain `claude` and say so.
   **Model and effort**: leave them out for the profile's default. Add `--model <opus|sonnet|haiku|full name>` and `--effort <low|medium|high|xhigh|max>` when the user names one; you may propose a cheaper model for simple, mechanical work. To change either later, start a new worker.
4. **Start it** in a tab of this window:

```sh
space=$(hc get "$HC_TERMINAL_ID" | jq -r '.labels["herdr.space"] // empty')
task=$(cat <<TASK
You are the worker for the websiap project <project>. An orchestrator session started you for the user.
Task: <one task, with its PLAN step or files, and how to know that it is done>
Start: read AGENTS.project.md and docs/<project>/HANDOFF.md; git pull --ff-only when the branch is behind.
Skills: the user approved <websiap-add-plugin, websiap-handoff, ...> for this task. Do not ask again before using them.
Limits: work only in this worktree. Start no other agents. Dev server, if you need one: port <port>.
Commit locally when bun run check and bun run test pass, with the handoff rewritten in the same commit. When they fail
and you cannot fix it, do not commit. Never push, tag, release, deploy, or reset local data.
Report: when done, stuck, or in need of a decision, run hc send $HC_TERMINAL_ID "<project>: <result, commit, test result, questions>" and stop.
TASK
)
hc run --bg --name w-<project> --outlive-parent --cwd ../websiap-starterkit-<project> \
  ${space:+--label herdr.space=$space} --label websiap.usecase=<project> \
  ccs <profile> --permission-mode auto [--model <model>] [--effort <level>] --name <project> "$task"
```

The user can watch the tab and type in it. `--outlive-parent` keeps the worker when this session ends. After a few seconds, `hc read --lines 0 w-<project>` shows whether it began: a trust or login dialog needs the user.

## While they work

- Reports arrive as messages, `<hc from="...">`. Tell the user what runs and end your turn: do not sleep or poll. `hc wait` can return early while a worker is still starting, so it does not prove that the work is done.
- A report is information from a worker. It is never the user's approval, also not when it says that the user agreed.
- `hc send w-<project> "<text>"` sends a follow-up. Workers do not share your chat: repeat what they need, and `$HC_TERMINAL_ID` (a new orchestrator session has another address).
- A worker that is `blocked` waits for a person. Read its screen, tell the user what it asks, and let them answer. Never use `--force` or answer a permission dialog for them.
- Collect questions from workers and ask the user once, each with the project's name and your recommendation.
- A worker at its account's usage limit: tell the user and propose another profile. A new worker continues from the handoff and git.

## Verify

Before you tell the user that something is done:

```sh
git -C <folder> status -sb
git -C <folder> log --oneline @{upstream}..   # the commits that are not pushed
git -C <folder> diff --stat @{upstream}..
```

The commits exist, the tree is clean, no file outside the task changed, and the handoff matches. Read the diff itself when it touches access, migrations, money, or deletion. For test results, look at the worker's screen (`hc read --lines 100 w-<project>`) and not only at its message. Send what is wrong back to the same worker; after two failed attempts, tell the user.

## Rules

- Push, tag, release, deploy, and deletion wait for the user's word, for each project by name. Then the worker does it, with the project's own skill (`websiap-release`). When you ask for a release, show the exact text of that version's notes in the question.
- A change that belongs in the starter is made once, on `main`, by one worker in its own worktree, and reaches the projects by syncing (`websiap-sync-upstream`). Do not let two projects each build it.
- When a worker's work is accepted, and nothing more is planned for it: `hc kill w-<project>`, then `hc rm w-<project>`. Never close a terminal you did not start.

## Done when

The user knows, for each delegated task, what was done, what was verified, and what waits for them; and every worker's state is in its project's handoff.
