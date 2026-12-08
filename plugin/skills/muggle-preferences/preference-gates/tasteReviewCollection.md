# `tasteReviewCollection`

Controls whether Muggle Watch collects the review comments the user writes on pull and merge requests into the local taste journal. It needs Muggle Watch (`muggle watch install`) and a signed-in `gh` or `glab`, reads only, only in repositories the user used a coding agent in on this machine, the last 12 months and then new comments. It keeps the user's own words, leaving out anything an agent or tool posted or whose authorship is in doubt, screens them for secrets and personal data, and runs a small model on the user's own agent allowance. Short screened excerpts leave the machine only with a taste profile upload. Only `always` collects; `ask` and `never` read nothing. Asked once, by `muggle init` or `/muggle-upgrade`.

**Picker 1** — header `Review comments`, question `"Collect the review comments you write on pull and merge requests? It needs Muggle Watch (muggle watch install) and your gh or glab sign-in, reads the last 12 months and then new ones in repositories you used a coding agent in here, keeps only your own words, and runs a small model on your own agent allowance."`
- `Collect my reviews` — `Record what you ask for in reviews on this machine; turn it off or delete it any time.` → `always`
- `Not now` — `Leave your reviews unread.` → `ask`
- `Never` — `Leave your reviews unread and don't ask again.` → `never`

**Picker 2 — overrides shared template.** Skipped: save the Picker 1 value, `ask` included, so the question is not repeated.

**Silent action**
- `always` → `Collecting your review comments`
- `ask` → `Asking before collecting review comments`
- `never` → `Leaving your reviews unread`
