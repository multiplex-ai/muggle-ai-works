# Dynamic project resolution for unattended agents

## Intent

A customer's coding agent (for example DrayEasy's, working tickets off a Linear queue) runs `muggle-do` with nobody at the keyboard. For each change it must decide, per touched area of code, which Muggle project the tests belong to, which URL to test, and which ring (local, dev, staging, prod) that URL is. One change can touch several repos and several areas inside one repo, so one cycle can add and run tests in several projects. Today a human picks one project per cycle, or the cycle guesses one.

## Current state

- `state.md` carries one `projectId` per cycle, chosen in pre-flight item 7 by semantic match of the task text and dev URL against `muggle-remote-project-list` (`plugin/skills/do/pre-flight.md`).
- Impact analysis already emits `pathClassification: surface-a | surface-b | mixed | none` from "the repo's configured pattern set A/B" (`plugin/skills/do/impact-analysis.md`), and E2E Step 1.7 routes each classification to its own URL and project (`plugin/skills/do/e2e-acceptance.md`). Nothing configures those pattern sets; the hook exists, the data does not.
- `e2eScope` already holds one entry per `projectId`, and a wave already unions scope across repos (`plugin/skills/do/wave-e2e.md`).
- Run lanes are only `local` and `remote` (`packages/mcps/src/mcp/e2e/contracts/run-environment.ts`); the lane selects credentials, not a URL.
- A project has one `url`. Local runs swap it for `localUrl`; remote replay (`WorkflowStartTestScriptReplayInputSchema`) has no target-URL override, so a remote run always hits the URL stored on the test case.
- The last-project cache is keyed by absolute cwd (`packages/mcps/src/shared/cwd-keyed-cache.ts`), so a fresh container never hits it. Headless API-key auth is designed separately (`docs/designs/headless-api-key-auth.md`); nothing detects CI or unattended runs.

## Goals

- Resolve `(repo, surface, ring) → (url, projectId)` for every touched surface of every repo in the cycle, with no question asked.
- Run one E2E pass per resolved `(projectId, url)` pair; new test cases land in the project that owns the surface they test.
- Work in a fresh container from env vars and committed files alone.
- Make every resolution auditable: the PR states which project and URL each surface went to and why.

## Non-goals

- Changing how test cases are scoped within a project (impact analysis keeps that).
- Multi-URL projects in the backend.
- Choosing which ring to deploy to; the agent's environment says which ring it is on.

## Anti-goals

- Tests silently filed in the wrong project. A wrong guess with nobody watching pollutes a customer's suite; an unresolved surface is better than a wrong one.
- Projects created as a side effect of an unattended run.
- Any prompt in unattended mode.

## Approaches

1. **Declared map.** Each repo commits a routing file: path globs → surface → per-ring URL and project. Predictable and reviewable; the customer maintains it.
2. **Inferred.** Derive surfaces from the diff, deploy config (`firebase.json`, `vercel.json`, dev-script ports) and project URLs. Zero setup; unpredictable, hard to audit.
3. **Declared wins, inferred fills gaps, behind a confidence gate.** *(Picked.)* The map is the source of truth where it exists. Where a changed path matches no surface, inference may resolve it only on an unambiguous match; otherwise the surface is reported unresolved. Inferred resolutions are proposed back as map entries in the PR, so the map grows from use and the next run is declared.

Approach 3 was defaulted under `chatQuestions=never`, picked because it is hands-free on day one (inference) without accepting silent wrong guesses (gate), and converges on approach 1.

## Design

### The surface map

`<repo>/.muggle-ai/surfaces.json`, committed:

```json
{
  "version": 1,
  "surfaces": [
    {
      "name": "web-app",
      "paths": ["apps/web/**", "packages/ui/**"],
      "rings": {
        "local":   { "url": "http://localhost:3000",         "projectId": "<uuid>" },
        "staging": { "url": "https://staging.drayeasy.com",  "projectId": "<uuid>" }
      }
    },
    {
      "name": "firebase-fixtures",
      "paths": ["test-fixtures/firebase/**"],
      "rings": {
        "remote": { "url": "https://<site>.web.app", "projectId": "<uuid>" }
      }
    }
  ]
}
```

- A changed file can match several surfaces; it puts each in scope.
- `projectId` is optional. Without it the resolver matches `url` origin against the org's project list; exactly one match resolves, otherwise unresolved.
- A ring maps to a lane: `local` → `RunEnvironment.Local`, every other ring → `Remote`.
- Ring names are free-form strings the customer chooses.

### What a ring decides

Pre-merge E2E always executes on the local lane: unmerged code only exists in the worktree, and a stable ring's URL does not carry the change yet. The ring decides which project the cycle reads existing cases from and files new cases in, and which credentials lane applies. Remote execution in v1 is limited to a ring whose URL carries the change (a `{pr}`/`{branch}` preview or a `MUGGLE_TARGET_URL_<SURFACE>` override), and that waits on the backend override below.

### Ring selection

First hit wins: `--ring` on the invoking command, `MUGGLE_RING`, then `local` when `muggle-test-prepare` detects a dev server for the surface, else the surface's only remote ring. A surface with several remote rings and no explicit ring is unresolved.

### Per-change URLs

A ring `url` may hold `{branch}` and `{pr}` placeholders for preview deploys (`https://pr-{pr}.preview.drayeasy.com`). `MUGGLE_TARGET_URL_<SURFACE>` (surface name upper-snake-cased) overrides the URL for one run.

Remote replay hits the URL stored on each test case. A remote run whose target URL differs from a scoped test case's stored URL needs a target-URL override on remote replay and generation. Until the backend accepts one (prompt-service dependency, tracked separately), E2E Step 1.7 compares the target against each scoped case's URL (already fetched for scoping) and marks a mismatching group `needs-url-override`: it runs on the local lane or is skipped with that reason. The resolver itself never fetches test cases. Distinct stable rings work today as distinct projects.

### Inference fallback

For changed paths matching no declared surface: read deploy config and dev-script ports in the repo, derive candidate URL origins, match them against the org's project URLs. Resolve only on exactly one project match; record `source: inferred` with the evidence. Anything else is `unresolved` with the reason. Unattended runs never create a project; attended runs keep pre-flight item 7's existing create-on-no-match.

### Resolver

A deterministic MCP tool, `muggle-local-surface-resolve`, not skill prose, so it is unit-tested.

- Input: per repo, its path and changed files; the ring inputs above; PR number and branch.
- Output, one entry per resolved or unresolved surface:

```json
[
  { "repo": "drayeasy/web", "surface": "web-app", "ring": "staging", "lane": "remote",
    "url": "https://staging.drayeasy.com", "projectId": "<uuid>",
    "source": "declared", "files": ["apps/web/src/quote.tsx"] },
  { "repo": "drayeasy/api", "surface": null, "status": "unresolved",
    "reason": "no surface matches; two projects share origin api.drayeasy.com",
    "files": ["src/routes/quote.ts"] }
]
```

Code layout follows the repo's types / constants / logic split under a `surface-resolution/` folder in `packages/mcps/src/mcp/local/`.

### Wiring into muggle-do

- **Resolution runs twice.** Pre-flight item 7 resolves provisionally: every surface in the candidate repos' maps, plus inference from the task text and dev URL, gives `Candidate surfaces:` in `state.md`, which drives the per-project secret and Auth0 checks. Impact analysis step 8 resolves authoritatively from the real diff and writes `Resolved surfaces:`; only those are tested. A resolved project outside the candidates gets its secret check at that point.
- **Repos without a map.** Attended runs behave exactly as today (top semantic match). Unattended runs use only the inference gate above; the top-semantic-match default is never taken unattended.
- Impact analysis step 8 replaces the A/B `pathClassification` stub with the resolver's surfaces. `e2eScope` is keyed by `(projectId, url)`: one project reached at two URLs in one cycle (two surfaces, or a ring plus an override) scopes and runs as two entries.
- E2E Step 1.7 runs once per `(projectId, url)` group. In a wave, groups union across repos: two repos whose changes resolve to the same project and URL share one run.
- Stage 7 adds a `## Project routing` section to every PR: each surface, its project, URL, ring and source; unresolved surfaces with their reason; and, for inferred ones, the proposed `surfaces.json` entry as a suggestion block.

### Unattended mode

- Auth is `docs/designs/headless-api-key-auth.md`: `MUGGLE_API_KEY` beats `api-key.json` beats OAuth, and `muggle login --api-key` seeds a box. This design adds nothing to auth; a data-dir override stays out of scope there and here.
- Unattended is true when `MUGGLE_UNATTENDED=1` or `CI` is set. No TTY check: the MCP server's stdin is the stdio transport and is never a TTY. Unattended forces `chatQuestions=never`, `showElectronBrowser=never`, and the no-project-creation rule, regardless of `preferences.json`.
- An unresolved surface never blocks the cycle: its E2E is skipped with the reason, the PR title gets no `[UNVERIFIED]` unless every surface was unresolved.

## Calls made without the user

- Approach 3 (defaulted under `chatQuestions=never`).
- File name `.muggle-ai/surfaces.json`, beside the existing `.muggle-ai/` legacy cache folder.
- No project creation when unattended.
- Per-PR preview URLs on the remote lane wait on a backend override; stable rings ship first.
- Pre-merge E2E stays on the local lane; a ring picks the project and credentials lane, not where unmerged code runs.
- Resolution runs twice: provisional at pre-flight, authoritative at impact analysis.
- Unattended detection is env-var only.

## Left to the builder

Glob library; schema validation library; exact deploy-config heuristics for inference; how the `## Project routing` section renders; migration of the A/B stub's wording in the skills.
