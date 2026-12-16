import io
import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
from contextlib import redirect_stderr
from pathlib import Path
from unittest import mock

import codex_login_pool
import harness_session
import router_eval
from codex_constants import LOGIN_FAILURE_STATUS_BY_REASON
from codex_login_pool_constants import (
    CODEX_AUTH_POOL_ENV,
    CODEX_HOME_ENV,
    LOGIN_SECRET_NAME_SUFFIX,
    RETIRED_LOGIN_SUFFIX_BY_REASON,
    RETIREMENT_LABEL_BY_REASON,
)
from codex_login_pool_types import LoginRetirementReason, RetiredLogin
from harness_session_types import SessionRequest, SessionRun, SessionTranscript
from route_types import Host
from scoring import THROTTLED

HERE = Path(__file__).resolve().parent

USAGE_LIMITED = LOGIN_FAILURE_STATUS_BY_REASON[LoginRetirementReason.USAGE_LIMIT]
UNAUTHORIZED = LOGIN_FAILURE_STATUS_BY_REASON[LoginRetirementReason.AUTH_FAILURE]

# The secret each pool login of `seeded_pool` came from, as resolve-codex-auth records it.
SECRET_NAMES = ["CODEX_AUTH_JSON_1", "CODEX_AUTH_JSON", "CODEX_AUTH_JSON_0"]

CODEX_REQUEST = SessionRequest(host=Host.CODEX, prompt="q", repo_root=".", timeout_seconds=10)

ROUTED_SESSION = SessionRun("OK", SessionTranscript(opened_skills=("muggle-test",)))


def seeded_pool(work_dir: Path, login_count: int) -> tuple[Path, Path]:
    """A pool of `login_count` logins and a Codex home seeded with login 0, as seed-home.sh leaves it."""
    pool_dir, codex_home = work_dir / "pool", work_dir / "home"
    pool_dir.mkdir()
    codex_home.mkdir()
    for login_index in range(login_count):
        (pool_dir / f"{login_index}.json").write_text(
            json.dumps({"auth_mode": "chatgpt", "tokens": {"account_id": f"acct-{login_index}"}}), encoding="utf-8"
        )
        (pool_dir / f"{login_index}{LOGIN_SECRET_NAME_SUFFIX}").write_text(SECRET_NAMES[login_index], encoding="utf-8")
    (codex_home / "auth.json").write_text((pool_dir / "0.json").read_text(encoding="utf-8"), encoding="utf-8")
    return pool_dir, codex_home


def installed_account(codex_home: Path) -> str:
    return json.loads((codex_home / "auth.json").read_text(encoding="utf-8"))["tokens"]["account_id"]


class PoolTestCase(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.work_dir = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def pool(self, login_count: int) -> codex_login_pool.CodexLoginPool:
        self.pool_dir, self.codex_home = seeded_pool(self.work_dir, login_count)
        return codex_login_pool.CodexLoginPool(self.pool_dir, self.codex_home)


class TestContract(unittest.TestCase):
    def test_every_retirement_reason_has_a_marker_and_a_label(self):
        for reason in LoginRetirementReason:
            self.assertRegex(RETIRED_LOGIN_SUFFIX_BY_REASON[reason], r"^\.\w+$")
            self.assertTrue(RETIREMENT_LABEL_BY_REASON[reason])


class TestLoginRetirementReasonOf(unittest.TestCase):
    def test_codex_rejecting_the_login_is_an_auth_failure(self):
        for text in (
            "workspace routing discovery unauthorized (401)",
            "unexpected status 401 Unauthorized",
            "Your access token could not be refreshed because your refresh token has expired. Please log out and sign in again.",
            "Your access token could not be refreshed because your refresh token was already used. Please log out and sign in again.",
            "Your authentication session could not be refreshed automatically. Please log out and sign in again.",
            "Codex account has no refresh token; sign in again",
        ):
            self.assertIs(codex_login_pool.login_retirement_reason_of(text), LoginRetirementReason.AUTH_FAILURE, text)

    def test_a_spent_allowance_is_a_usage_limit(self):
        self.assertIs(
            codex_login_pool.login_retirement_reason_of("You've hit your usage limit. Upgrade to Pro, or try again in 3 days."),
            LoginRetirementReason.USAGE_LIMIT,
        )

    def test_any_other_failure_leaves_the_login_alone(self):
        for text in ("rate limit exceeded: Rate limit reached.", "unexpected status 500 Internal Server Error", ""):
            self.assertIsNone(codex_login_pool.login_retirement_reason_of(text), text)


class TestCodexLoginPool(PoolTestCase):
    def test_absent_without_a_pool_or_a_codex_home(self):
        self.assertIsNone(codex_login_pool.CodexLoginPool.from_env({}))
        pool_dir, _ = seeded_pool(self.work_dir, 1)
        self.assertIsNone(codex_login_pool.CodexLoginPool.from_env({CODEX_AUTH_POOL_ENV: str(pool_dir)}))

    def test_retiring_a_login_swaps_the_home_to_the_next(self):
        pool = self.pool(3)
        rotation = pool.retire_login(0, LoginRetirementReason.AUTH_FAILURE)
        self.assertEqual(
            (rotation.secret_name, rotation.next_login_index, rotation.is_newly_retired),
            ("CODEX_AUTH_JSON_1", 1, True),
        )
        self.assertEqual(installed_account(self.codex_home), "acct-1")
        self.assertTrue((self.pool_dir / f"0{RETIRED_LOGIN_SUFFIX_BY_REASON[LoginRetirementReason.AUTH_FAILURE]}").exists())

    def test_a_login_retired_by_parallel_runs_is_reported_once(self):
        pool = self.pool(3)
        rotations = []
        threads = [
            threading.Thread(target=lambda: rotations.append(pool.retire_login(0, LoginRetirementReason.AUTH_FAILURE)))
            for _ in range(4)
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(sum(rotation.is_newly_retired for rotation in rotations), 1)
        self.assertEqual({rotation.next_login_index for rotation in rotations}, {1})

    def test_a_login_another_process_retired_is_never_installed(self):
        pool = self.pool(2)
        (self.pool_dir / f"0{RETIRED_LOGIN_SUFFIX_BY_REASON[LoginRetirementReason.USAGE_LIMIT]}").touch()
        self.assertEqual(pool.install_active_login(), 1)
        self.assertEqual(installed_account(self.codex_home), "acct-1")

    def test_lists_every_retired_login_with_its_reason(self):
        pool = self.pool(3)
        pool.retire_login(0, LoginRetirementReason.AUTH_FAILURE)
        pool.retire_login(1, LoginRetirementReason.USAGE_LIMIT)
        self.assertEqual(pool.retired_logins(), [
            RetiredLogin(0, LoginRetirementReason.AUTH_FAILURE, "CODEX_AUTH_JSON_1"),
            RetiredLogin(1, LoginRetirementReason.USAGE_LIMIT, "CODEX_AUTH_JSON"),
        ])


class TestUnauthorizedLoginWarning(unittest.TestCase):
    def test_it_names_the_secret_to_re_upload_on_one_line(self):
        warning = codex_login_pool.unauthorized_login_warning(
            RetiredLogin(2, LoginRetirementReason.AUTH_FAILURE, "CODEX_AUTH_JSON_0")
        )
        self.assertTrue(warning.startswith("::warning title=CODEX_AUTH_JSON_0 unauthorized::"))
        self.assertNotIn("\n", warning)

    def test_it_names_the_pool_login_when_the_secret_is_unknown(self):
        warning = codex_login_pool.unauthorized_login_warning(RetiredLogin(1, LoginRetirementReason.AUTH_FAILURE, None))
        self.assertTrue(warning.startswith("::warning title=Codex pool login 1 unauthorized::"))


class TestRunSessionOnPooledLogin(PoolTestCase):
    def _run(self, pool, status_for_account):
        """Run one query through the pool, each session's status picked by the login it found installed."""
        accounts_tried = []

        def scripted_session(request):
            account = installed_account(self.codex_home)
            accounts_tried.append(account)
            return status_for_account(account)

        with mock.patch.object(harness_session, "run_session", side_effect=scripted_session), \
                redirect_stderr(io.StringIO()) as err:
            try:
                return harness_session.run_session_on_pooled_login(CODEX_REQUEST, pool), accounts_tried
            finally:
                self.stderr = err.getvalue()

    def test_a_rejected_login_is_warned_of_and_the_same_run_reruns_on_the_next(self):
        pool = self.pool(2)
        result, accounts_tried = self._run(
            pool, lambda account: SessionRun(UNAUTHORIZED) if account == "acct-0" else ROUTED_SESSION
        )
        self.assertIs(result, ROUTED_SESSION)
        self.assertEqual(accounts_tried, ["acct-0", "acct-1"])
        self.assertIn("::warning title=CODEX_AUTH_JSON_1 unauthorized::", self.stderr)
        self.assertIn("Codex login 0 (CODEX_AUTH_JSON_1) failed authentication — rerunning on login 1", self.stderr)

    def test_a_used_up_login_is_rotated_past_without_a_warning(self):
        pool = self.pool(2)
        result, accounts_tried = self._run(
            pool, lambda account: SessionRun(USAGE_LIMITED) if account == "acct-0" else ROUTED_SESSION
        )
        self.assertEqual(result.status, "OK")
        self.assertEqual(accounts_tried, ["acct-0", "acct-1"])
        self.assertNotIn("::warning", self.stderr)

    def test_it_stops_with_every_logins_reason_once_none_is_usable(self):
        pool = self.pool(2)
        with self.assertRaises(codex_login_pool.NoUsableCodexLoginError) as stopped:
            self._run(pool, lambda account: SessionRun(UNAUTHORIZED) if account == "acct-0" else SessionRun(USAGE_LIMITED))
        self.assertEqual(
            str(stopped.exception),
            "no usable Codex login left: login 0 (CODEX_AUTH_JSON_1) failed authentication; "
            "login 1 (CODEX_AUTH_JSON) hit its usage limit",
        )

    def test_without_a_pool_a_login_failure_scores_like_any_failed_session(self):
        _, self.codex_home = seeded_pool(self.work_dir, 1)
        self.assertEqual(self._run(None, lambda account: SessionRun(USAGE_LIMITED))[0].status, THROTTLED)
        self.assertEqual(self._run(None, lambda account: SessionRun(UNAUTHORIZED))[0].status, "ERROR")


class TestRoutingEvalRotation(PoolTestCase):
    def test_a_query_run_whose_login_ran_out_routes_on_the_next(self):
        pool = self.pool(2)
        statuses = iter([SessionRun(USAGE_LIMITED), ROUTED_SESSION])
        with mock.patch.object(router_eval, "CODEX_LOGIN_POOL", pool), \
                mock.patch.object(harness_session, "run_session", side_effect=lambda *args: next(statuses)), \
                redirect_stderr(io.StringIO()):
            outcome = router_eval.detect_route("q", ".", 10, None, host=Host.CODEX)
        self.assertEqual(outcome.route, "muggle-test")
        self.assertEqual(installed_account(self.codex_home), "acct-1")

    def test_the_eval_exits_naming_each_dead_login(self):
        pool_dir, codex_home = seeded_pool(self.work_dir, 1)
        (pool_dir / f"0{RETIRED_LOGIN_SUFFIX_BY_REASON[LoginRetirementReason.AUTH_FAILURE]}").touch()
        env = {**os.environ, CODEX_AUTH_POOL_ENV: str(pool_dir), CODEX_HOME_ENV: str(codex_home)}
        probe = subprocess.run(
            [sys.executable, str(HERE / "router_eval.py"), "--host", "codex", "--probe", "q", "--repo-root", str(self.work_dir)],
            capture_output=True, text=True, env=env,
        )
        self.assertEqual(probe.returncode, 1)
        self.assertIn(
            "routing eval stopped: no usable Codex login left: login 0 (CODEX_AUTH_JSON_1) failed authentication",
            probe.stderr,
        )


if __name__ == "__main__":
    unittest.main()
