"""The Codex login pool's contract, read from the JSON file the TypeScript evals read too, so the two never drift."""

import json
import re
from pathlib import Path

from codex_login_pool_types import LoginRetirementReason

CODEX_LOGIN_POOL_CONTRACT_PATH = (
    Path(__file__).resolve().parents[1]
    / "harness-evals"
    / "src"
    / "drivers"
    / "codex"
    / "codex-login-pool"
    / "contract.json"
)

_CONTRACT = json.loads(CODEX_LOGIN_POOL_CONTRACT_PATH.read_text(encoding="utf-8"))

#: The variable naming resolve-codex-auth's ordered pool of subscription logins: `0.json`, `1.json`, …
CODEX_AUTH_POOL_ENV = _CONTRACT["poolDirEnv"]

#: The variable naming the Codex home the routing sessions run under, whose auth.json the pool swaps.
CODEX_HOME_ENV = "CODEX_HOME"

#: A pool login's filename; the group is its index.
POOL_LOGIN_FILENAME = re.compile(_CONTRACT["loginFilenamePattern"])

#: Beside a pool login, the file naming the repo secret resolve-codex-auth read it from.
LOGIN_SECRET_NAME_SUFFIX = _CONTRACT["secretNameSuffix"]

#: In a Codex home, the file naming which pool login its auth.json holds; absent means login 0, which seed-home.sh copies.
INSTALLED_LOGIN_FILENAME = _CONTRACT["installedLoginFilename"]

#: Beside a pool login, the marker saying why it was retired; every eval process in the job then skips it.
RETIRED_LOGIN_SUFFIX_BY_REASON = {
    LoginRetirementReason(reason): suffix for reason, suffix in _CONTRACT["retiredLoginSuffixByReason"].items()
}

#: How a log line says why a login was retired: `login 1 (CODEX_AUTH_JSON_0) failed authentication`.
RETIREMENT_LABEL_BY_REASON = {
    LoginRetirementReason(reason): label for reason, label in _CONTRACT["retirementLabelByReason"].items()
}

#: Codex's message for a login whose usage allowance ran out.
USAGE_LIMIT_SIGNATURE = re.compile(_CONTRACT["usageLimitSignature"], re.IGNORECASE)

#: Codex's message for a login it rejected: a 401, or a refresh token that expired, was already used, or was revoked.
AUTH_FAILURE_SIGNATURE = re.compile(_CONTRACT["authFailureSignature"], re.IGNORECASE)

#: The `::warning` title for a login that failed authentication; `{secretName}` is replaced.
UNAUTHORIZED_LOGIN_WARNING_TITLE = _CONTRACT["unauthorizedLoginWarningTitle"]

#: The `::warning` message for a login that failed authentication.
UNAUTHORIZED_LOGIN_WARNING_MESSAGE = _CONTRACT["unauthorizedLoginWarningMessage"]

#: What the warning names in place of a secret when the pool records none: `Codex pool login 1`.
UNNAMED_POOL_LOGIN_LABEL = _CONTRACT["unnamedPoolLoginLabel"]
