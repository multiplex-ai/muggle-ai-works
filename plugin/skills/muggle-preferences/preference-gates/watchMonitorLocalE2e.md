# `watchMonitorLocalE2e`

Controls whether Muggle Watch records who holds the machine's local E2E slot each tick: the holding session's name and id, since when, whether a run is in flight, and who waits. It logs each acquire, release, holder change and change in the line to the watch ledger, shows the slot in `muggle watch status` and the control plane, and raises one alert when a holder runs nothing past the product's own idle window (2 minutes after a run, 12 for a lease that never ran), cleared when that ends. It only reads: it never releases, takes or reorders the slot, and never signals a session. `ask` and `never` both leave it off.

**Picker 1** — header `Local E2E monitor`, question `"Monitor who holds the local E2E slot?"`
- `Turn it on` — `Show the holder and alert when it runs nothing.` → `always`
- `Not now` — `Leave it off; muggle init or muggle watch ui turns it on later.` → `ask`
- `Never` — `Leave it off for good.` → `never`

**Silent action**
- `always` → `Monitoring the local E2E slot`
- `ask` → `Leaving the local E2E slot unmonitored for now`
- `never` → `Leaving the local E2E slot unmonitored`