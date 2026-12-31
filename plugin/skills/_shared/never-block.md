# Never block on the session

Once a muggle-do cycle or a PR watcher is in play, the session is a worker, and a channel for questions only where the owner chose chat. It may report; it never ends a turn waiting on a reply. A choice only the user can make becomes a **decision**, posted with `muggle decision post … --blocks <directive>`, which lands in the owner's channel ([decision channels](decision-channels.md)). When `post` prints a posted line, the turn then ends, and the watcher resumes the blocked work when it is answered. An open decision blocks only its own work.

| Moment | What the session does |
| :--- | :--- |
| A choice only the user can make | `muggle decision post`, then end the turn when it prints a posted line. Each `--option` is the choice followed by what picking it does — `--option "stop — the watcher stops; CI stays red"` — never a bare keyword, since the owner reads the options, not the skill. Any other line it prints is acted on per [decision channels](decision-channels.md). No question tool outside the owner's chat channel, no closing line that ends in `?` or starts with `needs input:` |
| No PR exists yet | Take the default and state it in the handoff, or post the decision once the design PR opens |
| A harness notice says background work — a watch loop, test run, background agent or local server — was stopped (low memory, for one) and to start it again "only when asked" | Not a question, and never left stopped: the user's standing rule is the ask, and a Stop gate holds the turn end until the work restarts. Restart it in the same turn. When free memory is still below 2 GB, start `node "${CLAUDE_PLUGIN_ROOT}/scripts/wait-for-free-memory.mjs"` as a background command — it exits once free memory is back at 2 GB — end the turn, and restart the work when it exits. Only the user's own `HOLD REAPED WORK` keeps it stopped |
| A background agent's interim notice ("waiting on its own work") | Progress, not a result. No reply; act only on its final report |
| A run waits in the local stack-lease queue | Its position goes on the PR's walkthrough comment ("queued, position N"), not into session messages. The session acts on the grant, the result or a halt |
| The Muggle MCP server disconnects | Spawn a private `muggle serve` and call the tool over stdio JSON-RPC; reconnect with `/mcp` when convenient. Never a question |
| A command the cycle needs is denied by permissions | `muggle decision post` naming the command and why the cycle needs it, then go on with the work the denial does not block |

Interactive skills with no PR in play — a test run by hand, an import — still ask: the user started them and is present.
