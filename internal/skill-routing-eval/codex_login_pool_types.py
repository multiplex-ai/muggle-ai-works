"""Types for rotating the routing eval's Codex sessions through resolve-codex-auth's login pool."""

from dataclasses import dataclass
from enum import Enum


class LoginRetirementReason(Enum):
    """Why a pool login is out of rotation for the rest of the job; each value keys contract.json."""

    USAGE_LIMIT = "usage-limit"
    AUTH_FAILURE = "auth-failure"


@dataclass(frozen=True)
class RetiredLogin:
    """A pool login taken out of rotation."""

    login_index: int
    reason: LoginRetirementReason
    #: The repo secret the login came from, or None when the pool does not record it.
    secret_name: str | None


@dataclass(frozen=True)
class LoginRotation(RetiredLogin):
    """What retiring a session's login did to the pool."""

    #: The login now installed in the Codex home, or None when none is left.
    next_login_index: int | None
    #: False when another session or eval process retired this login first, and so already reported it.
    is_newly_retired: bool
