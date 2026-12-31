---
name: muggle-taste-profile
model: sonnet
description: "Build, view, compare, upload or clear the user's taste profile, which test runs use to judge their app their way. Use on muggle taste-profile."
---

# Muggle Taste Profile

> Telemetry first step: see [`_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle-taste-profile"`.

> Tool and command names here are host-neutral: [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) maps each to Claude Code, Codex and any other host.

Muggle flows append **signals** to a local journal (`~/.muggle-ai/taste/signals.jsonl`): review comments a `muggle-do` cycle addressed, E2E feedback, approved requests. This skill distills them, in the background, into the **profile** (`~/.muggle-ai/taste/profile.json`): one user-wide section plus one section per Muggle Test project, rendered for reading as `~/.muggle-ai/taste/profile.md` on every change. Each preference is a terse keyword **row** in the profile and a **context entry** in `~/.muggle-ai/taste/context.json`: the situation it came from, its examples, its evidence and a reference to every signal behind it. Each preference names the **discipline** it belongs to (`WebUi`, `MobileApp`, `VideoEditing`, `ImageGeneration`, `Code`, `Email`, `Writing`, `General`), or a **custom discipline** the user defined for any other kind of work (`td_` plus 12 hex characters, kept in `~/.muggle-ai/taste/disciplines.json`), so each consumer applies only its own discipline's taste plus `General`; `Code`, `Email`, `Writing` and custom disciplines guide agents on this machine, never a test run. It also names its **subject** — `Product`, `Text` or `WayOfWorking` — and keeps one `id` across rebuilds. A rebuild starts from the stored profile and adds the signals since, so no lesson is lost when the journal no longer holds its signals. Each row's context entry keeps the evidence behind it, so a wrong summary can be caught, and its scope says where it holds, so it is applied only there. A section over its size allowance converges overlapping rows instead of cutting lessons. Once uploaded, Muggle Test runs read it as guidance; a test case's steps and assertions always win over it. The journal never leaves the machine; only the short screened excerpts a preference cites as evidence do.

With `tasteChatCapture` set to `always`, Muggle Watch also journals the user's choices and rejections from coding-agent chat as `ChatChoice` signals. Build distills them like any other signal. A preference they support stays on this machine unless `tasteChatUpload` is `always`, which uploads it through the same screen as the rest; every `WayOfWorking` preference stays on this machine whatever that is set to.

Every consumer of taste records which preferences it applied and what came of each, on this machine (`~/.muggle-ai/taste/effect/`). View shows that **effect**, and Compare measures it.

With `tasteReviewCollection` set to `always`, Muggle Watch also journals the review comments the user writes on pull and merge requests, as `ReviewComment` signals marked `isCollected`, each with what it answered (`decided`). Build uses them like any other review comment.

## Preferences

Gates run per `preference-gates/README.md`.

| Preference | Step | Decision it gates |
|------------|------|-------------------|
| `tasteProfileUpload` | Build 1 (passed to the builder), Build 3 (`ask`) | Upload the screened profile (see [`tasteProfileUpload.md`](../muggle-preferences/preference-gates/tasteProfileUpload.md)) |
| `tasteChatUpload` | Build 4 | Upload chat-derived preferences with the profile (see [`tasteChatUpload.md`](../muggle-preferences/preference-gates/tasteChatUpload.md)) |
| `tasteChatCapture` | Capture off | Whether chat capture runs; this skill only turns it off (see [`tasteChatCapture.md`](../muggle-preferences/preference-gates/tasteChatCapture.md)) |
| `tasteReviewCollection` | Collection off | Whether review comment collection runs; this skill only turns it off (see [`tasteReviewCollection.md`](../muggle-preferences/preference-gates/tasteReviewCollection.md)) |

## Routing

| Intent | Op |
|---|---|
| "build my taste profile" / "rebuild it" / no arguments | Build |
| "show my taste profile" / "what has muggle learned" | View |
| "is my taste profile working" / "compare with and without my taste" / "measure my taste" | Compare |
| "add a discipline for slide decks" / "list my disciplines" / "rename" or "delete a discipline" | Disciplines |
| "clear" / "delete" / "forget my taste" | Clear |
| "stop capturing my chat" / "turn chat capture off" | Capture off |
| "delete what you captured from chat" | Delete captured |
| "stop collecting my review comments" | Collection off |
| "delete the review comments you collected" | Delete collected |

If intent is ambiguous, use the question tool once with **Build / View / Compare / Clear**.

## Build

A rebuild never holds the user's session: it runs in the background and the user keeps working.

1. **Dispatch** the `taste-profile-builder` agent (namespaced `muggle:taste-profile-builder`) **in the background**, passing `upload` — the `tasteProfileUpload` value from `~/.muggle-ai/preferences.json` — any `corrections` the user gave (a preference they deleted is one), and `seed` when the user names a profile backup to start from. In a harness with no background agents, execute `plugin/agents/taste-profile-builder.md` inline instead. Tell the user in one line that the profile is rebuilding in the background, then return to what they were doing.
2. **Report**, when the agent's notification arrives: its report as it came back, in a few lines — sections, preference counts, the `profile.md` path, upload status. `no-signals` → say that Muggle records signals as the user addresses reviews, gives E2E feedback and approves requests. Point to View for the full tables and say that a preference whose statement, context or discipline misreads its evidence can be corrected; a correction goes back to step 1 with it as `corrections`.
3. **Upload**, only when `upload` was `ask`: gate `tasteProfileUpload`. `muggle-remote-taste-profile-upload` first: it returns `needs-consent` with the screened profile. Show what will be sent, evidence excerpts and examples included, then run Picker 1 and Picker 2. On `Upload it` or `Ask me next time`, call it again with `hasUserApprovedThisUpload: true`. Report the tool's `message`; when `redactionCount` > 0, say how many spans were redacted or masked. `heldBackDisciplines` not empty → tell the user that taste in those disciplines stayed on this machine because the server does not accept it yet. `over-budget` → back to step 1 with the named allowance of each named section to converge as `corrections`. `keptLocalPreferenceCount` > 0 → say that many preferences stayed on this machine: way-of-working ones, and chat-derived ones while `tasteChatUpload` is not `always`.
4. **Chat-derived preferences**, after an upload — this step's or the agent's — whose `keptLocalChatPreferenceCount` is > 0: gate `tasteChatUpload`. `ask` → run its Picker 1 with that count; on `Upload them`, call `muggle-remote-taste-profile-upload` again (with `hasUserApprovedThisUpload: true` under `ask`) and report its `message`. `never` → nothing more.
5. **Held upload** — `held-shrink` from the tool, or `needs-input: shrink` from the agent: the upload would drop more than a quarter of a section's preferences or supporting signals from the server copy, so nothing was sent. Print each section's counts, server against local, and its `droppedStatements`. The question tool: **Upload anyway** → call the tool again with `hasUserConfirmedShrink: true` (and `hasUserApprovedThisUpload: true` under `ask`); **Keep the server copy** → nothing is sent, and the local profile stays as built.
6. `needs-input: login` or `UNAUTHORIZED` → hand off to the `muggle-login` skill, then retry the upload.

## View

1. `muggle-local-taste-profile-get`. Tell the user the readable copy is at its `viewPath` (`profile.md`), and for each section its `sectionUploadStatus`: never uploaded, matches the uploaded copy (all of it, or all but a discipline the server does not accept yet, which stayed on this machine), or changed since the upload at `uploadedAt`, and its two character counts of rules and scopes, `Code` and other disciplines, each against the 8,000 budget. A `buildOverflow` → say the last build could not fit that allowance after every merge, so it wrote nothing and the profile shown stands. Print each section, grouped by discipline, as a table: statement, applies when, subject, category, signals, created, first seen, last seen, applications (held / violated), the artifact check's first judgments (violated / judged) and missed violations, repeat corrections since first seen, last comparison, and a mark — **not taking hold** or **dead weight** — from `effectSummary.preferenceEffects` under its `id`; under each row, from its context entry (`contextPreferenceIds` with every row's `id`), its context, its examples as `Follows: <text>` and `Breaks: <text>` when it has them, its evidence excerpts with their source, and the rules merged into it. Empty → offer Build.
2. **Effect**, printed above the sections from `effectSummary`: preferences applied in the last two weeks, how many applications held and how many were violated, repeat corrections in the last two weeks against the two before, the artifact check's outcomes from `artifactCheck` (judged, held, violated, not observable, kept) with each discipline's disputed findings and missed violations, and the last comparison's overall difference in points with its `reportPath` — or that no comparison has run, offering Compare.
3. When the user asks what the server holds and is signed in, `muggle-remote-taste-profile-get` and print it.
4. **Captured from chat.** `muggle-local-taste-signal-list` with `kind: "ChatChoice"`. Print a table: polarity, subject, quote (`text`, verbatim), what was decided (`decided`). Under it, the newest capture time: `lastCaptureAt` in `~/.muggle-ai/taste/capture/state.json`. None → say so.
5. **Collected review comments.** `muggle-local-taste-signal-list` with `kind: "ReviewComment"`, those with `isCollected` only. Print how many there are and the newest ten as a table: comment (`text`, verbatim), what it answered (`decided`), source. Under it, `lastCollectionAt` in `~/.muggle-ai/taste/capture/review-state.json`. None → say so.

## Compare

A comparison never starts on its own, and it runs in the background.

1. **Dispatch** the `taste-effect-comparer` agent (namespaced `muggle:taste-effect-comparer`) **in the background**, passing `preferenceIds` when the user named preferences, and `includeStudio: true` only when the user asked for Studio runs — say first that each one bills their wallet. In a harness with no background agents, execute `plugin/agents/taste-effect-comparer.md` inline instead. Tell the user in one line that the comparison runs in the background on their own agent allowance, at most 60 situations, then return to what they were doing.
2. **Report**, when the notification arrives: its summary as it came back, and the report's path. The report and every output in it stay on this machine.

## Disciplines

A custom discipline gives a kind of work no built-in covers its own taste, such as "Slide decks". Readers follow [`artifact-taste.md`](../_shared/artifact-taste.md).

- **List** → `muggle-local-taste-discipline-list`; print name, id and covers line.
- **Create** → propose a covers line from the name (what the work is about, at most 200 characters, such as "presentation slides: layout, text density, typography, chart style, narrative order"), let the user change it, then `muggle-local-taste-discipline-create`. A `duplicate-name` refusal → report the name it matched; nothing was stored. Say the next Build files existing taste about that work under it; creating starts no build.
- **Rename** → `muggle-local-taste-discipline-rename` with the new name, covers line or both. The id and preferences stay.
- **Delete** → use the question tool to confirm, naming how many preferences the discipline holds. On yes, `muggle-local-taste-discipline-delete`; report `removedPreferenceCount`. The next upload removes them from the server, and the next Build re-files their signals by what they are about.

## Capture off

`muggle-local-preferences-set` with `tasteChatCapture` = `never`. Say that what was already captured stays until deleted.

## Delete captured

Use the question tool to confirm, naming how many signals `muggle-local-taste-signal-list` with `kind: "ChatChoice"` returns. On yes, `muggle-local-taste-signal-clear` with `kind: "ChatChoice"` and report `removedCount`. Deleting does not turn capture off.

## Collection off

`muggle-local-preferences-set` with `tasteReviewCollection` = `never`. Say that what was already collected stays until deleted.

## Delete collected

Use the question tool to confirm, naming how many `isCollected` signals `muggle-local-taste-signal-list` with `kind: "ReviewComment"` returns. On yes, `muggle-local-taste-signal-clear` with `kind: "ReviewComment"` and report `removedCount`. Review comments a `muggle-do` cycle recorded are kept. Deleting does not turn collection off.

## Clear

The question tool: **Local profile / Uploaded profile / Both**, then whether to clear one project (`projectId`) or everything.

- Local → `muggle-local-taste-profile-clear`. Clearing everything also removes `profile.md`, the record of what was uploaded, and the recorded applications and comparison results; dated comparison reports are kept.
- Uploaded → `muggle-remote-taste-profile-delete`. Future runs stop using what was deleted.

The journal is kept, so a later Build can restore the profile. Captured chat signals go through Delete captured, collected review comments through Delete collected. To forget the other signals too, the user deletes `~/.muggle-ai/taste/signals.jsonl` themselves; say so, never delete it for them.
