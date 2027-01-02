# Test Preflight

Says what a test targets (a web app, an iOS app or both) and where each target runs. Every test skill runs it first and does what it answers. No skill, agent or cycle works out the app type or the location from the repo, the request or the machine.

## Run it

From the root of the checkout under test, pass the changed files:

```bash
base=$(git merge-base HEAD "origin/<base branch>")
{ git diff -z --name-only "$base"; git ls-files -z --others --exclude-standard; } |
  xargs -0 muggle test-preflight --json --cwd "$PWD" --
```

With nothing changed, or when the user does not want their changes scanned, leave the files out: `muggle test-preflight --json --cwd "$PWD"`. Add a flag before the `--` only when its row holds:

| Flag | When |
| :--- | :--- |
| `--target <ios, web, both, a URL or an app bundle path>` | The user said it, or a [recorded web address](#outcome) settles an undecided target. A pull request or issue link is not a target |
| `--location <here or infrastructure>` | The user chose where the iOS test runs |
| `--unattended` | Nobody is there to answer: a muggle-do cycle, a watcher, a background agent, CI |

The `muggle-local-test-preflight` tool takes the same inputs and gives the same answer.

Read the JSON, not the exit code: exit 1 with JSON is an answer. With no JSON the preflight did not run: say so, and treat the outcome as `ask-target`. More than one JSON document means the file list was too long for one call, so each judged only part of the change: ignore them all and run it once more without the files, which judges the whole repository.

## Outcome

| `outcome` | Do |
| :-------- | :- |
| `decided` | Act on each entry of `decisions` by its `action`, below. Two targets are two tests, run and reported apart; one that cannot go ahead does not hold the other back |
| `ask-target` or `stopped` | A web address already recorded for this checkout (the run's `Local URL`, or the last host from `muggle-local-last-host-get`) is the user's earlier choice: run preflight again with it as `--target`. With none, `ask-target` is a question for the user, and `stopped` ends the test: report `reason` |

## Action

| `action` | Do |
| :------- | :- |
| `use-web-rules` | Carry on with the skill's web steps, unchanged |
| `run-here` | Build the app and run it on this Mac. Nothing is uploaded |
| `run-on-infrastructure` | Upload a simulator build and run it on Muggle AI's infrastructure |
| `offer-setup` | Ask, below |
| `ask-user` | Ask whether to run it on Muggle AI's infrastructure. Yes → run preflight again with `--location infrastructure` |
| `refuse` | Tell the user `reason`. Never switch the location for them |
| `stop` | The iOS test does not run. Report `reason` |

Before an iOS test starts, tell the user its `reason`. The same line goes in the report.

**Offering setup.** Show `reason` and ask through the question tool:

- **Set up this Mac** → [Setting up](#setting-up).
- **Run on Muggle AI's infrastructure** → run preflight again with `--location infrastructure`. Say in the option that this uploads the app.
- **Skip the iOS test** → report it as not run.

### Setting up

1. Run `muggle ios-setup --dry-run` and show the user the plan as printed: it lists each step, its size and what it needs from them.
2. Ask once: run these steps, or not. Only on a yes, run `muggle ios-setup --yes --json`. It can download tens of gigabytes, so run it in the background where the host allows. When the plan installs Xcode or accepts its licence, say first what will appear: Apple's download page, where they sign in and download the version named, and later macOS's password window. Setup waits for both and prints what it waits for.
3. Act on the report's `status`:
   - `complete` → run preflight again.
   - `waiting-on-you` → relay the `detail` of each step whose `outcome` is `waiting-on-you`, word for word, and stop there. Once the user says it is done, run step 2's command again; it does only what is missing.
   - `failed` → report the failed step's `detail`. The iOS test does not run.

## Uploading the app

The app leaves this machine only on `run-on-infrastructure`. A failed setup, a failed build, or a local run that failed or was inconclusive never leads to an upload. Only the user can choose that, and the choice goes through preflight as `--location infrastructure`.
