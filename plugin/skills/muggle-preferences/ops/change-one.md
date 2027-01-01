# Change one — `muggle-preferences <key>`

1. Verify `preference-gates/<key>.md` exists. If not, list `preference-gates/*.md` and ask.
2. Read it. Run **Picker 1** with the options defined in the gate file, plus an additional `Ask me each time` (sub: `Prompt me at decision time.`) → `ask`, only when the key's allowed values ([`SKILL.md`](../SKILL.md#shared-context-all-ops)) include `ask` and no option already maps to it. A gate file with no Picker 1 → offer the key's allowed values.
3. `muggle-local-preferences-set` with the mapped value.
4. Confirm: `Set <key> to <value>.`

Skip Picker 2 — user explicitly asked to change.

**Gates whose Picker 1 isn't a static yes/no** (e.g. `autoSelectProject`, where the picker is the project list rendered by the calling skill): present a generic 3-option picker using the gate's silent-action wording for the `always`/`never` labels, plus `Ask me each time` → `ask`.
