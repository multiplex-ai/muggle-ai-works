---
name: mregen
description: Bulk-regenerate test scripts for test cases missing one. Runs the `muggle-test-regenerate-missing` skill — invoke only when the user calls `mregen` explicitly.
disable-model-invocation: true
---

# mregen — alias for muggle-test-regenerate-missing

Invoke the `muggle-test-regenerate-missing` skill, forwarding any user-provided arguments unchanged. In a host with no skill-invocation tool, open `../muggle-test-regenerate-missing/SKILL.md` and follow it with those arguments.
