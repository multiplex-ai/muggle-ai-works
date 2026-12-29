/**
 * Real comment bodies from a design PR whose author answered two decision comments by GitHub quote-reply and wrote
 * feedback under the quote. Bodies are verbatim.
 */

/** Decision comment `design-replay-command`, option 2 ticked. */
export const REPLAY_DECISION_COMMENT = {
  databaseId: 8167240870,
  createdAt: "2026-12-28T23:05:35Z",
  lastEditedAt: "2026-12-28T23:06:20Z",
  body: "<!-- muggle-decision:v1 id=design-replay-command slot=docker-customer-docs-design -->\n### Muggle AI needs a decision\n**How should the guide's run step replay a test?**\n\n- [ ] 1. Add a muggle replay command to works; the guide runs it, and the teaching-service image switches to it\n- [x] 2. No works change; the guide carries the replay runner as files to copy\n\nDefault: 1 — Add a muggle replay command to works; the guide runs it, and the teaching-service image switches to it (taken automatically after 2026-12-29T23:05:15.000Z)\nAnswer by ticking one box, or reply `/muggle <n>` (or `/muggle other: <text>`).\n\n<!-- muggle-do:bot -->\n🤖 _Posted by `/muggle-do` · [Muggle Works](https://github.com/multiplex-ai/muggle-ai-works)_\n",
};

/** The loop's receipt for that answer. */
export const REPLAY_DECISION_RECEIPT = {
  databaseId: 8167277322,
  createdAt: "2026-12-28T23:07:05Z",
  body: "Decision design-replay-command: chose 2 — No works change; the guide carries the replay runner as files to copy. Resuming.\n\n<!-- muggle-do:bot -->\n🤖 _Posted by `/muggle-do` · [Muggle Works](https://github.com/multiplex-ai/muggle-ai-works)_\n",
};

/** The author's quote-reply to `design-replay-command`, with feedback under the quote. */
export const REPLAY_QUOTE_REPLY = {
  databaseId: 8167281161,
  createdAt: "2026-12-28T23:07:14Z",
  body: "> <!-- muggle-decision:v1 id=design-replay-command slot=docker-customer-docs-design -->\n> ### Muggle AI needs a decision\n> **How should the guide's run step replay a test?**\n> \n> - [ ] 1. Add a muggle replay command to works; the guide runs it, and the teaching-service image switches to it\n> - [x] 2. No works change; the guide carries the replay runner as files to copy\n> \n> Default: 1 — Add a muggle replay command to works; the guide runs it, and the teaching-service image switches to it (taken automatically after 2026-12-29T23:05:15.000Z)\n> Answer by ticking one box, or reply `/muggle <n>` (or `/muggle other: <text>`).\n> \n> <!-- muggle-do:bot -->\n> 🤖 _Posted by `/muggle-do` · [Muggle Works](https://github.com/multiplex-ai/muggle-ai-works)_\n> \n\nwhy replay worries you??? It should be a full fledge muggle works used by whatever harness/agent via mcps??",
};

/** Decision comment `preflight-image-registry`, option 1 ticked. */
export const REGISTRY_DECISION_COMMENT = {
  databaseId: 8165203954,
  createdAt: "2026-12-28T21:41:55Z",
  lastEditedAt: "2026-12-28T23:02:28Z",
  body: "<!-- muggle-decision:v1 id=preflight-image-registry slot=docker-customer-docs-design -->\n### Muggle AI needs a decision\n**Where should the public Studio image live?**\n\n- [x] 1. GitHub Container Registry (ghcr.io/multiplex-ai/muggle-studio) — pushed with the workflow's own token, no new secret\n- [ ] 2. Docker Hub (muggleai/muggle-studio) — needs a Docker Hub org and a push token secret\n\nDefault: 1 — GitHub Container Registry (ghcr.io/multiplex-ai/muggle-studio) — pushed with the workflow's own token, no new secret (taken automatically after 2026-12-29T21:41:36.000Z)\nAnswer by ticking one box, or reply `/muggle <n>` (or `/muggle other: <text>`).\n\n<!-- muggle-do:bot -->\n🤖 _Posted by `/muggle-do` · [Muggle Works](https://github.com/multiplex-ai/muggle-ai-works)_\n",
};

/** The author's quote-reply to `preflight-image-registry`, with feedback under the quote. */
export const REGISTRY_QUOTE_REPLY = {
  databaseId: 8167168992,
  createdAt: "2026-12-28T23:02:44Z",
  body: "> <!-- muggle-decision:v1 id=preflight-image-registry slot=docker-customer-docs-design -->\n> ### Muggle AI needs a decision\n> **Where should the public Studio image live?**\n> \n> - [x] 1. GitHub Container Registry (ghcr.io/multiplex-ai/muggle-studio) — pushed with the workflow's own token, no new secret\n> - [ ] 2. Docker Hub (muggleai/muggle-studio) — needs a Docker Hub org and a push token secret\n> \n> Default: 1 — GitHub Container Registry (ghcr.io/multiplex-ai/muggle-studio) — pushed with the workflow's own token, no new secret (taken automatically after 2026-12-29T21:41:36.000Z)\n> Answer by ticking one box, or reply `/muggle <n>` (or `/muggle other: <text>`).\n> \n> <!-- muggle-do:bot -->\n> 🤖 _Posted by `/muggle-do` · [Muggle Works](https://github.com/multiplex-ai/muggle-ai-works)_\n> \n\nthe repo name is wrong???how",
};

/** The feedback each quote-reply carries outside its quote lines. */
export const REPLAY_QUOTE_REPLY_TEXT =
  "why replay worries you??? It should be a full fledge muggle works used by whatever harness/agent via mcps??";

/** See {@link REPLAY_QUOTE_REPLY_TEXT}. */
export const REGISTRY_QUOTE_REPLY_TEXT = "the repo name is wrong???how";
