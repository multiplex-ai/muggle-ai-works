"""Mid-run rotation through resolve-codex-auth's pool of ChatGPT-subscription logins.

The routing eval's counterpart of the harness evals' Codex codex-login-pool.ts, on the
same pool directory and contract: a login that hits its usage limit or fails
authentication gets a retirement marker there, which every eval process of the
job reads, so it is tried once; the Codex home's auth.json is swapped to the
lowest login without one. One pool serves every worker thread of a sweep.
"""

import os
import shutil
import threading
from pathlib import Path

from codex_login_pool_constants import (
    AUTH_FAILURE_SIGNATURE,
    CODEX_AUTH_POOL_ENV,
    CODEX_HOME_ENV,
    INSTALLED_LOGIN_FILENAME,
    LOGIN_SECRET_NAME_SUFFIX,
    POOL_LOGIN_FILENAME,
    RETIRED_LOGIN_SUFFIX_BY_REASON,
    RETIREMENT_LABEL_BY_REASON,
    UNAUTHORIZED_LOGIN_WARNING_MESSAGE,
    UNAUTHORIZED_LOGIN_WARNING_TITLE,
    UNNAMED_POOL_LOGIN_LABEL,
    USAGE_LIMIT_SIGNATURE,
)
from codex_login_pool_types import LoginRetirementReason, LoginRotation, RetiredLogin


def login_retirement_reason_of(failure_text: str) -> LoginRetirementReason | None:
    """Why a failed session's text takes its login out of rotation: the login's usage limit, or Codex
    rejecting the login itself. None for any other failure, which says nothing about the login."""
    if USAGE_LIMIT_SIGNATURE.search(failure_text):
        return LoginRetirementReason.USAGE_LIMIT
    if AUTH_FAILURE_SIGNATURE.search(failure_text):
        return LoginRetirementReason.AUTH_FAILURE
    return None


def describe_retired_login(retired_login: RetiredLogin) -> str:
    """One retired login, for a log line or an error.

    Output shape: `login 1 (CODEX_AUTH_JSON_0) failed authentication`
    """
    secret_note = f" ({retired_login.secret_name})" if retired_login.secret_name else ""
    return f"login {retired_login.login_index}{secret_note} {RETIREMENT_LABEL_BY_REASON[retired_login.reason]}"


def describe_login_rotation(rotation: LoginRotation) -> str:
    """A rotation, for the run's log line.

    Output shape: `Codex login 0 (CODEX_AUTH_JSON) hit its usage limit — rerunning on login 1`
    """
    return f"Codex {describe_retired_login(rotation)} — rerunning on login {rotation.next_login_index}"


def unauthorized_login_warning(retired_login: RetiredLogin) -> str:
    """The GitHub Actions warning naming the secret to re-upload, by name only, for a login that failed authentication.

    Output shape: `::warning title=CODEX_AUTH_JSON_0 unauthorized::Codex rejected this ChatGPT login, …`
    """
    login_name = retired_login.secret_name or f"{UNNAMED_POOL_LOGIN_LABEL} {retired_login.login_index}"
    title = UNAUTHORIZED_LOGIN_WARNING_TITLE.replace("{secretName}", login_name)
    return f"::warning title={title}::{UNAUTHORIZED_LOGIN_WARNING_MESSAGE}"


class NoUsableCodexLoginError(Exception):
    """Every pool login is used up or unauthorized, so no session can run on this job's credentials."""

    def __init__(self, retired_logins: list[RetiredLogin]):
        super().__init__("no usable Codex login left: " + "; ".join(map(describe_retired_login, retired_logins)))
        self.retired_logins = retired_logins


class CodexLoginPool:
    """The pool of subscription logins one Codex home rotates through."""

    def __init__(self, pool_dir: Path, codex_home: Path):
        self._pool_dir = pool_dir
        self._codex_home = codex_home
        self._lock = threading.Lock()
        self._login_indexes = sorted(
            int(match.group(1))
            for match in (POOL_LOGIN_FILENAME.match(path.name) for path in pool_dir.iterdir())
            if match
        )

    @classmethod
    def from_env(cls, env=os.environ) -> "CodexLoginPool | None":
        """The pool `$CODEX_AUTH_POOL_DIR` names, for `$CODEX_HOME`.

        None when either is unset (API-key auth, or a home logged in by hand) or the pool holds no login.
        """
        pool_dir, codex_home = env.get(CODEX_AUTH_POOL_ENV), env.get(CODEX_HOME_ENV)
        if not pool_dir or not codex_home or not Path(pool_dir).is_dir():
            return None
        pool = cls(Path(pool_dir), Path(codex_home))
        return pool if pool._login_indexes else None

    def active_login_index(self) -> int | None:
        """The lowest login no eval process has retired, or None when every one is."""
        return next((index for index in self._login_indexes if self._retirement_reason_of(index) is None), None)

    def install_active_login(self) -> int | None:
        """Put the active login in the Codex home unless it already holds it, and return its index.

        Run before every session, so a session never starts on a login another process retired.
        """
        with self._lock:
            return self._install_active_login()

    def retire_login(self, login_index: int, reason: LoginRetirementReason) -> LoginRotation:
        """Mark `login_index` retired for `reason` and install the next usable login."""
        with self._lock:
            is_newly_retired = self._mark_retired(login_index, reason)
            return LoginRotation(
                login_index=login_index,
                reason=self._retirement_reason_of(login_index) or reason,
                secret_name=self._secret_name_of(login_index),
                next_login_index=self._install_active_login(),
                is_newly_retired=is_newly_retired,
            )

    def retired_logins(self) -> list[RetiredLogin]:
        """Every login retired so far, by this process or another, lowest first."""
        retired_logins = []
        for login_index in self._login_indexes:
            reason = self._retirement_reason_of(login_index)
            if reason:
                retired_logins.append(RetiredLogin(login_index, reason, self._secret_name_of(login_index)))
        return retired_logins

    def _install_active_login(self) -> int | None:
        active_login_index = self.active_login_index()
        if active_login_index is None:
            return None
        if self._installed_login_index() != active_login_index:
            auth_path = self._codex_home / "auth.json"
            self._codex_home.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(self._pool_dir / f"{active_login_index}.json", auth_path)
            auth_path.chmod(0o600)
            (self._codex_home / INSTALLED_LOGIN_FILENAME).write_text(str(active_login_index), encoding="utf-8")
        return active_login_index

    def _mark_retired(self, login_index: int, reason: LoginRetirementReason) -> bool:
        """Create the retirement marker exclusively, so of the sessions and processes that saw the
        same login fail, exactly one reports it. False when the login already carried one."""
        if self._retirement_reason_of(login_index):
            return False
        try:
            self._retired_marker_path(login_index, reason).open("x").close()
        except FileExistsError:
            return False
        return True

    def _retirement_reason_of(self, login_index: int) -> LoginRetirementReason | None:
        return next(
            (reason for reason in LoginRetirementReason if self._retired_marker_path(login_index, reason).exists()),
            None,
        )

    def _retired_marker_path(self, login_index: int, reason: LoginRetirementReason) -> Path:
        return self._pool_dir / f"{login_index}{RETIRED_LOGIN_SUFFIX_BY_REASON[reason]}"

    def _secret_name_of(self, login_index: int) -> str | None:
        secret_name_path = self._pool_dir / f"{login_index}{LOGIN_SECRET_NAME_SUFFIX}"
        if not secret_name_path.exists():
            return None
        return secret_name_path.read_text(encoding="utf-8").strip() or None

    def _installed_login_index(self) -> int:
        marker_path = self._codex_home / INSTALLED_LOGIN_FILENAME
        return int(marker_path.read_text(encoding="utf-8").strip()) if marker_path.exists() else 0
