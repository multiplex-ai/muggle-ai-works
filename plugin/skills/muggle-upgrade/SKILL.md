---
name: muggle-upgrade
model: haiku
description: Update Muggle AI to the newest version on its current release lane. Use when user types muggle upgrade or asks to update Muggle Test tools.
---

# Muggle Test Upgrade

> Telemetry first step: see [`_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle-upgrade"`.

> Tool and command names here are host-neutral: [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) maps each to Claude Code, Codex and any other host.

Update all Muggle AI components to the newest version **on the release lane the machine is already on**. This means **both** the `@muggleai/works` CLI on npm **and** the Electron runner the CLI manages.

## Release lanes

Two lanes ship on npm, each with its own dist-tag:

| Lane | dist-tag | Version shape |
| :--- | :------- | :------------ |
| stable | `latest` | `5.15.0` |
| staging | `staging` | `5.16.0-staging.109` |

**The lane is read off the installed build, never chosen by this skill.** A version carrying the `-staging.` prerelease identifier is on staging; any other is on stable. Stable is the default, and a machine that has never installed a prerelease stays there.

**Upgrade within the lane, and compare against that lane's tag.** Semver orders `5.15.0-staging.106` *below* `5.15.0`, so a staging build measured against `latest` looks out of date — that comparison silently moves a staging user onto stable and takes away the lane they were testing on. It is the specific bug this section exists to prevent.

**Switch lanes only when the user asks in this invocation** — "switch to stable", "go back to prod", "put me on staging", or naming an explicit version to install. A bare invocation always keeps the lane it found. When the user does name a version, install exactly that and say which lane it lands on.

## Steps

1. Run `muggle-status` checks to capture current versions.

2. Capture the installed CLI and resolve its lane:
   - Installed CLI: `muggle --version`
   - Published heads of both lanes: `npm view @muggleai/works dist-tags --json`
   - Detect install location: `npm ls -g @muggleai/works --depth=0` (falls back to `pnpm ls -g @muggleai/works` if not found)

   Read the lane off the installed version per the table above, then take that lane's tag as the upgrade target. Do not compare across lanes.

3. Run `muggle upgrade`. It updates the Electron runner, then the npm global `@muggleai/works` when it is behind its own lane's tag, and prints the version each moved from and to. Where iOS testing is set up on this Mac, it then updates the simulator driver too. `muggle upgrade --check` reports what the first two would do, without installing.
   - The package step reads the lane off the version npm has installed globally and installs that lane's tag. It never crosses lanes.
   - The runner tracks published Studio releases only. When it reports "already on the latest version", that is the newest *released* runner — code merged to the Studio repo since that release is not in it, and no upgrade command can reach it until a new runner is published. Say so rather than implying the merge shipped.

4. **If `muggle upgrade` reports no npm global install, or npm fails**, upgrade the CLI by hand. Install the **tag**, not a version string, so the lane keeps resolving on later runs:
   - stable, npm: `npm install -g @muggleai/works@latest` — pnpm: `pnpm add -g @muggleai/works@latest`
   - staging, npm: `npm install -g @muggleai/works@staging` — pnpm: `pnpm add -g @muggleai/works@staging`
   - If neither package manager is detected, report the situation and ask the user how the CLI was installed before proceeding.

5. **Muggle Watch** — gate: [`autoInstallWatchService`](../muggle-preferences/preference-gates/autoInstallWatchService.md). The package install's postinstall already acted on `always` and `never`, so print their silent footer. On `ask`, run Picker 1; on `Install it`, run `muggle watch install` and report its last line.

6. **Reload plugins** — the global npm install (step 3 or 4) runs a postinstall script that points Claude Code's `muggle-works` marketplace at the installed package and copies the skills into Cursor's skills folder, so the plugin loads from the version just installed — but a host only picks up new skills/agents/hooks after it reloads the plugin. With Muggle Watch installed, idle background sessions are restarted onto the new build within a few minutes; this session and other terminal sessions still need a reload by hand. Tell the user, with your host's way to reload the plugin ([`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md)) in place of `<reload>`:

   > To load the updated skills, agents, and hooks: **<reload>**.

   Wait for the user to confirm they've reloaded before proceeding.

7. **Taste collection** — gates: [`tasteChatCapture`](../muggle-preferences/preference-gates/tasteChatCapture.md) and [`tasteReviewCollection`](../muggle-preferences/preference-gates/tasteReviewCollection.md), after the reload so the preference tool knows the keys. Read `~/.muggle-ai/preferences.json`. For each key on its own, ask only when it is absent from `preferences` (or the file is): run its Picker 1 and save the choice with `muggle-local-preferences-set`, `ask` included. When a key is present, don't ask it; on `always` or `never` print its silent footer.

8. Run `muggle-status` again to confirm everything is healthy after upgrade.

## Output

Show a before/after table for **CLI**, **Electron runner**, **MCP server**, and **Auth**, and name the lane beside the CLI version so it is visible that it did not move. Call out any version that did not change so the user understands what shipped vs what was already current.

If any component upgraded, always end with the reload-the-plugin reminder — even if the user doesn't need new features right away, stale cached skills can cause confusing behavior.

If the upgrade fails at any step, report the error and suggest running `muggle-repair`.

## Preferences

| Preference | Gate |
| :--------- | :--- |
| `autoInstallWatchService` | Step 5 — run Muggle Watch as a scheduled job on any OS; postinstall acts on `always`/`never`, `ask` asks here, default `ask` |
| `tasteChatCapture` | Step 7 — capture the user's choices from chat; asked once, while the key is unsaved, default `ask` |
| `tasteReviewCollection` | Step 7 — collect the user's own review comments; asked once, while the key is unsaved, default `ask` |
