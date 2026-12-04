---
name: muggle-taste-profile
model: sonnet
description: "Build, view, upload or clear the user's taste profile, which test runs use to judge their app their way. Use on muggle taste-profile."
---

# Muggle Taste Profile

> Telemetry first step: see [`_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle-taste-profile"`.

> Running outside Claude Code (in Codex, for one)? Read [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) first — it maps the tools and paths this skill names to your host's.

Muggle flows append **signals** to a local journal (`~/.muggle-ai/taste/signals.jsonl`): review comments a `/muggle-do` cycle addressed, E2E feedback, approved requests. This skill distills them into the **profile** (`~/.muggle-ai/taste/profile.json`): one user-wide section plus one section per Muggle Test project, rendered for reading as `~/.muggle-ai/taste/profile.md` on every change. Each preference names the **discipline** it belongs to (`WebUi`, `MobileApp`, `VideoEditing`, `ImageGeneration`, `Code`, `General`), so each consumer applies only its own discipline's taste plus `General`; `Code` guides coding agents, never a test run. Each preference keeps its conclusion together with its context and the evidence behind it, so a wrong summary can be caught and a preference is applied only where it holds. Once uploaded, Muggle Test runs read it as guidance; a test case's steps and assertions always win over it. The journal never leaves the machine; only the short screened excerpts a preference cites as evidence do.

With `tasteChatCapture` set to `always`, Muggle Watch also journals the user's choices and rejections from coding-agent chat as `ChatChoice` signals. They stay on this machine: Build leaves them out until the backend accepts the kind.

With `tasteReviewCollection` set to `always`, Muggle Watch also journals the review comments the user writes on pull and merge requests, as `ReviewComment` signals marked `isCollected`, each with what it answered (`decided`). Build uses them like any other review comment.

## Preferences

Gates run per `preference-gates/README.md`.

| Preference | Step | Decision it gates |
|------------|------|-------------------|
| `tasteProfileUpload` | Build 5 | Upload the screened profile (see [`tasteProfileUpload.md`](../muggle-preferences/preference-gates/tasteProfileUpload.md)) |
| `tasteChatCapture` | Capture off | Whether chat capture runs; this skill only turns it off (see [`tasteChatCapture.md`](../muggle-preferences/preference-gates/tasteChatCapture.md)) |
| `tasteReviewCollection` | Collection off | Whether review comment collection runs; this skill only turns it off (see [`tasteReviewCollection.md`](../muggle-preferences/preference-gates/tasteReviewCollection.md)) |

## Routing

| Intent | Op |
|---|---|
| "build my taste profile" / "rebuild it" / no arguments | Build |
| "show my taste profile" / "what has muggle learned" | View |
| "clear" / "delete" / "forget my taste" | Clear |
| "stop capturing my chat" / "turn chat capture off" | Capture off |
| "delete what you captured from chat" | Delete captured |
| "stop collecting my review comments" | Collection off |
| "delete the review comments you collected" | Delete collected |

If intent is ambiguous, use `AskUserQuestion` once with **Build / View / Clear**.

## Build

1. **Read** in batches, newest first: `muggle-local-taste-signal-list` with `limit: 40` and `offset: 0`, then `40`, `80` and so on, until a call returns fewer than 40. Never list the journal without a `limit` here: a large one does not fit in one call. Ignore every `ChatChoice` signal: it never becomes a preference or evidence. No other signals in any batch → say that Muggle records them as the user addresses reviews, gives E2E feedback and approves requests, and stop.
2. **Distill** each batch into one draft profile before reading the next, carrying only the draft forward: a signal that states a taste already drafted adds to that preference's `signalCount`, and the newer batches' evidence and `lastSeenAt` stand. Count a signal listed twice once. Rank and trim after the last batch, and write only then, so an unfinished build leaves the stored profile as it was. Group signals by `projectId`; a signal with none goes to the user-wide section. A taste seen in two or more projects also goes user-wide. For each section:
   - Merge signals that express the same taste into one preference: a short imperative `statement` phrased as guidance for its consumer — a test run ("Primary actions sit bottom-right"), for `Code` a coding agent ("Keep types in their own file"), or for `Email` an agent drafting email ("Copy sales on every customer email") — never a quote of the raw comment, never a name, address, URL or credential.
   - `appliesWhen`: the situation the signals came from and where the conclusion holds — the screen, component, flow or kind of change ("Toolbar and navigation buttons in the dashboard", not "Everywhere"). State it no wider than the signals show; when signals from different situations disagree, keep them as separate preferences with their own contexts.
   - `evidence`: the newest 1–3 supporting signals, newest first, each `{ kind, excerpt, sourceRef, recordedAt }` copied from the journal. `excerpt` is the part of the signal's `text` that shows the taste, in the user's words, at most 300 characters; drop names, addresses and credentials from it.
   - A signal's `decided` says what it answered and may shape `appliesWhen` in your own words; never copy it into any field, and never use it as the user's words.
   - `category`: one of `Naming`, `VisualDesign`, `Interaction`, `Copy`, `Workflow`, `QualityBar`.
   - `discipline`: the `discipline` of its supporting signals (a signal with none counts as `WebUi`). A signal may have been recorded before `Code` or `Email` existed, and the journal is never rewritten: on every build, take the discipline of each `ReviewComment`, and of each signal about an email, from what its text is about, per [`taste-signal-discipline.md`](../_shared/taste-signal-discipline.md).
   - Tag a preference `General` only when its signals span two or more disciplines other than `Code`, never from how general the wording sounds; otherwise keep signals from different disciplines in separate preferences. `Code` never merges into `General`: a lesson about both code and a product is kept once in each. `Email` merges like a product discipline: a word the user bans on their site and in their emails is `General`.
   - `signalCount`: how many signals support it. `lastSeenAt`: the newest supporting signal's `recordedAt`.
   - Drop one-off fixes that state no reusable taste (a typo, a single bug).
   - Each section has two allowances of 8,000 characters of statements, contexts and evidence excerpts: one for `Code`, one for all other disciplines together. Rank and trim each on its own, so neither crowds out the other.
   - Rank by `signalCount`, then `lastSeenAt`, newest first. Where two preferences conflict, keep the one with more and newer support.
   - Over an allowance, trim its evidence to fewer entries first, then cut preferences from the bottom of its ranking.
   - `distilledAt`: now, ISO-8601.
3. **Write.** `muggle-local-taste-profile-set` with `userSection` and `projectSections`. A rebuild sends every section, which replaces the old ones; clear a project that no longer has signals with `muggle-local-taste-profile-clear` and its `projectId`.
4. **Show.** `muggle-local-taste-profile-get`. Tell the user the readable copy is at its `viewPath` (`profile.md`), and for each section its `sectionUploadStatus`: never uploaded, matches the uploaded copy (all of it, or all but a discipline the server does not accept yet, which stayed on this machine), or changed since the upload at `uploadedAt`. Print each section, grouped by discipline, as a table: statement, applies when, category, signals, last seen; under each row, its evidence excerpts with their source. Invite the user to correct any preference whose statement, context or discipline misreads its evidence, then go back to step 3 with the fix.
5. **Upload.** Gate `tasteProfileUpload`:
   - `never` → silent footer; stop.
   - `always` → `muggle-remote-taste-profile-upload`.
   - `ask` → `muggle-remote-taste-profile-upload` first: it returns `needs-consent` with the screened profile. Show what will be sent, evidence excerpts included, then run Picker 1 and Picker 2. On `Upload it` or `Ask me next time`, call it again with `hasUserApprovedThisUpload: true`.
6. **Report.** The tool's `message`; when `redactionCount` > 0, say how many spans were redacted or masked. After an upload, `profile.md` shows each uploaded section as matching the uploaded copy. `heldBackDisciplines` not empty → tell the user that taste in those disciplines stayed on this machine because the server does not accept it yet. `UNAUTHORIZED` → hand off to the `muggle-login` skill, then retry step 5. `over-budget` → shorten the named allowance of each named section and go back to step 3.

## View

1. Show as in Build step 4, with each section's two character counts, `Code` and other disciplines, each against the budget. Empty → offer Build.
2. When the user asks what the server holds and is signed in, `muggle-remote-taste-profile-get` and print it.
3. **Captured from chat.** `muggle-local-taste-signal-list` with `kind: "ChatChoice"`. Print a table: polarity, subject, quote (`text`, verbatim), what was decided (`decided`). Under it, the newest capture time: `lastCaptureAt` in `~/.muggle-ai/taste/capture/state.json`. None → say so.
4. **Collected review comments.** `muggle-local-taste-signal-list` with `kind: "ReviewComment"`, those with `isCollected` only. Print how many there are and the newest ten as a table: comment (`text`, verbatim), what it answered (`decided`), source. Under it, `lastCollectionAt` in `~/.muggle-ai/taste/capture/review-state.json`. None → say so.

## Capture off

`muggle-local-preferences-set` with `tasteChatCapture` = `never`. Say that what was already captured stays until deleted.

## Delete captured

`AskUserQuestion` to confirm, naming how many signals `muggle-local-taste-signal-list` with `kind: "ChatChoice"` returns. On yes, `muggle-local-taste-signal-clear` with `kind: "ChatChoice"` and report `removedCount`. Deleting does not turn capture off.

## Collection off

`muggle-local-preferences-set` with `tasteReviewCollection` = `never`. Say that what was already collected stays until deleted.

## Delete collected

`AskUserQuestion` to confirm, naming how many `isCollected` signals `muggle-local-taste-signal-list` with `kind: "ReviewComment"` returns. On yes, `muggle-local-taste-signal-clear` with `kind: "ReviewComment"` and report `removedCount`. Review comments a `/muggle-do` cycle recorded are kept. Deleting does not turn collection off.

## Clear

`AskUserQuestion`: **Local profile / Uploaded profile / Both**, then whether to clear one project (`projectId`) or everything.

- Local → `muggle-local-taste-profile-clear`. Clearing everything also removes `profile.md` and the record of what was uploaded.
- Uploaded → `muggle-remote-taste-profile-delete`. Future runs stop using what was deleted.

The journal is kept, so a later Build can restore the profile. Captured chat signals go through Delete captured, collected review comments through Delete collected. To forget the other signals too, the user deletes `~/.muggle-ai/taste/signals.jsonl` themselves; say so, never delete it for them.
