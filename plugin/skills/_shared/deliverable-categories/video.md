# Video deliverable check

The flow for a `[video]` criterion. Shared rules — obtaining the artifact, verdicts, the report entry — live in the `deliverable-categories.md` index beside this folder, which opens this file.

**Verified by:** deliverable check.

## Artifact

A rendered video file: committed at head, or produced by the repo's render command.

## Probes

Read with `ffprobe` unless a step names another tool.

- Container and codec.
- Duration, against the stated length or range.
- Resolution and frame rate.
- Audio-track presence, when the criterion implies sound.
- Black stretches (`ffmpeg` `blackdetect`) and frozen stretches (`freezedetect`) longer than one second, unless the criterion calls for them.

## Review

Extract a frame with `ffmpeg` at every timestamp a criterion names, plus the first frame, the last, and one every 5 seconds — at most 24 in all. View each one against the criterion:

- On-screen text present and spelled as specified.
- Scenes in the stated order.
- Captions on screen when they should be.

## Taste

Runs after the probes and the frame extraction, on the same frames the review viewed. Read the video editing taste per [`../video-taste.md`](../video-taste.md).

- Each preference whose `appliesWhen` matches the video becomes one `review` entry in `checks`, named `taste: <statement>`: the statement as `expected`, what the frames show as `observed`, and whether it held as `passed`. Findings are agent judgment, labelled as every review finding is.
- A preference about motion, timing or sound cannot be seen in stills. Record it as `not observable` and leave `passed` unset; it never fails the check and is never guessed.
- A violated preference makes the verdict `FAIL`, and the entry names it.
- No profile, no matching preference, or a failed read: apply nothing and record one `review` entry named `taste: none applied`, with `passed` true.
- Record each finding with `muggle-local-taste-application-record`, `consumer: "VideoCheck"` and `ref` the PR URL: one call with the ids that held (`outcome: "Held"`), one with those violated (`Violated`), one with those not observable (`NotObservable`). The record stays on this machine.
- On a public repository the PR's validation section carries only the counts of preferences applied, held and violated. The statements stay in the local report, and nothing here uploads a frame or the profile.

## Inconclusive when

- `ffprobe` or `ffmpeg` is missing.
- The render fails for an environment reason.
