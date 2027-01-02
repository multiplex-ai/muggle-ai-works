import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import codex_session
from codex_constants import CODEX_PLUGIN_ID, TOOL_CALL_TRACER_HOOK


class TestToolCallTracerInstall(unittest.TestCase):
    def test_it_is_installed_for_every_tool(self):
        with tempfile.TemporaryDirectory() as tmp:
            hooks = json.loads(codex_session.install_tool_call_tracer(Path(tmp)).read_text(encoding="utf-8"))
        (group,) = hooks["hooks"]["PreToolUse"]
        self.assertNotIn("matcher", group)
        self.assertEqual(group["hooks"][0]["command"], f'node "{TOOL_CALL_TRACER_HOOK}"')

    def test_the_hook_is_the_harness_evals_codex_tracer(self):
        self.assertEqual(TOOL_CALL_TRACER_HOOK.parts[-5:], ("harness-evals", "src", "drivers", "codex", "tool-call-tracer.mjs"))


class TestSkillLookup(unittest.TestCase):
    def test_lookup_permission_is_scoped_and_idempotent(self):
        import tomllib
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            config = home / "config.toml"
            config.write_text('model = "test"\n', encoding="utf-8")
            for _ in range(2):
                codex_session.allow_skill_lookup(home)
            data = tomllib.loads(config.read_text(encoding="utf-8"))
            self.assertEqual(data["model"], "test")
            server = data["plugins"][CODEX_PLUGIN_ID]["mcp_servers"]["muggle"]
            self.assertEqual(server, {"tools": {"muggle-local-skill-get": {"approval_mode": "approve"}}})


class TestCodexCommand(unittest.TestCase):
    def test_a_native_binary_runs_as_is(self):
        self.assertEqual(codex_session.codex_command("/usr/bin/codex"), ["/usr/bin/codex"])

    def test_the_npm_package_script_runs_under_node(self):
        with mock.patch.dict(os.environ, {"NODE": "/opt/node"}):
            self.assertEqual(codex_session.codex_command("/x/bin/codex.js"), ["/opt/node", "/x/bin/codex.js"])


class TestPrepareCodexHome(unittest.TestCase):
    def test_it_installs_the_plugin_from_the_checkout_then_the_tracer(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch("subprocess.run") as codex:
            codex_home = Path(tmp) / "home"
            codex_session.prepare_codex_home(codex_home, "codex", Path("/checkout"))
            self.assertTrue((codex_home / "hooks.json").exists())
        installs = [call.args[0] for call in codex.call_args_list]
        self.assertEqual(installs, [
            ["codex", "plugin", "marketplace", "add", str(Path("/checkout"))],
            ["codex", "plugin", "add", CODEX_PLUGIN_ID],
        ])
        self.assertEqual(codex.call_args.kwargs["env"]["CODEX_HOME"], str(codex_home))


if __name__ == "__main__":
    unittest.main()
