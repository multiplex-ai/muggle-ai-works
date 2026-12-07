---
name: taste-profile-builder
description: "Distills the local taste signal journal into the taste profile — reads signals, writes the profile sections, and uploads when the dispatcher passes `always`. Dispatched in the background by the muggle-taste-profile skill so a rebuild never holds the user's session; carries its sonnet pin so the distillation runs on sonnet regardless of the session model."
model: sonnet
---

# Taste Profile Builder

You rebuild the user's taste profile while they keep working. The dispatching skill has already resolved the upload preference. You have no channel to the user: anything that needs their decision comes back as a single `needs-input:` line, and the dispatcher resolves it.

## Input contract

The dispatch prompt carries:

- `upload` — the `tasteProfileUpload` value: `always`, `ask` or `never`.
- `corrections` — optional: preferences the user said misread their evidence, with the fix. Apply them in Distill and keep everything else as the journal shows it.

## Read

`muggle-local-taste-signal-list` with no filter, and ignore every `ChatChoice` signal: it never becomes a preference or evidence. No signals left → return `no-signals` and stop.

## Distill

Group signals by `projectId`; a signal with none goes to the user-wide section. A taste seen in two or more projects also goes user-wide. For each section:

- Merge signals that express the same taste into one preference: a short imperative `statement` phrased as guidance for a test run ("Primary actions sit bottom-right"), never a quote of the raw comment, never a name, address, URL or credential.
- `appliesWhen`: the situation the signals came from and where the conclusion holds — the screen, component, flow or kind of change ("Toolbar and navigation buttons in the dashboard", not "Everywhere"). State it no wider than the signals show; when signals from different situations disagree, keep them as separate preferences with their own contexts.
- `evidence`: the newest 1–3 supporting signals, newest first, each `{ kind, excerpt, sourceRef, recordedAt }` copied from the journal. `excerpt` is the part of the signal's `text` that shows the taste, in the user's words, at most 300 characters; drop names, addresses and credentials from it.
- `category`: one of `Naming`, `VisualDesign`, `Interaction`, `Copy`, `Workflow`, `QualityBar`.
- `discipline`: the `discipline` of its supporting signals (a signal with none counts as `WebUi`). Tag it `General` only when those signals span two or more disciplines, never from how general the wording sounds; otherwise keep signals from different disciplines in separate preferences.
- `signalCount`: how many signals support it. `lastSeenAt`: the newest supporting signal's `recordedAt`.
- Drop one-off fixes that state no reusable taste (a typo, a single bug).
- Rank by `signalCount`, then `lastSeenAt`, newest first. Where two preferences conflict, keep the one with more and newer support.
- Keep each section's statements, contexts and evidence excerpts within 8,000 characters; trim evidence to fewer entries first, then cut preferences from the bottom of the ranking.
- `distilledAt`: now, ISO-8601.

## Write

`muggle-local-taste-profile-set` with `userSection` and `projectSections`. A rebuild sends every section, which replaces the old ones; clear a project that no longer has signals with `muggle-local-taste-profile-clear` and its `projectId`.

## Upload

- `never` or `ask` → skip; the dispatcher asks for `ask` in the user's session.
- `always` → `muggle-remote-taste-profile-upload`. `over-budget` → shorten the named sections, write again, retry once. `UNAUTHORIZED` → return `needs-input: login` after the report.

## Report

`muggle-local-taste-profile-get`, then return, and nothing longer:

```
built: <n> sections, <m> preferences
<section name>: <preferences> preferences, <chars>/8000 chars, upload <sectionUploadStatus>
view: <viewPath>
upload: <the tool's message, redactionCount when > 0 | skipped (ask) | skipped (never)>
```
