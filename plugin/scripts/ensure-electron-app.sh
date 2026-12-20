#!/usr/bin/env bash

set -euo pipefail

# Injects the session context: when to reach for the muggle tools, the resolved
# preferences, the last-used project and host, and an upgrade notice. A SessionStart
# hook must answer inside the hook runtime budget, so the slow upkeep (the Electron
# runner install, the npm version lookup, state GC) runs detached in
# session-maintenance.sh and only its cached results are read here.

hook_dir="${BASH_SOURCE[0]%/*}"
[ "$hook_dir" = "${BASH_SOURCE[0]}" ] && hook_dir=.
. "${hook_dir}/guardrail-lib.sh"
guardrail_read_payload

# Refreshed on every start, so the inactivity sweep in gc-state.sh never collects
# a resumed session between its daily runs.
guardrail_resolve_state_file
if [ -f "$GUARDRAIL_STATE_FILE" ]; then
    touch "$GUARDRAIL_STATE_FILE" 2>/dev/null || true
fi

guardrail_start_due_upkeep "$hook_dir"

escape_for_json() {
    local s="$1"
    s="${s//\\/\\\\}"
    s="${s//\"/\\\"}"
    s="${s//$'\n'/\\n}"
    s="${s//$'\r'/\\r}"
    s="${s//$'\t'/\\t}"
    printf '%s' "$s"
}

# --- Upgrade notice ---
# session-maintenance.sh leaves "installed|latest" here only while latest is newer.
# The preference is read here too, so turning the check off silences the notice at
# once rather than at the next upkeep.
upgrade_notice=""
upgrade_available="${HOME}/.cache/muggle/upgrade-available"
if [ -f "$upgrade_available" ] && ! guardrail_updates_disabled; then
    installed_version=""
    latest_version=""
    IFS='|' read -r installed_version latest_version <"$upgrade_available" || true
    if [ -n "$installed_version" ] && [ -n "$latest_version" ]; then
        upgrade_notice="

A newer @muggleai/works is available (${installed_version} → ${latest_version}). Tell the user to run \`muggle upgrade\` to update, or \`/muggle:muggle-upgrade\` for the guided upgrade."
    fi
fi

# --- Preferences and last-used cache injection ---
# Preferences are user-level: defaults overlaid by the global file only. A legacy
# <cwd>/.muggle-ai/preferences.json is left on disk but no longer read, so the
# keys it can no longer apply are named once — the stamp file suppresses the
# repeat until that key set changes.
#
# The "last used Muggle Test project" and "last used local dev server URL"
# caches live in ~/.muggle-ai/, keyed by working directory, and are honored by
# skills when autoSelectProject / autoSelectLocalHost = always. A cache written
# before the move to the home directory still sits in <cwd>/.muggle-ai/ and is
# read as a fallback, so those sessions keep their context lines.
#
# Both are resolved in one node process, each section failing on its own.

# Defaults ship as data next to this hook so the context line and the MCP tools
# resolve a preference the same way. Hardcoding them here drifted once already.
prefs_defaults_file="${hook_dir}/../config/preference-defaults.json"
prefs_limits_file="${hook_dir}/../config/onboarding-limits.json"

# Every session carries the Email taste rule, so an email drafted in an ordinary
# chat follows it as surely as one a skill drafts. The preferences always ride
# inline, bounded by the profile's own size allowance: a pointer would rely on the
# agent remembering to fetch them.
email_taste_rule='Email taste: before you draft or revise any email, in a skill or in an ordinary chat, follow the user'"'"'s Email taste; the user'"'"'s instruction in this session and the drafting flow'"'"'s own rules come first. Once the draft is written, record the ids of the Email preferences you applied with muggle-local-taste-application-record (consumer EmailDrafting, outcome Applied). When the user edits or rejects a draft, record what changed and why with muggle-local-taste-signal-append (kind ReviewComment, classification draft-edit, discipline Email).'

# Custom disciplines travel the same way: a session carries each one's name, id and
# covers line with the reader rule, and nothing at all when the user has none.
custom_discipline_taste_rule='Custom taste disciplines: before you make, revise or judge work a covers line below names, read that discipline plus General with muggle-local-taste-profile-get (disciplines: [its id]); use the user-wide section and, inside a Muggle Test project, that project'"'"'s section. Apply a row only where its appliesWhen matches the work; when the row alone does not settle how, read its context entry. The user'"'"'s instruction in this session comes first, then the repository'"'"'s written standards and the playbook for that work, then the project section, then the user-wide section. Record the ids you applied with muggle-local-taste-application-record (consumer CodingAgent, outcome Applied). When the user corrects such work, record it with muggle-local-taste-signal-append with discipline set to that id.'

onboarding_directive='Muggle Test first-run setup has not been run on this machine. Before acting on the user request, acknowledge what they asked for, then offer them the one-time setup walkthrough (the `onboard` operation of the muggle-preferences skill) which explains how Muggle Test works and saves their preferences. Accepting the recommended defaults takes one keystroke. If they decline, record the skip and carry on with their request using defaults.'

# A missing preferences file is not a special case: the resolver below falls back to
# the shipped defaults, which is exactly what the code will use until setup seeds them.
session_notes=""
session_notes=$(MUGGLE_PREFERENCE_DEFAULTS_FILE="$prefs_defaults_file" MUGGLE_ONBOARDING_LIMITS_FILE="$prefs_limits_file" MUGGLE_ONBOARDING_DIRECTIVE="$onboarding_directive" MUGGLE_EMAIL_TASTE_RULE="$email_taste_rule" MUGGLE_CUSTOM_DISCIPLINE_TASTE_RULE="$custom_discipline_taste_rule" node -e "
    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const cwd = process.env.CLAUDE_CWD || process.env.CURSOR_CWD || process.cwd();

    const preferenceNotes = () => {
      try {
        // Resolved through node, not the shell's \$HOME: under Git Bash the shell
        // reports a POSIX path that Windows node cannot open.
        const globalFile = path.join(os.homedir(), '.muggle-ai', 'preferences.json');
        let file = {};
        try { file = JSON.parse(fs.readFileSync(globalFile, 'utf-8')); } catch {}
        const g = file.preferences || {};
        let defaults = {};
        try { defaults = JSON.parse(fs.readFileSync(process.env.MUGGLE_PREFERENCE_DEFAULTS_FILE, 'utf-8')); } catch {}
        const resolved = { ...defaults, ...g };
        const line = Object.entries(resolved).map(([k,v]) => k+'='+v).join(' ');
        const blocks = ['Muggle Test Preferences (~/.muggle-ai/preferences.json):\\n' + line];

        const onboardedAt = file.onboardingCompletedAt;
        if (typeof onboardedAt !== 'string' || onboardedAt.length === 0) {
          // The offer is capped here rather than only in the skip path: a user who never
          // engages would otherwise be re-asked every session forever.
          let maxOffers = 0;
          try { maxOffers = JSON.parse(fs.readFileSync(process.env.MUGGLE_ONBOARDING_LIMITS_FILE, 'utf-8')).maxOffers; } catch {}
          const offersDir = path.join(os.homedir(), '.cache', 'muggle');
          const offersFile = path.join(offersDir, 'onboarding-offers');
          let offers = 0;
          try { offers = parseInt(fs.readFileSync(offersFile, 'utf-8'), 10) || 0; } catch {}
          if (maxOffers > 0 && offers < maxOffers) {
            try { fs.mkdirSync(offersDir, { recursive: true }); fs.writeFileSync(offersFile, String(offers + 1)); } catch {}
            blocks.push(process.env.MUGGLE_ONBOARDING_DIRECTIVE);
          }
        }

        const pPath = path.join(cwd, '.muggle-ai', 'preferences.json');
        let p = {};
        try { p = JSON.parse(fs.readFileSync(pPath, 'utf-8')).preferences || {}; } catch {}
        const inertKeys = Object.keys(p).filter((k) => p[k] !== resolved[k]).sort();
        if (inertKeys.length > 0) {
          const stampDir = path.join(os.homedir(), '.cache', 'muggle');
          const stampFile = path.join(stampDir, 'project-prefs-inert');
          const stamp = cwd + '|' + inertKeys.join(',');
          let lastStamp = '';
          try { lastStamp = fs.readFileSync(stampFile, 'utf-8'); } catch {}
          if (lastStamp !== stamp) {
            try { fs.mkdirSync(stampDir, { recursive: true }); fs.writeFileSync(stampFile, stamp); } catch {}
            blocks.push(
              'Muggle Test: per-project preferences were removed — ' + pPath + ' is no longer read, so these keys no longer take effect: ' + inertKeys.join(', ') + '.\\n' +
              'Tell the user to re-apply any they want everywhere with \`/muggle-preferences\`; the file is safe to delete.'
            );
          }
        }
        return '\\n\\n' + blocks.join('\\n\\n');
      } catch { return ''; }
    };

    const lastCacheNotes = () => {
      try {
        const parseFile = (filePath) => {
          try { return JSON.parse(fs.readFileSync(filePath, 'utf-8')); } catch { return null; }
        };
        const readEntry = (fileName, legacyEntryKey) => {
          const home = parseFile(path.join(os.homedir(), '.muggle-ai', fileName));
          const homeEntry = home && home.entries && home.entries[path.resolve(cwd)];
          if (homeEntry) { return homeEntry; }
          const legacy = parseFile(path.join(cwd, '.muggle-ai', fileName));
          return (legacy && legacy[legacyEntryKey]) || null;
        };
        const lines = [];
        const lastProject = readEntry('last-project.json', 'lastProject');
        if (lastProject && lastProject.projectId) {
          const safeName = String(lastProject.projectName || '').replace(/\"/g, '\\\\\"');
          lines.push('Muggle Test Last Project: id=' + lastProject.projectId + ' url=' + lastProject.projectUrl + ' name=\"' + safeName + '\"');
        }
        const lastHost = readEntry('last-host.json', 'lastHost');
        if (lastHost && lastHost.host) {
          lines.push('Muggle Test Last Host: ' + lastHost.host);
        }
        return lines.map((line) => '\\n\\n' + line).join('');
      } catch { return ''; }
    };

    const emailTasteNotes = () => {
      try {
        let profile = null;
        let tasteContext = null;
        try { profile = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.muggle-ai', 'taste', 'profile.json'), 'utf-8')); } catch {}
        // A row's examples sit in its context entry; a profile not yet split still holds them inline.
        try { tasteContext = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.muggle-ai', 'taste', 'context.json'), 'utf-8')); } catch {}
        const userContextEntries = (tasteContext && tasteContext.userSection) || {};
        // Emails are not tied to a Muggle Test project, so only the user-wide section applies.
        const userPreferences = (profile && profile.userSection && profile.userSection.preferences) || [];
        const emailLines = userPreferences
          .filter((preference) => preference && preference.discipline === 'Email' && typeof preference.statement === 'string')
          .map((preference) => {
            const preferenceLine = '- ' + preference.statement + (preference.appliesWhen ? ' (' + preference.appliesWhen + ')' : '') + (typeof preference.id === 'string' ? ' [' + preference.id + ']' : '');
            const contextEntry = typeof preference.id === 'string' ? userContextEntries[preference.id] : undefined;
            const examples = (contextEntry && contextEntry.examples) || preference.examples;
            if (!examples || typeof examples.follows !== 'string' || typeof examples.breaks !== 'string') {
              return preferenceLine;
            }
            return [preferenceLine, '  Follows: ' + examples.follows, '  Breaks: ' + examples.breaks].join('\\n');
          });
        const blocks = [process.env.MUGGLE_EMAIL_TASTE_RULE];
        if (emailLines.length === 0) {
          blocks.push('No Email taste is recorded yet, so the edits you record are what builds it.');
        } else {
          blocks.push('The user' + String.fromCharCode(39) + 's Email taste:\\n' + emailLines.join('\\n'));
        }
        return '\\n\\n' + blocks.join('\\n');
      } catch { return ''; }
    };

    const customDisciplineNotes = () => {
      try {
        let disciplineFile = null;
        try { disciplineFile = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.muggle-ai', 'taste', 'disciplines.json'), 'utf-8')); } catch {}
        const definitionLines = ((disciplineFile && disciplineFile.customDisciplines) || [])
          .filter((definition) => definition && typeof definition.id === 'string' && typeof definition.name === 'string' && typeof definition.coversLine === 'string')
          .map((definition) => '- ' + definition.name + ' [' + definition.id + ']: ' + definition.coversLine);
        if (definitionLines.length === 0) {
          return '';
        }
        return '\\n\\n' + process.env.MUGGLE_CUSTOM_DISCIPLINE_TASTE_RULE + '\\n' + definitionLines.join('\\n');
      } catch { return ''; }
    };

    process.stdout.write(preferenceNotes() + lastCacheNotes() + emailTasteNotes() + customDisciplineNotes());
  " 2>/dev/null || true)

# --- Host notes ---
# Codex runs this hook from its own manifest, which stamps MUGGLE_HOOK_HOST. The
# skills name tools by host-neutral terms, and the CLAUDE_PLUGIN_ROOT their
# commands use is one Codex sets for hooks but never in the agent's own shell, so
# the agent is told both before it opens a skill.
host_notes=""
if [ "${MUGGLE_HOOK_HOST:-}" = "codex" ] && [ -n "${CLAUDE_PLUGIN_ROOT:-}" ]; then
  host_notes="

Muggle Test is running inside Codex, and its skills name tools and commands by host-neutral terms. Before following a Muggle skill, read ${CLAUDE_PLUGIN_ROOT}/skills/_shared/host-tool-equivalents.md, which maps each term to Codex's. In short:
- A skill name shown for the user to type, such as muggle-test or muggle-do, is the skill \$muggle:muggle-test or \$muggle:muggle-do.
- CLAUDE_PLUGIN_ROOT is not set in your shell. Where a skill runs \"\${CLAUDE_PLUGIN_ROOT}/scripts/...\", set it at the start of that same command: CLAUDE_PLUGIN_ROOT='${CLAUDE_PLUGIN_ROOT}'; ...
- Where a skill says the question tool, use request_user_input where it is offered, or ask in your reply with numbered options and wait for the answer."
fi

# Line breaks are real ones throughout: escape_for_json encodes them, and a
# written "\n" would reach the agent as a literal backslash-n.
context="<EXTREMELY_IMPORTANT>
You have access to Muggle AI — an acceptance loop that uses your product on your behalf in a real browser and holds your AI accountable for anything wrong, so you only review finished work.

Whenever the user asks you to test, validate, verify, or check if their web app works — use the muggle MCP tools. This includes:
- Testing user flows (signup, login, checkout, forms, dashboards)
- Verifying UI changes didn't break anything
- Running regression tests after code changes
- Validating frontend behavior on localhost or a dev server
- Checking if a feature works before merging a PR

Muggle Test launches a real Electron browser that clicks buttons, fills forms, navigates pages, and captures screenshots. It generates replayable test scripts that persist across sessions.

Do NOT write test code (Playwright, Cypress, Selenium) or try to test UI manually when muggle tools are available. Use the muggle skill or muggle MCP tools instead — they are faster, capture visual evidence, and produce reusable test scripts.

Trigger phrases: 'test my app', 'check if it works', 'run E2E acceptance tests', 'validate the UI', 'verify the flow', 'regression test', 'make sure it still works', 'test before merging'.
</EXTREMELY_IMPORTANT>${upgrade_notice}${session_notes}${host_notes}"

escaped_context=$(escape_for_json "$context")

if [ -n "${CURSOR_PLUGIN_ROOT:-}" ]; then
  printf '{\n  "additional_context": "%s"\n}\n' "$escaped_context"
elif [ -n "${CLAUDE_PLUGIN_ROOT:-}" ]; then
  printf '{\n  "hookSpecificOutput": {\n    "hookEventName": "SessionStart",\n    "additionalContext": "%s"\n  }\n}\n' "$escaped_context"
else
  printf '{\n  "additional_context": "%s"\n}\n' "$escaped_context"
fi

exit 0
