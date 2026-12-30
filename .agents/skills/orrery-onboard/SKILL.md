---
name: orrery-onboard
description: Onboard an existing project onto Orrery, the requirements-and-KPI graph. Reads the project's own documents, code and monitoring, drafts a model (product, goals, requirements, constraints, KPIs, scenarios), rehearses it on a throwaway log, applies it to a universe of its own, connects Prometheus, Grafana or CI readings, and links the code. Use it whenever someone wants to add, import, model, track or set up a project, service or repository in Orrery, asks how to start with their own project instead of the Larch Store demo, or wants their requirements, SLOs or quality goals as an Orrery universe, even if they never say "onboard". Not for changing Orrery's own code or its dogfood model.
---

# Onboard a project onto Orrery

The result is a universe that tells the truth about one project on its first
day: a small graph its owners recognise, where what is measured shows its
status and what is not reads **unknown**. Unknown is a correct answer. A green
nobody earned is the one failure Orrery exists to prevent, so never invent a
target, a reading or a requirement to make the picture look finished.

Two facts shape the steps:

- **The log is permanent.** Nothing can be deleted, only deprecated, and an id
  or a kind can never change. So the model is rehearsed on a throwaway log and
  reviewed before it touches the real one.
- **One log holds one project.** The default log and port hold the demo, so
  every command below names its own.

## Setup

- `ORRERY`: the clone of the Orrery repository. This skill lives in it:
  `git -C "$(realpath <this skill's directory>)" rev-parse --show-toplevel`.
  If that is not Orrery, ask where the clone is. A clone is needed because the
  npm package has no tag scan, and releases up to 0.2.0 have no empty start.
- `PROJECT`: the project being onboarded. Ask if it isn't clear.
- Run `pnpm install` in `ORRERY` if `node_modules` is missing. Node 20.19 or later.

Shell variables don't outlive a command, so write the absolute paths out.

Keep what you author in `PROJECT/orrery/`: `model.json`, and `sources.json` and
`repos.json` when they are needed. Leave committing to the user.

## 1. Learn the project

Read before asking. [references/modelling.md](references/modelling.md) says
where evidence usually is and how it maps to nodes. Then ask only what the
files can't answer, in one go:

- What would make its owners say it is failing?
- Who owns it, and who will look at this universe?
- Which numbers do they already watch, and where?

**Done when** you can name three to five goals, each with evidence or the
user's word behind it.

## 2. Draft the model

Write `PROJECT/orrery/model.json`, a JSON array of nodes in the shape of
[assets/model.example.json](assets/model.example.json). Follow
[references/modelling.md](references/modelling.md) for kinds, priorities,
rollups and measures. For anything measured, also read
[references/metrics.md](references/metrics.md).

Start with 10 to 25 nodes. People review a graph that size; they wave a bigger
one through. Every node with a measure needs a `reason` that says where its
target comes from, a file or a person. With no source for a target, leave the
measure out, and name the candidate in the description.

If nodes reference code, write `repos.json`
([example](assets/repos.example.json)). If they are bound to Prometheus or
Grafana, write `sources.json` ([example](assets/sources.example.json)). Tokens
go in by environment variable name (`tokenEnv`), never as a value.

**Done when** every node traces to evidence, and every referenced path exists.

## 3. Rehearse

Start a server on a new temporary log and a spare port, in the background, from
`ORRERY`. Leave out the last two variables if you wrote no such file.

```bash
ORRERY_SEED=empty PORT=4729 \
ORRERY_DATA_FILE=<new temporary directory>/rehearsal.jsonl \
ORRERY_SOURCES_FILE=<PROJECT>/orrery/sources.json \
ORRERY_REPOS_FILE=<PROJECT>/orrery/repos.json \
pnpm start
```

Use `pnpm start`, not `pnpm dev`, which also starts the demo's simulator. It
builds the console first; wait until `http://127.0.0.1:4729/api/health` answers
`"events":0`. Anything else means another server or an old log. Then:

```bash
node <skill>/scripts/apply-model.mjs --model <PROJECT>/orrery/model.json --api http://127.0.0.1:4729
node <skill>/scripts/show-universe.mjs --api http://127.0.0.1:4729
```

`apply-model.mjs` checks the whole file before writing, then creates one node
at a time and stops at the first the server refuses. Fix the file and run it
again: it skips what exists. It never changes a node, so when one that was
already created needs fixing, stop the server and rehearse on another new log.

To stop a server you started, signal the process its lock names, since `pnpm`
only wraps it: `kill "$(cat <log>.lock)"`. The lock disappears once it has
closed. Use the path of the log you started, never a search by name, which
could find the user's own server.

**Done when** a run on a fresh log creates every node with no `✗`, each `!` is
explained, and bound nodes have pulled a reading or you know why not.

## 4. Review with the user

Give them the address, `http://127.0.0.1:4729`, and the printed tree. Ask what
is missing, what is wrong, and whether each target is one they would act on.
Point out every target you took from a file, and every node left as a stub.
Apply their changes to `model.json` and rehearse again.

**Done when** the user says to apply it. This is the step not to skip: from the
next one on, mistakes stay in the history.

## 5. Apply it

Agree where the log will live. `<ORRERY>/data/<project>.jsonl` is a good
default: git ignores it there. Check that the file doesn't exist yet. If it
does, a universe is already in it, so ask before going on.

Stop the rehearsal server. Start the real one with the same command, but with
the real `ORRERY_DATA_FILE` and a port of its own (4720, say). Run
`apply-model.mjs` against it, then `show-universe.mjs`.

**Done when** the tree matches the one the user approved.

## 6. Connect the readings

Follow [references/metrics.md](references/metrics.md) for each measured node:
pulled by a binding, pushed by a job, or recorded by hand. Record only numbers
that were measured. A trial reading in the real log is there for good, so try a
pipeline out on a rehearsal server.

**Done when** each measured node has a reading, or the user knows who will send
the first and when.

## 7. Link the code (optional)

References in `model.json` already lead to code. Tags keep that link beside the
code, where a move or a review can't miss it. They edit the project's source,
so ask first. Then add a comment holding `orrery:` directly followed by a node
id (several, comma-separated) to the few files that matter most, and check:

```bash
ORRERY_API=http://127.0.0.1:4720 pnpm tags --repo <repo id> --root <PROJECT> --dry-run
```

Run it from `ORRERY`. Without `--dry-run` it writes, but only from a clean
checkout at the tip of the branch `repos.json` names. Untracked files count as
unclean, so that waits until the user has merged the tags and committed (or
ignored) `PROJECT/orrery/`.

## 8. Hand over

Write `PROJECT/orrery/README.md` with the start command in full, where the log
is, and who sends each reading. It should also say:

- From now on the log is the truth and `model.json` is only where it began.
  Changes are made in the console, each with a reason; the script only creates.
- Back up the log. It is the only state.
- `pnpm reset` replaces a universe with whatever `ORRERY_SEED` names, the demo
  by default. It keeps the old log beside it as `.bak`, but has no place in
  running a real one.

The server you started may stop with your session, and then readings stop and
nodes go stale. Ask the user to run it themselves with the command in that
README. After a gap, pulls catch up on at most the last 24 hours; pushes made
meanwhile are lost unless their sender retries.

Then tell the user, in this order: the top-level status and what drives it,
what is unknown and what would make each known, and the first thing you would
measure next.

## When something is refused

| Message | What it means |
|---|---|
| `ORRERY_SEED must be one of …` without `empty` | The clone is older than this skill: update it |
| `this universe already has a top level` | You are pointing at another project's server, often the demo's. Check the port |
| `is bound to source … which this server does not have` | Start the server with `ORRERY_SOURCES_FILE`; it is read only at start |
| `is being written by another process` | A server already has this log. Use it, or have the user stop it |
| `Refusing to listen on …` | Sources need a loopback `HOST`. See [references/metrics.md](references/metrics.md) before overriding it |
| `does not answer to the name` | Use `127.0.0.1`, or list the name in `ORRERY_ALLOWED_HOSTS` |
