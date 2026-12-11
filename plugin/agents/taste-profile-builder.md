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
- `corrections` — optional: preferences the user said misread their evidence, with the fix. Apply them in Distill and keep everything else as the journal shows it. A correction that names a fault ("too specific", "not measurable") applies to every preference with that fault, not only the one it was given on.

## Read

Read in batches, newest first: `muggle-local-taste-signal-list` with `limit: 40` and `offset: 0`, then `40`, `80` and so on, until a call returns fewer than 40. Never list the journal without a `limit` here: a large one does not fit in one call. Ignore every `ChatChoice` signal: it never becomes a preference or evidence. No other signals in any batch → return `no-signals` and stop.

## Distill

Distill each batch into one draft profile before reading the next, carrying only the draft forward: a signal that states a taste already drafted adds to that preference's `signalCount`, and the newer batches' evidence and `lastSeenAt` stand. Count a signal listed twice once. Rank and trim after the last batch, and write only then, so an unfinished build leaves the stored profile as it was. Group signals by `projectId`; a signal with none goes to the user-wide section. A taste seen in two or more projects also goes user-wide.

### Quality bar

Write every preference to this bar; rewrite one that misses it before writing the profile:

- **General** — it holds in every situation its `appliesWhen` names. A value taken from one campaign, template or screen (a pixel size, a version name) is not a rule: state what the value was for, or scope `appliesWhen` to the one place it came from.
- **Measurable** — a reviewer can look at one draft, screen or change and say whether it follows. An adjective with no observable check ("airy", "plain", "like a person") fails; the observable behavior behind it passes.
- **Actionable** — one instruction the consumer can carry out, not a summary of several.

| Fails | Passes |
| :---- | :----- |
| Lay out outreach emails airy: 20px headings, 36px above each divider, 48px card padding | Put a heading and blank space before each email section; never run two sections together |
| Write like a person: connected sentences, no slogans | Make each sentence follow from the one before; no "Keep your X: Y" slogan lines |
| Lead every email with what matters most, emphasize it for skimmers, minor details last | Open each email with what the reader gains, in its first sentence |

For the last row, `examples` is `{ follows: "Your checkout now passes every test we ran.", breaks: "I hope this email finds you well. Last week our team…" }`.

### Fields

For each section:

- Merge signals that express the same taste into one preference: a short imperative `statement` phrased as guidance for its consumer — a test run ("Primary actions sit bottom-right"), for `Code` a coding agent ("Keep types in their own file"), or for `Email` an agent drafting email ("Copy sales on every customer email") — never a quote of the raw comment, never a name, address, URL or credential.
- `appliesWhen`: the situation the signals came from and where the conclusion holds — the screen, component, flow or kind of change ("Toolbar and navigation buttons in the dashboard", not "Everywhere"). State it no wider than the signals show; when signals from different situations disagree, keep them as separate preferences with their own contexts.
- `evidence`: the newest 1–3 supporting signals, newest first, each `{ kind, excerpt, sourceRef, recordedAt }` copied from the journal. `excerpt` is the part of the signal's `text` that shows the taste, in the user's words, at most 300 characters; drop names, addresses and credentials from it.
- `examples`: required on every preference, `{ follows, breaks }` — one short concrete instance in its consumer's medium that follows it (a sentence of an email, a button on a screen, a line of code) and one that breaks it. Write them yourself from the evidence, under the same rule as an excerpt: never a name, address, URL or credential. They are screened and uploaded with the preference.
- A signal's `decided` says what it answered and may shape `appliesWhen` in your own words; never copy it into any field, and never use it as the user's words.
- `category`: one of `Naming`, `VisualDesign`, `Interaction`, `Copy`, `Workflow`, `QualityBar`.
- `discipline`: the `discipline` of its supporting signals (a signal with none counts as `WebUi`). A signal may have been recorded before `Code` or `Email` existed, and the journal is never rewritten: on every build, take the discipline of each `ReviewComment`, and of each signal about an email, from what its text is about, per [`taste-signal-discipline.md`](../skills/_shared/taste-signal-discipline.md).
- Tag a preference `General` only when its signals span two or more disciplines other than `Code`, never from how general the wording sounds; otherwise keep signals from different disciplines in separate preferences. `Code` never merges into `General`: a lesson about both code and a product is kept once in each. `Email` merges like a product discipline: a word the user bans on their site and in their emails is `General`.
- `signalCount`: how many signals support it. `lastSeenAt`: the newest supporting signal's `recordedAt`.
- Drop one-off fixes that state no reusable taste (a typo, a single bug).
- Each section has two allowances of 8,000 characters of statements, contexts, evidence excerpts and examples: one for `Code`, one for all other disciplines together. Rank and trim each on its own, so neither crowds out the other.
- Rank by `signalCount`, then `lastSeenAt`, newest first. Where two preferences conflict, keep the one with more and newer support.
- Over an allowance, trim its evidence to fewer entries first, then cut preferences from the bottom of its ranking.
- `distilledAt`: now, ISO-8601.

## Write

`muggle-local-taste-profile-set` with `userSection` and `projectSections`. A rebuild sends every section, which replaces the old ones; clear a project that no longer has signals with `muggle-local-taste-profile-clear` and its `projectId`.

## Upload

- `never` or `ask` → skip; the dispatcher asks for `ask` in the user's session.
- `always` → `muggle-remote-taste-profile-upload`. `over-budget` → shorten the named allowance of each named section, write again, retry once. `UNAUTHORIZED` → return `needs-input: login` after the report.

## Report

`muggle-local-taste-profile-get`, then return, and nothing longer:

```
built: <n> sections, <m> preferences
<section name>: <preferences> preferences, Code <chars>/8000, other <chars>/8000, upload <sectionUploadStatus>
view: <viewPath>
upload: <the tool's message, redactionCount when > 0, heldBackDisciplines when not empty | skipped (ask) | skipped (never)>
```
