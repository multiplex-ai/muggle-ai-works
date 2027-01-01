# List

1. Read each `preference-gates/<key>.md` (skip `README.md`). First paragraph of each = description.
2. Render `Preference | Value | Description` table titled `Muggle AI — Preferences`. Values from session context.
   Under the table, print the line `muggle llm-source --show` reports — who supplies the model for local runs.
3. Footer:
   ```
   Values: always · ask · never — except defaultExecutionMode (local/remote/ask),
   autoE2ETest (always/ask), chatQuestions (ask/never), decisionChannel (chat/document),
   decisionDocument (auto/spec/pr/ticket), watcherLifetime (1d/7d/never),
   maxCatchUpRebases (10/20/50/never)
   Stored: ~/.muggle-ai/preferences.json — applies to every repo
   ```
