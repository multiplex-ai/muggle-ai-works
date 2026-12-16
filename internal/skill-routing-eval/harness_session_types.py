"""Types for routing-eval sessions run through the TypeScript `harness-run` command."""

from dataclasses import dataclass, field
from enum import Enum

from route_types import Host


class HarnessEventType(Enum):
    """The `type` of one NDJSON line harness-run prints."""

    TOOL_CALL = "tool_call"
    SKILL_OPENED = "skill_opened"
    MESSAGE = "message"
    SESSION_END = "session_end"


class SessionOutcome(Enum):
    """How harness-run says a session ended, before the eval reads its exit code and failure text."""

    COMPLETED = "completed"
    #: harness-run ended it early: at the first skill open, or at the tool-call cap.
    STOPPED = "stopped"
    TIMED_OUT = "timed-out"
    FAILED_TO_START = "failed-to-start"


@dataclass(frozen=True)
class SessionRequest:
    """One routing session to run: the query, where, and under which host."""

    host: Host
    prompt: str
    repo_root: str
    timeout_seconds: int
    model: str | None = None
    #: Claude sessions only: the config dir whose installed plugin the session routes against.
    claude_config_dir: str | None = None


@dataclass(frozen=True)
class ToolCall:
    """A tool call as the harness named it, with its input object."""

    tool_name: str
    tool_input: dict


@dataclass(frozen=True)
class SessionEnd:
    """harness-run's closing `session_end` event."""

    outcome: SessionOutcome
    #: None when the harness was killed or never started.
    exit_code: int | None
    #: Why the harness says the session failed; empty when it did not.
    failure_text: str = ""
    #: Errors the harness retried past: context for classifying a failure, not a failure alone.
    error_texts: tuple[str, ...] = ()
    stderr: str = ""
    is_turn_cap_reached: bool = False


@dataclass(frozen=True)
class SessionTranscript:
    """Everything a session reported, read off harness-run's events in order."""

    tool_calls: tuple[ToolCall, ...] = ()
    #: Skill names as the harness gave them, before normalizing or alias resolution.
    opened_skills: tuple[str, ...] = ()
    messages: tuple[str, ...] = ()
    #: None when harness-run printed no `session_end`: it failed before running a session.
    session_end: SessionEnd | None = None


@dataclass(frozen=True)
class SessionRun:
    """A session's status (OK, TIMEOUT, THROTTLED, ERROR, or a login-failure status) and its transcript."""

    status: str
    transcript: SessionTranscript = field(default_factory=SessionTranscript)
