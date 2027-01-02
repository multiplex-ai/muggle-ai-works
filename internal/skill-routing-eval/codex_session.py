#!/usr/bin/env python3
"""The Codex home the routing eval's `--host codex` sessions run under.

harness-run reads a Codex session's tool calls from a PreToolUse hook rather
than `codex exec --json`, which misses a call nested in Codex's code mode; it
installs nothing itself, so the hook has to be in the Codex home already.

    python internal/skill-routing-eval/codex_session.py prepare --codex-home DIR

installs the plugin from this checkout into DIR and adds the tool-call tracer.
Point CODEX_HOME at DIR and authenticate it (CODEX_API_KEY, or `codex login`),
then run the eval with `--host codex`. Re-running it refreshes Codex's copy of
the plugin from the working tree.
"""

import argparse
import json
import os
import subprocess
from pathlib import Path

from codex_constants import CODEX_PLUGIN_ID, TOOL_CALL_TRACER_HOOK
from harness_session_constants import CHECKOUT_ROOT, DEFAULT_NODE, NODE_ENV


def codex_command(codex_bin: str) -> list[str]:
    """argv that runs Codex: the native binary, or the npm package's `bin/codex.js` under node."""
    if codex_bin.endswith((".js", ".mjs")):
        return [os.environ.get(NODE_ENV, DEFAULT_NODE), codex_bin]
    return [codex_bin]


def install_tool_call_tracer(codex_home: Path) -> Path:
    """Write the user-level hooks.json that runs the tracer before every tool call."""
    hooks = {
        "description": "Installed by the muggle routing eval: appends every tool call to the trace harness-run reads.",
        "hooks": {
            "PreToolUse": [
                {"hooks": [{"type": "command", "command": f'node "{TOOL_CALL_TRACER_HOOK}"', "timeout": 10}]},
            ],
        },
    }
    path = codex_home / "hooks.json"
    path.write_text(json.dumps(hooks, indent=2) + "\n", encoding="utf-8")
    return path


def prepare_codex_home(codex_home: Path, codex_bin: str, checkout: Path) -> None:
    """Install the plugin from `checkout` into `codex_home` the way a user does, plus the tracer."""
    codex_home.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "CODEX_HOME": str(codex_home)}
    for args in (["plugin", "marketplace", "add", str(checkout)], ["plugin", "add", CODEX_PLUGIN_ID]):
        subprocess.run(codex_command(codex_bin) + args, env=env, check=True, stdin=subprocess.DEVNULL)
    install_tool_call_tracer(codex_home)


def allow_skill_lookup(codex_home: Path) -> None:
    """Allow only skill reads inside a disposable routing home."""
    config = codex_home / "config.toml"
    block = Path(__file__).with_name("codex-skill-lookup.toml").read_text(encoding="utf-8")
    existing = config.read_text(encoding="utf-8") if config.exists() else ""
    if block not in existing:
        with config.open("a", encoding="utf-8") as handle:
            handle.write("\n" + block)


def main() -> None:
    ap = argparse.ArgumentParser(description="Prepare a CODEX_HOME for the routing eval.")
    sub = ap.add_subparsers(dest="command", required=True)
    prepare = sub.add_parser("prepare", help="install the plugin from this checkout and the tool-call tracer")
    prepare.add_argument("--codex-home", default=os.environ.get("CODEX_HOME"), help="defaults to $CODEX_HOME")
    prepare.add_argument("--approve-skill-lookup", action="store_true", help="allow read-only MCP skill fetches in a disposable eval home")
    prepare.add_argument("--codex-bin", default=os.environ.get("CODEX_BIN", "codex"))
    prepare.add_argument("--checkout", default=str(CHECKOUT_ROOT))
    args = ap.parse_args()
    if not args.codex_home:
        ap.error("--codex-home is required when CODEX_HOME is unset")
    codex_home = Path(args.codex_home).resolve()
    prepare_codex_home(codex_home, args.codex_bin, Path(args.checkout).resolve())
    if args.approve_skill_lookup:
        allow_skill_lookup(codex_home)
    print(f"prepared {codex_home}: {CODEX_PLUGIN_ID} installed, tool-call tracer at {TOOL_CALL_TRACER_HOOK}")


if __name__ == "__main__":
    main()
